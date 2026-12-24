import type { StemType } from './StemMixerEngine';

export class StemDSPMatrix {
  public ctx: AudioContext;
  public input: GainNode;
  public output: GainNode;

  // Dry & Wet Bypass Routing
  public dryGain: GainNode;
  public wetGain: GainNode;
  public stemBypass: boolean = true;
  private isWetConnected: boolean = false;
  private wetDisconnectTimer: number | null = null;

  // Mid / Side Split Nodes
  private splitter: ChannelSplitterNode;
  private midGainL: GainNode;
  private midGainR: GainNode;
  private midSum: GainNode;

  private sideGainL: GainNode;
  private sideGainR: GainNode;
  private sideSum: GainNode;

  // Stem 1: Bass (< 145 Hz 2nd-order Lowpass Q=0.707)
  private bassFilter: BiquadFilterNode;
  public gainBass: GainNode;

  // Stem 2: Vocals (Cascaded HPF 280 Hz + LPF 4200 Hz + Vocal Presence Boost Peaking 2.5 kHz)
  private vocalHpf: BiquadFilterNode;
  private vocalLpf: BiquadFilterNode;
  private vocalPresence: BiquadFilterNode;
  public gainVocals: GainNode;

  // Stem 3: Drums (Punch peaking 110 Hz + Snap highshelf 5.5 kHz)
  private drumPunch: BiquadFilterNode;
  private drumSnap: BiquadFilterNode;
  public gainDrums: GainNode;

  // Stem 4: Instruments / Other (Side stereo HPF 160 Hz + warm harmonic peaking 800 Hz)
  private otherHpf: BiquadFilterNode;
  private otherWarmth: BiquadFilterNode;
  public gainOther: GainNode;

  // Recombination Nodes (OutL = Mid + Side, OutR = Mid - Side)
  private midOut: GainNode;
  private sumL: GainNode;
  private sideInvert: GainNode;
  private sumR: GainNode;
  private merger: ChannelMergerNode;

  // Headroom & Safety Limiter (-2.5 dB)
  private stemLimiter: DynamicsCompressorNode;

  // Stem Analysers for UI RMS VU meters
  public analysers: Record<StemType, AnalyserNode>;

  // Current Gain Target Values (0.0 to 1.5)
  private stemGainsMap: Record<StemType, number> = {
    vocals: 1.0,
    drums: 1.0,
    bass: 1.0,
    other: 1.0,
  };

  private stemMutedMap: Record<StemType, boolean> = {
    vocals: false,
    drums: false,
    bass: false,
    other: false,
  };

  private stemSoloedMap: Record<StemType, boolean> = {
    vocals: false,
    drums: false,
    bass: false,
    other: false,
  };

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();

    // 1. Dry & Wet routing for zero-loss bit-perfect bypass
    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 1.0;
    this.wetGain = ctx.createGain();
    this.wetGain.gain.value = 0.0;

    this.input.connect(this.dryGain);
    this.dryGain.connect(this.output);

    this.input.connect(this.wetGain);

    // 2. Mid / Side separation (lazy-connected only when stems deviate from 100% Full Mix)
    this.splitter = ctx.createChannelSplitter(2);

    // Mid = 0.5 * (L + R)
    this.midGainL = ctx.createGain();
    this.midGainL.gain.value = 0.5;
    this.midGainR = ctx.createGain();
    this.midGainR.gain.value = 0.5;
    this.midSum = ctx.createGain();

    this.splitter.connect(this.midGainL, 0);
    this.splitter.connect(this.midGainR, 1);
    this.midGainL.connect(this.midSum);
    this.midGainR.connect(this.midSum);

    // Side = 0.5 * (L - R)
    this.sideGainL = ctx.createGain();
    this.sideGainL.gain.value = 0.5;
    this.sideGainR = ctx.createGain();
    this.sideGainR.gain.value = -0.5;
    this.sideSum = ctx.createGain();

    this.splitter.connect(this.sideGainL, 0);
    this.splitter.connect(this.sideGainR, 1);
    this.sideGainL.connect(this.sideSum);
    this.sideGainR.connect(this.sideSum);

    // 3. STEM 1: BASS (Mono Mid -> 2nd-order Lowpass at 145 Hz, Q=0.707)
    this.bassFilter = ctx.createBiquadFilter();
    this.bassFilter.type = 'lowpass';
    this.bassFilter.frequency.value = 145;
    this.bassFilter.Q.value = 0.707;
    this.gainBass = ctx.createGain();
    this.gainBass.gain.value = 1.0;

    this.midSum.connect(this.bassFilter);
    this.bassFilter.connect(this.gainBass);

    // 4. STEM 2: VOCALS (Center Mid -> Cascaded HPF 280 Hz + LPF 4200 Hz + Vocal Presence Boost Peaking 2.5 kHz)
    this.vocalHpf = ctx.createBiquadFilter();
    this.vocalHpf.type = 'highpass';
    this.vocalHpf.frequency.value = 280;
    this.vocalHpf.Q.value = 0.707;

    this.vocalLpf = ctx.createBiquadFilter();
    this.vocalLpf.type = 'lowpass';
    this.vocalLpf.frequency.value = 4200;
    this.vocalLpf.Q.value = 0.707;

    this.vocalPresence = ctx.createBiquadFilter();
    this.vocalPresence.type = 'peaking';
    this.vocalPresence.frequency.value = 2500;
    this.vocalPresence.gain.value = 2.5;
    this.vocalPresence.Q.value = 1.0;

    this.gainVocals = ctx.createGain();
    this.gainVocals.gain.value = 1.0;

    this.midSum.connect(this.vocalHpf);
    this.vocalHpf.connect(this.vocalLpf);
    this.vocalLpf.connect(this.vocalPresence);
    this.vocalPresence.connect(this.gainVocals);

    // 5. STEM 3: DRUMS (Split transient punch: peaking 110 Hz Q=1.2 + highshelf 5500 Hz snap)
    this.drumPunch = ctx.createBiquadFilter();
    this.drumPunch.type = 'peaking';
    this.drumPunch.frequency.value = 110;
    this.drumPunch.gain.value = 5.0;
    this.drumPunch.Q.value = 1.2;

    this.drumSnap = ctx.createBiquadFilter();
    this.drumSnap.type = 'highshelf';
    this.drumSnap.frequency.value = 5500;
    this.drumSnap.gain.value = 3.5;

    this.gainDrums = ctx.createGain();
    this.gainDrums.gain.value = 1.0;

    this.midSum.connect(this.drumPunch);
    this.midSum.connect(this.drumSnap);
    this.drumPunch.connect(this.gainDrums);
    this.drumSnap.connect(this.gainDrums);

    // 6. STEM 4: INSTRUMENTS / OTHER (Side stereo HPF 160 Hz + warm harmonic bed peaking 800 Hz)
    this.otherHpf = ctx.createBiquadFilter();
    this.otherHpf.type = 'highpass';
    this.otherHpf.frequency.value = 160;
    this.otherHpf.Q.value = 0.707;

    this.otherWarmth = ctx.createBiquadFilter();
    this.otherWarmth.type = 'peaking';
    this.otherWarmth.frequency.value = 800;
    this.otherWarmth.gain.value = 1.5;
    this.otherWarmth.Q.value = 0.8;

    this.gainOther = ctx.createGain();
    this.gainOther.gain.value = 1.0;

    this.sideSum.connect(this.otherHpf);
    this.otherHpf.connect(this.otherWarmth);
    this.otherWarmth.connect(this.gainOther);

    // 7. Analysers for VU meters
    this.analysers = {
      vocals: ctx.createAnalyser(),
      drums: ctx.createAnalyser(),
      bass: ctx.createAnalyser(),
      other: ctx.createAnalyser(),
    };
    for (const key of Object.keys(this.analysers) as StemType[]) {
      this.analysers[key].fftSize = 256;
      this.analysers[key].smoothingTimeConstant = 0.5;
    }

    this.gainVocals.connect(this.analysers.vocals);
    this.gainDrums.connect(this.analysers.drums);
    this.gainBass.connect(this.analysers.bass);
    this.gainOther.connect(this.analysers.other);

    // 8. Stereo Recombination (OutL = Mid + Side, OutR = Mid - Side)
    this.midOut = ctx.createGain();
    this.gainBass.connect(this.midOut);
    this.gainVocals.connect(this.midOut);
    this.gainDrums.connect(this.midOut);

    this.sumL = ctx.createGain();
    this.sumR = ctx.createGain();
    this.sideInvert = ctx.createGain();
    this.sideInvert.gain.value = -1.0;

    // OutL = Mid + Side
    this.midOut.connect(this.sumL);
    this.gainOther.connect(this.sumL);

    // OutR = Mid - Side
    this.midOut.connect(this.sumR);
    this.gainOther.connect(this.sideInvert);
    this.sideInvert.connect(this.sumR);

    this.merger = ctx.createChannelMerger(2);
    this.sumL.connect(this.merger, 0, 0);
    this.sumR.connect(this.merger, 0, 1);

    // 9. Headroom Compressor / Safety Limiter (-2.5 dB)
    this.stemLimiter = ctx.createDynamicsCompressor();
    this.stemLimiter.threshold.value = -2.5;
    this.stemLimiter.knee.value = 6.0;
    this.stemLimiter.ratio.value = 16.0;
    this.stemLimiter.attack.value = 0.003;
    this.stemLimiter.release.value = 0.1;

    this.merger.connect(this.stemLimiter);
    this.stemLimiter.connect(this.output);
  }

  public setStemGain(type: StemType, volume: number): void {
    this.stemGainsMap[type] = Math.max(0, Math.min(1.5, volume));
    this.recomputeGains();
  }

  public setStemMute(type: StemType, muted: boolean): void {
    this.stemMutedMap[type] = muted;
    this.recomputeGains();
  }

  public setStemSolo(type: StemType, soloed: boolean): void {
    this.stemSoloedMap[type] = soloed;
    this.recomputeGains();
  }

  public setBypass(bypass: boolean): void {
    this.stemBypass = bypass;
    const now = this.ctx.currentTime;
    if (this.wetDisconnectTimer !== null) {
      clearTimeout(this.wetDisconnectTimer);
      this.wetDisconnectTimer = null;
    }

    if (bypass) {
      this.dryGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.wetGain.gain.setTargetAtTime(0.0, now, 0.03);
      if (this.isWetConnected && typeof window !== 'undefined') {
        this.wetDisconnectTimer = window.setTimeout(() => {
          this.wetDisconnectTimer = null;
          if (this.stemBypass && this.isWetConnected) {
            try {
              this.wetGain.disconnect(this.splitter);
            } catch {}
            this.isWetConnected = false;
          }
        }, 65);
      }
    } else {
      if (!this.isWetConnected) {
        try {
          this.wetGain.connect(this.splitter);
          this.isWetConnected = true;
        } catch {}
      }
      this.dryGain.gain.setTargetAtTime(0.0, now, 0.03);
      this.wetGain.gain.setTargetAtTime(1.0, now, 0.03);
    }
  }

  private recomputeGains(): void {
    const hasAnySolo = Object.values(this.stemSoloedMap).some(Boolean);
    const now = this.ctx.currentTime;

    const stemTypes: StemType[] = ['vocals', 'drums', 'bass', 'other'];
    const gainNodes: Record<StemType, GainNode> = {
      vocals: this.gainVocals,
      drums: this.gainDrums,
      bass: this.gainBass,
      other: this.gainOther,
    };

    let allDefault = true;
    for (const stem of stemTypes) {
      let targetGain = this.stemGainsMap[stem];
      if (this.stemMutedMap[stem]) {
        targetGain = 0.0;
      } else if (hasAnySolo) {
        targetGain = this.stemSoloedMap[stem] ? this.stemGainsMap[stem] : 0.0;
      }

      if (Math.abs(targetGain - 1.0) > 0.001) allDefault = false;
      gainNodes[stem].gain.setTargetAtTime(targetGain, now, 0.03);
    }

    // Auto-bypass if all 4 stems are un-muted, un-soloed, and at exactly 1.0
    if (allDefault && !hasAnySolo && !Object.values(this.stemMutedMap).some(Boolean)) {
      this.setBypass(true);
    } else {
      this.setBypass(false);
    }
  }

  public getStemRms(type: StemType): number {
    const a = this.analysers[type];
    if (!a) return 0;
    const data = new Uint8Array(a.frequencyBinCount);
    a.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128;
      sum += v * v;
    }
    return Math.sqrt(sum / data.length);
  }
}
