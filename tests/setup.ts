// Mock browser Web Audio API environment for Node-based Vitest unit tests
if (typeof window === 'undefined') {
  (globalThis as unknown as { window: unknown }).window = globalThis;

  const storageMap = new Map<string, string>();
  (globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (key: string) => storageMap.get(key) || null,
    setItem: (key: string, val: string) => storageMap.set(key, val),
    removeItem: (key: string) => storageMap.delete(key),
    clear: () => storageMap.clear(),
  };

  const createMockAudioParam = (defaultValue: number = 1) => ({
    value: defaultValue,
    setValueAtTime(v: number) { this.value = v; },
    setTargetAtTime(v: number) { this.value = v; },
    linearRampToValueAtTime(v: number) { this.value = v; },
    exponentialRampToValueAtTime(v: number) { this.value = v; },
    cancelScheduledValues() {},
  });

  const createDummyNode = () => ({
    connect: () => createDummyNode(),
    disconnect: () => {},
    gain: createMockAudioParam(1),
    delayTime: createMockAudioParam(0),
    frequency: createMockAudioParam(1000),
    Q: createMockAudioParam(1),
    threshold: createMockAudioParam(-24),
    knee: createMockAudioParam(30),
    ratio: createMockAudioParam(12),
    attack: createMockAudioParam(0.003),
    release: createMockAudioParam(0.25),
    pan: createMockAudioParam(0),
    positionX: createMockAudioParam(0),
    positionY: createMockAudioParam(0),
    positionZ: createMockAudioParam(0),
  });

  (globalThis as unknown as { AudioContext: unknown }).AudioContext = class {
    public sampleRate = 48000;
    public currentTime = 0;
    public state = 'running';
    public destination = createDummyNode();
    public createGain = () => createDummyNode();
    public createDelay = () => createDummyNode();
    public createBiquadFilter = () => ({
      ...createDummyNode(),
      type: 'peaking',
      getFrequencyResponse: (_freqs: Float32Array, magResponse: Float32Array, phaseResponse: Float32Array) => {
        for (let i = 0; i < magResponse.length; i++) {
          magResponse[i] = 1.0;
          phaseResponse[i] = 0.0;
        }
      },
    });
    public createDynamicsCompressor = () => createDummyNode();
    public createWaveShaper = () => ({
      ...createDummyNode(),
      curve: null,
      oversample: 'none',
    });
    public createConvolver = () => ({
      ...createDummyNode(),
      buffer: null,
      normalize: true,
    });
    public createStereoPanner = () => createDummyNode();
    public createChannelSplitter = () => createDummyNode();
    public createChannelMerger = () => createDummyNode();
    public createBufferSource = () => ({
      ...createDummyNode(),
      start: () => {},
      stop: () => {},
      buffer: null,
    });
    public createPanner = () => ({
      ...createDummyNode(),
      setPosition: () => {},
      panningModel: 'HRTF',
      positionX: { value: 0, setTargetAtTime: () => {} },
      positionY: { value: 0, setTargetAtTime: () => {} },
      positionZ: { value: 0, setTargetAtTime: () => {} },
    });
    public createOscillator = () => ({
      ...createDummyNode(),
      start: () => {},
      stop: () => {},
      type: 'sine',
    });
    public createAnalyser = () => ({
      ...createDummyNode(),
      fftSize: 2048,
      frequencyBinCount: 1024,
      smoothingTimeConstant: 0.8,
      getFloatTimeDomainData: () => {},
      getFloatFrequencyData: () => {},
      getByteFrequencyData: () => {},
      getByteTimeDomainData: () => {},
    });
    public createMediaStreamSource = () => createDummyNode();
    public createMediaElementSource = () => createDummyNode();
    public createMediaStreamDestination = () => ({
      ...createDummyNode(),
      stream: {},
    });
    public createBuffer = (_channels: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    });
    public resume = async () => {};
  };

  (globalThis as unknown as { Audio: unknown }).Audio = class {
    public crossOrigin = '';
    public preload = '';
    public src = '';
    public srcObject = null;
    public currentTime = 0;
    public duration = 0;
    public paused = true;
    public play = async () => { this.paused = false; };
    public pause = () => { this.paused = true; };
    public load = () => {};
    public setSinkId = async () => {};
    public addEventListener = () => {};
    public removeEventListener = () => {};
  };
}
