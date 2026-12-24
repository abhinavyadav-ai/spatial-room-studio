import { safeSetFilterGain, safeSetAudioParam } from '../utils/safeAudioParam';

export class VocalModule {
  private ctx: AudioContext;
  public input: GainNode;
  public output: GainNode;

  private vocalPresence: BiquadFilterNode; // 2.8 kHz Q=1.2
  private mudCut: BiquadFilterNode;        // 260 Hz clarity cut

  private bypassGain: GainNode;
  private wetGain: GainNode;
  private isEnabled: boolean = true;
  private amount: number = 0.0; // 0 to 1

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.bypassGain = ctx.createGain();
    this.wetGain = ctx.createGain();

    this.bypassGain.gain.value = 0.0;
    this.wetGain.gain.value = 1.0;

    // 2.8 kHz Vocal Presence Peak (Q=1.2)
    this.vocalPresence = ctx.createBiquadFilter();
    this.vocalPresence.type = 'peaking';
    this.vocalPresence.frequency.value = 2800;
    this.vocalPresence.Q.value = 1.2;
    this.vocalPresence.gain.value = 0;

    // 260 Hz Mud Cut
    this.mudCut = ctx.createBiquadFilter();
    this.mudCut.type = 'peaking';
    this.mudCut.frequency.value = 260;
    this.mudCut.Q.value = 1.4;
    this.mudCut.gain.value = 0;

    this.input.connect(this.mudCut);
    this.mudCut.connect(this.vocalPresence);
    this.vocalPresence.connect(this.wetGain);
    this.wetGain.connect(this.output);

    this.input.connect(this.bypassGain);
    this.bypassGain.connect(this.output);

    this.applyAmount();
  }

  public setAmount(amount: number) {
    if (!Number.isFinite(amount)) return;
    this.amount = Math.max(0, Math.min(1, amount));
    this.applyAmount();
  }

  public getAmount(): number {
    return this.amount;
  }

  private applyAmount() {
    if (!this.isEnabled) return;
    const presenceGain = Number.isFinite(this.amount) ? this.amount * 6.5 : 0.0;
    const cutGain = Number.isFinite(this.amount) ? -this.amount * 2.5 : 0.0;

    safeSetFilterGain(this.vocalPresence, presenceGain, this.ctx, 0.015);
    safeSetFilterGain(this.mudCut, cutGain, this.ctx, 0.015);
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
      safeSetFilterGain(this.vocalPresence, 0, this.ctx, 0.015);
      safeSetFilterGain(this.mudCut, 0, this.ctx, 0.015);
    }
  }

  public getEnabled(): boolean {
    return this.isEnabled;
  }
}
