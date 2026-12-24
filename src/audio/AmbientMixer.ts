export type AmbientLayerId = 'rain' | 'fireplace' | 'vinyl' | 'nightWind' | 'binaural40';

export type AmbientLayerVolumes = Record<AmbientLayerId, number>;

const STORAGE_KEY = 'spatial_studio_ambient_mixer_v1';

const DEFAULT_VOLUMES: AmbientLayerVolumes = {
  rain: 0,
  fireplace: 0,
  vinyl: 0,
  nightWind: 0,
  binaural40: 0,
};

const LAYER_GAIN_SCALES: Record<AmbientLayerId, number> = {
  rain: 0.34,
  fireplace: 0.38,
  vinyl: 0.24,
  nightWind: 0.32,
  binaural40: 0.085, // Gentle 200Hz L / 240Hz R binaural beat headroom
};

interface ActiveLayerNodes {
  stoppables: Array<AudioScheduledSourceNode>;
  nodes: Array<AudioNode>;
}

/**
 * Zero-Asset Procedural Ambient Sound Mixer.
 * Mixes directly into `masterGain` so Single Speaker and Dual Audio PCM Bridge both receive it.
 * Strictly lazy-starts each layer ONLY when volume > 0% and stops/disconnects all nodes at 0%.
 */
export class AmbientMixer {
  private ctx: AudioContext;
  public output: GainNode;

  private masterGain: GainNode;
  private layerGains: Record<AmbientLayerId, GainNode>;
  private volumes: AmbientLayerVolumes = { ...DEFAULT_VOLUMES };
  private isMuted = false;

  private activeLayers: Partial<Record<AmbientLayerId, ActiveLayerNodes>> = {};
  private stopTimers: Partial<Record<AmbientLayerId, ReturnType<typeof setTimeout>>> = {};

  // Cached reusable stereo buffers (created lazily only on first non-zero use per layer)
  private bufferCache: Record<string, AudioBuffer> = {};

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.output = ctx.createGain();
    this.masterGain = ctx.createGain();
    this.masterGain.connect(this.output);

    this.layerGains = {
      rain: ctx.createGain(),
      fireplace: ctx.createGain(),
      vinyl: ctx.createGain(),
      nightWind: ctx.createGain(),
      binaural40: ctx.createGain(),
    };

    for (const id of Object.keys(this.layerGains) as AmbientLayerId[]) {
      this.layerGains[id].gain.value = 0;
      this.layerGains[id].connect(this.masterGain);
    }

    this.loadPersisted();
    this.masterGain.gain.value = this.isMuted ? 0 : 1;

    // Only hydrate layers whose saved volume > 0
    if (!this.isMuted) {
      for (const id of Object.keys(this.volumes) as AmbientLayerId[]) {
        if (this.volumes[id] > 0.001) {
          this.syncLayerLifecycle(id);
        }
      }
    }
  }

  private loadPersisted(): void {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        volumes?: Partial<AmbientLayerVolumes>;
        isMuted?: boolean;
      };
      if (parsed.volumes) {
        for (const id of Object.keys(DEFAULT_VOLUMES) as AmbientLayerId[]) {
          const val = parsed.volumes[id];
          if (typeof val === 'number' && Number.isFinite(val)) {
            this.volumes[id] = Math.max(0, Math.min(1, val));
          }
        }
      }
      if (typeof parsed.isMuted === 'boolean') {
        this.isMuted = parsed.isMuted;
      }
    } catch {}
  }

  private savePersisted(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ volumes: this.volumes, isMuted: this.isMuted })
        );
      }
    } catch {}
  }

  public getVolumes(): AmbientLayerVolumes {
    return { ...this.volumes };
  }

  public getIsMuted(): boolean {
    return this.isMuted;
  }

  public getActiveLayers(): AmbientLayerId[] {
    return Object.keys(this.activeLayers) as AmbientLayerId[];
  }

  public getActiveLayerCount(): number {
    return Object.keys(this.activeLayers).length;
  }

  public setLayerVolume(id: AmbientLayerId, value: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
    this.volumes[id] = clamped;
    this.savePersisted();
    this.syncLayerLifecycle(id);
  }

  public setMuted(muted: boolean): void {
    this.isMuted = Boolean(muted);
    this.savePersisted();
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.isMuted ? 0 : 1, now, 0.03);

    for (const id of Object.keys(this.volumes) as AmbientLayerId[]) {
      this.syncLayerLifecycle(id);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.isMuted);
    return this.isMuted;
  }

  public resetAll(): void {
    this.volumes = { ...DEFAULT_VOLUMES };
    this.savePersisted();
    for (const id of Object.keys(this.volumes) as AmbientLayerId[]) {
      this.syncLayerLifecycle(id);
    }
  }

  public dispose(): void {
    for (const id of Object.keys(this.volumes) as AmbientLayerId[]) {
      this.stopLayerNow(id);
    }
  }

  private syncLayerLifecycle(id: AmbientLayerId): void {
    const pendingStop = this.stopTimers[id];
    if (pendingStop) {
      clearTimeout(pendingStop);
      delete this.stopTimers[id];
    }

    const vol = this.volumes[id];
    const shouldRun = !this.isMuted && vol > 0.001;
    const now = this.ctx.currentTime;

    if (shouldRun) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (!this.activeLayers[id]) {
        this.startLayer(id);
      }
      const scaled = vol * LAYER_GAIN_SCALES[id];
      this.layerGains[id].gain.setTargetAtTime(scaled, now, 0.045);
      return;
    }

    this.layerGains[id].gain.setTargetAtTime(0, now, 0.02);
    if (this.activeLayers[id]) {
      this.stopTimers[id] = setTimeout(() => {
        delete this.stopTimers[id];
        const stillShouldStop = this.isMuted || this.volumes[id] <= 0.001;
        if (stillShouldStop) {
          this.stopLayerNow(id);
        }
      }, 75);
    }
  }

  private stopLayerNow(id: AmbientLayerId): void {
    const pending = this.stopTimers[id];
    if (pending) {
      clearTimeout(pending);
      delete this.stopTimers[id];
    }
    const active = this.activeLayers[id];
    if (!active) return;

    delete this.activeLayers[id];
    for (const src of active.stoppables) {
      try {
        src.stop();
      } catch {}
    }
    for (const node of active.nodes) {
      try {
        node.disconnect();
      } catch {}
    }
  }

  private startLayer(id: AmbientLayerId): void {
    switch (id) {
      case 'rain':
        this.activeLayers.rain = this.buildRainLayer(this.layerGains.rain);
        break;
      case 'fireplace':
        this.activeLayers.fireplace = this.buildFireplaceLayer(this.layerGains.fireplace);
        break;
      case 'vinyl':
        this.activeLayers.vinyl = this.buildVinylLayer(this.layerGains.vinyl);
        break;
      case 'nightWind':
        this.activeLayers.nightWind = this.buildNightWindLayer(this.layerGains.nightWind);
        break;
      case 'binaural40':
        this.activeLayers.binaural40 = this.buildBinaural40Layer(this.layerGains.binaural40);
        break;
    }
  }

  private buildRainLayer(target: GainNode): ActiveLayerNodes {
    const pinkSrc = this.createLoopedSource('pink-5s', () => this.generatePinkNoise(5));
    const pinkFilter = this.ctx.createBiquadFilter();
    pinkFilter.type = 'bandpass';
    pinkFilter.frequency.value = 1150;
    pinkFilter.Q.value = 0.72;

    const dropSrc = this.createLoopedSource('raindrops-5s', () =>
      this.generateImpulseNoise(5, 0.0018, 0.42, 0.035)
    );
    const dropFilter = this.ctx.createBiquadFilter();
    dropFilter.type = 'bandpass';
    dropFilter.frequency.value = 1950;
    dropFilter.Q.value = 2.2;

    const swellGain = this.ctx.createGain();
    swellGain.gain.value = 0.88;
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.14;
    const lfoDepth = this.ctx.createGain();
    lfoDepth.gain.value = 0.12;

    lfo.connect(lfoDepth);
    lfoDepth.connect(swellGain.gain);
    pinkSrc.connect(pinkFilter);
    pinkFilter.connect(swellGain);
    dropSrc.connect(dropFilter);
    dropFilter.connect(swellGain);
    swellGain.connect(target);

    pinkSrc.start();
    dropSrc.start();
    lfo.start();

    return {
      stoppables: [pinkSrc, dropSrc, lfo],
      nodes: [pinkSrc, pinkFilter, dropSrc, dropFilter, swellGain, lfo, lfoDepth],
    };
  }

  private buildFireplaceLayer(target: GainNode): ActiveLayerNodes {
    const rumbleSrc = this.createLoopedSource('brown-5s', () => this.generateBrownNoise(5));
    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 135;
    lowpass.Q.value = 0.9;

    const crackleSrc = this.createLoopedSource('fire-crackle-5s', () =>
      this.generateImpulseNoise(5, 0.0014, 0.72, 0.015)
    );
    const crackleBp = this.ctx.createBiquadFilter();
    crackleBp.type = 'bandpass';
    crackleBp.frequency.value = 2500;
    crackleBp.Q.value = 1.9;

    rumbleSrc.connect(lowpass);
    lowpass.connect(target);
    crackleSrc.connect(crackleBp);
    crackleBp.connect(target);

    rumbleSrc.start();
    crackleSrc.start();

    return {
      stoppables: [rumbleSrc, crackleSrc],
      nodes: [rumbleSrc, lowpass, crackleSrc, crackleBp],
    };
  }

  private buildVinylLayer(target: GainNode): ActiveLayerNodes {
    const dustSrc = this.createLoopedSource('vinyl-dust-4s', () =>
      this.generateImpulseNoise(4, 0.0022, 0.36, 0.008)
    );
    const highShelf = this.ctx.createBiquadFilter();
    highShelf.type = 'highshelf';
    highShelf.frequency.value = 4200;
    highShelf.gain.value = 4.0;

    const lowCut = this.ctx.createBiquadFilter();
    lowCut.type = 'highpass';
    lowCut.frequency.value = 320;

    dustSrc.connect(lowCut);
    lowCut.connect(highShelf);
    highShelf.connect(target);
    dustSrc.start();

    return {
      stoppables: [dustSrc],
      nodes: [dustSrc, lowCut, highShelf],
    };
  }

  private buildNightWindLayer(target: GainNode): ActiveLayerNodes {
    const brownSrc = this.createLoopedSource('brown-5s', () => this.generateBrownNoise(5));
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 270;
    windFilter.Q.value = 2.4;

    const gustLfo = this.ctx.createOscillator();
    gustLfo.frequency.value = 0.09;
    const gustDepth = this.ctx.createGain();
    gustDepth.gain.value = 95;

    gustLfo.connect(gustDepth);
    gustDepth.connect(windFilter.frequency);
    brownSrc.connect(windFilter);
    windFilter.connect(target);

    brownSrc.start();
    gustLfo.start();

    return {
      stoppables: [brownSrc, gustLfo],
      nodes: [brownSrc, windFilter, gustLfo, gustDepth],
    };
  }

  private buildBinaural40Layer(target: GainNode): ActiveLayerNodes {
    const oscLeft = this.ctx.createOscillator();
    oscLeft.type = 'sine';
    oscLeft.frequency.value = 200;

    const oscRight = this.ctx.createOscillator();
    oscRight.type = 'sine';
    oscRight.frequency.value = 240;

    const merger = this.ctx.createChannelMerger(2);
    oscLeft.connect(merger, 0, 0);
    oscRight.connect(merger, 0, 1);
    merger.connect(target);

    oscLeft.start();
    oscRight.start();

    return {
      stoppables: [oscLeft, oscRight],
      nodes: [oscLeft, oscRight, merger],
    };
  }

  private createLoopedSource(cacheKey: string, factory: () => AudioBuffer): AudioBufferSourceNode {
    if (!this.bufferCache[cacheKey]) {
      this.bufferCache[cacheKey] = factory();
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.bufferCache[cacheKey];
    src.loop = true;
    return src;
  }

  private generatePinkNoise(seconds: number): AudioBuffer {
    const sr = this.ctx.sampleRate;
    const length = Math.floor(sr * seconds);
    const buffer = this.ctx.createBuffer(2, length, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.085;
        b6 = w * 0.115926;
      }
    }
    return buffer;
  }

  private generateBrownNoise(seconds: number): AudioBuffer {
    const sr = this.ctx.sampleRate;
    const length = Math.floor(sr * seconds);
    const buffer = this.ctx.createBuffer(2, length, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const w = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * w) / 1.02;
        data[i] = lastOut * 3.1;
      }
    }
    return buffer;
  }

  private generateImpulseNoise(
    seconds: number,
    probability: number,
    amplitude: number,
    floorHiss: number
  ): AudioBuffer {
    const sr = this.ctx.sampleRate;
    const length = Math.floor(sr * seconds);
    const buffer = this.ctx.createBuffer(2, length, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const base = (Math.random() * 2 - 1) * floorHiss;
        data[i] = Math.random() < probability ? (Math.random() * 2 - 1) * amplitude : base;
      }
    }
    return buffer;
  }
}
