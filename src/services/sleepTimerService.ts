import { audioEngine } from '../audio/AudioEngine';
import { useYouTubeStore } from '../stores/youtubeStore';
import { buildBackendUrl } from '../utils/backendUrl';

export type SleepPreset = '15m' | '30m' | '45m' | '60m' | 'end-of-track' | 'custom';
export type FadeWindowMinutes = 0.5 | 1 | 2 | 3;

export interface SleepTimerState {
  isActive: boolean;
  preset: SleepPreset | null;
  totalSeconds: number;
  remainingSeconds: number;
  fadeWindowMinutes: FadeWindowMinutes;
  isFading: boolean;
  toastMessage: string | null;
}

type Listener = (state: SleepTimerState) => void;

class SleepTimerService {
  private static instance: SleepTimerService | null = null;

  private state: SleepTimerState = {
    isActive: false,
    preset: null,
    totalSeconds: 0,
    remainingSeconds: 0,
    fadeWindowMinutes: 0.5, // 30-second default linear fade-out
    isFading: false,
    toastMessage: null,
  };

  private intervalId: number | null = null;
  private trackEndCheckInterval: number | null = null;
  private toastTimeoutId: number | null = null;
  private listeners: Set<Listener> = new Set();

  public static getInstance(): SleepTimerService {
    if (!SleepTimerService.instance) {
      SleepTimerService.instance = new SleepTimerService();
    }
    return SleepTimerService.instance;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => this.listeners.delete(listener);
  }

  private notify() {
    const s = this.getState();
    for (const listener of this.listeners) {
      listener(s);
    }
  }

  public getState(): SleepTimerState {
    return { ...this.state };
  }

  public setFadeWindow(minutes: FadeWindowMinutes) {
    this.state.fadeWindowMinutes = minutes;
    this.notify();
  }

  public startTimer(preset: SleepPreset, customMinutes?: number) {
    this.cancelTimer();

    let seconds = 0;
    if (preset === '15m') seconds = 15 * 60;
    else if (preset === '30m') seconds = 30 * 60;
    else if (preset === '45m') seconds = 45 * 60;
    else if (preset === '60m') seconds = 60 * 60;
    else if (preset === 'custom' && customMinutes) seconds = Math.round(customMinutes * 60);
    else if (preset === 'end-of-track') {
      this.startEndOfTrackMode();
      return;
    }

    if (seconds <= 0) return;

    // Ensure sleepFadeGain is 1.0 before starting
    this.resetSleepFadeGain();

    this.state = {
      ...this.state,
      isActive: true,
      preset,
      totalSeconds: seconds,
      remainingSeconds: seconds,
      isFading: false,
    };
    this.notify();

    this.intervalId = window.setInterval(() => {
      this.tick();
    }, 1000);
  }

  private startEndOfTrackMode() {
    this.resetSleepFadeGain();

    this.state = {
      ...this.state,
      isActive: true,
      preset: 'end-of-track',
      totalSeconds: 0,
      remainingSeconds: 0,
      isFading: false,
    };
    this.notify();

    this.trackEndCheckInterval = window.setInterval(() => {
      const el = audioEngine.getAudioElement();
      const ytTrack = useYouTubeStore.getState().currentTrack;
      let remaining = 0;
      let duration = 0;

      if (ytTrack && ytTrack.duration > 0) {
        duration = ytTrack.duration;
        remaining = Math.max(0, duration - useYouTubeStore.getState().currentTime);
      } else if (el && el.duration > 0) {
        duration = el.duration;
        remaining = Math.max(0, duration - el.currentTime);
      }

      this.state.totalSeconds = Math.round(duration);
      this.state.remainingSeconds = Math.round(remaining);

      const fadeSec = Math.round(this.state.fadeWindowMinutes * 60);
      if (remaining > 0 && remaining <= fadeSec && !this.state.isFading) {
        this.triggerGradualFade(remaining);
      }

      if (remaining <= 0.5 && duration > 0) {
        this.onTimerExpired();
      } else {
        this.notify();
      }
    }, 1000);
  }

  private tick() {
    if (!this.state.isActive) return;

    const remaining = this.state.remainingSeconds - 1;
    this.state.remainingSeconds = remaining;

    const fadeWindowSec = Math.round(this.state.fadeWindowMinutes * 60);

    // Check if we entered the gradual fade-out window (30s default)
    if (remaining <= fadeWindowSec && !this.state.isFading && remaining > 0) {
      this.triggerGradualFade(remaining);
    }

    if (remaining <= 0) {
      this.onTimerExpired();
    } else {
      this.notify();
    }
  }

  private triggerGradualFade(fadeDurationSeconds: number) {
    this.state.isFading = true;
    this.notify();

    try {
      const gainNode = audioEngine.sleepFadeGain;
      const ctx = audioEngine.ctx;
      const now = ctx.currentTime;
      const targetTime = now + Math.max(0.5, fadeDurationSeconds);

      gainNode.gain.cancelScheduledValues(now);
      gainNode.gain.setValueAtTime(gainNode.gain.value, now);
      // Smooth linear ramp down to exact 0 over the final fade window (30s default)
      gainNode.gain.linearRampToValueAtTime(0.0, targetTime);
    } catch (e) {
      console.warn('Could not trigger smooth sleep fade:', e);
    }
  }

  private onTimerExpired() {
    this.cancelTimer();

    // 1. Pause local audio engine playback & AudioStore
    audioEngine.pause();

    // 2. Pause YouTube playback if active
    const yt = useYouTubeStore.getState();
    if (yt.isPlaying) {
      yt.togglePlay();
    }

    // 3. Pause StemMixer if playing
    if (audioEngine.stemMixer) {
      audioEngine.stemMixer.pause();
    }

    // 4. Mute ambient soundscape
    if (audioEngine.soundscape) {
      audioEngine.soundscape.setMasterMute(true);
    }

    // 5. Stop Native Dual Audio cleanly via API + store
    try {
      fetch(buildBackendUrl('/api/native-dual/stop'), { method: 'POST' }).catch(() => {});
      import('../stores/nativeDualStore')
        .then(({ useNativeDualStore }) => {
          if (useNativeDualStore.getState().isNativeDualActive) {
            useNativeDualStore.getState().toggleNativeDual(false).catch(() => {});
          }
        })
        .catch(() => {});
    } catch {}

    // 6. Reset sleepFadeGain back to 1.0 ready for user's next play at original master volume
    this.resetSleepFadeGain();

    // 7. Show clean expiration toast
    if (this.toastTimeoutId !== null) {
      clearTimeout(this.toastTimeoutId);
    }
    this.state.toastMessage = 'Sleep timer ended — playback paused';
    this.notify();
    this.toastTimeoutId = window.setTimeout(() => {
      this.toastTimeoutId = null;
      this.state.toastMessage = null;
      this.notify();
    }, 4500);
  }

  public clearToast() {
    if (this.toastTimeoutId !== null) {
      clearTimeout(this.toastTimeoutId);
      this.toastTimeoutId = null;
    }
    this.state.toastMessage = null;
    this.notify();
  }

  public resetSleepFadeGain() {
    try {
      const gainNode = audioEngine.sleepFadeGain;
      const ctx = audioEngine.ctx;
      gainNode.gain.cancelScheduledValues(ctx.currentTime);
      gainNode.gain.setValueAtTime(1.0, ctx.currentTime);
    } catch {}
  }

  public cancelTimer() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.trackEndCheckInterval) {
      clearInterval(this.trackEndCheckInterval);
      this.trackEndCheckInterval = null;
    }

    this.resetSleepFadeGain();

    this.state = {
      ...this.state,
      isActive: false,
      preset: null,
      totalSeconds: 0,
      remainingSeconds: 0,
      isFading: false,
    };
    this.notify();
  }

  public formatRemainingTime(): string {
    const s = this.state.remainingSeconds;
    if (s <= 0) return '00:00';
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
}

export const sleepTimerService = SleepTimerService.getInstance();
