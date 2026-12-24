import {
  safeSetFilterFrequency,
  safeSetFilterQ,
  safeSetFilterGain,
  safeSetAudioParam,
} from '../utils/safeAudioParam';

export type ParametricFilterType =
  | 'peaking'
  | 'lowshelf'
  | 'highshelf'
  | 'notch'
  | 'lowpass'
  | 'highpass';

export interface ParametricBandConfig {
  id: number; // 1 to 8
  enabled: boolean;
  type: ParametricFilterType;
  frequency: number; // 20 Hz to 20,000 Hz
  gain: number; // -12 dB to +12 dB
  Q: number; // 0.3 to 12.0
}

export const DEFAULT_PARAMETRIC_BANDS: ParametricBandConfig[] = [
  { id: 1, enabled: true, type: 'lowshelf', frequency: 60, gain: 0, Q: 0.707 },
  { id: 2, enabled: true, type: 'peaking', frequency: 120, gain: 0, Q: 1.0 },
  { id: 3, enabled: true, type: 'peaking', frequency: 250, gain: 0, Q: 1.0 },
  { id: 4, enabled: true, type: 'peaking', frequency: 500, gain: 0, Q: 1.0 },
  { id: 5, enabled: true, type: 'peaking', frequency: 1000, gain: 0, Q: 1.0 },
  { id: 6, enabled: true, type: 'peaking', frequency: 2500, gain: 0, Q: 1.0 },
  { id: 7, enabled: true, type: 'peaking', frequency: 6000, gain: 0, Q: 1.0 },
  { id: 8, enabled: true, type: 'highshelf', frequency: 12000, gain: 0, Q: 0.707 },
];

export class ParametricEQModule {
  public input: GainNode;
  public output: GainNode;

  private bypassGain: GainNode;
  private wetGain: GainNode;
  private filters: BiquadFilterNode[] = [];
  private bands: ParametricBandConfig[];
  private enabled: boolean = true;
  private ctx: AudioContext;

  constructor(ctx: AudioContext, initialBands: ParametricBandConfig[] = DEFAULT_PARAMETRIC_BANDS) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();

    this.bypassGain = ctx.createGain();
    this.wetGain = ctx.createGain();

    this.bands = initialBands.map((b) => ({ ...b }));

    // Bypass path
    this.input.connect(this.bypassGain);
    this.bypassGain.connect(this.output);

    // Build series cascaded biquad filter chain
    let prevNode: AudioNode = this.input;

    for (let i = 0; i < 8; i++) {
      const filter = ctx.createBiquadFilter();
      this.filters.push(filter);
      prevNode.connect(filter);
      prevNode = filter;
    }

    prevNode.connect(this.wetGain);
    this.wetGain.connect(this.output);

    this.applyAllBands();
    this.updateGains();
  }

  private updateGains() {
    if (this.enabled) {
      safeSetAudioParam(this.bypassGain.gain, 0.0, this.ctx, 0, 1, 0.025);
      safeSetAudioParam(this.wetGain.gain, 1.0, this.ctx, 0, 1, 0.025);
    } else {
      safeSetAudioParam(this.bypassGain.gain, 1.0, this.ctx, 0, 1, 0.025);
      safeSetAudioParam(this.wetGain.gain, 0.0, this.ctx, 0, 1, 0.025);
    }
  }

  private applyAllBands() {
    for (let i = 0; i < this.bands.length; i++) {
      this.applyBand(i);
    }
  }

  private applyBand(index: number) {
    const config = this.bands[index];
    const filter = this.filters[index];
    if (!config || !filter) return;

    if (!config.enabled) {
      // Set to transparent peaking filter with 0 gain
      filter.type = 'peaking';
      safeSetFilterFrequency(filter, config.frequency, this.ctx, 0.025);
      safeSetFilterGain(filter, 0, this.ctx, 0.025);
      safeSetFilterQ(filter, config.Q, this.ctx, 0.025);
      return;
    }

    filter.type = config.type;
    safeSetFilterFrequency(filter, config.frequency, this.ctx, 0.025);
    safeSetFilterQ(filter, config.Q, this.ctx, 0.025);

    if (config.type === 'peaking' || config.type === 'lowshelf' || config.type === 'highshelf') {
      safeSetFilterGain(filter, config.gain, this.ctx, 0.025);
    } else {
      safeSetFilterGain(filter, 0, this.ctx, 0.025);
    }
  }

  public setEnabled(enabled: boolean) {
    this.enabled = enabled;
    this.updateGains();
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public getBands(): ParametricBandConfig[] {
    return this.bands.map((b) => ({ ...b }));
  }

  public setBand(index: number, config: Partial<ParametricBandConfig>) {
    if (index < 0 || index >= this.bands.length) return;
    this.bands[index] = { ...this.bands[index], ...config };
    this.applyBand(index);
  }

  public setAllBands(newBands: ParametricBandConfig[]) {
    this.bands = newBands.map((b) => ({ ...b }));
    this.applyAllBands();
  }

  public resetBands() {
    this.bands = DEFAULT_PARAMETRIC_BANDS.map((b) => ({ ...b }));
    this.applyAllBands();
  }

  /**
   * 1-Click Room Resonance Notch:
   * Sets Band 1 to Length Mode (45Hz, -3.5dB, Q=5.5) and Band 2 to Width Mode (58Hz, -3.5dB, Q=5.5).
   * Eliminates wall boom in 3.8m x 2.97m space with surgical accuracy.
   */
  public applyRoomResonanceNotches(lengthHz: number = 45, widthHz: number = 58) {
    this.setBand(0, {
      enabled: true,
      type: 'peaking',
      frequency: lengthHz,
      gain: -3.5,
      Q: 5.5,
    });
    this.setBand(1, {
      enabled: true,
      type: 'peaking',
      frequency: widthHz,
      gain: -3.5,
      Q: 5.5,
    });
  }

  /**
   * Evaluates cumulative frequency response across all enabled bands.
   * Returns Float32Array of total gain in dB at each given frequency point.
   */
  public getCombinedFrequencyResponse(frequencies: Float32Array): Float32Array {
    const numPoints = frequencies.length;
    const totalDb = new Float32Array(numPoints);
    if (!this.enabled) {
      return totalDb; // All 0 dB when bypassed
    }

    const tempMag = new Float32Array(numPoints);
    const tempPhase = new Float32Array(numPoints);

    for (let i = 0; i < this.filters.length; i++) {
      const band = this.bands[i];
      if (!band || !band.enabled) continue;

      const filter = this.filters[i];
      filter.getFrequencyResponse(
        frequencies as unknown as Parameters<BiquadFilterNode['getFrequencyResponse']>[0],
        tempMag as unknown as Parameters<BiquadFilterNode['getFrequencyResponse']>[1],
        tempPhase as unknown as Parameters<BiquadFilterNode['getFrequencyResponse']>[2]
      );

      for (let k = 0; k < numPoints; k++) {
        const mag = Math.max(1e-6, tempMag[k]);
        totalDb[k] += 20 * Math.log10(mag);
      }
    }

    return totalDb;
  }
}
