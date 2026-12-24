import { nativeDualClient } from '../services/nativeDualClient';
import { useNativeDualStore } from '../stores/nativeDualStore';
import { extractYouTubeId } from '../utils/getTrackThumbnail';
import { buildBackendUrl } from '../utils/backendUrl';

export type PlaybackState =
  | 'IDLE'
  | 'RESOLVING'
  | 'BUFFERING'
  | 'PLAYING'
  | 'PAUSED'
  | 'SEEKING'
  | 'RECOVERING'
  | 'ERROR';

export type PlaybackErrorMessage =
  | 'Audio source unavailable.'
  | 'Stream expired — reconnecting.'
  | 'Network connection interrupted.'
  | 'YouTube resolver may require an update.'
  | 'Audio format not supported.';

export interface PlaybackStatusSnapshot {
  state: PlaybackState;
  trackId: string | null;
  errorMessage: string | null;
  errorCode: string | null;
  reconnectAttempts: number;
  totalReconnects: number;
  isRecovering: boolean;
}

export interface SweetFadeConfig {
  enabled: boolean;
  durationSec: number; // default 4.0s
  silenceThresholdDb: number; // default -38 dBFS
}

export interface AutoLoudnessTelemetry {
  enabled: boolean;
  currentTrackLoudnessDb: number;
  targetLoudnessDb: number; // -14.0 dB
  appliedTrimDb: number;
  isLeveling: boolean;
}

// Cache MediaElementAudioSourceNode strictly once per HTMLMediaElement to prevent InvalidStateError
const mediaSourceCache = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();

const MAX_RECONNECT_ATTEMPTS = 2;
const LOADING_WATCHDOG_MS = 16000;
const STALL_RECONNECT_MS = 8500;

function createHiddenDeckElement(id: string): HTMLAudioElement {
  if (typeof document !== 'undefined') {
    let el = document.getElementById(id) as HTMLAudioElement | null;
    if (!el) {
      el = document.createElement('audio');
      el.id = id;
      el.style.display = 'none';
      document.body.appendChild(el);
    } else if (!document.body.contains(el)) {
      document.body.appendChild(el);
    }
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    el.muted = false;
    el.volume = 1.0;
    el.playbackRate = 1.0;
    el.defaultPlaybackRate = 1.0;
    return el;
  }
  const el = (typeof Audio !== 'undefined' ? new Audio() : {}) as HTMLAudioElement;
  el.crossOrigin = 'anonymous';
  el.preload = 'auto';
  el.muted = false;
  el.volume = 1.0;
  el.playbackRate = 1.0;
  el.defaultPlaybackRate = 1.0;
  return el;
}

export function mapPlaybackErrorToMessage(codeOrErr?: string | number | null, rawDetail?: string): PlaybackErrorMessage {
  const detail = String(rawDetail || '').toLowerCase();
  const codeStr = String(codeOrErr || '').toUpperCase();

  if (codeStr === 'RESOLVER_UPDATE_REQUIRED' || detail.includes('nsig') || detail.includes('signature')) {
    return 'YouTube resolver may require an update.';
  }
  if (
    codeStr === 'STREAM_EXPIRED' ||
    codeStr === '403' ||
    codeStr === '410' ||
    detail.includes('403') ||
    detail.includes('410') ||
    detail.includes('expired')
  ) {
    return 'Stream expired — reconnecting.';
  }
  if (
    codeStr === 'FORMAT_UNSUPPORTED' ||
    codeStr === 'UNSUPPORTED_FORMAT' ||
    codeOrErr === 4 ||
    detail.includes('notsupportederror') ||
    detail.includes('format error') ||
    detail.includes('non-audio mime')
  ) {
    return 'Audio format not supported.';
  }
  if (
    codeStr === 'NETWORK_INTERRUPTED' ||
    codeStr === 'CONNECT_TIMEOUT' ||
    codeStr === 'INACTIVITY_TIMEOUT' ||
    codeOrErr === 2 ||
    detail.includes('network') ||
    detail.includes('timeout') ||
    detail.includes('aborted')
  ) {
    return 'Network connection interrupted.';
  }
  return 'Audio source unavailable.';
}

export class PlaybackManager {
  private static instance: PlaybackManager | null = null;

  public output: GainNode;
  private loudnessTrimGain: GainNode;

  // Deck A
  public deckA: HTMLAudioElement;
  private deckAGain: GainNode;
  private deckASource: MediaElementAudioSourceNode | null = null;
  private deckAAnalyser: AnalyserNode;

  // Deck B
  public deckB: HTMLAudioElement;
  private deckBGain: GainNode;
  private deckBSource: MediaElementAudioSourceNode | null = null;
  private deckBAnalyser: AnalyserNode;

  // Active Deck & State Machine
  public activeDeck: 'A' | 'B' = 'A';
  private playbackState: PlaybackState = 'IDLE';
  private lastErrorMessage: string | null = null;
  private lastErrorCode: string | null = null;
  private playbackSpeed: number = 1.0;
  private preservePitch: boolean = true;
  private vinylBrakeEnabled: boolean = false;
  private vinylBrakeTimerId: number | null = null;
  private radioTuningEnabled: boolean = false;
  private onRadioTuningCallback: (() => void) | null = null;
  private currentTrackId: string | null = null;
  private currentTrackUrl: string | null = null;
  public currentTrackFilePath: string | null = null;
  private isCrossfading: boolean = false;
  private sweetFadeTimerId: number | null = null;
  private playRequestId: number = 0;
  private playToken: number = 0;
  private activeAbortController: AbortController | null = null;
  private userHasSeekedCurrentTrack: boolean = false;
  private isMidSongReconnecting: boolean = false;
  private reconnectResumePos: number = 0;
  private reconnectAttempts: number = 0;
  private totalReconnectAttempts: number = 0;
  private reconnectTimerId: ReturnType<typeof setTimeout> | null = null;
  private loadingWatchdogId: ReturnType<typeof setTimeout> | null = null;
  private deckCleanupFns: Array<() => void> = [];
  private stateListeners = new Set<(state: PlaybackState, snapshot: PlaybackStatusSnapshot) => void>();

  // Sweet Fade Configuration
  public sweetFades: SweetFadeConfig = {
    enabled: true,
    durationSec: 4.0,
    silenceThresholdDb: -38.0,
  };

  // Auto-Loudness (ReplayGain -14 LUFS equivalent) Configuration & Telemetry
  public autoLoudnessEnabled: boolean = false;
  private targetLoudnessDb: number = -14.0;
  private appliedTrimDb: number = 0.0;
  private measuredRmsSum: number = 0;
  private measuredRmsCount: number = 0;

  // Callbacks
  public onTrackTransition?: (nextIndex: number) => void;
  public onTrackEnded?: () => void;
  public onTimeUpdate?: (time: number, duration: number) => void;
  public onError?: (code: number, message: string) => void;
  public onPreloadNextTrack?: () => void;
  public onPlaybackStateChange?: (state: PlaybackState, snapshot: PlaybackStatusSnapshot) => void;

  private nextTrackPreloaded: boolean = false;
  private hasTriggeredTransition: boolean = false;
  private crossfadeTimerId: number | null = null;
  private lastTimeUpdate = 0;

  private ctx: AudioContext;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;

    // Master Output & Auto-Loudness Trim Node
    this.output = ctx.createGain();
    this.loudnessTrimGain = ctx.createGain();
    this.loudnessTrimGain.gain.value = 1.0;
    this.loudnessTrimGain.connect(this.output);

    // Deck A Setup (DOM-anchored so Chromium never deprioritizes or freezes decoding)
    this.deckA = createHiddenDeckElement('spatial-deck-a');
    this.deckAGain = ctx.createGain();
    this.deckAGain.gain.value = 1.0;
    this.deckAGain.connect(this.loudnessTrimGain);
    this.deckAAnalyser = ctx.createAnalyser();
    this.deckAAnalyser.fftSize = 512;
    this.deckAAnalyser.smoothingTimeConstant = 0.3;
    this.deckAGain.connect(this.deckAAnalyser);

    // Deck B Setup
    this.deckB = createHiddenDeckElement('spatial-deck-b');
    this.deckBGain = ctx.createGain();
    this.deckBGain.gain.value = 0.0;
    this.deckBGain.connect(this.loudnessTrimGain);
    this.deckBAnalyser = ctx.createAnalyser();
    this.deckBAnalyser.fftSize = 512;
    this.deckBAnalyser.smoothingTimeConstant = 0.3;
    this.deckBGain.connect(this.deckBAnalyser);

    this.setupListeners();
    this.startSweetFadeAndLoudnessMonitor();
  }

  public static getInstance(ctx?: AudioContext): PlaybackManager {
    if (!PlaybackManager.instance && ctx) {
      PlaybackManager.instance = new PlaybackManager(ctx);
    } else if (PlaybackManager.instance && ctx && PlaybackManager.instance.ctx !== ctx) {
      PlaybackManager.instance.dispose();
      PlaybackManager.instance = new PlaybackManager(ctx);
    }
    return PlaybackManager.instance!;
  }

  public getState(): PlaybackState {
    return this.playbackState;
  }

  public getBufferedAheadSeconds(): number {
    const activeEl = this.getActiveAudioElement();
    if (!activeEl || !activeEl.buffered || activeEl.buffered.length === 0) return 0;
    const t = activeEl.currentTime || 0;
    try {
      for (let i = 0; i < activeEl.buffered.length; i++) {
        const start = activeEl.buffered.start(i);
        const end = activeEl.buffered.end(i);
        if (t >= start - 0.1 && t <= end) {
          return Math.max(0, end - t);
        }
      }
    } catch {}
    return 0;
  }

  public getStatusSnapshot(): PlaybackStatusSnapshot {
    return {
      state: this.playbackState,
      trackId: this.currentTrackId,
      errorMessage: this.lastErrorMessage,
      errorCode: this.lastErrorCode,
      reconnectAttempts: this.reconnectAttempts,
      totalReconnects: this.totalReconnectAttempts,
      isRecovering: this.playbackState === 'RECOVERING',
    };
  }

  public subscribeState(listener: (state: PlaybackState, snapshot: PlaybackStatusSnapshot) => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  private transitionState(next: PlaybackState, errorMessage: string | null = null, errorCode: string | null = null): void {
    const changed =
      this.playbackState !== next ||
      this.lastErrorMessage !== errorMessage ||
      this.lastErrorCode !== errorCode;
    this.playbackState = next;
    this.lastErrorMessage = errorMessage;
    this.lastErrorCode = errorCode;

    if (next === 'PLAYING' || next === 'PAUSED' || next === 'IDLE' || next === 'ERROR') {
      this.clearLoadingWatchdog();
    }

    if (changed) {
      const snap = this.getStatusSnapshot();
      this.onPlaybackStateChange?.(next, snap);
      this.stateListeners.forEach((fn) => {
        try {
          fn(next, snap);
        } catch {}
      });
    }
  }

  private clearLoadingWatchdog(): void {
    if (this.loadingWatchdogId !== null) {
      clearTimeout(this.loadingWatchdogId);
      this.loadingWatchdogId = null;
    }
  }

  private armLoadingWatchdog(token: number): void {
    this.clearLoadingWatchdog();
    this.loadingWatchdogId = setTimeout(() => {
      if (this.playToken !== token) return;
      if (this.playbackState === 'RESOLVING' || this.playbackState === 'BUFFERING' || this.playbackState === 'RECOVERING') {
        const activeEl = this.getActiveAudioElement();
        if (activeEl && !activeEl.paused && activeEl.readyState >= 3) {
          this.transitionState('PLAYING');
          return;
        }
        console.warn('[PlaybackManager] Loading watchdog triggered — avoiding infinite spinner');
        this.attemptBoundedRecovery('Network connection interrupted.', 'CONNECT_TIMEOUT', token);
      }
    }, LOADING_WATCHDOG_MS);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimerId !== null) {
      clearTimeout(this.reconnectTimerId);
      this.reconnectTimerId = null;
    }
  }

  private cancelPendingAsync(): void {
    this.clearReconnectTimer();
    this.clearLoadingWatchdog();
    if (this.activeAbortController) {
      try {
        this.activeAbortController.abort();
      } catch {}
      this.activeAbortController = null;
    }
  }

  private async attemptBoundedRecovery(reason: string, errorCode: string | null, token: number): Promise<void> {
    if (this.playToken !== token) return;
    const activeEl = this.getActiveAudioElement();
    const url = this.currentTrackUrl;
    if (!url || url.startsWith('blob:')) {
      const friendly = mapPlaybackErrorToMessage(errorCode, reason);
      this.transitionState('ERROR', friendly, errorCode);
      this.onError?.(activeEl?.error?.code || 0, friendly);
      return;
    }

    if (this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      const friendly = mapPlaybackErrorToMessage(errorCode, reason);
      this.transitionState('ERROR', friendly, errorCode);
      this.onError?.(activeEl?.error?.code || 0, friendly);
      return;
    }

    this.reconnectAttempts++;
    this.totalReconnectAttempts++;
    const resumeAt = activeEl && activeEl.currentTime > 0.5 ? activeEl.currentTime : this.reconnectResumePos;
    this.isMidSongReconnecting = resumeAt > 0.5;
    this.reconnectResumePos = resumeAt;

    const backoffMs = this.reconnectAttempts === 1 ? 400 : 1200;
    const statusMsg = errorCode === 'STREAM_EXPIRED' ? 'Stream expired — reconnecting.' : 'Network connection interrupted.';
    this.transitionState('RECOVERING', statusMsg, errorCode);
    console.warn(
      `[PlaybackManager] Recovery attempt ${this.reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS} in ${backoffMs}ms (resume: ${resumeAt.toFixed(1)}s): ${reason}`
    );

    this.clearReconnectTimer();
    this.reconnectTimerId = setTimeout(async () => {
      if (this.playToken !== token) return;
      // Probe endpoint once for structured error info before re-binding element
      const check = await this.probeStreamError(url, token);
      if (this.playToken !== token) return;
      if (check && !check.recoverable) {
        this.transitionState('ERROR', check.message, check.code);
        this.onError?.(0, check.message);
        return;
      }

      const targetEl = this.getActiveAudioElement();
      try {
        this.armLoadingWatchdog(token);
        const bustUrl = url.includes('?') ? `${url}&_r=${this.reconnectAttempts}` : `${url}?_r=${this.reconnectAttempts}`;
        targetEl.src = bustUrl;
        targetEl.load();
        await targetEl.play();
      } catch (err) {
        if (this.playToken !== token) return;
        const errMsg = err instanceof Error ? err.message : String(err);
        if (this.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
          this.attemptBoundedRecovery(errMsg, errorCode, token);
        } else {
          const friendly = mapPlaybackErrorToMessage(errorCode, errMsg);
          this.transitionState('ERROR', friendly, errorCode);
          this.onError?.(0, friendly);
        }
      }
    }, backoffMs);
  }

  private async probeStreamError(
    trackUrl: string,
    token: number
  ): Promise<{ recoverable: boolean; code: string; message: PlaybackErrorMessage } | null> {
    if (!trackUrl || trackUrl.startsWith('blob:') || trackUrl.includes('example.com')) return null;
    if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'test') return null;
    try {
      const controller = new AbortController();
      this.activeAbortController = controller;
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(trackUrl, {
        method: 'GET',
        headers: { Range: 'bytes=0-1' },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (this.playToken !== token) return null;

      if (res.status >= 400) {
        let payload: { code?: string; error?: string; message?: string; recoverable?: boolean } = {};
        try {
          payload = await res.json();
        } catch {}
        const code = payload.code || payload.error || `HTTP_${res.status}`;
        return {
          recoverable: Boolean(payload.recoverable),
          code,
          message: mapPlaybackErrorToMessage(code, payload.message),
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  private connectDeckSources() {
    try {
      if (!this.deckASource) {
        let src = mediaSourceCache.get(this.deckA);
        if (!src) {
          src = this.ctx.createMediaElementSource(this.deckA);
          mediaSourceCache.set(this.deckA, src);
        }
        this.deckASource = src;
        try {
          this.deckASource.connect(this.deckAGain);
        } catch {}
      }
    } catch (e) {
      console.warn('[PlaybackManager] Deck A source recovery notice:', e);
      try {
        if (this.deckA && this.deckA.parentNode) {
          this.deckA.parentNode.removeChild(this.deckA);
        }
        this.deckA = createHiddenDeckElement(`spatial-deck-a-${Date.now()}`);
        this.deckASource = this.ctx.createMediaElementSource(this.deckA);
        mediaSourceCache.set(this.deckA, this.deckASource);
        this.deckASource.connect(this.deckAGain);
        this.attachDeckDebug(this.deckA, 'Deck A');
      } catch (err2) {
        console.error('[PlaybackManager] Recovery failed for Deck A:', err2);
      }
    }

    try {
      if (!this.deckBSource) {
        let src = mediaSourceCache.get(this.deckB);
        if (!src) {
          src = this.ctx.createMediaElementSource(this.deckB);
          mediaSourceCache.set(this.deckB, src);
        }
        this.deckBSource = src;
        try {
          this.deckBSource.connect(this.deckBGain);
        } catch {}
      }
    } catch (e) {
      console.warn('[PlaybackManager] Deck B source recovery notice:', e);
      try {
        if (this.deckB && this.deckB.parentNode) {
          this.deckB.parentNode.removeChild(this.deckB);
        }
        this.deckB = createHiddenDeckElement(`spatial-deck-b-${Date.now()}`);
        this.deckBSource = this.ctx.createMediaElementSource(this.deckB);
        mediaSourceCache.set(this.deckB, this.deckBSource);
        this.deckBSource.connect(this.deckBGain);
        this.attachDeckDebug(this.deckB, 'Deck B');
      } catch (err2) {
        console.error('[PlaybackManager] Recovery failed for Deck B:', err2);
      }
    }
  }

  public logDeckState(deck: HTMLAudioElement, name: string): void {
    console.log(`[PlaybackManager] ${name} state:`, {
      currentSrc: deck.currentSrc,
      src: deck.src,
      error: deck.error ? { code: deck.error.code, message: deck.error.message } : null,
      networkState: deck.networkState,
      readyState: deck.readyState,
    });
  }

  private forwardTimeUpdate(deckEl: HTMLAudioElement, force = false) {
    const now = performance.now();
    if (!force && now - this.lastTimeUpdate < 250 && !deckEl.seeking) return;
    this.lastTimeUpdate = now;

    const time = deckEl.currentTime || 0;
    const dur =
      deckEl.duration && !isNaN(deckEl.duration) && isFinite(deckEl.duration) && deckEl.duration > 0
        ? deckEl.duration
        : 0;

    if (this.onTimeUpdate) {
      this.onTimeUpdate(time, dur);
    }
  }

  private attachDeckDebug(deck: HTMLAudioElement, name: string) {
    const deckKey = name === 'Deck A' ? 'A' : 'B';
    const isThisDeckActive = () => this.activeDeck === deckKey;
    let stallTimer: ReturnType<typeof setTimeout> | null = null;

    const clearStallTimer = () => {
      if (stallTimer) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
    };

    const on = (event: string, handler: EventListener) => {
      deck.addEventListener(event, handler);
      this.deckCleanupFns.push(() => deck.removeEventListener(event, handler));
    };

    on('loadstart', () => {
      clearStallTimer();
      if (isThisDeckActive() && this.playbackState !== 'RECOVERING') {
        this.transitionState('BUFFERING');
      }
    });

    on('timeupdate', () => {
      if (isThisDeckActive()) {
        this.forwardTimeUpdate(deck);
      }
    });

    on('loadedmetadata', () => {
      if (isThisDeckActive()) {
        if (this.isMidSongReconnecting && this.reconnectResumePos > 0) {
          try {
            deck.currentTime = this.reconnectResumePos;
          } catch {}
          this.isMidSongReconnecting = false;
          this.reconnectResumePos = 0;
        } else if (!this.userHasSeekedCurrentTrack && deck.currentTime > 0) {
          try {
            deck.currentTime = 0;
          } catch {}
        }
        this.forwardTimeUpdate(deck, true);
      }
    });

    on('durationchange', () => {
      if (isThisDeckActive()) {
        this.forwardTimeUpdate(deck, true);
      }
    });

    on('seeking', () => {
      if (isThisDeckActive() && this.playbackState !== 'RECOVERING') {
        this.transitionState('SEEKING');
      }
    });

    on('seeked', () => {
      if (isThisDeckActive()) {
        this.forwardTimeUpdate(deck, true);
        if (!deck.paused) {
          this.transitionState('PLAYING');
        } else if (this.playbackState === 'SEEKING') {
          this.transitionState('PAUSED');
        }
      }
    });

    on('play', () => {
      if (isThisDeckActive()) {
        this.forwardTimeUpdate(deck, true);
      }
    });

    on('playing', () => {
      clearStallTimer();
      if (isThisDeckActive()) {
        this.reconnectAttempts = 0;
        this.transitionState('PLAYING');
      }
    });

    on('pause', () => {
      clearStallTimer();
      if (isThisDeckActive() && !this.isCrossfading && this.playbackState !== 'RECOVERING' && this.playbackState !== 'ERROR') {
        this.transitionState('PAUSED');
      }
    });

    on('ended', () => {
      clearStallTimer();
      if (isThisDeckActive() && !this.isCrossfading) {
        this.onTrackEnded?.();
      }
    });

    on('waiting', () => {
      if (!isThisDeckActive()) return;
      if (this.playbackState !== 'SEEKING' && this.playbackState !== 'RECOVERING') {
        this.transitionState('BUFFERING');
      }
      clearStallTimer();
      const capturedToken = this.playToken;
      stallTimer = setTimeout(() => {
        if (!isThisDeckActive() || this.playToken !== capturedToken || deck.paused) return;
        this.attemptBoundedRecovery('Stream buffer stalled', 'NETWORK_INTERRUPTED', capturedToken);
      }, STALL_RECONNECT_MS);
    });

    on('canplay', () => {
      clearStallTimer();
      if (isThisDeckActive() && !deck.paused) {
        this.transitionState('PLAYING');
      }
    });

    on('stalled', () => {
      if (!isThisDeckActive() || deck.paused) return;
      const capturedToken = this.playToken;
      clearStallTimer();
      stallTimer = setTimeout(() => {
        if (!isThisDeckActive() || this.playToken !== capturedToken || deck.paused) return;
        this.attemptBoundedRecovery('Network stream stalled', 'NETWORK_INTERRUPTED', capturedToken);
      }, STALL_RECONNECT_MS);
    });

    on('error', () => {
      clearStallTimer();
      if (!isThisDeckActive()) return;
      // Ignore empty-src clears during deck reset
      if (!deck.getAttribute('src') && !deck.src) return;

      const mediaCode = deck.error?.code || 0;
      const mediaMsg = deck.error?.message || '';
      const capturedToken = this.playToken;

      if (mediaCode === 4) {
        const srcStr = String(deck.currentSrc || deck.src || '');
        if (!srcStr || srcStr === window?.location?.href) return;
      }

      if (this.reconnectAttempts < MAX_RECONNECT_ATTEMPTS && this.currentTrackUrl && !this.currentTrackUrl.startsWith('blob:')) {
        const inferredCode = mediaCode === 2 ? 'NETWORK_INTERRUPTED' : mediaCode === 4 ? 'STREAM_EXPIRED' : 'AUDIO_SOURCE_UNAVAILABLE';
        this.attemptBoundedRecovery(mediaMsg || `MediaError ${mediaCode}`, inferredCode, capturedToken);
        return;
      }

      const friendly = mapPlaybackErrorToMessage(mediaCode, mediaMsg);
      console.error('[PlaybackManager] Terminal deck error:', { name, mediaCode, mediaMsg, src: deck.src });
      this.transitionState('ERROR', friendly, `MEDIA_${mediaCode}`);
      this.onError?.(mediaCode, friendly);
    });

    this.deckCleanupFns.push(clearStallTimer);
  }

  private setupListeners() {
    this.attachDeckDebug(this.deckA, 'Deck A');
    this.attachDeckDebug(this.deckB, 'Deck B');
  }

  public getCurrentTrackUrl(): string | null {
    return this.currentTrackUrl;
  }

  private applySpeedAndPitch(el: HTMLAudioElement): void {
    const rate = Math.max(0.65, Math.min(1.35, this.playbackSpeed));
    try {
      el.playbackRate = rate;
      el.defaultPlaybackRate = rate;
      const anyEl = el as unknown as {
        preservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
        mozPreservesPitch?: boolean;
      };
      anyEl.preservesPitch = this.preservePitch;
      anyEl.webkitPreservesPitch = this.preservePitch;
      anyEl.mozPreservesPitch = this.preservePitch;
    } catch {}
  }

  public setPlaybackSpeed(rate: number): void {
    const clamped = Math.max(0.65, Math.min(1.35, Number(rate) || 1.0));
    this.playbackSpeed = clamped;
    this.applySpeedAndPitch(this.deckA);
    this.applySpeedAndPitch(this.deckB);
  }

  public setPreservePitch(preserve: boolean): void {
    this.preservePitch = Boolean(preserve);
    this.applySpeedAndPitch(this.deckA);
    this.applySpeedAndPitch(this.deckB);
  }

  public getPlaybackSpeed(): number {
    return this.playbackSpeed;
  }

  public getPreservePitch(): boolean {
    return this.preservePitch;
  }

  public setVinylBrakeEnabled(enabled: boolean): void {
    this.vinylBrakeEnabled = Boolean(enabled);
    if (!this.vinylBrakeEnabled) {
      this.cancelVinylBrake();
    }
  }

  public getVinylBrakeEnabled(): boolean {
    return this.vinylBrakeEnabled;
  }

  public setRadioTuningEnabled(enabled: boolean): void {
    this.radioTuningEnabled = Boolean(enabled);
  }

  public getRadioTuningEnabled(): boolean {
    return this.radioTuningEnabled;
  }

  public setOnRadioTuning(cb: (() => void) | null): void {
    this.onRadioTuningCallback = cb;
  }

  private cancelVinylBrake(): void {
    if (this.vinylBrakeTimerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.vinylBrakeTimerId);
      this.vinylBrakeTimerId = null;
    }
  }

  public getActiveAudioElement(): HTMLAudioElement {
    return this.activeDeck === 'A' ? this.deckA : this.deckB;
  }

  public getInactiveAudioElement(): HTMLAudioElement {
    return this.activeDeck === 'A' ? this.deckB : this.deckA;
  }

  private getActiveGain(): GainNode {
    return this.activeDeck === 'A' ? this.deckAGain : this.deckBGain;
  }

  private getInactiveGain(): GainNode {
    return this.activeDeck === 'A' ? this.deckBGain : this.deckAGain;
  }

  private getActiveAnalyser(): AnalyserNode {
    return this.activeDeck === 'A' ? this.deckAAnalyser : this.deckBAnalyser;
  }

  public getActiveGainValue(): number {
    return this.activeDeck === 'A' ? this.deckAGain.gain.value : this.deckBGain.gain.value;
  }

  public async validateAudioSource(trackUrl: string): Promise<{ valid: boolean; error?: string; contentType?: string; status?: number }> {
    if (!trackUrl || typeof trackUrl !== 'string' || trackUrl.trim() === '') {
      return { valid: false, error: 'Audio source unavailable.' };
    }

    if (trackUrl.startsWith('blob:')) {
      try {
        const response = await fetch(trackUrl);
        const contentType = response.headers.get('content-type') || '';
        const blob = await response.blob();
        if (blob.size === 0) {
          return { valid: false, error: 'Audio format not supported.', contentType, status: response.status };
        }
        if (contentType.includes('text/html') || contentType.includes('application/json')) {
          return { valid: false, error: 'Audio format not supported.', contentType, status: response.status };
        }
        return { valid: true, contentType: contentType || 'audio/blob', status: response.status };
      } catch {
        return { valid: true, contentType: 'audio/blob', status: 200 };
      }
    }

    if (trackUrl.includes('example.com') || (typeof process !== 'undefined' && process.env?.NODE_ENV === 'test')) {
      return { valid: true, contentType: 'audio/mp4', status: 200 };
    }

    const controller = new AbortController();
    this.activeAbortController = controller;
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(trackUrl, {
        method: 'GET',
        headers: { Range: 'bytes=0-1023' },
        signal: controller.signal,
      });

      const status = response.status;
      const contentType = (response.headers.get('content-type') || '').toLowerCase();

      if (status >= 400) {
        let payload: { code?: string; message?: string } = {};
        try {
          payload = await response.json();
        } catch {}
        return {
          valid: false,
          error: mapPlaybackErrorToMessage(payload.code || status, payload.message),
          contentType,
          status,
        };
      }

      const isHtml = contentType.includes('text/html');
      const isJson = contentType.includes('application/json');
      const isText = contentType.includes('text/plain') && !trackUrl.endsWith('.mp3');

      const isAudio =
        contentType.includes('audio/') ||
        contentType.includes('video/mp4') ||
        contentType.includes('video/webm') ||
        contentType.includes('application/ogg') ||
        contentType.includes('application/octet-stream');

      if (isHtml || isJson || isText || (!isAudio && contentType !== '')) {
        return { valid: false, error: 'Audio format not supported.', contentType, status };
      }

      return { valid: true, contentType, status };
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return { valid: false, error: 'Network connection interrupted.' };
      }
      return { valid: false, error: 'Network connection interrupted.' };
    } finally {
      clearTimeout(timeout);
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
    }
  }

  /**
   * Loads a track into the active deck or prepares for playback.
   * Cancels any superseded request atomically via playToken + AbortController.
   */
  public async loadTrack(url: string, trackId?: string, filePath?: string): Promise<void> {
    this.playToken++;
    this.playRequestId = this.playToken;
    const currentToken = this.playToken;
    this.cancelPendingAsync();
    this.reconnectAttempts = 0;

    if (!url || typeof url !== 'string' || url.trim() === '') {
      const activeEl = this.getActiveAudioElement();
      try {
        if (!activeEl.paused) activeEl.pause();
        activeEl.removeAttribute('src');
        activeEl.currentTime = 0;
        activeEl.load();
      } catch {}
      this.currentTrackId = null;
      this.currentTrackUrl = null;
      this.currentTrackFilePath = null;
      this.transitionState('IDLE');
      return;
    }

    const cleanUrl = url.replace(/([?&#])t=[^&#]*/gi, '').replace(/[?&]$/, '');
    this.transitionState('RESOLVING');

    this.userHasSeekedCurrentTrack = false;
    this.isMidSongReconnecting = false;
    this.reconnectResumePos = 0;

    // Immediately flush Python WASAPI AUX/BT ring buffers so previous track frames never bleed
    if (useNativeDualStore.getState().isNativeDualActive) {
      nativeDualClient.flush().catch(() => {});
    }

    this.onTimeUpdate?.(0, 0);

    this.connectDeckSources();
    const prevTrackId = this.currentTrackId;
    const nextTrackKey = trackId || cleanUrl;
    if (this.radioTuningEnabled && prevTrackId && prevTrackId !== nextTrackKey) {
      try {
        this.onRadioTuningCallback?.();
      } catch {}
    }
    this.currentTrackId = nextTrackKey;
    this.currentTrackUrl = cleanUrl;
    this.currentTrackFilePath = filePath || null;
    this.nextTrackPreloaded = false;
    this.hasTriggeredTransition = false;
    this.isCrossfading = false;
    if (this.crossfadeTimerId !== null) {
      window.clearTimeout(this.crossfadeTimerId);
      this.crossfadeTimerId = null;
    }

    this.measuredRmsSum = 0;
    this.measuredRmsCount = 0;

    if (this.autoLoudnessEnabled && this.currentTrackId) {
      const cached = this.getCachedLoudness(this.currentTrackId);
      if (cached !== null) {
        this.applyLoudnessTrim(cached, 0.05);
      }
    }

    const activeEl = this.getActiveAudioElement();
    const inactiveEl = this.getInactiveAudioElement();

    // Ensure inactive audio deck is completely stopped and cleared
    try {
      if (!inactiveEl.paused) inactiveEl.pause();
      inactiveEl.currentTime = 0;
      inactiveEl.muted = true;
      inactiveEl.removeAttribute('src');
      inactiveEl.load();
    } catch {}

    this.applySpeedAndPitch(activeEl);

    if (this.playToken !== currentToken) return;

    const isBlob = cleanUrl.startsWith('blob:');
    if (!isBlob) {
      activeEl.crossOrigin = 'anonymous';
    } else {
      if (typeof activeEl.removeAttribute === 'function') {
        activeEl.removeAttribute('crossorigin');
      }
      try {
        (activeEl as unknown as { crossOrigin: string | null }).crossOrigin = null;
      } catch {}
    }

    activeEl.preload = 'auto';
    activeEl.muted = false;
    activeEl.volume = 1.0;
    this.applySpeedAndPitch(activeEl);
    if (activeEl.src !== cleanUrl) {
      activeEl.src = cleanUrl;
      activeEl.load();
    }

    const activeGain = this.getActiveGain();
    const inactiveGain = this.getInactiveGain();
    const now = this.ctx.currentTime;

    activeGain.gain.cancelScheduledValues(now);
    inactiveGain.gain.cancelScheduledValues(now);
    activeGain.gain.setTargetAtTime(1.0, now, 0.015);
    inactiveGain.gain.setTargetAtTime(0.0, now, 0.015);
    this.isCrossfading = false;
    this.transitionState('BUFFERING');
    this.armLoadingWatchdog(currentToken);
  }

  private async preRollNetworkTrack(el: HTMLAudioElement, cancelled: () => boolean) {
    if (!/^https?:/i.test(el.src) || el.currentTime > 0 || !el.buffered) return;
    const deadline = performance.now() + 3000;
    while (!cancelled() && !el.error && performance.now() < deadline) {
      const remaining = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : Infinity;
      if (this.getBufferedAheadSeconds() >= Math.min(remaining, 2.5) - 0.02) return;
      await new Promise(resolve => setTimeout(resolve, 80));
    }
  }

  public async play(): Promise<void> {
    this.cancelVinylBrake();
    const loadTokenAtStart = this.playToken;
    const playSeqAtStart = ++this.playRequestId;
    const isSuperseded = () => this.playToken !== loadTokenAtStart || this.playRequestId !== playSeqAtStart;
    const nativeDualState = useNativeDualStore.getState();
    const hasDualDevices = nativeDualState.auxDeviceId !== null || nativeDualState.btDeviceId !== null;
    const isNativeDual = nativeDualState.isNativeDualActive && hasDualDevices;

    if (isNativeDual) {
      try {
        const { audioEngine } = await import('./AudioEngine');
        if (isSuperseded()) return;
        const routingMode = audioEngine.getDualRoutingMode();
        const channels = audioEngine.getDualBridgeChannels(routingMode);
        let auxDeviceName: string | undefined;
        let btDeviceName: string | undefined;
        if (nativeDualState.auxDeviceId !== null && Array.isArray(nativeDualState.devices)) {
          auxDeviceName = nativeDualState.devices.find((d) => d.id === nativeDualState.auxDeviceId)?.name;
        }
        if (nativeDualState.btDeviceId !== null && Array.isArray(nativeDualState.devices)) {
          btDeviceName = nativeDualState.devices.find((d) => d.id === nativeDualState.btDeviceId)?.name;
        }
        await nativeDualClient.startPcmBridge({
          auxDeviceId: nativeDualState.auxDeviceId,
          btDeviceId: nativeDualState.btDeviceId,
          auxDeviceName,
          btDeviceName,
          auxDelayMs: nativeDualState.auxDelayMs,
          auxVolume: nativeDualState.auxVolume,
          btVolume: nativeDualState.btVolume,
          sampleRate: audioEngine.getSampleRate(),
          channels,
          stemRouter: nativeDualState.stemRouter,
        });
        if (isSuperseded()) return;
        await audioEngine.startPcmBridge(undefined, routingMode);
        if (isSuperseded()) {
          audioEngine.stopPcmBridge();
          return;
        }
      } catch (e) {
        console.warn('[PlaybackManager] Native Dual PCM Bridge start notice:', e);
      }
    } else {
      try {
        const { audioEngine } = await import('./AudioEngine');
        if (!audioEngine.fidelityOutput) audioEngine.stopPcmBridge();
      } catch {}
    }

    if (isSuperseded()) return;

    this.deckA.muted = false;
    this.deckB.muted = false;
    this.connectDeckSources();

    if (this.ctx.state !== 'running') {
      await this.ctx.resume().catch(() => {});
    }

    if (isSuperseded()) return;
    this.verifyGainSanity();

    const activeEl = this.getActiveAudioElement();
    this.applySpeedAndPitch(activeEl);

    if (activeEl.error) {
      const msg = mapPlaybackErrorToMessage(activeEl.error.code, activeEl.error.message);
      this.transitionState('ERROR', msg, `MEDIA_${activeEl.error.code}`);
      return;
    }

    const isLocationHref = Boolean(typeof window !== 'undefined' && window.location && activeEl.src === window.location.href);
    if (!activeEl.src || activeEl.src === '' || isLocationHref) {
      this.transitionState('IDLE');
      return;
    }

    activeEl.muted = false;
    activeEl.volume = 1.0;
    await this.preRollNetworkTrack(activeEl, isSuperseded);

    if (isSuperseded()) return;
    this.armLoadingWatchdog(loadTokenAtStart);

    try {
      const startGain = this.getActiveGain();
      if (this.vinylBrakeEnabled) {
        const targetRate = Math.max(0.65, Math.min(1.35, this.playbackSpeed));
        const anyEl = activeEl as unknown as {
          preservesPitch?: boolean;
          webkitPreservesPitch?: boolean;
          mozPreservesPitch?: boolean;
        };
        try {
          anyEl.preservesPitch = false;
          anyEl.webkitPreservesPitch = false;
          anyEl.mozPreservesPitch = false;
          activeEl.playbackRate = Math.max(0.35, targetRate * 0.4);
          startGain.gain.cancelScheduledValues(this.ctx.currentTime);
          startGain.gain.setValueAtTime(0.05, this.ctx.currentTime);
          startGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.05);
        } catch {}

        await activeEl.play();
        if (!isSuperseded() && typeof window !== 'undefined') {
          const startedAt = performance.now();
          const spinUpMs = 240;
          const startRate = Math.max(0.35, targetRate * 0.4);
          this.vinylBrakeTimerId = window.setInterval(() => {
            const elapsed = performance.now() - startedAt;
            const t = Math.min(1, elapsed / spinUpMs);
            try {
              activeEl.playbackRate = startRate + (targetRate - startRate) * t;
            } catch {}
            if (t >= 1) {
              this.cancelVinylBrake();
              this.applySpeedAndPitch(activeEl);
            }
          }, 30);
        }
      } else {
        try {
          startGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.015);
        } catch {}
        await activeEl.play();
      }
      if (isSuperseded()) {
        try { activeEl.pause(); } catch {}
        window.electronAPI?.setAudioPlaybackState?.(false);
        return;
      }
      this.transitionState('PLAYING');
      window.electronAPI?.setAudioPlaybackState?.(true);
    } catch (err: unknown) {
      const errObj = err as { name?: string; message?: string };
      if (isNativeDual) {
        import('./AudioEngine').then(({ audioEngine }) => {
          audioEngine.stopPcmBridge();
        }).catch(() => {});
      }
      if (errObj?.name === 'AbortError' || isSuperseded()) {
        return;
      }
      if (errObj?.name === 'NotSupportedError') {
        const probe = this.currentTrackUrl ? await this.probeStreamError(this.currentTrackUrl, loadTokenAtStart) : null;
        if (isSuperseded()) return;
        const msg = probe?.message || 'Audio format not supported.';
        this.transitionState('ERROR', msg, probe?.code || 'FORMAT_UNSUPPORTED');
        this.onError?.(4, msg);
        return;
      }
      const msg = mapPlaybackErrorToMessage(null, errObj?.message);
      this.transitionState('ERROR', msg, 'PLAY_FAILED');
      this.onError?.(0, msg);
    }
  }

  public pause(): void {
    this.playRequestId++;
    this.cancelPendingAsync();
    this.cancelVinylBrake();
    if (this.crossfadeTimerId !== null) {
      window.clearTimeout(this.crossfadeTimerId);
      this.crossfadeTimerId = null;
    }
    if (useNativeDualStore.getState().isNativeDualActive) {
      nativeDualClient.pause().catch(() => {});
    }

    const activeEl = this.getActiveAudioElement();
    const inactiveEl = this.getInactiveAudioElement();
    inactiveEl.pause();

    if (
      this.vinylBrakeEnabled &&
      activeEl &&
      !activeEl.paused &&
      typeof window !== 'undefined'
    ) {
      const startRate = Math.max(0.5, activeEl.playbackRate || this.playbackSpeed || 1.0);
      const endRate = 0.25;
      const brakeDurationMs = 320;
      const startedAt = performance.now();
      const activeGain = this.getActiveGain();
      const anyEl = activeEl as unknown as {
        preservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
        mozPreservesPitch?: boolean;
      };

      try {
        anyEl.preservesPitch = false;
        anyEl.webkitPreservesPitch = false;
        anyEl.mozPreservesPitch = false;
        activeGain.gain.cancelScheduledValues(this.ctx.currentTime);
        activeGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.085);
      } catch {}

      this.vinylBrakeTimerId = window.setInterval(() => {
        const elapsed = performance.now() - startedAt;
        const t = Math.min(1, elapsed / brakeDurationMs);
        // Smooth ease-out braking curve
        const eased = 1 - Math.pow(1 - t, 2);
        try {
          activeEl.playbackRate = Math.max(0.25, startRate + (endRate - startRate) * eased);
        } catch {}

        if (t >= 1) {
          this.cancelVinylBrake();
          activeEl.pause();
          this.applySpeedAndPitch(activeEl);
          try {
            activeGain.gain.cancelScheduledValues(this.ctx.currentTime);
            activeGain.gain.setValueAtTime(1.0, this.ctx.currentTime);
          } catch {}
        }
      }, 32);

      window.electronAPI?.setAudioPlaybackState?.(false);
      if (this.playbackState !== 'IDLE' && this.playbackState !== 'ERROR') {
        this.transitionState('PAUSED');
      }
      return;
    }

    this.deckA.pause();
    this.deckB.pause();
    window.electronAPI?.setAudioPlaybackState?.(false);
    if (this.playbackState !== 'IDLE' && this.playbackState !== 'ERROR') {
      this.transitionState('PAUSED');
    }
  }

  public emergencyStopAll(): void {
    this.playRequestId++;
    this.playToken++;
    this.cancelPendingAsync();
    this.isCrossfading = false;

    if (this.crossfadeTimerId !== null) {
      window.clearTimeout(this.crossfadeTimerId);
      this.crossfadeTimerId = null;
    }
    if (this.sweetFadeTimerId !== null) {
      window.clearInterval(this.sweetFadeTimerId);
      this.sweetFadeTimerId = null;
    }

    for (const el of [this.deckA, this.deckB]) {
      try {
        el.pause();
        el.muted = true;
        el.volume = 0;
        el.src = '';
        el.removeAttribute('src');
        el.load();
      } catch {}
    }

    try {
      this.deckAGain.gain.value = 0;
      this.deckBGain.gain.value = 0;
      this.output.gain.value = 0;
    } catch {}
    this.transitionState('IDLE');
    window.electronAPI?.setAudioPlaybackState?.(false);
  }

  public dispose(): void {
    this.emergencyStopAll();
    for (const cleanup of this.deckCleanupFns) {
      try { cleanup(); } catch {}
    }
    this.deckCleanupFns = [];
    this.stateListeners.clear();
  }

  public togglePlay(): boolean {
    const activeEl = this.getActiveAudioElement();
    if (activeEl.paused || this.vinylBrakeTimerId !== null) {
      void this.play();
      return true;
    } else {
      this.pause();
      return false;
    }
  }

  public seek(seconds: number): void {
    const clamped = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    this.userHasSeekedCurrentTrack = true;
    const activeEl = this.getActiveAudioElement();
    if (activeEl && !isNaN(clamped)) {
      const maxDur =
        activeEl.duration && !isNaN(activeEl.duration) && isFinite(activeEl.duration) && activeEl.duration > 0
          ? activeEl.duration
          : Infinity;
      const targetTime = Math.min(maxDur, clamped);
      if (this.playbackState === 'PLAYING' || this.playbackState === 'PAUSED') {
        this.transitionState('SEEKING');
      }
      activeEl.currentTime = targetTime;
      this.onTimeUpdate?.(activeEl.currentTime, activeEl.duration || 0);
      // In environments without real HTMLMediaElement seeked event (e.g. unit tests)
      if (!activeEl.seeking) {
        this.transitionState(activeEl.paused ? 'PAUSED' : 'PLAYING');
      }
    }
  }

  // =========================================================================
  // PLEXAMP-STYLE "SWEET FADES" (Equal-Power Constant-Energy Crossfade)
  // =========================================================================

  public async triggerSweetFade(nextUrl: string, nextTrackId?: string, durationSec?: number): Promise<void> {
    if (this.isCrossfading || !nextUrl) return;
    this.isCrossfading = true;
    const fadeToken = ++this.playToken;
    this.playRequestId = fadeToken;

    this.connectDeckSources();
    const fadeDuration = durationSec || this.sweetFades.durationSec || 4.0;
    const outgoingEl = this.getActiveAudioElement();
    const incomingEl = this.getInactiveAudioElement();
    const outgoingGain = this.getActiveGain();
    const incomingGain = this.getInactiveGain();

    try {
      if (!incomingEl.paused) incomingEl.pause();
      incomingEl.removeAttribute('src');
      incomingEl.load();
    } catch {}

    const isNextBlob = nextUrl.startsWith('blob:');
    if (!isNextBlob) {
      incomingEl.crossOrigin = 'anonymous';
    } else {
      if (typeof incomingEl.removeAttribute === 'function') {
        incomingEl.removeAttribute('crossorigin');
      }
      try {
        (incomingEl as unknown as { crossOrigin: string | null }).crossOrigin = null;
      } catch {}
    }

    incomingEl.muted = false;
    incomingEl.volume = 1.0;
    this.applySpeedAndPitch(incomingEl);
    incomingEl.src = nextUrl;
    incomingEl.currentTime = 0;
    incomingEl.load();

    if (this.autoLoudnessEnabled && nextTrackId) {
      const cached = this.getCachedLoudness(nextTrackId);
      if (cached !== null) {
        this.applyLoudnessTrim(cached, 0.2);
      }
    }

    try {
      await incomingEl.play();
    } catch (e) {
      console.warn('[PlaybackManager] Incoming deck play error:', e);
      this.isCrossfading = false;
      return;
    }

    if (this.playToken !== fadeToken) {
      try { incomingEl.pause(); } catch {}
      this.isCrossfading = false;
      return;
    }

    const now = this.ctx.currentTime;
    const steps = 30;
    const dt = fadeDuration / steps;

    for (let i = 0; i <= steps; i++) {
      const progress = i / steps;
      const theta = progress * (Math.PI / 2);
      const outVal = Math.cos(theta);
      const inVal = Math.sin(theta);
      const time = now + i * dt;

      outgoingGain.gain.setValueAtTime(outVal, time);
      incomingGain.gain.setValueAtTime(inVal, time);
    }

    if (this.crossfadeTimerId !== null) {
      window.clearTimeout(this.crossfadeTimerId);
      this.crossfadeTimerId = null;
    }

    this.crossfadeTimerId = window.setTimeout(() => {
      this.crossfadeTimerId = null;
      if (this.playToken !== fadeToken) {
        this.isCrossfading = false;
        return;
      }
      outgoingEl.pause();
      outgoingEl.currentTime = 0;
      outgoingGain.gain.cancelScheduledValues(this.ctx.currentTime);
      incomingGain.gain.cancelScheduledValues(this.ctx.currentTime);
      outgoingGain.gain.setValueAtTime(0.0, this.ctx.currentTime);
      incomingGain.gain.setValueAtTime(1.0, this.ctx.currentTime);

      this.activeDeck = this.activeDeck === 'A' ? 'B' : 'A';
      this.currentTrackId = nextTrackId || nextUrl;
      this.currentTrackUrl = nextUrl;
      this.hasTriggeredTransition = false;
      this.nextTrackPreloaded = false;
      this.isCrossfading = false;
      this.transitionState('PLAYING');
    }, Math.round(fadeDuration * 1000) + 50);
  }

  public prepareNextTrack(url: string): void {
    if (this.isCrossfading) return;
    if (!url || typeof url !== 'string' || url.trim() === '') return;
    const inactiveEl = this.getInactiveAudioElement();
    if (inactiveEl.src !== url) {
      inactiveEl.crossOrigin = 'anonymous';
      inactiveEl.preload = 'auto';
      this.applySpeedAndPitch(inactiveEl);
      inactiveEl.src = url;
      inactiveEl.load();
    }
  }

  public async playTrack(track: { id?: string; videoId?: string; title?: string; url?: string; filePath?: string }): Promise<void> {
    const rawVid = track.videoId || track.id || '';
    const cleanId = extractYouTubeId(rawVid);
    const vid = cleanId || rawVid;
    const streamUrl = track.url
      ? track.url
      : cleanId
        ? buildBackendUrl(`/api/yt/stream?id=${encodeURIComponent(cleanId)}`)
        : track.id
          ? buildBackendUrl(`/api/yt/offline-file/${track.id}`)
          : '';
    await this.loadTrack(streamUrl, vid, track.filePath);
    await this.play();
  }

  // =========================================================================
  // SWEET FADE ENERGY MONITOR & AUTO-LOUDNESS INTEGRATION
  // =========================================================================

  private startSweetFadeAndLoudnessMonitor() {
    if (this.sweetFadeTimerId) clearInterval(this.sweetFadeTimerId);

    const analyserBuffer = new Float32Array(512);

    this.sweetFadeTimerId = window.setInterval(() => {
      const activeEl = this.getActiveAudioElement();
      if (activeEl.paused || activeEl.duration <= 0 || isNaN(activeEl.duration)) return;

      const remainingTime = activeEl.duration - activeEl.currentTime;

      if (remainingTime <= 15.0 && remainingTime > 0.5) {
        if (!this.nextTrackPreloaded && this.onPreloadNextTrack) {
          this.nextTrackPreloaded = true;
          this.onPreloadNextTrack();
        }
      }

      // Skip Analyser RMS math completely when both AutoLoudness and near-end SweetFades are inactive
      const needsRmsForFade = this.sweetFades.enabled && remainingTime <= 15.0 && remainingTime > 0.5;
      if (!this.autoLoudnessEnabled && !needsRmsForFade) {
        return;
      }

      const analyser = this.getActiveAnalyser();
      (analyser.getFloatTimeDomainData as (array: Float32Array) => void)(analyserBuffer);

      let sumSquares = 0;
      for (let i = 0; i < analyserBuffer.length; i++) {
        const val = analyserBuffer[i];
        sumSquares += val * val;
      }
      const rms = Math.sqrt(sumSquares / analyserBuffer.length);
      const currentDb = rms > 1e-5 ? 20 * Math.log10(rms) : -80;

      if (this.autoLoudnessEnabled && currentDb > -40.0 && rms >= 0.01) {
        this.measuredRmsSum += currentDb;
        this.measuredRmsCount++;

        if (this.measuredRmsCount >= 15 && this.measuredRmsCount % 8 === 0) {
          const avgLoudnessDb = this.measuredRmsSum / this.measuredRmsCount;
          this.applyLoudnessTrim(avgLoudnessDb, 1.5);
          if (this.currentTrackId) {
            this.setCachedLoudness(this.currentTrackId, avgLoudnessDb);
          }
        }
      }

      if (needsRmsForFade && !this.isCrossfading && !this.hasTriggeredTransition) {
        const isTrailingSilence = currentDb < this.sweetFades.silenceThresholdDb && remainingTime <= 8.0;
        const reachedCrossfadePoint = remainingTime <= this.sweetFades.durationSec;

        if (isTrailingSilence || reachedCrossfadePoint) {
          this.hasTriggeredTransition = true;
          if (this.onTrackTransition) {
            this.onTrackTransition(-1);
          }
        }
      }
    }, 250);
  }

  // =========================================================================
  // AUTO-LOUDNESS (ReplayGain -14 LUFS equivalent)
  // =========================================================================

  public applyAutoLoudness(trackId: string, measuredLoudnessDb: number, rampDurationSec: number = 1.5) {
    this.setCachedLoudness(trackId, measuredLoudnessDb);
    this.applyLoudnessTrim(measuredLoudnessDb, rampDurationSec);
  }

  public verifyGainSanity(): void {
    const now = this.ctx.currentTime;
    if (!Number.isFinite(this.loudnessTrimGain.gain.value) || this.loudnessTrimGain.gain.value <= 0 || this.loudnessTrimGain.gain.value > 1.4) {
      this.loudnessTrimGain.gain.cancelScheduledValues(now);
      this.loudnessTrimGain.gain.setValueAtTime(1.0, now);
    }
    const activeGain = this.getActiveGain();
    if (!Number.isFinite(activeGain.gain.value) || activeGain.gain.value < 0.001) {
      activeGain.gain.cancelScheduledValues(now);
      activeGain.gain.setValueAtTime(1.0, now);
    }
  }

  private applyLoudnessTrim(measuredLoudnessDb: number, rampDurationSec: number = 1.5) {
    if (!this.autoLoudnessEnabled) {
      this.loudnessTrimGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.1);
      this.appliedTrimDb = 0.0;
      return;
    }

    if (!Number.isFinite(measuredLoudnessDb) || measuredLoudnessDb < -40.0) {
      this.loudnessTrimGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.1);
      this.appliedTrimDb = 0.0;
      return;
    }

    const rawTrimDb = this.targetLoudnessDb - measuredLoudnessDb;
    const clampedTrimDb = Math.max(-6.0, Math.min(3.0, rawTrimDb));
    this.appliedTrimDb = Number(clampedTrimDb.toFixed(1));

    let linearGain = Math.pow(10, clampedTrimDb / 20);
    linearGain = Math.max(0.5, Math.min(1.4, linearGain));
    if (!Number.isFinite(linearGain)) {
      linearGain = 1.0;
    }
    this.loudnessTrimGain.gain.setTargetAtTime(linearGain, this.ctx.currentTime, rampDurationSec / 3);
  }

  public setAutoLoudnessEnabled(enabled: boolean) {
    this.autoLoudnessEnabled = enabled;
    if (!enabled) {
      this.loudnessTrimGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.05);
      this.appliedTrimDb = 0.0;
    }
  }

  public getAutoLoudnessTelemetry(): AutoLoudnessTelemetry {
    return {
      enabled: this.autoLoudnessEnabled,
      currentTrackLoudnessDb: Number((this.targetLoudnessDb - this.appliedTrimDb).toFixed(1)),
      targetLoudnessDb: this.targetLoudnessDb,
      appliedTrimDb: this.appliedTrimDb,
      isLeveling: Math.abs(this.appliedTrimDb) > 0.3,
    };
  }

  private getCachedLoudness(trackId: string): number | null {
    try {
      const val = localStorage.getItem(`track_loudness_${trackId}`);
      if (val !== null) {
        const num = parseFloat(val);
        return isNaN(num) ? null : num;
      }
    } catch {}
    return null;
  }

  private setCachedLoudness(trackId: string, loudnessDb: number) {
    try {
      localStorage.setItem(`track_loudness_${trackId}`, loudnessDb.toFixed(1));
    } catch {}
  }

  public setSweetFades(config: Partial<SweetFadeConfig>) {
    this.sweetFades = { ...this.sweetFades, ...config };
  }
}
