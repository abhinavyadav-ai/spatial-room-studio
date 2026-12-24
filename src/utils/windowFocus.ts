/**
 * Tracks whether the application window is focused and visible.
 * Pauses purely visual animations (canvases, CSS pulses, 8D radar) when hidden
 * or unfocused without interrupting HTMLMediaElement / Web Audio / PCM bridge audio.
 */

type FocusListener = (focused: boolean) => void;

const listeners = new Set<FocusListener>();
let initialized = false;
let currentFocused = true;

function computeFocused(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return true;
  if (document.hidden) return false;
  if (typeof document.hasFocus === 'function') {
    return document.hasFocus();
  }
  return true;
}

function applyFocusClass(focused: boolean): void {
  if (typeof document === 'undefined') return;
  if (document.body) {
    document.body.classList.toggle('window-unfocused', !focused);
  }
  if (document.documentElement) {
    document.documentElement.classList.toggle('window-backgrounded', !focused);
  }
}

function updateFocus(nextFocused: boolean): void {
  initWindowFocusTracker();
  if (nextFocused === currentFocused) {
    applyFocusClass(nextFocused);
    return;
  }
  currentFocused = nextFocused;
  applyFocusClass(nextFocused);
  listeners.forEach((cb) => {
    try {
      cb(nextFocused);
    } catch {}
  });
}

export function initWindowFocusTracker(): void {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  initialized = true;
  currentFocused = computeFocused();
  applyFocusClass(currentFocused);

  window.addEventListener('blur', () => updateFocus(false), { passive: true });
  window.addEventListener('focus', () => updateFocus(!document.hidden), { passive: true });
  document.addEventListener(
    'visibilitychange',
    () => {
      updateFocus(computeFocused());
    },
    { passive: true }
  );
}

export function isAppFocused(): boolean {
  initWindowFocusTracker();
  return currentFocused && (typeof document === 'undefined' || !document.hidden);
}

export const isWindowFocused = isAppFocused;

export function subscribeAppFocus(listener: FocusListener): () => void {
  initWindowFocusTracker();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  initWindowFocusTracker();
}
