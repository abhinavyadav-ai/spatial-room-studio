export type SoundscapeType = 'rain' | 'fireplace' | 'vinyl' | 'deepSpace';

export interface SoundscapeVolumes {
  rain: number;
  fireplace: number;
  vinyl: number;
  deepSpace: number;
}

const STORAGE_KEY_VOLUMES = 'spatial_soundscape_volumes';
const STORAGE_KEY_MUTED = 'spatial_soundscape_muted';

export class SoundscapeModule {
  public ctx: AudioContext;
  public output: GainNode;

  private masterGain: GainNode;
  private isMuted: boolean = false;
  private volumes: SoundscapeVolumes = {
    rain: 0,
    fireplace: 0,
    vinyl: 0,
    deepSpace: 0,
  };

  // Channel Gain Nodes
  private gains: Record<SoundscapeType, GainNode>;

  // Source nodes & LFOs
  private isRunning: boolean = false;
  private sources: AudioNode[] = [];

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.output = ctx.createGain();
    this.masterGain = ctx.createGain();
    this.masterGain.connect(this.output);

    this.gains = {
      rain: ctx.createGain(),
      fireplace: ctx.createGain(),
      vinyl: ctx.createGain(),
      deepSpace: ctx.createGain(),
    };

    // Load persisted settings
    this.loadSettings();

    // Set initial gains
    for (const [key, gainNode] of Object.entries(this.gains) as [SoundscapeType, GainNode][]) {
      gainNode.gain.value = this.volumes[key];
      gainNode.connect(this.masterGain);
    }

    this.masterGain.gain.value = this.isMuted ? 0 : 1;
  }

  private loadSettings() {
    try {
      const savedVols = localStorage.getItem(STORAGE_KEY_VOLUMES);
      if (savedVols) {
        const parsed = JSON.parse(savedVols);
        this.volumes = {
          rain: typeof parsed.rain === 'number' ? parsed.rain : 0,
          fireplace: typeof parsed.fireplace === 'number' ? parsed.fireplace : 0,
          vinyl: typeof parsed.vinyl === 'number' ? parsed.vinyl : 0,
          deepSpace: typeof parsed.deepSpace === 'number' ? parsed.deepSpace : 0,
        };
      }
      const savedMute = localStorage.getItem(STORAGE_KEY_MUTED);
      if (savedMute !== null) {
        this.isMuted = savedMute === 'true';
      }
    } catch {
      // safe fallback
    }
  }

  private saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY_VOLUMES, JSON.stringify(this.volumes));
      localStorage.setItem(STORAGE_KEY_MUTED, String(this.isMuted));
    } catch {}
  }

  /**
   * Initializes procedural Web Audio synthesis graph
   */
  public start() {
    if (this.isRunning) return;
    this.isRunning = true;

    try {
      // 1. Soft Rain: Looped pink noise -> 1.2 kHz bandpass -> slow 0.15 Hz swell LFO
      const pinkBuffer = this.generatePinkNoise(5.0);
      const rainSource = this.ctx.createBufferSource();
      rainSource.buffer = pinkBuffer;
      rainSource.loop = true;

      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1200;
      rainFilter.Q.value = 0.8;

      const rainSwellGain = this.ctx.createGain();
      rainSwellGain.gain.value = 0.85;

      const rainLfo = this.ctx.createOscillator();
      rainLfo.frequency.value = 0.15; // slow gentle swell
      const rainLfoGain = this.ctx.createGain();
      rainLfoGain.gain.value = 0.15;
      rainLfo.connect(rainLfoGain);
      rainLfoGain.connect(rainSwellGain.gain);

      rainSource.connect(rainFilter);
      rainFilter.connect(rainSwellGain);
      rainSwellGain.connect(this.gains.rain);

      rainLfo.start();
      rainSource.start();
      this.sources.push(rainSource, rainLfo);

      // 2. Cozy Fireplace: Low-frequency brown rumble (<140 Hz) + randomized crackle impulses
      const brownBuffer = this.generateBrownNoise(5.0);
      const fireRumbleSource = this.ctx.createBufferSource();
      fireRumbleSource.buffer = brownBuffer;
      fireRumbleSource.loop = true;

      const fireFilter = this.ctx.createBiquadFilter();
      fireFilter.type = 'lowpass';
      fireFilter.frequency.value = 140;
      fireFilter.Q.value = 1.0;

      fireRumbleSource.connect(fireFilter);
      fireFilter.connect(this.gains.fireplace);
      fireRumbleSource.start();
      this.sources.push(fireRumbleSource);

      const crackleBuffer = this.generateCrackleNoise(5.0, 0.0012, 0.65);
      const fireCrackleSource = this.ctx.createBufferSource();
      fireCrackleSource.buffer = crackleBuffer;
      fireCrackleSource.loop = true;

      const crackleFilter = this.ctx.createBiquadFilter();
      crackleFilter.type = 'bandpass';
      crackleFilter.frequency.value = 2400;
      crackleFilter.Q.value = 1.8;

      fireCrackleSource.connect(crackleFilter);
      crackleFilter.connect(this.gains.fireplace);
      fireCrackleSource.start();
      this.sources.push(fireCrackleSource);

      // 3. Lo-Fi Vinyl Crackle: Subtle highpass white hiss + gentle dust pops
      const whiteBuffer = this.generateWhiteNoise(4.0);
      const vinylHissSource = this.ctx.createBufferSource();
      vinylHissSource.buffer = whiteBuffer;
      vinylHissSource.loop = true;

      const vinylHissFilter = this.ctx.createBiquadFilter();
      vinylHissFilter.type = 'highpass';
      vinylHissFilter.frequency.value = 2800;

      const vinylHissAtten = this.ctx.createGain();
      vinylHissAtten.gain.value = 0.25;

      vinylHissSource.connect(vinylHissFilter);
      vinylHissFilter.connect(vinylHissAtten);
      vinylHissAtten.connect(this.gains.vinyl);
      vinylHissSource.start();
      this.sources.push(vinylHissSource);

      const vinylPopBuffer = this.generateCrackleNoise(4.0, 0.0004, 0.45);
      const vinylPopSource = this.ctx.createBufferSource();
      vinylPopSource.buffer = vinylPopBuffer;
      vinylPopSource.loop = true;

      const vinylPopFilter = this.ctx.createBiquadFilter();
      vinylPopFilter.type = 'bandpass';
      vinylPopFilter.frequency.value = 1600;
      vinylPopFilter.Q.value = 2.5;

      vinylPopSource.connect(vinylPopFilter);
      vinylPopFilter.connect(this.gains.vinyl);
      vinylPopSource.start();
      this.sources.push(vinylPopSource);

      // 4. Deep Space / Brown Noise: Resonant drone (68 Hz, Q=3.0) + gentle 0.04 Hz filter sweep
      const spaceSource = this.ctx.createBufferSource();
      spaceSource.buffer = brownBuffer;
      spaceSource.loop = true;

      const spaceFilter = this.ctx.createBiquadFilter();
      spaceFilter.type = 'bandpass';
      spaceFilter.frequency.value = 75;
      spaceFilter.Q.value = 2.8;

      const spaceLfo = this.ctx.createOscillator();
      spaceLfo.frequency.value = 0.04; // slow cosmic cycle
      const spaceLfoGain = this.ctx.createGain();
      spaceLfoGain.gain.value = 18; // sweep between ~57 Hz and 93 Hz
      spaceLfo.connect(spaceLfoGain);
      spaceLfoGain.connect(spaceFilter.frequency);

      spaceSource.connect(spaceFilter);
      spaceFilter.connect(this.gains.deepSpace);

      spaceLfo.start();
      spaceSource.start();
      this.sources.push(spaceSource, spaceLfo);
    } catch (e) {
      console.warn('Could not start soundscape audio graph:', e);
    }
  }

  public stop() {
    this.isRunning = false;
    for (const src of this.sources) {
      try {
        if ('stop' in src && typeof (src as AudioScheduledSourceNode).stop === 'function') {
          (src as AudioScheduledSourceNode).stop();
        }
        src.disconnect();
      } catch {}
    }
    this.sources = [];
  }

  public setVolume(type: SoundscapeType, volume: number) {
    if (!this.isRunning && volume > 0) {
      this.start();
    }
    const clamped = Math.max(0, Math.min(1.0, volume));
    this.volumes[type] = clamped;
    const now = this.ctx.currentTime;
    this.gains[type].gain.setTargetAtTime(clamped, now, 0.03);
    this.saveSettings();
  }

  public setMasterMute(muted: boolean) {
    this.isMuted = muted;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(muted ? 0.0 : 1.0, now, 0.03);
    this.saveSettings();
  }

  public toggleMasterMute(): boolean {
    this.setMasterMute(!this.isMuted);
    return this.isMuted;
  }

  public getVolumes(): SoundscapeVolumes {
    return { ...this.volumes };
  }

  public getIsMuted(): boolean {
    return this.isMuted;
  }

  public isAnyActive(): boolean {
    return !this.isMuted && Object.values(this.volumes).some((v) => v > 0);
  }

  // --- Procedural Noise Generators ---

  private generatePinkNoise(durationSec: number): AudioBuffer {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const buffer = this.ctx.createBuffer(2, length, rate);

    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.12;
        b6 = white * 0.115926;
      }
    }
    return buffer;
  }

  private generateBrownNoise(durationSec: number): AudioBuffer {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const buffer = this.ctx.createBuffer(2, length, rate);

    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      let lastOut = 0.0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = data[i];
        data[i] *= 3.2; // Gain normalization
      }
    }
    return buffer;
  }

  private generateWhiteNoise(durationSec: number): AudioBuffer {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const buffer = this.ctx.createBuffer(2, length, rate);

    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.15;
      }
    }
    return buffer;
  }

  private generateCrackleNoise(durationSec: number, density: number, amp: number): AudioBuffer {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const buffer = this.ctx.createBuffer(2, length, rate);

    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      for (let i = 0; i < length; i++) {
        if (Math.random() < density) {
          const val = (Math.random() * 2 - 1) * amp;
          data[i] = val;
          if (i + 1 < length) data[i + 1] = val * -0.6;
          if (i + 2 < length) data[i + 2] = val * 0.25;
        } else {
          data[i] = 0;
        }
      }
    }
    return buffer;
  }
}
