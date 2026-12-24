import type { VirtualSurroundParams } from '../../types/spatial';
import { safeSetAudioParam } from '../utils/safeAudioParam';

/**
 * Synthesizes a clean 120ms warm room impulse response for spatial early reflections.
 */
export function synthesize120msImpulseResponse(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 48000;
  const durationSec = 0.12; // 120 ms
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  // Exponential decay curve tailored for warm early room diffusion (120ms)
  const decayRate = 35.0;
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const env = Math.exp(-decayRate * t);

    // Warm early reflection peaks at 12ms, 30ms, and 58ms
    const r1 = Math.exp(-Math.pow((t - 0.012) / 0.003, 2)) * 0.45;
    const r2 = Math.exp(-Math.pow((t - 0.030) / 0.004, 2)) * 0.30;
    const r3 = Math.exp(-Math.pow((t - 0.058) / 0.005, 2)) * 0.20;

    const noiseL = (Math.random() * 2 - 1) * env;
    const noiseR = (Math.random() * 2 - 1) * env;

    left[i] = (noiseL * 0.4 + r1 * 0.5 + r2 * 0.35) * 0.25;
    right[i] = (noiseR * 0.4 - r1 * 0.35 + r3 * 0.4) * 0.25;
  }

  return buffer;
}

/**
 * Dolby-Style Spatial Surround Processor
 * 
 * Exact Web Audio DSP Architecture:
 * 1. True Mid/Side Matrix Separation:
 *    - Splitter(2) into Left (L) and Right (R)
 *    - Mid  = 0.5 * (L + R) (keeps vocals, dialogue & kick punch centered and crystal clear)
 *    - Side = 0.5 * (L - R) (instruments, ambience, stereo width)
 * 2. Clean Frequency-Safe Side Processing:
 *    - Highpass BiquadFilterNode at 140 Hz (Q = 0.707) so sub-bass stays in center/mono (zero mud/distortion)
 *    - Gentle stereo width gain (1.0 normal, up to 1.55 max for Wide Surround)
 *    - Subtle 12ms micro-delay + ultra-clean 120ms Convolver early reflections (wet capped at <= 14%)
 * 3. Recombination Back to Stereo:
 *    - OutL = Mid + ProcessedSide
 *    - OutR = Mid - ProcessedSide
 * 4. Clean 25ms Click-Free Bypass Ramp:
 *    - Smoothly transitions between Dry (1.0) and Wet (1.0) with zero phase clicks.
 */
export class DolbySpatialSurroundProcessor {
  private ctx: AudioContext;
  public input: GainNode;
  public output: GainNode;

  private isEnabled: boolean = false;
  private params: VirtualSurroundParams = {
    centerFocus: 0.70,
    sideWidth: 1.15,
    frontSoundstage: 1.00,
    rearSoundstage: 0.40,
    depth: 0.20,
  };

  // Dry / Wet Routing for Click-Free 25ms Bypass
  public dryGain: GainNode;
  public wetGain: GainNode;

  // 1. True Mid/Side Matrix Separation
  public splitter: ChannelSplitterNode;
  public midSum: GainNode;
  public midGain: GainNode;

  public leftToSide: GainNode;
  public rightToSide: GainNode;
  public sideSum: GainNode;

  // 2. Frequency-Safe Side Processing (140 Hz Highpass Filter)
  public sideHpFilter: BiquadFilterNode;
  public sideWidthGain: GainNode;

  // 3. Subtle 12ms Micro-Delay & 120ms Warm Room Convolver (Capped at <= 14% Wet)
  public sideDirectGain: GainNode;
  public microDelay: DelayNode;
  public convolver: ConvolverNode;
  public reflWetGain: GainNode;
  public processedSide: GainNode;

  // 4. Stereo Recombination Matrix
  public outLeft: GainNode;
  public outRight: GainNode;
  public sideToOutL: GainNode;
  public sideToOutR: GainNode;
  public merger: ChannelMergerNode;

  public onStateChange?: (enabled: boolean) => void;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;

    this.input = ctx.createGain();
    this.output = ctx.createGain();

    // Dry / Wet routing with 25ms crossfade
    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 1.0;
    this.wetGain = ctx.createGain();
    this.wetGain.gain.value = 0.0;

    this.input.connect(this.dryGain);
    this.dryGain.connect(this.output);

    // 1. Split stereo into Left (ch 0) and Right (ch 1)
    this.splitter = ctx.createChannelSplitter(2);
    this.input.connect(this.splitter);

    // Mid = 0.5 * (L + R) (keeps vocals, dialogue & kick punch centered and clean)
    this.midSum = ctx.createGain();
    this.midSum.gain.value = 0.5;
    this.splitter.connect(this.midSum, 0); // +0.5 * L
    this.splitter.connect(this.midSum, 1); // +0.5 * R

    this.midGain = ctx.createGain();
    this.midGain.gain.value = 1.0;
    this.midSum.connect(this.midGain);

    // Side = 0.5 * (L - R) (instruments, ambience, stereo width)
    this.leftToSide = ctx.createGain();
    this.leftToSide.gain.value = 0.5; // +0.5 * L
    this.rightToSide = ctx.createGain();
    this.rightToSide.gain.value = -0.5; // -0.5 * R

    this.sideSum = ctx.createGain();
    this.sideSum.gain.value = 1.0;

    this.splitter.connect(this.leftToSide, 0);
    this.splitter.connect(this.rightToSide, 1);
    this.leftToSide.connect(this.sideSum);
    this.rightToSide.connect(this.sideSum);

    // 2. Frequency-Safe Highpass Filter (140 Hz, Q = 0.707) on Side ONLY
    this.sideHpFilter = ctx.createBiquadFilter();
    this.sideHpFilter.type = 'highpass';
    this.sideHpFilter.frequency.value = 140;
    this.sideHpFilter.Q.value = 0.707;
    this.sideSum.connect(this.sideHpFilter);

    // Stereo Width Gain (1.0 to 1.55 max)
    this.sideWidthGain = ctx.createGain();
    this.sideWidthGain.gain.value = 1.0;
    this.sideHpFilter.connect(this.sideWidthGain);

    // Direct dry side path
    this.sideDirectGain = ctx.createGain();
    this.sideDirectGain.gain.value = 1.0;
    this.sideWidthGain.connect(this.sideDirectGain);

    // Subtle 10-14ms micro-delay (12ms) + 120ms Convolver (Capped <= 14% wet)
    this.microDelay = ctx.createDelay(0.05);
    this.microDelay.delayTime.value = 0.012; // 12ms

    this.convolver = ctx.createConvolver();
    try {
      this.convolver.buffer = synthesize120msImpulseResponse(ctx);
      this.convolver.normalize = true;
    } catch (e) {
      console.warn('[DolbySpatialSurround] Convolver IR buffer warning:', e);
    }

    this.reflWetGain = ctx.createGain();
    this.reflWetGain.gain.value = 0.08; // strictly capped at <= 0.14

    this.sideWidthGain.connect(this.microDelay);
    this.microDelay.connect(this.convolver);
    this.convolver.connect(this.reflWetGain);

    // Processed Side Bus
    this.processedSide = ctx.createGain();
    this.processedSide.gain.value = 1.0;
    this.sideDirectGain.connect(this.processedSide);
    this.reflWetGain.connect(this.processedSide);

    // 3. Stereo Recombination:
    // OutL = Mid + ProcessedSide
    // OutR = Mid - ProcessedSide
    this.outLeft = ctx.createGain();
    this.outRight = ctx.createGain();

    this.midGain.connect(this.outLeft);
    this.midGain.connect(this.outRight);

    this.sideToOutL = ctx.createGain();
    this.sideToOutL.gain.value = 1.0; // +ProcessedSide
    this.sideToOutR = ctx.createGain();
    this.sideToOutR.gain.value = -1.0; // -ProcessedSide

    this.processedSide.connect(this.sideToOutL);
    this.processedSide.connect(this.sideToOutR);
    this.sideToOutL.connect(this.outLeft);
    this.sideToOutR.connect(this.outRight);

    // Channel merger back to stereo
    this.merger = ctx.createChannelMerger(2);
    this.outLeft.connect(this.merger, 0, 0);
    this.outRight.connect(this.merger, 0, 1);

    this.merger.connect(this.wetGain);
    this.wetGain.connect(this.output);
  }

  public setParams(newParams: Partial<VirtualSurroundParams>) {
    this.params = { ...this.params, ...newParams };
    const rampTime = 0.025;

    if (newParams.sideWidth !== undefined) {
      // Gentle stereo width gain [0.80, 1.55 max]
      const clampedWidth = Math.max(0.80, Math.min(1.55, newParams.sideWidth));
      if (this.isEnabled) {
        safeSetAudioParam(this.sideWidthGain.gain, clampedWidth, this.ctx, 0.80, 1.55, rampTime);
      }
    }

    if (newParams.centerFocus !== undefined) {
      // Center Mid Anchor [0.85, 1.15]
      const center = Math.max(0.85, Math.min(1.15, 0.90 + newParams.centerFocus * 0.25));
      safeSetAudioParam(this.midGain.gain, center, this.ctx, 0.85, 1.15, rampTime);
    }

    if (newParams.depth !== undefined || newParams.rearSoundstage !== undefined) {
      // Wet mix strictly capped at <= 14% (0.14)
      const depthVal = newParams.depth ?? this.params.depth;
      const calculatedWet = Math.min(0.14, Math.max(0.04, 0.06 + depthVal * 0.08));
      if (this.isEnabled) {
        safeSetAudioParam(this.reflWetGain.gain, calculatedWet, this.ctx, 0.0, 0.14, rampTime);
      }
    }
  }

  public setEnabled(enabled: boolean) {
    this.isEnabled = enabled;
    const rampTime = 0.025; // 25ms smooth ramp to prevent pops or clicks

    if (enabled) {
      const clampedWidth = Math.max(0.80, Math.min(1.55, this.params.sideWidth));
      const targetWet = Math.min(0.14, Math.max(0.04, 0.06 + this.params.depth * 0.08));

      safeSetAudioParam(this.sideWidthGain.gain, clampedWidth, this.ctx, 0.80, 1.55, rampTime);
      safeSetAudioParam(this.reflWetGain.gain, targetWet, this.ctx, 0.0, 0.14, rampTime);
      safeSetAudioParam(this.wetGain.gain, 1.0, this.ctx, 0.0, 1.0, rampTime);
      safeSetAudioParam(this.dryGain.gain, 0.0, this.ctx, 0.0, 1.0, rampTime);
    } else {
      // Clean bypass: immediate return to SideGain = 1.0 and wetMix = 0 with 25ms ramp
      safeSetAudioParam(this.sideWidthGain.gain, 1.0, this.ctx, 0.0, 2.0, rampTime);
      safeSetAudioParam(this.reflWetGain.gain, 0.0, this.ctx, 0.0, 1.0, rampTime);
      safeSetAudioParam(this.wetGain.gain, 0.0, this.ctx, 0.0, 1.0, rampTime);
      safeSetAudioParam(this.dryGain.gain, 1.0, this.ctx, 0.0, 1.0, rampTime);
    }

    if (this.onStateChange) {
      this.onStateChange(enabled);
    }
  }

  public getParams(): VirtualSurroundParams {
    return { ...this.params };
  }

  public getEnabled(): boolean {
    return this.isEnabled;
  }
}

// Export alias for 100% backward compatibility
export { DolbySpatialSurroundProcessor as VirtualSurroundModule };
