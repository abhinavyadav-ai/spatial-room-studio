const COMPANION_URL_KEY = 'spatial_companion_server_url';

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (
    window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
    }
  ).Capacitor;
  return Boolean(
    cap?.isNativePlatform?.() || window.location?.protocol === 'capacitor:'
  );
}

export function isMobileViewportOrNative(): boolean {
  if (isCapacitorNative()) return true;
  if (typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    return true;
  }
  return false;
}

export function normalizeCompanionUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (!parsed.port) {
      parsed.port = '3005';
    }
    return parsed.origin;
  } catch {
    return '';
  }
}

export function getCompanionServerUrl(): string {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return '';
  }
  try {
    return normalizeCompanionUrl(localStorage.getItem(COMPANION_URL_KEY) || '');
  } catch {
    return '';
  }
}

export function setCompanionServerUrl(raw: string): string {
  const normalized = normalizeCompanionUrl(raw);
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      if (normalized) {
        localStorage.setItem(COMPANION_URL_KEY, normalized);
      } else {
        localStorage.removeItem(COMPANION_URL_KEY);
      }
    } catch {}
  }
  return normalized;
}

export function hasCompanionServer(): boolean {
  return !isMobileViewportOrNative() || Boolean(getCompanionServerUrl());
}

export function getBackendHttpBase(port: number = 3005): string {
  if (isMobileViewportOrNative()) {
    const companion = getCompanionServerUrl();
    if (companion) {
      if (port === 3005) return companion;
      try {
        const parsed = new URL(companion);
        parsed.port = String(port);
        return parsed.origin;
      } catch {
        return companion;
      }
    }
    return `http://127.0.0.1:${port}`;
  }

  if (typeof window !== 'undefined' && window.location) {
    const { protocol, origin, port: winPort } = window.location;
    if (
      protocol === 'file:' ||
      origin === 'file://' ||
      !origin ||
      origin === 'null' ||
      winPort === '5173' ||
      origin.includes('localhost') ||
      origin.includes('127.0.0.1')
    ) {
      return `http://127.0.0.1:${port}`;
    }
    return port === 3005 ? origin : `http://127.0.0.1:${port}`;
  }

  return `http://127.0.0.1:${port}`;
}

export function getBackendWsBase(port: number = 3005): string {
  return getBackendHttpBase(port)
    .replace(/^https:\/\//i, 'wss://')
    .replace(/^http:\/\//i, 'ws://');
}

export function buildBackendUrl(path: string, port: number = 3005): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${getBackendHttpBase(port)}${cleanPath}`;
}

export function buildBackendWsUrl(path: string, port: number = 3005): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${getBackendWsBase(port)}${cleanPath}`;
}
