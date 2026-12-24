import { safeSetFilterGain, safeSetAudioParam } from '../utils/safeAudioParam';

export class TrebleModule {
  private ctx: AudioContext;
  public input: GainNode;
  public output: GainNode;

  private highShelf: BiquadFilterNode;
  private airShelf: BiquadFilterNode;

  private bypassGain: GainNode;
  private wetGain: GainNode;
  private isEnabled: boolean = true;
  private amount: number = 0.0; // 0.0 to 1.0 normalized or dB

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.bypassGain = ctx.createGain();
    this.wetGain = ctx.createGain();

    this.bypassGain.gain.value = 0.0;
    this.wetGain.gain.value = 1.0;

    // 10kHz Treble Air High-Shelf (Clarity & Brilliance)
    this.highShelf = ctx.createBiquadFilter();
    this.highShelf.type = 'highshelf';
    this.highShelf.frequency.value = 10000;
    this.highShelf.gain.value = 0;

    // 14kHz Extreme Air Presence Shelf
    this.airShelf = ctx.createBiquadFilter();
    this.airShelf.type = 'highshelf';
    this.airShelf.frequency.value = 14000;
    this.airShelf.gain.value = 0;

    this.input.connect(this.highShelf);
    this.highShelf.connect(this.airShelf);
    this.airShelf.connect(this.wetGain);
    this.wetGain.connect(this.output);

    this.input.connect(this.bypassGain);
    this.bypassGain.connect(this.output);

    this.applyAmount();
  }

  public setAmount(amount: number) {
    if (!Number.isFinite(amount)) return;
    this.amount = amount;
    this.applyAmount();
  }

  public getAmount(): number {
    return this.amount;
  }

  public getBoostDb(): number {
    if (!Number.isFinite(this.amount)) return 0.0;
    // If amount is within [-1.0, 1.0], scale by 6.0 dB to match store and UI
    if (Math.abs(this.amount) <= 1.0) {
      return this.amount * 6.0;
    }
    return Math.max(-6, Math.min(6, this.amount));
  }

  private applyAmount() {
    if (!this.isEnabled) return;
    const boostDb = this.getBoostDb();
    safeSetFilterGain(this.highShelf, boostDb, this.ctx, 0.015);
    safeSetFilterGain(this.airShelf, boostDb * 0.85, this.ctx, 0.015);
  }

  public setEnabled(enabled: boolean) {
    this.isEnabled = enabled;
    if (enabled) {
      safeSetAudioParam(this.bypassGain.gain, 0.0, this.ctx, 0, 1, 0.015);
      safeSetAudioParam(this.wetGain.gain, 1.0, this.ctx, 0, 1, 0.015);
      this.applyAmount();
    } else {
      safeSetAudioParam(this.bypassGain.gain, 1.0, this.ctx, 0, 1, 0.015);
      safeSetAudioParam(this.wetGain.gain, 0.0, this.ctx, 0, 1, 0.015);
      safeSetFilterGain(this.highShelf, 0, this.ctx, 0.015);
      safeSetFilterGain(this.airShelf, 0, this.ctx, 0.015);
    }
  }

  public getEnabled(): boolean {
    return this.isEnabled;
  }
}
