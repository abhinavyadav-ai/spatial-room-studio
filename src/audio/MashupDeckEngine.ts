import { audioEngine } from './AudioEngine';
import { getBackendHttpBase } from '../utils/backendUrl';

export type MashupSourceKind = 'youtube' | 'offline' | 'local';

export interface MashupDeckState {
  trackId: string | null;
  title: string;
  artist: string;
  sourceKind: MashupSourceKind | null;
  streamUrl: string | null;
  bpm: number | null;
  detectingBpm: boolean;
  playbackRate: number;
  usingDemucsStems: boolean;
  volume: number;
  muted: boolean;
}

export interface MashupStatus {
  deckA: MashupDeckState;
  deckB: MashupDeckState;
  crossfader: number; // 0 = Full Deck A (Vocals), 0.5 = Blend, 1 = Full Deck B (Beat)
  isPlaying: boolean;
  isLoaded: boolean;
}

type MashupListener = (status: MashupStatus) => void;

function createInitialDeckState(): MashupDeckState {
  return {
    trackId: null,
    title: 'Empty Deck',
    artist: 'Select a YouTube, Offline, or Local track',
    sourceKind: null,
    streamUrl: null,
    bpm: null,
    detectingBpm: false,
    playbackRate: 1.0,
    usingDemucsStems: false,
    volume: 1.0,
    muted: false,
  };
}

class MashupDeckEngine {
  private static instance: MashupDeckEngine | null = null;

  private deckAState: MashupDeckState = createInitialDeckState();
  private deckBState: MashupDeckState = createInitialDeckState();
  private crossfader = 0.5;
  private isPlaying = false;

  // Lazy-created Web Audio nodes & media elements (torn down completely on unload)
  private masterGain: GainNode | null = null;
  private deckAGain: GainNode | null = null;
  private deckBGain: GainNode | null = null;

  private audioA: HTMLAudioElement | null = null;
  private nodesA: AudioNode[] = [];

  private audiosB: HTMLAudioElement[] = [];
  private nodesB: AudioNode[] = [];

  private tapTimesA: number[] = [];
  private tapTimesB: number[] = [];
  private listeners: Set<MashupListener> = new Set();

  public static getInstance(): MashupDeckEngine {
    if (!MashupDeckEngine.instance) {
      MashupDeckEngine.instance = new MashupDeckEngine();
    }
    return MashupDeckEngine.instance;
  }

  public getStatus(): MashupStatus {
    return {
      deckA: { ...this.deckAState },
      deckB: { ...this.deckBState },
      crossfader: this.crossfader,
      isPlaying: this.isPlaying,
      isLoaded: Boolean(this.deckAState.streamUrl || this.deckBState.streamUrl),
    };
  }

  public subscribe(listener: MashupListener): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const snap = this.getStatus();
    for (const cb of this.listeners) {
      try {
        cb(snap);
      } catch {}
    }
  }

  private ensureMixBus(): void {
    if (this.masterGain) return;
    const ctx = audioEngine.ctx;
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 1.0;
    this.deckAGain = ctx.createGain();
    this.deckBGain = ctx.createGain();
    this.deckAGain.connect(this.masterGain);
    this.deckBGain.connect(this.masterGain);
    this.masterGain.connect(audioEngine.inputBus);
    this.applyCrossfaderGains();
  }

  private getApiBase(): string {
    return getBackendHttpBase(3005);
  }

  private async checkDemucsStems(trackId: string): Promise<{ vocals?: string; drums?: string; bass?: string; other?: string } | null> {
    if (!trackId) return null;
    try {
      const res = await fetch(`${this.getApiBase()}/api/stems/status?trackId=${encodeURIComponent(trackId)}`, {
        signal: AbortSignal.timeout(1500),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.progress === 100 && data?.stems?.vocals && data?.stems?.drums) {
        return data.stems;
      }
    } catch {}
    return null;
  }

  public async loadDeck(
    deck: 'A' | 'B',
    input: {
      trackId: string;
      title: string;
      artist: string;
      sourceKind: MashupSourceKind;
      url?: string;
      file?: Blob;
    }
  ): Promise<void> {
    this.ensureMixBus();
    const base = this.getApiBase();
    const rawUrl = input.file
      ? URL.createObjectURL(input.file)
      : input.url || (input.sourceKind === 'youtube' ? `${base}/api/yt/stream?id=${encodeURIComponent(input.trackId)}` : '');

    if (!rawUrl) return;

    const cachedStems = await this.checkDemucsStems(input.trackId);

    if (deck === 'A') {
      this.teardownDeckA();
      const targetUrl = cachedStems?.vocals ? `${base}${cachedStems.vocals}` : rawUrl;
      this.buildDeckAGraph(targetUrl, Boolean(cachedStems?.vocals));
      this.deckAState = {
        ...createInitialDeckState(),
        trackId: input.trackId,
        title: input.title,
        artist: input.artist,
        sourceKind: input.sourceKind,
        streamUrl: targetUrl,
        usingDemucsStems: Boolean(cachedStems?.vocals),
        detectingBpm: true,
      };
      this.notify();
      this.detectBpmAsync('A', rawUrl);
    } else {
      this.teardownDeckB();
      const stemUrls =
        cachedStems?.drums && cachedStems?.bass && cachedStems?.other
          ? [`${base}${cachedStems.drums}`, `${base}${cachedStems.bass}`, `${base}${cachedStems.other}`]
          : null;
      this.buildDeckBGraph(stemUrls || [rawUrl], Boolean(stemUrls));
      this.deckBState = {
        ...createInitialDeckState(),
        trackId: input.trackId,
        title: input.title,
        artist: input.artist,
        sourceKind: input.sourceKind,
        streamUrl: stemUrls ? stemUrls[0] : rawUrl,
        usingDemucsStems: Boolean(stemUrls),
        detectingBpm: true,
      };
      this.notify();
      this.detectBpmAsync('B', rawUrl);
    }
  }

  private buildDeckAGraph(url: string, isPureDemucsVocals: boolean): void {
    const ctx = audioEngine.ctx;
    const el = new Audio(url);
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    el.loop = true;
    (el as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;

    const src = ctx.createMediaElementSource(el);
    if (isPureDemucsVocals || !this.deckAGain) {
      if (this.deckAGain) src.connect(this.deckAGain);
      this.nodesA = [src];
    } else {
      // Live Acapella/Vocal-Focus DSP chain (260Hz HPF -> 4.4kHz LPF -> +3.5dB @ 2.6kHz presence)
      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 260;
      hpf.Q.value = 0.8;

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 4400;
      lpf.Q.value = 0.707;

      const presence = ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 2600;
      presence.Q.value = 1.1;
      presence.gain.value = 3.5;

      src.connect(hpf);
      hpf.connect(lpf);
      lpf.connect(presence);
      presence.connect(this.deckAGain);
      this.nodesA = [src, hpf, lpf, presence];
    }
    this.audioA = el;
  }

  private buildDeckBGraph(urls: string[], isPureDemucsBeat: boolean): void {
    const ctx = audioEngine.ctx;
    this.audiosB = [];
    this.nodesB = [];

    for (const url of urls) {
      const el = new Audio(url);
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.loop = true;
      (el as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
      const src = ctx.createMediaElementSource(el);

      if (isPureDemucsBeat || !this.deckBGain) {
        if (this.deckBGain) src.connect(this.deckBGain);
        this.nodesB.push(src);
      } else {
        // Live Instrumental / Beat DSP (sub/drum warmth + vocal-pocket dip @ 2.2 kHz)
        const punch = ctx.createBiquadFilter();
        punch.type = 'lowshelf';
        punch.frequency.value = 140;
        punch.gain.value = 2.5;

        const vocalDip = ctx.createBiquadFilter();
        vocalDip.type = 'peaking';
        vocalDip.frequency.value = 2200;
        vocalDip.Q.value = 0.9;
        vocalDip.gain.value = -9.5;

        src.connect(punch);
        punch.connect(vocalDip);
        vocalDip.connect(this.deckBGain);
        this.nodesB.push(src, punch, vocalDip);
      }
      this.audiosB.push(el);
    }
  }

  public async togglePlay(): Promise<void> {
    if (!this.audioA && this.audiosB.length === 0) return;
    await audioEngine.ensureInitialized();

    if (this.isPlaying) {
      this.audioA?.pause();
      for (const b of this.audiosB) b.pause();
      this.isPlaying = false;
    } else {
      // Align Deck B elements with Deck A rate & start synced
      const startJobs: Promise<void>[] = [];
      if (this.audioA) {
        this.audioA.playbackRate = this.deckAState.playbackRate;
        startJobs.push(this.audioA.play().catch(() => {}));
      }
      for (const b of this.audiosB) {
        b.playbackRate = this.deckBState.playbackRate;
        b.currentTime = this.audiosB[0]?.currentTime || 0;
        startJobs.push(b.play().catch(() => {}));
      }
      await Promise.all(startJobs);
      this.isPlaying = true;
    }
    this.notify();
  }

  public setCrossfader(val: number): void {
    this.crossfader = Math.max(0, Math.min(1, val));
    this.applyCrossfaderGains();
    this.notify();
  }

  public setDeckVolume(deck: 'A' | 'B', vol: number): void {
    const clamped = Math.max(0, Math.min(1.5, vol));
    if (deck === 'A') this.deckAState.volume = clamped;
    else this.deckBState.volume = clamped;
    this.applyCrossfaderGains();
    this.notify();
  }

  public toggleDeckMute(deck: 'A' | 'B'): void {
    if (deck === 'A') this.deckAState.muted = !this.deckAState.muted;
    else this.deckBState.muted = !this.deckBState.muted;
    this.applyCrossfaderGains();
    this.notify();
  }

  public nudgeDeckRate(deck: 'A' | 'B', delta: number): void {
    if (deck === 'A') {
      const next = Math.max(0.7, Math.min(1.4, Math.round((this.deckAState.playbackRate + delta) * 100) / 100));
      this.deckAState.playbackRate = next;
      if (this.audioA) {
        (this.audioA as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
        this.audioA.playbackRate = next;
      }
    } else {
      const next = Math.max(0.7, Math.min(1.4, Math.round((this.deckBState.playbackRate + delta) * 100) / 100));
      this.deckBState.playbackRate = next;
      for (const b of this.audiosB) {
        (b as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
        b.playbackRate = next;
      }
    }
    this.notify();
  }

  public tapBpm(deck: 'A' | 'B'): number | null {
    const list = deck === 'A' ? this.tapTimesA : this.tapTimesB;
    const now = performance.now();
    if (list.length > 0 && now - list[list.length - 1] > 2200) {
      list.length = 0;
    }
    list.push(now);
    if (list.length > 6) list.shift();
    if (list.length < 2) return null;

    let totalDiff = 0;
    for (let i = 1; i < list.length; i++) {
      totalDiff += list[i] - list[i - 1];
    }
    const avgMs = totalDiff / (list.length - 1);
    const bpm = Math.round(Math.max(60, Math.min(180, 60000 / avgMs)));
    if (deck === 'A') this.deckAState.bpm = bpm;
    else this.deckBState.bpm = bpm;
    this.notify();
    return bpm;
  }

  public syncBpmAtoB(): boolean {
    const bpmA = this.deckAState.bpm;
    const bpmB = this.deckBState.bpm;
    if (!bpmA || !bpmB) return false;

    const effectiveB = bpmB * this.deckBState.playbackRate;
    let ratio = effectiveB / bpmA;
    // Octave-fold smoothly into natural tempo lock range
    while (ratio < 0.72) ratio *= 2;
    while (ratio > 1.38) ratio /= 2;
    ratio = Math.round(ratio * 1000) / 1000;

    this.deckAState.playbackRate = ratio;
    if (this.audioA) {
      (this.audioA as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
      this.audioA.playbackRate = ratio;
    }
    this.notify();
    return true;
  }

  private applyCrossfaderGains(): void {
    const ctx = audioEngine.ctx;
    const now = ctx.currentTime;
    const angle = this.crossfader * Math.PI * 0.5;
    const xfA = Math.cos(angle) * 1.15;
    const xfB = Math.sin(angle) * 1.15;

    if (this.deckAGain) {
      const gA = this.deckAState.muted ? 0 : Math.min(1.5, xfA * this.deckAState.volume);
      this.deckAGain.gain.setTargetAtTime(gA, now, 0.02);
    }
    if (this.deckBGain) {
      const gB = this.deckBState.muted ? 0 : Math.min(1.5, xfB * this.deckBState.volume);
      this.deckBGain.gain.setTargetAtTime(gB, now, 0.02);
    }
  }

  /**
   * Unloads Deck B (or both decks) cleanly when exiting Mashup mode so idle memory/CPU is zero.
   */
  public unloadOnExit(onlyIfPaused = false): void {
    if (onlyIfPaused && this.isPlaying) {
      // Unload secondary Deck B if only Deck B isn't needed? Prompt says unload/disconnect cleanly
      this.teardownDeckB();
      this.deckBState = createInitialDeckState();
      this.notify();
      return;
    }
    this.isPlaying = false;
    this.teardownDeckA();
    this.teardownDeckB();
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {}
      this.masterGain = null;
      this.deckAGain = null;
      this.deckBGain = null;
    }
    this.deckAState = createInitialDeckState();
    this.deckBState = createInitialDeckState();
    this.notify();
  }

  private teardownDeckA(): void {
    if (this.audioA) {
      const oldSrc = this.audioA.src;
      try {
        this.audioA.pause();
        this.audioA.src = '';
        this.audioA.load();
      } catch {}
      if (oldSrc.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(oldSrc);
        } catch {}
      }
      this.audioA = null;
    }
    for (const n of this.nodesA) {
      try {
        n.disconnect();
      } catch {}
    }
    this.nodesA = [];
  }

  private teardownDeckB(): void {
    for (const b of this.audiosB) {
      const oldSrc = b.src;
      try {
        b.pause();
        b.src = '';
        b.load();
      } catch {}
      if (oldSrc.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(oldSrc);
        } catch {}
      }
    }
    this.audiosB = [];
    for (const n of this.nodesB) {
      try {
        n.disconnect();
      } catch {}
    }
    this.nodesB = [];
  }

  private async detectBpmAsync(deck: 'A' | 'B', url: string): Promise<void> {
    try {
      const isBlob = url.startsWith('blob:');
      const res = await fetch(url, {
        headers: isBlob ? undefined : { Range: 'bytes=0-1887436' },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const arrBuf = await res.arrayBuffer();
      const audioBuf = await audioEngine.ctx.decodeAudioData(arrBuf.slice(0));
      const estimated = this.estimateBpmFromAudioBuffer(audioBuf);
      if (deck === 'A') {
        this.deckAState.bpm = estimated ?? 120;
        this.deckAState.detectingBpm = false;
      } else {
        this.deckBState.bpm = estimated ?? 120;
        this.deckBState.detectingBpm = false;
      }
    } catch {
      if (deck === 'A') {
        if (!this.deckAState.bpm) this.deckAState.bpm = 120;
        this.deckAState.detectingBpm = false;
      } else {
        if (!this.deckBState.bpm) this.deckBState.bpm = 120;
        this.deckBState.detectingBpm = false;
      }
    }
    this.notify();
  }

  /**
   * Lightweight 60-180 BPM energy-peak autocorrelation detector (~10ms frames).
   */
  public estimateBpmFromAudioBuffer(buffer: AudioBuffer): number | null {
    const channel = buffer.getChannelData(0);
    const sr = buffer.sampleRate;
    const hop = Math.max(1, Math.floor(sr * 0.01)); // 10ms energy frame
    const maxSamples = Math.min(channel.length, sr * 32);
    const numFrames = Math.floor(maxSamples / hop);
    if (numFrames < 250) return null;

    const env = new Float32Array(numFrames);
    for (let f = 0; f < numFrames; f++) {
      let e = 0;
      const start = f * hop;
      for (let i = 0; i < hop; i += 2) {
        const s = channel[start + i];
        e += s * s;
      }
      env[f] = e;
    }

    // Half-wave rectified onset flux
    const flux = new Float32Array(numFrames);
    for (let f = 1; f < numFrames; f++) {
      const d = env[f] - env[f - 1];
      flux[f] = d > 0 ? d : 0;
    }

    const framesPerMin = 60 / (hop / sr);
    const minLag = Math.max(20, Math.floor(framesPerMin / 180));
    const maxLag = Math.min(numFrames - 1, Math.ceil(framesPerMin / 60));

    let bestLag = minLag;
    let bestScore = -1;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let score = 0;
      const limit = numFrames - lag;
      for (let i = 0; i < limit; i++) {
        score += flux[i] * flux[i + lag];
      }
      if (score > bestScore) {
        bestScore = score;
        bestLag = lag;
      }
    }

    let bpm = Math.round(framesPerMin / bestLag);
    while (bpm < 70) bpm *= 2;
    while (bpm > 175) bpm = Math.round(bpm / 2);
    return Math.max(60, Math.min(180, bpm));
  }
}

export const mashupDeckEngine = MashupDeckEngine.getInstance();
