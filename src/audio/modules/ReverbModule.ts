import type { ReverbType, ReverbParams } from '../../types/spatial';

export class ReverbModule {
  private ctx: AudioContext;
  public input: GainNode;
  public output: GainNode;

  public onStateChange?: () => void;

  private isEnabled: boolean = false;
  private params: ReverbParams = {
    wetLevel: 0.05,
    roomType: 'medium',
  };

  private dryGain: GainNode;
  private wetGain: GainNode;
  private highPassFilter: BiquadFilterNode;
  private preDelayNode: DelayNode;
  private convolver: ConvolverNode;

  // Cached synthetic stereo IR buffers for zero-latency instant switching
  private irBuffers: Record<ReverbType, AudioBuffer | null> = {
    small: null,
    medium: null,
    hall: null,
  };

  constructor(ctx: AudioContext) {
    this.ctx = ctx;

    this.input = ctx.createGain();
    this.output = ctx.createGain();

    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 1.0;

    this.wetGain = ctx.createGain();
    this.wetGain.gain.value = 0.0;

    // 1. High-Pass Filter at 350 Hz to prevent low-end mud
    this.highPassFilter = ctx.createBiquadFilter();
    this.highPassFilter.type = 'highpass';
    this.highPassFilter.frequency.value = 350;
    this.highPassFilter.Q.value = 0.707;

    // 2. Pre-Delay at 18 ms to separate direct transients from reflections
    this.preDelayNode = ctx.createDelay();
    this.preDelayNode.delayTime.value = 0.018;

    // 3. Convolver Node (Impulse responses generated asynchronously on-demand)
    this.convolver = ctx.createConvolver();
    this.convolver.normalize = true;

    // Connect graph:
    // Dry: input -> dryGain -> output
    this.input.connect(this.dryGain);
    this.dryGain.connect(this.output);

    // Wet: input -> highPassFilter -> preDelay -> convolver -> wetGain -> output
    this.input.connect(this.highPassFilter);
    this.highPassFilter.connect(this.preDelayNode);
    this.preDelayNode.connect(this.convolver);
    this.convolver.connect(this.wetGain);
    this.wetGain.connect(this.output);

    // Pre-generate single default stereo IR asynchronously once on startup for zero-glitches
    if (typeof window !== 'undefined') {
      this.ensureImpulseResponses('medium');
    }
  }

  /**
   * Procedural stereo impulse response generation with natural exponential decay
   */
  private generateImpulseResponse(durationSec: number, decayRate: number, hfDamp: number): AudioBuffer {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const buffer = this.ctx.createBuffer(2, length, rate);

    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    // Filter states for simulated frequency-dependent air absorption
    let lastL = 0;
    let lastR = 0;

    for (let i = 0; i < length; i++) {
      const t = i / rate;
      const env = Math.exp(-t * decayRate);

      // Raw noise
      const noiseL = (Math.random() * 2 - 1);
      const noiseR = (Math.random() * 2 - 1);

      // Lowpass smoothing filter that increases with time (simulates HF air damping)
      const dampFactor = Math.min(0.92, hfDamp + t * 0.15);
      lastL = lastL * dampFactor + noiseL * (1 - dampFactor);
      lastR = lastR * dampFactor + noiseR * (1 - dampFactor);

      // Early discrete reflections in first 40ms
      let earlyL = 0;
      let earlyR = 0;
      if (i === Math.floor(rate * 0.007)) earlyL += 0.6;
      if (i === Math.floor(rate * 0.013)) earlyR += 0.55;
      if (i === Math.floor(rate * 0.022)) earlyL += 0.4;
      if (i === Math.floor(rate * 0.029)) earlyR += 0.35;

      const valL = (lastL * env + earlyL) * 0.30;
      const valR = (lastR * env + earlyR) * 0.30;
      left[i] = Number.isFinite(valL) ? Math.max(-0.25, Math.min(0.25, valL)) : 0;
      right[i] = Number.isFinite(valR) ? Math.max(-0.25, Math.min(0.25, valR)) : 0;
    }

    return buffer;
  }

  private isGeneratingIR = false;

  private generateBufferForType(type: ReverbType): AudioBuffer | null {
    try {
      if (type === 'small') return this.generateImpulseResponse(0.85, 4.2, 0.45);
      if (type === 'medium') return this.generateImpulseResponse(1.85, 2.4, 0.55);
      if (type === 'hall') return this.generateImpulseResponse(3.20, 1.4, 0.65);
    } catch (e) {
      console.warn('Failed to generate synthetic impulse response for', type, e);
    }
    return null;
  }

  public ensureImpulseResponses(type?: ReverbType, callback?: () => void) {
    const targetType = type || this.params.roomType;
    if (this.irBuffers[targetType]) {
      if (this.convolver.buffer !== this.irBuffers[targetType]) {
        this.convolver.buffer = this.irBuffers[targetType];
      }
      callback?.();
      return;
    }

    if (this.isGeneratingIR) return;
    this.isGeneratingIR = true;

    const schedule = typeof window !== 'undefined' && 'requestIdleCallback' in window
      ? (cb: () => void) => (window as unknown as { requestIdleCallback: (cb: () => void) => void }).requestIdleCallback(cb)
      : (cb: () => void) => setTimeout(cb, 0);

    schedule(() => {
      if (!this.irBuffers[targetType]) {
        this.irBuffers[targetType] = this.generateBufferForType(targetType);
      }
      if (this.irBuffers[targetType]) {
        this.convolver.buffer = this.irBuffers[targetType];
      }
      this.isGeneratingIR = false;
      callback?.();

      // Defer generating remaining types in background idle turns
      schedule(() => {
        (['small', 'medium', 'hall'] as ReverbType[]).forEach((t) => {
          if (!this.irBuffers[t]) {
            this.irBuffers[t] = this.generateBufferForType(t);
          }
        });
      });
    });
  }

  public setParams(newParams: Partial<ReverbParams>) {
    this.params = { ...this.params, ...newParams };
    const now = this.ctx.currentTime;

    if (newParams.wetLevel !== undefined) {
      const clamped = Math.max(0, Math.min(0.7, newParams.wetLevel));
      const targetWet = this.isEnabled ? clamped : 0.0;
      const targetDry = Math.max(0.3, 1.0 - targetWet * 0.65);
      this.wetGain.gain.setTargetAtTime(targetWet, now, 0.03);
      this.dryGain.gain.setTargetAtTime(targetDry, now, 0.03);
    }

    if (newParams.roomType !== undefined) {
      if (this.irBuffers[newParams.roomType]) {
        this.convolver.buffer = this.irBuffers[newParams.roomType];
      } else if (this.isEnabled) {
        this.ensureImpulseResponses(newParams.roomType);
      }
    }
    this.onStateChange?.();
  }

  public setEnabled(enabled: boolean) {
    this.isEnabled = enabled;
    const now = this.ctx.currentTime;
    const targetWet = enabled ? Math.max(0, Math.min(0.7, this.params.wetLevel)) : 0.0;
    const targetDry = Math.max(0.3, 1.0 - targetWet * 0.65);
    this.wetGain.gain.setTargetAtTime(targetWet, now, 0.03);
    this.dryGain.gain.setTargetAtTime(targetDry, now, 0.03);
    if (enabled && !this.convolver.buffer) {
      this.ensureImpulseResponses();
    }
    this.onStateChange?.();
  }

  public getParams(): ReverbParams {
    return { ...this.params };
  }

  public getEnabled(): boolean {
    return this.isEnabled;
  }
}
