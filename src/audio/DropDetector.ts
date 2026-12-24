import { StereoBalanceModule } from './modules/StereoBalanceModule';
import { safeSetFilterGain } from './utils/safeAudioParam';
import { bassEdgeGlowController } from '../services/bassEdgeGlowController';

export type DropDetectorState = 'Idle' | 'Build-Up' | 'DROP HIT';

export interface DropDetectorStatus {
  enabled: boolean;
  state: DropDetectorState;
  subBassDbOffset: number;
  stereoBoostPct: number;
}

type DropListener = (status: DropDetectorStatus) => void;

const POLL_INTERVAL_MS = 66; // ~15 Hz
const HISTORY_LEN = 45; // 45 frames @ 15 Hz = 3.0s rolling window
const DROP_COOLDOWN_MS = 8000;
const DROP_HOLD_MS = 7000;

/**
 * Drop-Aware "Live Concert Engineer" Mode.
 * Dormant when OFF (zero intervals or array polling).
 */
export class DropDetector {
  private ctx: AudioContext;
  private analyser: AnalyserNode;
  private subFilter: BiquadFilterNode;
  private stereoBalance: StereoBalanceModule;

  private enabled = false;
  private state: DropDetectorState = 'Idle';
  private timerId: ReturnType<typeof setInterval> | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;

  private subHistory = new Float32Array(HISTORY_LEN);
  private midHistory = new Float32Array(HISTORY_LEN);
  private historyIdx = 0;
  private historyCount = 0;

  private lastDropAt = 0;
  private dropHoldUntil = 0;
  private buildUpHoldUntil = 0;

  private baselineWidth = 1.1;
  private appliedSubDb = 0;
  private appliedStereoBoostPct = 0;
  private listeners: Set<DropListener> = new Set();

  constructor(
    ctx: AudioContext,
    analyser: AnalyserNode,
    subFilter: BiquadFilterNode,
    stereoBalance: StereoBalanceModule
  ) {
    this.ctx = ctx;
    this.analyser = analyser;
    this.subFilter = subFilter;
    this.stereoBalance = stereoBalance;
    this.baselineWidth = stereoBalance.getWidth();
  }

  public getStatus(): DropDetectorStatus {
    return {
      enabled: this.enabled,
      state: this.state,
      subBassDbOffset: this.appliedSubDb,
      stereoBoostPct: this.appliedStereoBoostPct,
    };
  }

  public subscribe(listener: DropListener): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const snap = this.getStatus();
    for (const cb of this.listeners) {
      try {
        cb(snap);
      } catch {}
    }
  }

  public updateBaselineStereoWidth(width: number): void {
    this.baselineWidth = width;
    if (this.enabled && this.state !== 'Idle') {
      this.applyStageDsp(this.state);
    }
  }

  public isRunning(): boolean {
    return this.timerId !== null;
  }

  public setEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    if (next === this.enabled) return;
    this.enabled = next;

    if (!next) {
      if (this.timerId !== null) {
        clearInterval(this.timerId);
        this.timerId = null;
      }
      this.resetHistory();
      this.transitionState('Idle');
      this.notify();
      return;
    }

    // Re-capture baseline width before starting modulation
    this.baselineWidth = this.stereoBalance.getWidth();
    this.resetHistory();
    if (!this.freqData || this.freqData.length !== this.analyser.frequencyBinCount) {
      this.freqData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
    }

    if (this.timerId === null) {
      this.timerId = setInterval(this.pollFrame, POLL_INTERVAL_MS);
    }
    this.notify();
  }

  public dispose(): void {
    this.setEnabled(false);
  }

  private resetHistory(): void {
    this.subHistory.fill(0);
    this.midHistory.fill(0);
    this.historyIdx = 0;
    this.historyCount = 0;
    this.dropHoldUntil = 0;
    this.buildUpHoldUntil = 0;
  }

  private pollFrame = (): void => {
    if (!this.enabled || this.ctx.state !== 'running' || !this.freqData) return;

    this.analyser.getByteFrequencyData(this.freqData);
    const hzPerBin = this.ctx.sampleRate / this.analyser.fftSize;

    const subEnergy = this.bandAverage(this.freqData, 30, 110, hzPerBin);
    const midEnergy = this.bandAverage(this.freqData, 400, 4000, hzPerBin);
    const now = Date.now();

    // Silence guard: drift smoothly back to Idle
    if (subEnergy < 0.015 && midEnergy < 0.015) {
      if (this.state !== 'Idle' && now > this.dropHoldUntil) {
        this.transitionState('Idle');
      }
      return;
    }

    const rollingSubAvg = this.historyAverage(this.subHistory);
    const rollingMidAvg = this.historyAverage(this.midHistory);

    // Push sample into rolling 3s ring buffer
    this.subHistory[this.historyIdx] = subEnergy;
    this.midHistory[this.historyIdx] = midEnergy;
    this.historyIdx = (this.historyIdx + 1) % HISTORY_LEN;
    if (this.historyCount < HISTORY_LEN) {
      this.historyCount++;
    }

    if (this.historyCount < 15) return; // Require ~1s baseline warmup

    // Priority 1: Hold active DROP HIT window cleanly for 7s
    if (this.state === 'DROP HIT') {
      if (now >= this.dropHoldUntil) {
        this.transitionState('Idle');
      }
      return;
    }

    // Priority 2: Beat Drop Detection (> 1.55x rolling sub-bass baseline with 8s cooldown)
    if (
      rollingSubAvg > 0.04 &&
      subEnergy > Math.max(0.18, rollingSubAvg * 1.55) &&
      now - this.lastDropAt >= DROP_COOLDOWN_MS
    ) {
      this.lastDropAt = now;
      this.dropHoldUntil = now + DROP_HOLD_MS;
      this.transitionState('DROP HIT');
      bassEdgeGlowController.triggerDropPulse();
      return;
    }

    // Priority 3: Build-Up Detection (rising mid-highs + receding sub-bass)
    if (midEnergy > rollingMidAvg * 1.2 && subEnergy < rollingSubAvg * 0.85) {
      this.buildUpHoldUntil = now + 1800;
      if (this.state !== 'Build-Up') {
        this.transitionState('Build-Up');
      }
    } else if (this.state === 'Build-Up' && now >= this.buildUpHoldUntil) {
      this.transitionState('Idle');
    }
  };

  private transitionState(next: DropDetectorState): void {
    if (this.state === next) return;
    this.state = next;
    this.applyStageDsp(next);
    this.notify();
  }

  private applyStageDsp(stage: DropDetectorState): void {
    const baseWidth = Math.max(0.5, this.baselineWidth);

    if (stage === 'Build-Up') {
      this.appliedSubDb = -1.5;
      this.appliedStereoBoostPct = -14;
      safeSetFilterGain(this.subFilter, -1.5, this.ctx, 0.12);
      if (this.stereoBalance.getEnabled()) {
        this.stereoBalance.setWidth(Math.max(0.7, baseWidth * 0.86));
      }
      return;
    }

    if (stage === 'DROP HIT') {
      this.appliedSubDb = 3.5;
      this.appliedStereoBoostPct = 25;
      safeSetFilterGain(this.subFilter, 3.5, this.ctx, 0.045);
      if (this.stereoBalance.getEnabled()) {
        this.stereoBalance.setWidth(Math.min(1.85, baseWidth * 1.25));
      }
      return;
    }

    this.appliedSubDb = 0;
    this.appliedStereoBoostPct = 0;
    safeSetFilterGain(this.subFilter, 0, this.ctx, 0.35);
    if (this.stereoBalance.getEnabled()) {
      this.stereoBalance.setWidth(baseWidth);
    }
  }

  private bandAverage(
    bins: Uint8Array<ArrayBuffer>,
    lowHz: number,
    highHz: number,
    hzPerBin: number
  ): number {
    const start = Math.max(1, Math.floor(lowHz / hzPerBin));
    const end = Math.min(bins.length - 1, Math.ceil(highHz / hzPerBin));
    let sum = 0;
    const count = Math.max(1, end - start + 1);
    for (let i = start; i <= end; i++) {
      sum += bins[i];
    }
    return sum / (count * 255);
  }

  private historyAverage(buf: Float32Array): number {
    if (this.historyCount === 0) return 0;
    let sum = 0;
    for (let i = 0; i < this.historyCount; i++) {
      sum += buf[i];
    }
    return sum / this.historyCount;
  }
}
