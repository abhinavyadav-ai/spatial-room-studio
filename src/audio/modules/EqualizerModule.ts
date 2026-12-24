import { safeSetFilterGain, safeSetAudioParam } from '../utils/safeAudioParam';

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export class EqualizerModule {
  private ctx: AudioContext;
  public input: GainNode;
  public output: GainNode;
  private filters: BiquadFilterNode[] = [];
  private bypassGain: GainNode;
  private disconnectTimer?: ReturnType<typeof setTimeout>;
  private connected = true;
  private wetGain: GainNode;
  private isEnabled: boolean = true;
  private bandGains: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.bypassGain = ctx.createGain();
    this.wetGain = ctx.createGain();

    this.bypassGain.gain.value = 0.0;
    this.wetGain.gain.value = 1.0;

    // Create 10 cascaded BiquadFilters
    let prevNode: AudioNode = this.input;

    EQ_FREQUENCIES.forEach((freq, idx) => {
      const filter = ctx.createBiquadFilter();
      filter.frequency.value = freq;

      if (idx === 0) {
        filter.type = 'lowshelf';
      } else if (idx === EQ_FREQUENCIES.length - 1) {
        filter.type = 'highshelf';
      } else {
        filter.type = 'peaking';
        filter.Q.value = 1.4;
      }

      filter.gain.value = 0;
      prevNode.connect(filter);
      prevNode = filter;
      this.filters.push(filter);
    });

    // Connect wet chain to wetGain
    prevNode.connect(this.wetGain);
    this.wetGain.connect(this.output);

    // Connect bypass direct path
    this.input.connect(this.bypassGain);
    this.bypassGain.connect(this.output);
  }

  public setBandGain(index: number, gainDb: number) {
    if (index < 0 || index >= this.filters.length) return;
    const clampedGain = Math.max(-12, Math.min(12, gainDb));
    this.bandGains[index] = clampedGain;

    if (this.isEnabled) {
      safeSetFilterGain(this.filters[index], clampedGain, this.ctx, 0.03);
    }
  }

  public setBands(gains: number[]) {
    gains.forEach((g, idx) => {
      this.setBandGain(idx, g);
    });
  }

  public getBands(): number[] {
    return [...this.bandGains];
  }

  public getFilters(): BiquadFilterNode[] {
    return [...this.filters];
  }

  public setEnabled(enabled: boolean) {
    clearTimeout(this.disconnectTimer);
    this.isEnabled = enabled;

    if (enabled) {
      if (!this.connected) { this.input.connect(this.filters[0]); this.connected = true; }
      safeSetAudioParam(this.bypassGain.gain, 0.0, this.ctx, 0, 1, 0.03);
      safeSetAudioParam(this.wetGain.gain, 1.0, this.ctx, 0, 1, 0.03);
      // Re-apply gains
      this.filters.forEach((filter, idx) => {
        safeSetFilterGain(filter, this.bandGains[idx], this.ctx, 0.03);
      });
    } else {
      safeSetAudioParam(this.bypassGain.gain, 1.0, this.ctx, 0, 1, 0.03);
      safeSetAudioParam(this.wetGain.gain, 0.0, this.ctx, 0, 1, 0.03);
      this.disconnectTimer = setTimeout(() => {
        if (!this.isEnabled && this.connected) {
          this.input.disconnect(this.filters[0]);
          this.connected = false;
        }
      }, 240);
    }
  }

  public getEnabled(): boolean {
    return this.isEnabled;
  }
}
