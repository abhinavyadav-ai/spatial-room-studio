export interface CompressorSettings {
  threshold: number; // -60 to 0 dB (default -24 dB)
  knee: number;      // 0 to 40 dB (default 12 dB)
  ratio: number;     // 1 to 20 (default 3)
  attack: number;    // 0 to 1 sec (default 0.01 sec)
  release: number;   // 0.05 to 1 sec (default 0.25 sec)
}

export class DynamicsModule {
  private ctx: AudioContext;
  public input: GainNode;
  public output: GainNode;

  // Compressor stage
  private compressorNode: DynamicsCompressorNode;
  private compressorBypass: GainNode;
  private compressorWet: GainNode;
  private compressorBus: GainNode;
  private isCompressorEnabled: boolean = false;

  // Internal limiter disabled by default so AudioEngine.safetyLimiter acts as the single transparent end-of-chain limiter
  private limiterNode: DynamicsCompressorNode;
  private limiterBypass: GainNode;
  private limiterWet: GainNode;
  private isLimiterEnabled: boolean = false;

  private compressorSettings: CompressorSettings = {
    threshold: -24,
    knee: 12,
    ratio: 3,
    attack: 0.01,
    release: 0.25,
  };

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();

    // 1. Compressor
    this.compressorNode = ctx.createDynamicsCompressor();
    this.compressorNode.threshold.value = this.compressorSettings.threshold;
    this.compressorNode.knee.value = this.compressorSettings.knee;
    this.compressorNode.ratio.value = this.compressorSettings.ratio;
    this.compressorNode.attack.value = this.compressorSettings.attack;
    this.compressorNode.release.value = this.compressorSettings.release;

    this.compressorBypass = ctx.createGain();
    this.compressorWet = ctx.createGain();
    this.compressorBus = ctx.createGain();

    this.compressorBypass.gain.value = 1.0; // Disabled by default
    this.compressorWet.gain.value = 0.0;

    this.input.connect(this.compressorNode);
    this.compressorNode.connect(this.compressorWet);
    this.compressorWet.connect(this.compressorBus);

    this.input.connect(this.compressorBypass);
    this.compressorBypass.connect(this.compressorBus);

    // 2. Protective Brickwall Peak Catcher (-1.0dB threshold, 6dB knee, 10:1 ratio, 3ms attack, 150ms release)
    this.limiterNode = ctx.createDynamicsCompressor();
    this.limiterNode.threshold.value = -1.0;
    this.limiterNode.knee.value = 6.0;
    this.limiterNode.ratio.value = 10.0;
    this.limiterNode.attack.value = 0.003;
    this.limiterNode.release.value = 0.15;

    this.limiterBypass = ctx.createGain();
    this.limiterWet = ctx.createGain();

    this.limiterBypass.gain.value = 1.0;
    this.limiterWet.gain.value = 0.0; // Bypassed so AudioEngine.safetyLimiter serves as the single end-of-chain limiter

    this.compressorBus.connect(this.limiterNode);
    this.limiterNode.connect(this.limiterWet);
    this.limiterWet.connect(this.output);

    this.compressorBus.connect(this.limiterBypass);
    this.limiterBypass.connect(this.output);
  }

  public setCompressorSettings(settings: Partial<CompressorSettings>) {
    this.compressorSettings = { ...this.compressorSettings, ...settings };
    const now = this.ctx.currentTime;
    const s = this.compressorSettings;

    this.compressorNode.threshold.setTargetAtTime(s.threshold, now, 0.03);
    this.compressorNode.knee.setTargetAtTime(s.knee, now, 0.03);
    this.compressorNode.ratio.setTargetAtTime(s.ratio, now, 0.03);
    this.compressorNode.attack.setTargetAtTime(s.attack, now, 0.03);
    this.compressorNode.release.setTargetAtTime(s.release, now, 0.03);
  }

  public getCompressorSettings(): CompressorSettings {
    return { ...this.compressorSettings };
  }

  public setCompressorEnabled(enabled: boolean) {
    this.isCompressorEnabled = enabled;
    const now = this.ctx.currentTime;
    this.compressorWet.gain.setTargetAtTime(enabled ? 1.0 : 0.0, now, 0.03);
    this.compressorBypass.gain.setTargetAtTime(enabled ? 0.0 : 1.0, now, 0.03);
  }

  public getCompressorEnabled(): boolean {
    return this.isCompressorEnabled;
  }

  public setLimiterEnabled(enabled: boolean) {
    this.isLimiterEnabled = enabled;
    const now = this.ctx.currentTime;
    this.limiterWet.gain.setTargetAtTime(enabled ? 1.0 : 0.0, now, 0.03);
    this.limiterBypass.gain.setTargetAtTime(enabled ? 0.0 : 1.0, now, 0.03);
  }

  public getLimiterEnabled(): boolean {
    return this.isLimiterEnabled;
  }

  /**
   * Returns live gain reduction from the true-peak limiter
   */
  public getLimiterReduction(): { isLimiting: boolean; reductionDb: number } {
    if (!this.isLimiterEnabled) {
      return { isLimiting: false, reductionDb: 0 };
    }
    const red = this.limiterNode.reduction;
    const db = typeof red === 'number' ? Math.abs(red) : 0;
    return {
      isLimiting: db > 0.25,
      reductionDb: Number(db.toFixed(1)),
    };
  }
}
