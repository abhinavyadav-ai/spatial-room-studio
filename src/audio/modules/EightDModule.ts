import type { EightDParams, EightDPattern, SpatialCoordinates } from '../../types/spatial';

export class EightDModule {
  private ctx: AudioContext;
  public input: GainNode;
  public output: GainNode;

  private params: EightDParams = {
    enabled: false,
    pattern: 'circular',
    rotationSpeed: 0.10,
    movementIntensity: 0.20,
    spatialDepth: 0.25,
    direction: 0,
    distance: 1.5,
  };

  private dryGain: GainNode;
  private wetGain: GainNode;
  private panner: PannerNode;

  // Orbit loop state
  private currentAngle: number = 0;
  private timerId: number | null = null;
  private lastTickTime: number = 0;

  // Normalized coordinates for radar and 3D room canvas (-1 to +1)
  private currentCoords: SpatialCoordinates = {
    x: 0,
    z: -0.6,
    angle: 0,
  };

  constructor(ctx: AudioContext) {
    this.ctx = ctx;

    this.input = ctx.createGain();
    this.output = ctx.createGain();

    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 1.0;

    this.wetGain = ctx.createGain();
    this.wetGain.gain.value = 0.0; // Disabled by default

    // Native Web Audio HRTF Panner
    this.panner = ctx.createPanner();
    this.panner.panningModel = 'HRTF';
    this.panner.distanceModel = 'inverse';
    this.panner.refDistance = 1;
    this.panner.maxDistance = 10000;
    this.panner.rolloffFactor = 1;
    this.panner.coneInnerAngle = 360;

    // Initial position centered in front of listener
    this.panner.positionX.value = 0;
    this.panner.positionY.value = 0;
    this.panner.positionZ.value = -1.5;

    // Graph routing
    this.input.connect(this.dryGain);
    this.dryGain.connect(this.output);

    this.input.connect(this.panner);
    this.panner.connect(this.wetGain);
    this.wetGain.connect(this.output);

    // Initial tick timestamp
    this.lastTickTime = performance.now();
  }

  public setParams(newParams: Partial<EightDParams>) {
    this.params = { ...this.params, ...newParams };

    if (newParams.enabled !== undefined) {
      this.setEnabled(newParams.enabled);
    }

    if (!this.params.enabled) {
      // Manual static orientation when 8D auto-motion is off
      this.updateStaticCoordinates();
    } else {
      this.updateGainBalancing();
    }
  }

  public setPattern(pattern: EightDPattern) {
    this.params.pattern = pattern;
  }

  public setEnabled(enabled: boolean) {
    this.params.enabled = enabled;
    const now = this.ctx.currentTime;

    if (enabled) {
      this.updateGainBalancing();
      this.startLoop();
    } else {
      // 8D Kill-Switch: ramp wet to 0 smoothly (30ms) and recenter smoothly
      this.stopLoop();
      this.wetGain.gain.setTargetAtTime(0.0, now, 0.03);
      this.dryGain.gain.setTargetAtTime(1.0, now, 0.03);

      // Recenter panner
      this.panner.positionX.setTargetAtTime(0.0, now, 0.03);
      this.panner.positionY.setTargetAtTime(0.0, now, 0.03);
      this.panner.positionZ.setTargetAtTime(-1.5, now, 0.03);

      this.currentCoords = { x: 0, z: -0.6, angle: 0 };
    }
  }

  private updateGainBalancing() {
    if (!this.params.enabled) return;
    const now = this.ctx.currentTime;
    const wet = Math.max(0.05, Math.min(1.0, this.params.movementIntensity));
    const dry = Math.max(0.0, 1.0 - wet * 0.7);

    this.wetGain.gain.setTargetAtTime(wet, now, 0.03);
    this.dryGain.gain.setTargetAtTime(dry, now, 0.03);
  }

  private updateStaticCoordinates() {
    const rad = (this.params.direction * Math.PI) / 180;
    const dist = Math.max(0.5, this.params.distance);

    const x = Math.sin(rad) * dist;
    const z = -Math.cos(rad) * dist;

    const now = this.ctx.currentTime;
    this.panner.positionX.setTargetAtTime(x, now, 0.03);
    this.panner.positionY.setTargetAtTime(0.1, now, 0.03);
    this.panner.positionZ.setTargetAtTime(z, now, 0.03);

    const normRadius = 0.35 + (this.params.spatialDepth * 0.55);
    this.currentCoords = {
      x: Math.sin(rad) * normRadius,
      z: -Math.cos(rad) * normRadius,
      angle: rad,
    };
  }

  private startLoop() {
    if (this.timerId !== null) return;
    this.lastTickTime = performance.now();

    this.timerId = window.setInterval(() => {
      this.tick();
    }, 16); // ~60 FPS
  }

  private stopLoop() {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private tick() {
    if (!this.params.enabled) return;

    const nowMs = performance.now();
    const dt = (nowMs - this.lastTickTime) / 1000;
    this.lastTickTime = nowMs;

    // Calculate angular velocity based on rotationSpeed
    // speed 0.1 -> ~0.35 rad/s (approx 18s per full orbit)
    // speed 0.5 -> ~1.4 rad/s (approx 4.5s per full orbit)
    // speed 1.0 -> ~2.8 rad/s (approx 2.2s per full orbit)
    const angularSpeed = (this.params.rotationSpeed * 2.5 + 0.15);
    this.currentAngle = (this.currentAngle + angularSpeed * dt) % (Math.PI * 2);

    // Compute radius from spatialDepth
    const r = 1.0 + this.params.spatialDepth * 2.8;
    const normR = 0.35 + this.params.spatialDepth * 0.55;

    let x = 0;
    let z = -r;
    let normX = 0;
    let normZ = -normR;

    if (this.params.pattern === 'circular') {
      x = Math.sin(this.currentAngle) * r;
      z = -Math.cos(this.currentAngle) * r;
      normX = Math.sin(this.currentAngle) * normR;
      normZ = -Math.cos(this.currentAngle) * normR;
    } else if (this.params.pattern === 'left-right') {
      const arcAngle = Math.sin(this.currentAngle) * (Math.PI / 2.3);
      x = Math.sin(arcAngle) * r;
      z = -Math.cos(arcAngle) * r;
      normX = Math.sin(arcAngle) * normR;
      normZ = -Math.cos(arcAngle) * normR;
    } else if (this.params.pattern === 'front-back') {
      const forwardZ = -Math.cos(this.currentAngle) * r;
      const subtleWobble = Math.sin(this.currentAngle * 2) * 0.25 * r;
      x = subtleWobble;
      z = forwardZ;
      normX = (subtleWobble / r) * normR;
      normZ = (-Math.cos(this.currentAngle)) * normR;
    }

    const nowAudio = this.ctx.currentTime;
    this.panner.positionX.setTargetAtTime(x, nowAudio, 0.03);
    this.panner.positionY.setTargetAtTime(0.15, nowAudio, 0.03);
    this.panner.positionZ.setTargetAtTime(z, nowAudio, 0.03);

    this.currentCoords = {
      x: normX,
      z: normZ,
      angle: this.currentAngle,
    };
  }

  /**
   * Lightweight zero-React-re-render getter for Radar canvas and Three.js 3D Room canvas
   */
  public getCoordinates(): SpatialCoordinates {
    return this.currentCoords;
  }

  public getParams(): EightDParams {
    return { ...this.params };
  }

  public getEnabled(): boolean {
    return this.params.enabled;
  }
}
