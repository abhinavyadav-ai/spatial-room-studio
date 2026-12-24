export class StereoBalanceModule {
  private ctx: AudioContext;
  public input: GainNode;
  public output: GainNode;

  private pannerNode: StereoPannerNode;

  // Mid / Side Matrix Nodes
  private splitter: ChannelSplitterNode;
  private merger: ChannelMergerNode;

  private midGainL: GainNode;
  private midGainR: GainNode;
  private sideGainL: GainNode;
  private sideGainR: GainNode;

  private midBus: GainNode;
  private sideBusL: GainNode;
  private sideBusR: GainNode;
  private sideHpfL: BiquadFilterNode;
  private sideHpfR: BiquadFilterNode;

  private bypassGain: GainNode;
  private wetGain: GainNode;
  private isEnabled: boolean = true;

  private balance: number = 0.0; // -1.0 (L) to +1.0 (R)
  private width: number = 1.10;  // 0.5 (50%) to 2.0 (200%), default 1.10 (110%)

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.bypassGain = ctx.createGain();
    this.wetGain = ctx.createGain();

    this.bypassGain.gain.value = 0.0;
    this.wetGain.gain.value = 1.0;

    // Stereo Panner
    this.pannerNode = ctx.createStereoPanner();
    this.pannerNode.pan.value = 0;

    // Mid/Side matrix
    this.splitter = ctx.createChannelSplitter(2);
    this.merger = ctx.createChannelMerger(2);

    this.midGainL = ctx.createGain();
    this.midGainR = ctx.createGain();
    this.sideGainL = ctx.createGain();
    this.sideGainR = ctx.createGain();

    this.midGainL.gain.value = 0.5;
    this.midGainR.gain.value = 0.5;
    this.sideGainL.gain.value = 0.5;
    this.sideGainR.gain.value = -0.5;

    this.midBus = ctx.createGain();
    this.sideBusL = ctx.createGain();
    this.sideBusR = ctx.createGain();

    // 140 Hz High-Pass Filter on Side Channel (Keeps Sub-Bass tightly centered in mono)
    this.sideHpfL = ctx.createBiquadFilter();
    this.sideHpfL.type = 'highpass';
    this.sideHpfL.frequency.value = 140;
    this.sideHpfL.Q.value = 0.707;

    this.sideHpfR = ctx.createBiquadFilter();
    this.sideHpfR.type = 'highpass';
    this.sideHpfR.frequency.value = 140;
    this.sideHpfR.Q.value = 0.707;

    this.midBus.gain.value = 1.0;
    this.sideBusL.gain.value = 1.10;
    this.sideBusR.gain.value = -1.10;

    // Input -> Panner -> Splitter
    this.input.connect(this.pannerNode);
    this.pannerNode.connect(this.splitter);

    // Sum Mid
    this.splitter.connect(this.midGainL, 0);
    this.splitter.connect(this.midGainR, 1);
    this.midGainL.connect(this.midBus);
    this.midGainR.connect(this.midBus);

    // Diff Side (Filtered through 140 Hz HPF for mono low-end clarity)
    this.splitter.connect(this.sideGainL, 0);
    this.splitter.connect(this.sideGainR, 1);
    this.sideGainL.connect(this.sideHpfL);
    this.sideHpfL.connect(this.sideBusL);
    this.sideGainR.connect(this.sideHpfR);
    this.sideHpfR.connect(this.sideBusR);

    // Recombine Mid + Side -> L, Mid - Side -> R
    this.midBus.connect(this.merger, 0, 0);
    this.midBus.connect(this.merger, 0, 1);
    this.sideBusL.connect(this.merger, 0, 0);
    this.sideBusR.connect(this.merger, 0, 1);

    this.merger.connect(this.wetGain);
    this.wetGain.connect(this.output);

    // Bypass
    this.input.connect(this.bypassGain);
    this.bypassGain.connect(this.output);
  }

  public setBalance(balance: number) {
    this.balance = Math.max(-1, Math.min(1, balance));
    if (this.isEnabled) {
      this.pannerNode.pan.setTargetAtTime(this.balance, this.ctx.currentTime, 0.03);
    }
  }

  public getBalance(): number {
    return this.balance;
  }

  public setWidth(width: number) {
    this.width = Math.max(0.0, Math.min(2.0, width));
    if (this.isEnabled) {
      const now = this.ctx.currentTime;
      this.sideBusL.gain.setTargetAtTime(this.width, now, 0.03);
      this.sideBusR.gain.setTargetAtTime(-this.width, now, 0.03);
    }
  }

  public getWidth(): number {
    return this.width;
  }

  public setEnabled(enabled: boolean) {
    this.isEnabled = enabled;
    const now = this.ctx.currentTime;

    if (enabled) {
      this.bypassGain.gain.setTargetAtTime(0.0, now, 0.03);
      this.wetGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.pannerNode.pan.setTargetAtTime(this.balance, now, 0.03);
      this.sideBusL.gain.setTargetAtTime(this.width, now, 0.03);
      this.sideBusR.gain.setTargetAtTime(-this.width, now, 0.03);
    } else {
      this.bypassGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.wetGain.gain.setTargetAtTime(0.0, now, 0.03);
    }
  }

  public getEnabled(): boolean {
    return this.isEnabled;
  }
}
