import { audioEngine } from './AudioEngine';

export type CalibrationTestType =
  | 'left'
  | 'right'
  | 'center'
  | 'surround'
  | 'subwoofer'
  | 'full-system'
  | 'sync-click'
  | 'pink-noise';

export interface CalibrationStepInfo {
  stepIndex: number;
  totalSteps: number;
  stepName: string;
  timeRemainingSec: number;
}

export class CalibrationEngine {
  private static instance: CalibrationEngine | null = null;

  // Lazily retrieve AudioContext from audioEngine to prevent circular initialization order issues
  private get ctx(): AudioContext {
    return audioEngine.ctx;
  }

  public activeTest: CalibrationTestType | null = null;
  private isRunning: boolean = false;

  // Active audio nodes for cancellation
  private activeSourceNodes: AudioNode[] = [];
  private activeIntervalId: number | null = null;
  private activeTimeoutId: number | null = null;
  private sweepRafId: number | null = null;

  // Callbacks
  public onFrequencyUpdate: ((hz: number) => void) | null = null;
  public onStepUpdate: ((info: CalibrationStepInfo) => void) | null = null;
  public onComplete: (() => void) | null = null;

  private constructor() {
    // AudioContext accessed lazily via getter
  }

  public static getInstance(): CalibrationEngine {
    if (!CalibrationEngine.instance) {
      CalibrationEngine.instance = new CalibrationEngine();
    }
    return CalibrationEngine.instance;
  }

  /**
   * Generates continuous pink noise buffer using Voss-McCartney algorithm
   */
  private createPinkNoiseBuffer(durationSec: number = 4.0): AudioBuffer {
    const sampleRate = this.ctx.sampleRate;
    const numSamples = Math.floor(durationSec * sampleRate);
    const buffer = this.ctx.createBuffer(2, numSamples, sampleRate);

    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;

      for (let i = 0; i < numSamples; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
        b6 = white * 0.115926;
        // Calibrated to -18 dBFS reference level (~0.125 peak)
        data[i] = pink * 0.08;
      }
    }
    return buffer;
  }

  /**
   * Fires a single 1.2 kHz woodblock impulse for sync click test
   */
  public fireSyncClick(destinationNode: AudioNode = audioEngine.multiOutputRouter.input) {
    audioEngine.ensureContextRunning();
    const now = this.ctx.currentTime;

    // 1. Tonal impulse: 1.2 kHz sine with exponential decay
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(1200, now);
    osc.frequency.exponentialRampToValueAtTime(800, now + 0.025);

    oscGain.gain.setValueAtTime(0.4, now);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);

    osc.connect(oscGain);
    oscGain.connect(destinationNode);

    osc.start(now);
    osc.stop(now + 0.04);

    // 2. Click transient noise burst
    const noiseLen = Math.floor(this.ctx.sampleRate * 0.012);
    const noiseBuf = this.ctx.createBuffer(1, noiseLen, this.ctx.sampleRate);
    const noiseData = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      noiseData[i] = (Math.random() * 2 - 1) * (1 - i / noiseLen);
    }

    const noiseSource = this.ctx.createBufferSource();
    noiseSource.buffer = noiseBuf;

    const noiseFilter = this.ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 2400;
    noiseFilter.Q.value = 2.0;

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(0.25, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.015);

    noiseSource.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(destinationNode);

    noiseSource.start(now);
  }

  /**
   * Starts a chosen calibration test signal
   */
  public startTestSignal(testType: CalibrationTestType) {
    this.stopTestSignal();
    audioEngine.ensureContextRunning();
    this.activeTest = testType;
    this.isRunning = true;

    switch (testType) {
      case 'left':
        this.runPannedTest(-1.0, 'Left Channel Test');
        break;
      case 'right':
        this.runPannedTest(1.0, 'Right Channel Test');
        break;
      case 'center':
        this.runCenterTest();
        break;
      case 'surround':
        this.runSurroundTest();
        break;
      case 'subwoofer':
        this.runSubwooferSweep();
        break;
      case 'sync-click':
        this.runContinuousSyncClicks();
        break;
      case 'pink-noise':
        this.runPinkNoiseReference();
        break;
      case 'full-system':
        this.runFullSystemAutomated();
        break;
    }
  }

  private runPannedTest(pan: number, _name: string) {
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;

    // Pink noise source
    const noiseBuf = this.createPinkNoiseBuffer(6.0);
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    // 440 Hz soft test tone
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 440;

    const oscGain = this.ctx.createGain();
    oscGain.gain.value = 0.06;

    const masterGain = this.ctx.createGain();
    masterGain.gain.value = 1.0;

    noiseSrc.connect(masterGain);
    osc.connect(oscGain);
    oscGain.connect(masterGain);

    masterGain.connect(panner);
    panner.connect(audioEngine.multiOutputRouter.input);

    const now = this.ctx.currentTime;
    noiseSrc.start(now);
    osc.start(now);

    this.activeSourceNodes.push(noiseSrc, osc, oscGain, masterGain, panner);
  }

  private runCenterTest() {
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = 0.0;

    // Mono mid-range pink noise (300 Hz - 4000 Hz)
    const noiseBuf = this.createPinkNoiseBuffer(6.0);
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const hpf = this.ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = 300;

    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 4000;

    noiseSrc.connect(hpf);
    hpf.connect(lpf);
    lpf.connect(panner);
    panner.connect(audioEngine.multiOutputRouter.input);

    noiseSrc.start();
    this.activeSourceNodes.push(noiseSrc, hpf, lpf, panner);
  }

  private runSurroundTest() {
    // Diffused out-of-phase stereo surround sweep
    const noiseBuf = this.createPinkNoiseBuffer(6.0);
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const splitter = this.ctx.createChannelSplitter(2);
    const merger = this.ctx.createChannelMerger(2);

    const inverter = this.ctx.createGain();
    inverter.gain.value = -1.0; // Invert Right channel for out-of-phase L-R surround feel

    const delay = this.ctx.createDelay(0.05);
    delay.delayTime.value = 0.018; // 18ms Haas diffusion

    noiseSrc.connect(splitter);
    splitter.connect(merger, 0, 0); // Left direct
    splitter.connect(delay, 1);
    delay.connect(inverter);
    inverter.connect(merger, 0, 1); // Right inverted + delayed

    merger.connect(audioEngine.multiOutputRouter.input);
    noiseSrc.start();

    this.activeSourceNodes.push(noiseSrc, splitter, merger, inverter, delay);
  }

  private runSubwooferSweep() {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';

    const startFreq = 30;
    const endFreq = 120;
    const sweepDuration = 10.0; // 10 seconds slow log sweep

    const startTime = this.ctx.currentTime;
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + sweepDuration);

    gain.gain.setValueAtTime(0.3, startTime);
    gain.gain.setValueAtTime(0.3, startTime + sweepDuration - 0.5);
    gain.gain.linearRampToValueAtTime(0.001, startTime + sweepDuration);

    osc.connect(gain);
    gain.connect(audioEngine.multiOutputRouter.input);
    osc.start(startTime);
    osc.stop(startTime + sweepDuration);

    this.activeSourceNodes.push(osc, gain);

    // 60fps Frequency ticker
    const tick = () => {
      if (!this.isRunning || this.activeTest !== 'subwoofer') return;
      const elapsed = this.ctx.currentTime - startTime;
      if (elapsed < sweepDuration) {
        // Logarithmic frequency progression
        const progress = elapsed / sweepDuration;
        const currentFreq = Math.round(startFreq * Math.pow(endFreq / startFreq, progress));
        if (this.onFrequencyUpdate) {
          this.onFrequencyUpdate(currentFreq);
        }
        this.sweepRafId = requestAnimationFrame(tick);
      } else {
        if (this.onFrequencyUpdate) this.onFrequencyUpdate(endFreq);
        this.stopTestSignal();
      }
    };
    this.sweepRafId = requestAnimationFrame(tick);
  }

  private runContinuousSyncClicks() {
    // Fire every 800 ms simultaneously
    this.fireSyncClick();
    this.activeIntervalId = window.setInterval(() => {
      this.fireSyncClick();
    }, 800);
  }

  private runPinkNoiseReference() {
    const noiseBuf = this.createPinkNoiseBuffer(8.0);
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    noiseSrc.connect(audioEngine.multiOutputRouter.input);
    noiseSrc.start();
    this.activeSourceNodes.push(noiseSrc);
  }

  private runFullSystemAutomated() {
    const steps = [
      { name: '1. Left Channel Test', type: 'left' as CalibrationTestType, duration: 3000 },
      { name: '2. Center Channel Test', type: 'center' as CalibrationTestType, duration: 3000 },
      { name: '3. Right Channel Test', type: 'right' as CalibrationTestType, duration: 3000 },
      { name: '4. Surround Channel Test', type: 'surround' as CalibrationTestType, duration: 3000 },
      { name: '5. Subwoofer Sweep (30-120 Hz)', type: 'subwoofer' as CalibrationTestType, duration: 6000 },
      { name: '6. Full-Range Reference Noise', type: 'pink-noise' as CalibrationTestType, duration: 4000 },
    ];

    let currentStep = 0;

    const executeStep = () => {
      if (!this.isRunning || this.activeTest !== 'full-system') return;

      if (currentStep >= steps.length) {
        this.stopTestSignal();
        if (this.onComplete) this.onComplete();
        return;
      }

      const step = steps[currentStep];
      if (this.onStepUpdate) {
        this.onStepUpdate({
          stepIndex: currentStep + 1,
          totalSteps: steps.length,
          stepName: step.name,
          timeRemainingSec: Math.round(step.duration / 1000),
        });
      }

      // Stop previous sub-nodes and run step
      this.clearActiveNodes();
      switch (step.type) {
        case 'left':
          this.runPannedTest(-1.0, step.name);
          break;
        case 'right':
          this.runPannedTest(1.0, step.name);
          break;
        case 'center':
          this.runCenterTest();
          break;
        case 'surround':
          this.runSurroundTest();
          break;
        case 'subwoofer':
          this.runSubwooferSweep();
          break;
        case 'pink-noise':
          this.runPinkNoiseReference();
          break;
      }

      currentStep++;
      this.activeTimeoutId = window.setTimeout(executeStep, step.duration);
    };

    executeStep();
  }

  private clearActiveNodes() {
    this.activeSourceNodes.forEach((node) => {
      try {
        if ('stop' in node && typeof (node as unknown as { stop: () => void }).stop === 'function') {
          (node as unknown as { stop: () => void }).stop();
        }
        node.disconnect();
      } catch {
        // ignore
      }
    });
    this.activeSourceNodes = [];
  }

  public stopTestSignal() {
    this.isRunning = false;
    this.activeTest = null;

    if (this.activeIntervalId !== null) {
      clearInterval(this.activeIntervalId);
      this.activeIntervalId = null;
    }

    if (this.activeTimeoutId !== null) {
      clearTimeout(this.activeTimeoutId);
      this.activeTimeoutId = null;
    }

    if (this.sweepRafId !== null) {
      cancelAnimationFrame(this.sweepRafId);
      this.sweepRafId = null;
    }

    this.clearActiveNodes();
  }
}

export const calibrationEngine = CalibrationEngine.getInstance();
