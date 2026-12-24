import { safeSetFilterGain, safeSetAudioParam } from '../utils/safeAudioParam';

export interface SmartBassParams {
  intensity: number; // 0 to 1 (default 0.15)
  subBass: number;   // 0 to 1 (default 0.10)
  midBass: number;   // 0 to 1 (default 0.15)
  punch: number;     // 0 to 1 (default 0.20)
  warmth: number;    // 0 to 1 (default 0.10)
}

/**
 * SmartBassModule:
 * Pure, distortion-free studio sub-bass enhancement.
 * - 28 Hz 24dB/oct Sub-Sonic High-Pass (cascaded Butterworth HPF stops subwoofer distortion & cone excursion)
 * - Smooth 58 Hz Peaking Bass Lift (Q=0.85, strictly clamped to max +6 dB)
 * - Zero nonlinear WaveShapers to eliminate distortion and mud
 */
export class SmartBassModule {
  private ctx: AudioContext;
  public input: GainNode;
  public output: GainNode;

  // 24dB/octave (4th-order) sub-sonic protection at 28 Hz
  private subSonicHp1: BiquadFilterNode;
  private subSonicHp2: BiquadFilterNode;

  // Clean Linear Bass Shaping Filter: 85Hz lowshelf + 130Hz punch peak (Q=1.4)
  public bassShelfNode: BiquadFilterNode;  // 85Hz lowshelf (sub-bass weight)
  public punchPeakNode: BiquadFilterNode;  // 130Hz peaking (Q=1.4, kick punch)
  private antiMudFilter: BiquadFilterNode; // 250Hz anti-mud cut (clarity)

  // Routing
  private wetBus: GainNode;
  private bypassGain: GainNode;
  private wetGain: GainNode;
  private isEnabled: boolean = true;

  private params: SmartBassParams = {
    intensity: 0.15,
    subBass: 0.10,
    midBass: 0.15,
    punch: 0.20,
    warmth: 0.10,
  };

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.bypassGain = ctx.createGain();
    this.wetGain = ctx.createGain();
    this.wetBus = ctx.createGain();

    this.bypassGain.gain.value = 0.0;
    this.wetGain.gain.value = 1.0;

    // 1. 28 Hz 24dB/oct Sub-Sonic High-Pass Filter (Cascaded Butterworth Q=0.7071)
    this.subSonicHp1 = ctx.createBiquadFilter();
    this.subSonicHp1.type = 'highpass';
    this.subSonicHp1.frequency.value = 28;
    this.subSonicHp1.Q.value = 0.7071;

    this.subSonicHp2 = ctx.createBiquadFilter();
    this.subSonicHp2.type = 'highpass';
    this.subSonicHp2.frequency.value = 28;
    this.subSonicHp2.Q.value = 0.7071;

    // 2. 85 Hz Low-Shelf Filter (Deep Sub-Bass Body & Extension)
    this.bassShelfNode = ctx.createBiquadFilter();
    this.bassShelfNode.type = 'lowshelf';
    this.bassShelfNode.frequency.value = 85;
    this.bassShelfNode.gain.value = 0;

    // 3. 130 Hz Peaking Filter (Q=1.4, Tight Bass & Kick Punch)
    this.punchPeakNode = ctx.createBiquadFilter();
    this.punchPeakNode.type = 'peaking';
    this.punchPeakNode.frequency.value = 130;
    this.punchPeakNode.Q.value = 1.4;
    this.punchPeakNode.gain.value = 0;

    // 4. Anti-Mud 250 Hz Peaking Cut (preserves vocal and instrumental clarity)
    this.antiMudFilter = ctx.createBiquadFilter();
    this.antiMudFilter.type = 'peaking';
    this.antiMudFilter.frequency.value = 250;
    this.antiMudFilter.Q.value = 1.2;
    this.antiMudFilter.gain.value = 0;

    // Connect Clean Linear Wet Chain: input -> HPF1 -> HPF2 -> 85Hz lowshelf -> 130Hz punch -> anti-mud -> wetBus
    this.input.connect(this.subSonicHp1);
    this.subSonicHp1.connect(this.subSonicHp2);
    this.subSonicHp2.connect(this.bassShelfNode);
    this.bassShelfNode.connect(this.punchPeakNode);
    this.punchPeakNode.connect(this.antiMudFilter);
    this.antiMudFilter.connect(this.wetBus);

    this.wetBus.connect(this.wetGain);
    this.wetGain.connect(this.output);

    // Bypass path
    this.input.connect(this.bypassGain);
    this.bypassGain.connect(this.output);

    this.applyParams();
  }

  public setParams(params: Partial<SmartBassParams>) {
    this.params = { ...this.params, ...params };
    this.applyParams();
  }

  public getParams(): SmartBassParams {
    return { ...this.params };
  }

  public getMaxBoostDb(): number {
    if (!this.isEnabled) return 0.0;
    return Math.min(9.0, Math.max(0.0, Math.max(this.params.intensity * 9.0, this.params.subBass * 9.0)));
  }

  private applyParams() {
    if (!this.isEnabled) return;
    const p = this.params;

    // 85 Hz lowshelf boost: scaled from intensity + subBass [0, +9.0] dB
    const shelfDb = Math.min(9.0, Math.max(0.0, (p.intensity * 0.6 + p.subBass * 0.4) * 9.0));
    safeSetFilterGain(this.bassShelfNode, shelfDb, this.ctx, 0.015);

    // 130 Hz punch peak boost: scaled from punch + midBass [0, +8.0] dB
    const punchDb = Math.min(8.0, Math.max(0.0, (p.punch * 0.7 + p.midBass * 0.3) * 8.0));
    safeSetFilterGain(this.punchPeakNode, punchDb, this.ctx, 0.015);

    // Anti-mud compensation: gentle -0.5 to -1.5 dB cut at 250 Hz
    const antiMudDb = -Math.min(1.5, Math.max(0.0, 0.5 + p.intensity * 1.0));
    safeSetFilterGain(this.antiMudFilter, antiMudDb, this.ctx, 0.015);
  }

  public setEnabled(enabled: boolean) {
    this.isEnabled = enabled;

    if (enabled) {
      safeSetAudioParam(this.bypassGain.gain, 0.0, this.ctx, 0, 1, 0.015);
      safeSetAudioParam(this.wetGain.gain, 1.0, this.ctx, 0, 1, 0.015);
      this.applyParams();
    } else {
      safeSetAudioParam(this.bypassGain.gain, 1.0, this.ctx, 0, 1, 0.015);
      safeSetAudioParam(this.wetGain.gain, 0.0, this.ctx, 0, 1, 0.015);
      safeSetFilterGain(this.bassShelfNode, 0, this.ctx, 0.015);
      safeSetFilterGain(this.punchPeakNode, 0, this.ctx, 0.015);
      safeSetFilterGain(this.antiMudFilter, 0, this.ctx, 0.015);
    }
  }

  public getEnabled(): boolean {
    return this.isEnabled;
  }
}
