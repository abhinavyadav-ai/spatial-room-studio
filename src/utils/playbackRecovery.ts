import type { AudioProcessingMode } from '../audio/AudioEngine';

export interface PlaybackRecoverySnapshot {
  trackId: string;
  title: string;
  artist?: string;
  source: 'youtube' | 'local';
  positionSec: number;
  volume: number;
  processingMode: AudioProcessingMode;
  masterPreset: string;
  primaryDeviceId: string;
  secondaryDeviceId: string | null;
  cleanShutdown: boolean;
  updatedAt: number;
}

const RECOVERY_STORAGE_KEY = 'spatial_studio_crash_recovery_v1';
const SAFE_RESUME_MAX_VOLUME = 0.5;
const MAX_RECOVERY_AGE_MS = 24 * 60 * 60 * 1000;

export function saveRecoverySnapshot(snapshot: Omit<PlaybackRecoverySnapshot, 'cleanShutdown' | 'updatedAt'>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const payload: PlaybackRecoverySnapshot = {
      ...snapshot,
      volume: Math.max(0, Math.min(1, Number(snapshot.volume) || 0.5)),
      positionSec: Math.max(0, Number(snapshot.positionSec) || 0),
      cleanShutdown: false,
      updatedAt: Date.now(),
    };
    localStorage.setItem(RECOVERY_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export function markCleanShutdown(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(RECOVERY_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as PlaybackRecoverySnapshot;
    parsed.cleanShutdown = true;
    parsed.updatedAt = Date.now();
    localStorage.setItem(RECOVERY_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // ignore
  }
}

export function loadRecoverableSession(): PlaybackRecoverySnapshot | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(RECOVERY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PlaybackRecoverySnapshot;
    if (!parsed || parsed.cleanShutdown === true || !parsed.trackId || !parsed.title) {
      return null;
    }
    if (Date.now() - (parsed.updatedAt || 0) > MAX_RECOVERY_AGE_MS) {
      return null;
    }
    return {
      ...parsed,
      volume: Math.min(SAFE_RESUME_MAX_VOLUME, Math.max(0.05, Number(parsed.volume) || 0.35)),
    };
  } catch {
    return null;
  }
}

export function clearRecoverySnapshot(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(RECOVERY_STORAGE_KEY);
  } catch {
    // ignore
  }
}
