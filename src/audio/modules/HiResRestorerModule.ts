import { safeSetAudioParam, safeSetFilterGain } from '../utils/safeAudioParam';

export interface HiResRestorerParams {
  enabled: boolean;
  harmonicIntensity: number; // 0.0 to 1.0 (10kHz high-shelf air)
  transientCrispness: number; // 0.0 to 1.0 (4.2kHz clarity presence)
  stereoAir: number; // 0.0 to 1.0 (high-frequency micro-detail width)
  subharmonicWeight: number; // 0.0 to 1.0 (low-end weight)
  wetDryMix: number; // 0.0 to 1.0 (overall enhancement blend)
}

export type HiResPreset =
  | 'Balanced Restoration'
  | 'Crisp & Punchy'
  | 'High-End Air & Sparkle'
  | 'Warm Analog Weight'
  | 'Vocal & Acoustic Focus';

export const HI_RES_PRESETS: Record<HiResPreset, Omit<HiResRestorerParams, 'enabled'>> = {
  'Balanced Restoration': {
    harmonicIntensity: 0.35,
    transientCrispness: 0.30,
    stereoAir: 0.40,
    subharmonicWeight: 0.25,
    wetDryMix: 0.60,
  },
  'Crisp & Punchy': {
    harmonicIntensity: 0.50,
    transientCrispness: 0.65,
    stereoAir: 0.35,
    subharmonicWeight: 0.55,
    wetDryMix: 0.75,
  },
  'High-End Air & Sparkle': {
    harmonicIntensity: 0.70,
    transientCrispness: 0.45,
    stereoAir: 0.75,
    subharmonicWeight: 0.20,
    wetDryMix: 0.80,
  },
  'Warm Analog Weight': {
    harmonicIntensity: 0.25,
    transientCrispness: 0.20,
    stereoAir: 0.25,
    subharmonicWeight: 0.65,
    wetDryMix: 0.65,
  },
  'Vocal & Acoustic Focus': {
    harmonicIntensity: 0.40,
    transientCrispness: 0.55,
    stereoAir: 0.50,
    subharmonicWeight: 0.15,
    wetDryMix: 0.70,
  },
};

/**
 * HiResRestorerModule:
 * Clean, distortion-free studio restoration.
 * Replaces harsh nonlinear waveshapers with clean linear filters:
 * - 24 Hz Subsonic High-Pass Filter (eliminates DC offset and sub-rumble)
 * - -1.5 dB Clarity Dip at 280 Hz (removes lower-mid mud and boxiness)
 * - +1.5 dB High-Shelf at 10 kHz (adds natural air and sparkle)
 * - Micro-detail stereo air expansion
 * 100% bit-transparent bypass when disabled. Zero harsh clipping or harmonic distortion.
 */
export class HiResRestorerModule {
  public input: GainNode;
  public output: GainNode;

  // Dry path
  private dryGain: GainNode;

  // Wet path
  private wetGain: GainNode;

  // Clean Linear Restoration Filters (Zero WaveShapers)
  private subsonicHp: BiquadFilterNode;    // 24 Hz Subsonic Highpass
  private midCutFilter: BiquadFilterNode;  // -1.5 dB @ 280 Hz anti-mud cut
  private highShelfFilter: BiquadFilterNode; // +1.5 dB @ 10 kHz air high-shelf
  private transientFilter: BiquadFilterNode; // Subtle 4.2 kHz clarity presence
  private subWeightFilter: BiquadFilterNode; // Gentle 60 Hz low-shelf weight

  // Stereo Air & Micro-Detail Expander
  private airHighPass: BiquadFilterNode;
  private airSplitter: ChannelSplitterNode;
  private airMerger: ChannelMergerNode;
  private airDelay: DelayNode;
  private airInverter: GainNode;
  private airGain: GainNode;

  private ctx: AudioContext;

  private params: HiResRestorerParams = {
    enabled: false,
    harmonicIntensity: 0.35,
    transientCrispness: 0.30,
    stereoAir: 0.40,
    subharmonicWeight: 0.25,
    wetDryMix: 0.60,
  };

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();

    this.dryGain = ctx.createGain();
    this.wetGain = ctx.createGain();

    // 1. Direct Dry Path
    this.input.connect(this.dryGain);
    this.dryGain.connect(this.output);

    // 2. Clean Linear Restoration Chain (Subsonic HPF -> 260Hz Mud Cut -> 11kHz High Shelf)
    this.subsonicHp = ctx.createBiquadFilter();
    this.subsonicHp.type = 'highpass';
    this.subsonicHp.frequency.value = 28;
    this.subsonicHp.Q.value = 0.7071;

    this.midCutFilter = ctx.createBiquadFilter();
    this.midCutFilter.type = 'peaking';
    this.midCutFilter.frequency.value = 260;
    this.midCutFilter.Q.value = 1.2;
    this.midCutFilter.gain.value = -1.5;

    this.highShelfFilter = ctx.createBiquadFilter();
    this.highShelfFilter.type = 'highshelf';
    this.highShelfFilter.frequency.value = 11000;
    this.highShelfFilter.gain.value = 1.5;

    this.transientFilter = ctx.createBiquadFilter();
    this.transientFilter.type = 'peaking';
    this.transientFilter.frequency.value = 4200;
    this.transientFilter.Q.value = 1.4;
    this.transientFilter.gain.value = 0.8;

    this.subWeightFilter = ctx.createBiquadFilter();
    this.subWeightFilter.type = 'lowshelf';
    this.subWeightFilter.frequency.value = 60;
    this.subWeightFilter.gain.value = 0.5;

    // Connect linear filter chain
    this.input.connect(this.subsonicHp);
    this.subsonicHp.connect(this.midCutFilter);
    this.midCutFilter.connect(this.highShelfFilter);
    this.highShelfFilter.connect(this.transientFilter);
    this.transientFilter.connect(this.subWeightFilter);
    this.subWeightFilter.connect(this.wetGain);

    // 3. Stereo Air & Micro-Detail Expander
    this.airHighPass = ctx.createBiquadFilter();
    this.airHighPass.type = 'highpass';
    this.airHighPass.frequency.value = 7500;
    this.airHighPass.Q.value = 0.7071;

    this.airSplitter = ctx.createChannelSplitter(2);
    this.airMerger = ctx.createChannelMerger(2);

    this.airDelay = ctx.createDelay(0.01);
    this.airDelay.delayTime.value = 0.00035; // 0.35ms micro-detail Haas offset

    this.airInverter = ctx.createGain();
    this.airInverter.gain.value = -0.5; // Very subtle out-of-phase high air

    this.airGain = ctx.createGain();
    this.airGain.gain.value = 0.0;

    this.subsonicHp.connect(this.airHighPass);
    this.airHighPass.connect(this.airSplitter);

    // Channel 0 (Left): direct air
    this.airSplitter.connect(this.airMerger, 0, 0);

    // Channel 1 (Right): micro-delayed and phase-inverted air
    this.airSplitter.connect(this.airDelay, 1);
    this.airDelay.connect(this.airInverter);
    this.airInverter.connect(this.airMerger, 0, 1);

    this.airMerger.connect(this.airGain);
    this.airGain.connect(this.wetGain);

    // Connect wet path to output
    this.wetGain.connect(this.output);

    this.updateGains();
  }

  private updateGains() {
    if (!this.params.enabled) {
      safeSetAudioParam(this.dryGain.gain, 1.0, this.ctx, 0, 1, 0.025);
      safeSetAudioParam(this.wetGain.gain, 0.0, this.ctx, 0, 1, 0.025);
      return;
    }

    // Blend dry & wet safely clamped so sum never clips
    const rawMix = Math.max(0, Math.min(1.0, this.params.wetDryMix));
    const wet = Math.min(0.5, rawMix * 0.5);
    const dry = Math.max(0.0, 1.0 - wet);

    safeSetAudioParam(this.dryGain.gain, dry, this.ctx, 0, 1, 0.025);
    safeSetAudioParam(this.wetGain.gain, wet, this.ctx, 0, 1, 0.025);

    // Scale linear filters smoothly
    const shelfBoost = 1.0 + this.params.harmonicIntensity * 1.5; // +1.0 to +2.5 dB
    safeSetFilterGain(this.highShelfFilter, shelfBoost, this.ctx, 0.025);

    const transientBoost = this.params.transientCrispness * 1.5; // 0 to +1.5 dB
    safeSetFilterGain(this.transientFilter, transientBoost, this.ctx, 0.025);

    const subBoost = this.params.subharmonicWeight * 1.2; // 0 to +1.2 dB
    safeSetFilterGain(this.subWeightFilter, subBoost, this.ctx, 0.025);

    safeSetAudioParam(this.airGain.gain, this.params.stereoAir * 0.25, this.ctx, 0, 1, 0.025);
  }

  public setParams(newParams: Partial<HiResRestorerParams>) {
    this.params = { ...this.params, ...newParams };
    this.updateGains();
  }

  public getParams(): HiResRestorerParams {
    return { ...this.params };
  }

  public applyPreset(preset: HiResPreset) {
    const config = HI_RES_PRESETS[preset];
    if (config) {
      this.setParams({ ...config, enabled: true });
    }
  }
}
