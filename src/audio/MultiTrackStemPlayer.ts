import type { StemType } from './StemMixerEngine';
import type { DualStemRouterConfig } from '../services/nativeDualClient';

function clampStemGain(val: number): number {
  if (!Number.isFinite(val)) return 1.0;
  return Math.max(0.0, Math.min(1.5, val));
}

function createSoftClipCurve(): Float32Array<ArrayBuffer> {
  const n = 513;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  const knee = 0.92;
  const headroom = 1.0 - knee;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 4.0 - 2.0; // cover [-2.0, +2.0] input range
    const ax = Math.abs(x);
    if (ax <= knee) {
      curve[i] = x;
    } else {
      curve[i] = Math.sign(x) * (knee + headroom * Math.tanh((ax - knee) / headroom));
    }
  }
  return curve;
}

export class MultiTrackStemPlayer {
  private ctx: AudioContext;
  public output: GainNode;
  public auxOutput: GainNode;
  public btOutput: GainNode;

  // Stems AudioBuffers
  private buffers: Partial<Record<StemType, AudioBuffer>> = {};
  private activeSources: Partial<Record<StemType, AudioBufferSourceNode>> = {};
  private stemGains: Record<StemType, GainNode>;
  private stemAnalysers: Record<StemType, AnalyserNode>;
  private auxMatrix: { vocal: GainNode; instrument: GainNode; bass: GainNode };
  private btMatrix: { vocal: GainNode; instrument: GainNode; bass: GainNode };
  private auxLimiter: WaveShaperNode;
  private btLimiter: WaveShaperNode;

  private isPlaying: boolean = false;
  private startTime: number = 0;
  private pauseOffset: number = 0;
  private duration: number = 0;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.output = ctx.createGain();
    this.auxOutput = ctx.createGain();
    this.btOutput = ctx.createGain();
    this.auxOutput.gain.value = 0.85;
    this.btOutput.gain.value = 0.85;

    this.auxLimiter = ctx.createWaveShaper();
    this.auxLimiter.curve = createSoftClipCurve();
    this.auxLimiter.oversample = '2x';
    this.auxLimiter.connect(this.auxOutput);

    this.btLimiter = ctx.createWaveShaper();
    this.btLimiter.curve = createSoftClipCurve();
    this.btLimiter.oversample = '2x';
    this.btLimiter.connect(this.btOutput);

    this.auxMatrix = {
      vocal: ctx.createGain(),
      instrument: ctx.createGain(),
      bass: ctx.createGain(),
    };
    this.btMatrix = {
      vocal: ctx.createGain(),
      instrument: ctx.createGain(),
      bass: ctx.createGain(),
    };
    for (const key of ['vocal', 'instrument', 'bass'] as const) {
      this.auxMatrix[key].gain.value = 1.0;
      this.auxMatrix[key].connect(this.auxLimiter);
      this.btMatrix[key].gain.value = 1.0;
      this.btMatrix[key].connect(this.btLimiter);
    }

    const stemTypes: StemType[] = ['vocals', 'drums', 'bass', 'other'];
    this.stemGains = {} as Record<StemType, GainNode>;
    this.stemAnalysers = {} as Record<StemType, AnalyserNode>;

    for (const stem of stemTypes) {
      const g = ctx.createGain();
      g.gain.value = 1.0;
      this.stemGains[stem] = g;

      const a = ctx.createAnalyser();
      a.fftSize = 256;
      a.smoothingTimeConstant = 0.5;
      this.stemAnalysers[stem] = a;

      g.connect(a);
      a.connect(this.output);
    }

    // Wire dedicated post-fader Dual Speaker matrix buses (untouched by main this.output)
    this.stemAnalysers.vocals.connect(this.auxMatrix.vocal);
    this.stemAnalysers.vocals.connect(this.btMatrix.vocal);
    this.stemAnalysers.bass.connect(this.auxMatrix.bass);
    this.stemAnalysers.bass.connect(this.btMatrix.bass);
    this.stemAnalysers.drums.connect(this.auxMatrix.instrument);
    this.stemAnalysers.other.connect(this.auxMatrix.instrument);
    this.stemAnalysers.drums.connect(this.btMatrix.instrument);
    this.stemAnalysers.other.connect(this.btMatrix.instrument);
  }

  public async loadStems(urls: Record<StemType, string>): Promise<void> {
    this.pause();
    const stemTypes: StemType[] = ['vocals', 'drums', 'bass', 'other'];
    const loadPromises = stemTypes.map(async (stem) => {
      const url = urls[stem];
      if (!url) return;
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`Failed to load ${stem} stem: HTTP ${resp.status}`);
      const arrayBuf = await resp.arrayBuffer();
      const decoded = await this.ctx.decodeAudioData(arrayBuf);
      this.buffers[stem] = decoded;
    });

    await Promise.all(loadPromises);

    // Compute max duration
    let maxDur = 0;
    for (const stem of stemTypes) {
      if (this.buffers[stem]) {
        maxDur = Math.max(maxDur, this.buffers[stem]!.duration);
      }
    }
    this.duration = maxDur;
    this.pauseOffset = 0;
  }

  public play(offsetSec = 0): void {
    if (this.isPlaying) this.pause();
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const stemTypes: StemType[] = ['vocals', 'drums', 'bass', 'other'];
    const now = this.ctx.currentTime;
    const startAt = now + 0.02; // sample-accurate unified trigger
    this.pauseOffset = Math.max(0, Math.min(this.duration, offsetSec || this.pauseOffset));
    this.startTime = startAt - this.pauseOffset;

    for (const stem of stemTypes) {
      const buf = this.buffers[stem];
      if (!buf) continue;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.stemGains[stem]);
      src.start(startAt, this.pauseOffset);
      this.activeSources[stem] = src;
    }

    this.isPlaying = true;
  }

  public pause(): void {
    if (!this.isPlaying) return;
    this.pauseOffset = this.getCurrentTime();
    const stemTypes: StemType[] = ['vocals', 'drums', 'bass', 'other'];
    for (const stem of stemTypes) {
      const src = this.activeSources[stem];
      if (src) {
        try {
          src.stop();
          src.disconnect();
        } catch {}
      }
      this.activeSources[stem] = undefined;
    }
    this.isPlaying = false;
  }

  public seek(seconds: number): void {
    const clamped = Math.max(0, Math.min(this.duration, seconds));
    if (this.isPlaying) {
      this.play(clamped);
    } else {
      this.pauseOffset = clamped;
    }
  }

  public setStemGain(stem: StemType, gain: number): void {
    if (!this.stemGains[stem]) return;
    const now = this.ctx.currentTime;
    this.stemGains[stem].gain.setTargetAtTime(Math.max(0, gain), now, 0.02);
  }

  public setDualStemMatrix(config: DualStemRouterConfig): void {
    const now = this.ctx.currentTime;
    const apply = (
      matrix: { vocal: GainNode; instrument: GainNode; bass: GainNode },
      mix: DualStemRouterConfig['aux'],
    ) => {
      const v = mix.enabled.vocal ? clampStemGain(mix.vocal) : 0;
      const i = mix.enabled.instrument ? clampStemGain(mix.instrument) : 0;
      const b = mix.enabled.bass ? clampStemGain(mix.bass) : 0;
      matrix.vocal.gain.setTargetAtTime(v, now, 0.018);
      matrix.instrument.gain.setTargetAtTime(i, now, 0.018);
      matrix.bass.gain.setTargetAtTime(b, now, 0.018);
    };
    apply(this.auxMatrix, config.aux);
    apply(this.btMatrix, config.bluetooth);
  }

  public getStemRms(stem: StemType): number {
    const a = this.stemAnalysers[stem];
    if (!a || !this.isPlaying) return 0;
    const data = new Uint8Array(a.frequencyBinCount);
    a.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128;
      sum += v * v;
    }
    return Math.sqrt(sum / data.length);
  }

  public getCurrentTime(): number {
    if (!this.isPlaying) return this.pauseOffset;
    const elapsed = this.ctx.currentTime - this.startTime;
    return Math.min(this.duration, Math.max(0, elapsed));
  }

  public getDuration(): number {
    return this.duration;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public hasStems(): boolean {
    return Boolean(this.buffers.vocals || this.buffers.drums);
  }
}
