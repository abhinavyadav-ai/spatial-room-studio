import { safeSetFilterGain } from '../utils/safeAudioParam';

export type AmpMode = 'bypass' | 'op-amp' | 'tube' | 'hybrid';

export interface AmpSignatureParams {
  mode: AmpMode;
  drive: number; // 0.0 to 1.0 (subtle to pronounced warmth)
  tubeWarmthBloomDb: number; // +1.2 dB @ 140 Hz
  tubeHighRollOffDb: number; // -1.0 dB @ 16 kHz
  opAmpClarityShelfDb: number; // +0.8 dB @ 8 kHz
}

export class AmpSignatureModule {
  public input: GainNode;
  public output: GainNode;

  // Branch gains
  private bypassGain: GainNode;
  private opAmpGain: GainNode;
  private tubeGain: GainNode;

  // OP-Amp Path (Clean Studio Transparency & micro-transients)
  private opAmpClarityShelf: BiquadFilterNode;

  // Vacuum Tube Path (Asymmetric even-order warmth, low-mid bloom, silky high roll-off)
  private tubeLowMidBloom: BiquadFilterNode;
  private tubeHighRollOff: BiquadFilterNode;
  private tubeShaper: WaveShaperNode;
  private tubeDcBlocker: BiquadFilterNode;

  private ctx: AudioContext;
  private params: AmpSignatureParams = {
    mode: 'bypass',
    drive: 0.5,
    tubeWarmthBloomDb: 1.2,
    tubeHighRollOffDb: -1.0,
    opAmpClarityShelfDb: 0.8,
  };

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();

    this.bypassGain = ctx.createGain();
    this.opAmpGain = ctx.createGain();
    this.tubeGain = ctx.createGain();

    // 1. Bypass path
    this.input.connect(this.bypassGain);
    this.bypassGain.connect(this.output);

    // 2. OP-Amp Path: Studio clean transparency +0.8 dB @ 8 kHz clarity shelf, 0 harmonic distortion
    this.opAmpClarityShelf = ctx.createBiquadFilter();
    this.opAmpClarityShelf.type = 'highshelf';
    this.opAmpClarityShelf.frequency.value = 8000;
    this.opAmpClarityShelf.gain.value = this.params.opAmpClarityShelfDb;

    this.input.connect(this.opAmpClarityShelf);
    this.opAmpClarityShelf.connect(this.opAmpGain);
    this.opAmpGain.connect(this.output);

    // 3. Vacuum Tube Path: +1.2 dB @ 140 Hz bloom, -1.0 dB @ 16 kHz silky roll-off, asymmetric WaveShaper
    this.tubeLowMidBloom = ctx.createBiquadFilter();
    this.tubeLowMidBloom.type = 'peaking';
    this.tubeLowMidBloom.frequency.value = 140;
    this.tubeLowMidBloom.Q.value = 1.0;
    this.tubeLowMidBloom.gain.value = this.params.tubeWarmthBloomDb;

    this.tubeHighRollOff = ctx.createBiquadFilter();
    this.tubeHighRollOff.type = 'highshelf';
    this.tubeHighRollOff.frequency.value = 16000;
    this.tubeHighRollOff.gain.value = this.params.tubeHighRollOffDb;

    this.tubeShaper = ctx.createWaveShaper();
    (this.tubeShaper as unknown as { curve: unknown }).curve = this.createTubeSaturationCurve(512, this.params.drive);
    this.tubeShaper.oversample = '4x';

    // 20Hz DC-blocker highpass filter to eliminate asymmetric triode DC bias
    this.tubeDcBlocker = ctx.createBiquadFilter();
    this.tubeDcBlocker.type = 'highpass';
    this.tubeDcBlocker.frequency.value = 20;
    this.tubeDcBlocker.Q.value = 0.707;

    this.input.connect(this.tubeLowMidBloom);
    this.tubeLowMidBloom.connect(this.tubeHighRollOff);
    this.tubeHighRollOff.connect(this.tubeShaper);
    this.tubeShaper.connect(this.tubeDcBlocker);
    this.tubeDcBlocker.connect(this.tubeGain);
    this.tubeGain.connect(this.output);

    this.updateGains();
  }

  /**
   * Generates ultra-gentle vacuum tube warmth curve.
   * Transfer function: y = tanh(k * x) / tanh(k) where k = 0.6
   * Perfectly linear near 0, smooth saturation at peaks, zero harsh clipping.
   */
  private createTubeSaturationCurve(samples: number = 512, drive: number = 0.5): Float32Array {
    const curve = new Float32Array(samples);
    // Ultra-gentle vacuum tube warmth: k ~ 0.6 (scaled subtly from 0.45 to 0.75 based on drive)
    const k = 0.45 + Math.max(0, Math.min(1, drive)) * 0.3;
    const denom = Math.tanh(k);

    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1; // normalized input [-1, 1]
      const y = Math.tanh(k * x) / denom;
      curve[i] = Math.max(-1, Math.min(1, y));
    }
    return curve;
  }

  private updateGains() {
    const now = this.ctx.currentTime;
    const timeConstant = 0.03; // 30ms click-free crossfade
    const tubeTrim = Math.pow(10, -3.0 / 20); // -3 dB trim (~0.7079)

    switch (this.params.mode) {
      case 'bypass':
        // 100% pure transparent bypass when OFF
        this.bypassGain.gain.setTargetAtTime(1.0, now, timeConstant);
        this.opAmpGain.gain.setTargetAtTime(0.0, now, timeConstant);
        this.tubeGain.gain.setTargetAtTime(0.0, now, timeConstant);
        break;

      case 'op-amp':
        this.bypassGain.gain.setTargetAtTime(0.0, now, timeConstant);
        this.opAmpGain.gain.setTargetAtTime(1.0, now, timeConstant);
        this.tubeGain.gain.setTargetAtTime(0.0, now, timeConstant);
        break;

      case 'tube':
        // Max 25% wet blend with -3 dB trim on tube path, 75% dry
        this.bypassGain.gain.setTargetAtTime(0.75, now, timeConstant);
        this.opAmpGain.gain.setTargetAtTime(0.0, now, timeConstant);
        this.tubeGain.gain.setTargetAtTime(0.25 * tubeTrim, now, timeConstant);
        break;

      case 'hybrid':
        // 80% clean OP-Amp, 20% gentle tube warmth with -3 dB trim
        this.bypassGain.gain.setTargetAtTime(0.0, now, timeConstant);
        this.opAmpGain.gain.setTargetAtTime(0.80, now, timeConstant);
        this.tubeGain.gain.setTargetAtTime(0.20 * tubeTrim, now, timeConstant);
        break;
    }
  }

  public setMode(mode: AmpMode) {
    this.params.mode = mode;
    this.updateGains();
  }

  public setDrive(drive: number) {
    const clamped = Math.max(0, Math.min(1, drive));
    this.params.drive = clamped;
    (this.tubeShaper as unknown as { curve: unknown }).curve = this.createTubeSaturationCurve(512, clamped);
  }

  public setParams(newParams: Partial<AmpSignatureParams>) {
    this.params = { ...this.params, ...newParams };
    if (newParams.drive !== undefined) {
      (this.tubeShaper as unknown as { curve: unknown }).curve = this.createTubeSaturationCurve(512, this.params.drive);
    }
    if (newParams.tubeWarmthBloomDb !== undefined) {
      safeSetFilterGain(this.tubeLowMidBloom, newParams.tubeWarmthBloomDb, this.ctx, 0.025);
    }
    if (newParams.tubeHighRollOffDb !== undefined) {
      safeSetFilterGain(this.tubeHighRollOff, newParams.tubeHighRollOffDb, this.ctx, 0.025);
    }
    if (newParams.opAmpClarityShelfDb !== undefined) {
      safeSetFilterGain(this.opAmpClarityShelf, newParams.opAmpClarityShelfDb, this.ctx, 0.025);
    }
    this.updateGains();
  }

  public getParams(): AmpSignatureParams {
    return { ...this.params };
  }
}
