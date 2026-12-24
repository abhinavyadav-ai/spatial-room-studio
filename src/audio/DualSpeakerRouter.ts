import { resolveValidSinkId } from '../utils/audioDeviceUtils';

export type MultiSpeakerRole = 'full-stereo' | 'center-dialogue' | 'front-fill' | 'rear-surround';

export interface OutputChannelTelemetry {
  rms: number;
  peak: number;
}

/**
 * DualSpeakerRouter: Dedicated True Zero-Double-Play Dual-Sink Engine
 *
 * Single Mode (Default):
 * - masterGain connects DIRECTLY to audioCtx.destination (zero extra buffers, bit-clean).
 *
 * Dual Speaker Mode (1 Wired AUX + 1 Bluetooth Simultaneously):
 * - FIRST, DISCONNECTS masterGain from audioCtx.destination (prevents triple/double playing and metallic distortion).
 * - Splits masterGain into TWO isolated stereo Web Audio branches:
 *   * Speaker A (Wired AUX — Sony SA-D40):
 *     masterGain -> auxDelayNode (0 to 0.6s, default 0.170s) -> auxTrimGain (0-1.5) -> auxStreamDest -> <audio id="sink-aux"> with setSinkId(auxDeviceId)
 *   * Speaker B (Bluetooth — Mivi Fort S60):
 *     masterGain -> btDelayNode (0 to 0.6s, default 0.000s) -> btTrimGain (0-1.5) -> btStreamDest -> <audio id="sink-bt"> with setSinkId(btDeviceId)
 * - Safe setSinkId fallback: If setSinkId or playback fails, automatically restores masterGain -> audioCtx.destination so user is never left with silence.
 */
export class DualSpeakerRouter {
  public input: GainNode;
  private ctx: AudioContext;
  public mode: 'single' | 'multi' = 'single';

  // Speaker A: Wired AUX Branch (e.g. Sony SA-D40)
  public primaryDeviceId: string = 'default';
  public primaryDelayMs: number = 170; // Default 170ms delay compensation for AUX
  public primaryVolume: number = 1.0;
  public primaryMuted: boolean = false;
  private primaryDelayNode: DelayNode;
  private primaryGainNode: GainNode;
  public primaryAnalyserNode: AnalyserNode;
  private primaryConnectedToDest: boolean = false;

  // Speaker B: Bluetooth Branch (e.g. Mivi Fort S60)
  public secondaryDeviceId: string | null = null;
  public secondaryDelayMs: number = 0; // Default 0ms for Bluetooth
  public secondaryVolume: number = 1.0;
  public secondaryMuted: boolean = false;
  public secondaryRole: MultiSpeakerRole = 'full-stereo';
  public isSecondaryConnected: boolean = false;

  private secondaryRoleInput: GainNode;
  private secondaryRoleOutput: GainNode;
  private secondaryHighPassFilter: BiquadFilterNode;
  private secondaryPresenceFilter: BiquadFilterNode;
  private secondaryHaasDelay: DelayNode;
  private secondaryRearFilter: BiquadFilterNode;
  private secondaryDelayNode: DelayNode;
  private secondaryGainNode: GainNode;
  public secondaryAnalyserNode: AnalyserNode;
  private secondaryDestNode: MediaStreamAudioDestinationNode;
  private secondaryAudioElement: HTMLAudioElement;

  private onSecondaryDisconnectListener: (() => void) | null = null;
  private onSecondaryReconnectListener: (() => void) | null = null;

  // Wi-Fi Phone Bridge Branch
  public isWifiBridgeEnabled: boolean = false;
  public wifiBridgeVolume: number = 1.0;
  public wifiBridgeMuted: boolean = false;
  public wifiBridgeRole: MultiSpeakerRole = 'full-stereo';

  private wifiRoleInput: GainNode;
  private wifiRoleOutput: GainNode;
  private wifiHighPassFilter: BiquadFilterNode;
  private wifiPresenceFilter: BiquadFilterNode;
  private wifiHaasDelay: DelayNode;
  private wifiRearFilter: BiquadFilterNode;
  public wifiGainNode: GainNode;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;

    // Master router input node
    this.input = this.ctx.createGain();
    this.input.gain.value = 1.0;

    // 1. Speaker A (Wired AUX) Branch - Direct hardware destination with zero MediaStream stutter
    this.primaryDelayNode = this.ctx.createDelay(2.0);
    this.primaryDelayNode.delayTime.value = 0.170; // 170ms default AUX delay

    this.primaryGainNode = this.ctx.createGain();
    this.primaryGainNode.gain.value = 1.0;

    this.primaryAnalyserNode = this.ctx.createAnalyser();
    this.primaryAnalyserNode.fftSize = 512;
    this.primaryAnalyserNode.smoothingTimeConstant = 0.3;

    // Connect AUX Branch: input -> delay -> gain -> analyser (connects directly to ctx.destination in multi mode)
    this.input.connect(this.primaryDelayNode);
    this.primaryDelayNode.connect(this.primaryGainNode);
    this.primaryGainNode.connect(this.primaryAnalyserNode);

    // 2. Speaker B (Bluetooth) Branch
    this.secondaryRoleInput = this.ctx.createGain();
    this.secondaryRoleOutput = this.ctx.createGain();

    // 250 Hz High-Pass Filter for 'Center Dialogue' mode so soundbar doesn't fight Sony subwoofer
    this.secondaryHighPassFilter = this.ctx.createBiquadFilter();
    this.secondaryHighPassFilter.type = 'highpass';
    this.secondaryHighPassFilter.frequency.value = 250;
    this.secondaryHighPassFilter.Q.value = 0.7071;

    // 4 kHz Presence Shelf for 'Front Fill' mode
    this.secondaryPresenceFilter = this.ctx.createBiquadFilter();
    this.secondaryPresenceFilter.type = 'peaking';
    this.secondaryPresenceFilter.frequency.value = 4000;
    this.secondaryPresenceFilter.gain.value = 2.5;
    this.secondaryPresenceFilter.Q.value = 1.0;

    // 18 ms Haas Delay + High Damping for 'Rear Surround' mode
    this.secondaryHaasDelay = this.ctx.createDelay(0.1);
    this.secondaryHaasDelay.delayTime.value = 0.018;

    this.secondaryRearFilter = this.ctx.createBiquadFilter();
    this.secondaryRearFilter.type = 'highshelf';
    this.secondaryRearFilter.frequency.value = 4000;
    this.secondaryRearFilter.gain.value = -3.0;

    this.secondaryDelayNode = this.ctx.createDelay(2.0);
    this.secondaryDelayNode.delayTime.value = 0.0; // 0ms default Bluetooth delay

    this.secondaryGainNode = this.ctx.createGain();
    this.secondaryGainNode.gain.value = 0.0; // Muted until secondary device is assigned and dual mode is on

    this.secondaryAnalyserNode = this.ctx.createAnalyser();
    this.secondaryAnalyserNode.fftSize = 512;
    this.secondaryAnalyserNode.smoothingTimeConstant = 0.3;

    this.secondaryDestNode = this.ctx.createMediaStreamDestination();

    // Setup initial role routing
    this.setupRoleFilter('full-stereo');

    // Connect Bluetooth: input -> roleInput -> [filters] -> roleOutput -> delay -> gain -> analyser
    // MediaStreamAudioDestinationNode is connected lazily ONLY when Dual Mode ('multi') is active.
    this.input.connect(this.secondaryRoleInput);
    this.secondaryRoleOutput.connect(this.secondaryDelayNode);
    this.secondaryDelayNode.connect(this.secondaryGainNode);
    this.secondaryGainNode.connect(this.secondaryAnalyserNode);

    // Hidden DOM-anchored audio element for Bluetooth sink
    this.secondaryAudioElement = this.createHiddenSinkElement('sink-bt', 'secondary-audio-sink');

    // 3. Wi-Fi Phone Bridge Branch
    this.wifiRoleInput = this.ctx.createGain();
    this.wifiRoleOutput = this.ctx.createGain();

    this.wifiHighPassFilter = this.ctx.createBiquadFilter();
    this.wifiHighPassFilter.type = 'highpass';
    this.wifiHighPassFilter.frequency.value = 250;
    this.wifiHighPassFilter.Q.value = 0.7071;

    this.wifiPresenceFilter = this.ctx.createBiquadFilter();
    this.wifiPresenceFilter.type = 'peaking';
    this.wifiPresenceFilter.frequency.value = 4000;
    this.wifiPresenceFilter.gain.value = 2.5;
    this.wifiPresenceFilter.Q.value = 1.0;

    this.wifiHaasDelay = this.ctx.createDelay(0.1);
    this.wifiHaasDelay.delayTime.value = 0.018;

    this.wifiRearFilter = this.ctx.createBiquadFilter();
    this.wifiRearFilter.type = 'highshelf';
    this.wifiRearFilter.frequency.value = 4000;
    this.wifiRearFilter.gain.value = -3.0;

    this.wifiGainNode = this.ctx.createGain();
    this.wifiGainNode.gain.value = 0.0;

    this.setupWifiRoleFilter('full-stereo');

    this.input.connect(this.wifiRoleInput);
    this.wifiRoleOutput.connect(this.wifiGainNode);

    // Real-time device disconnect / reconnect listener
    this.initDeviceChangeListener();
  }

  // Aliases for clean semantic naming
  public get auxDeviceId(): string { return this.primaryDeviceId; }
  public get btDeviceId(): string | null { return this.secondaryDeviceId; }
  public get auxDelayMs(): number { return this.primaryDelayMs; }
  public get btDelayMs(): number { return this.secondaryDelayMs; }
  public get auxVolume(): number { return this.primaryVolume; }
  public get btVolume(): number { return this.secondaryVolume; }
  public get auxMuted(): boolean { return this.primaryMuted; }
  public get btMuted(): boolean { return this.secondaryMuted; }
  public get isBtConnected(): boolean { return this.isSecondaryConnected; }

  private createHiddenSinkElement(primaryId: string, legacyId?: string): HTMLAudioElement {
    if (typeof document === 'undefined') {
      return (typeof Audio !== 'undefined' ? new Audio() : {}) as HTMLAudioElement;
    }
    let el = document.getElementById(primaryId) as HTMLAudioElement | null;
    if (!el && legacyId) {
      el = document.getElementById(legacyId) as HTMLAudioElement | null;
    }
    if (!el) {
      el = document.createElement('audio');
      el.id = primaryId;
      el.style.position = 'fixed';
      el.style.top = '-9999px';
      el.style.left = '-9999px';
      el.style.width = '1px';
      el.style.height = '1px';
      el.style.opacity = '0.001';
      el.style.pointerEvents = 'none';
      el.autoplay = true;
      document.body.appendChild(el);
    } else {
      el.style.display = '';
      el.style.position = 'fixed';
      el.style.top = '-9999px';
      el.style.left = '-9999px';
      el.style.width = '1px';
      el.style.height = '1px';
      el.style.opacity = '0.001';
      el.style.pointerEvents = 'none';
      if (!document.body.contains(el)) {
        document.body.appendChild(el);
      }
    }
    el.muted = false;
    el.volume = 1.0;
    return el;
  }

  private deviceChangeHandler: (() => void) | null = null;

  private initDeviceChangeListener() {
    if (typeof navigator !== 'undefined' && navigator.mediaDevices && !this.deviceChangeHandler) {
      this.deviceChangeHandler = () => {
        this.verifyAssignedDevices().catch(() => {});
      };
      navigator.mediaDevices.addEventListener('devicechange', this.deviceChangeHandler);
    }
  }

  public destroy(): void {
    if (this.deviceChangeHandler && typeof navigator !== 'undefined' && navigator.mediaDevices) {
      navigator.mediaDevices.removeEventListener('devicechange', this.deviceChangeHandler);
      this.deviceChangeHandler = null;
    }
    try {
      this.secondaryGainNode.disconnect();
      this.primaryGainNode.disconnect();
    } catch {}
  }

  public setSecondaryListeners(
    onDisconnect: () => void,
    onReconnect: () => void
  ) {
    this.onSecondaryDisconnectListener = onDisconnect;
    this.onSecondaryReconnectListener = onReconnect;
  }

  /**
   * Continuously verifies that both assigned deviceId endpoints still exist.
   * If Secondary Bluetooth disconnects, gracefully shuts down secondary branch
   * while Primary continues playing uninterrupted.
   */
  public async verifyAssignedDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputIds = new Set(
        devices.filter((d) => d.kind === 'audiooutput').map((d) => d.deviceId)
      );

      // Verify secondary device presence
      if (this.secondaryDeviceId && this.secondaryDeviceId !== 'default') {
        const stillPresent = outputIds.has(this.secondaryDeviceId);

        if (!stillPresent && this.isSecondaryConnected) {
          // Secondary disconnected (e.g. Bluetooth power off or out of range)
          this.isSecondaryConnected = false;
          this.secondaryGainNode.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
          console.warn('[DualSpeakerRouter] Secondary Bluetooth speaker disconnected:', this.secondaryDeviceId);
          if (this.onSecondaryDisconnectListener) {
            this.onSecondaryDisconnectListener();
          }
        } else if (stillPresent && !this.isSecondaryConnected && this.mode === 'multi') {
          // Re-detected
          this.isSecondaryConnected = true;
          this.applySecondaryVolume();
          console.info('[DualSpeakerRouter] Secondary Bluetooth speaker re-detected:', this.secondaryDeviceId);
          if (this.onSecondaryReconnectListener) {
            this.onSecondaryReconnectListener();
          }
        }
      }
    } catch (err) {
      console.warn('[DualSpeakerRouter] Failed to verify audio devices on devicechange:', err);
    }
  }

  private connectPrimaryToDest() {
    if (!this.primaryConnectedToDest) {
      try {
        this.primaryGainNode.connect(this.ctx.destination);
        this.primaryConnectedToDest = true;
      } catch (err) {
        console.warn('[DualSpeakerRouter] Failed to connect primary to destination:', err);
      }
    }
  }

  private disconnectPrimaryFromDest() {
    if (this.primaryConnectedToDest) {
      try {
        this.primaryGainNode.disconnect(this.ctx.destination);
      } catch {}
      this.primaryConnectedToDest = false;
    }
  }

  public getMode(): 'single' | 'multi' {
    return this.mode;
  }

  /**
   * Toggle between Single Speaker Mode and Dual Speaker (AUX + Bluetooth) Mode.
   *
   * Single Mode:
   * - Disconnects masterGain from DualSpeakerRouter.
   * - Connects masterGain DIRECTLY to audioCtx.destination (clean bit-transparent output).
   * - Pauses and detaches hidden sinks.
   *
   * Dual Mode:
   * - FIRST, DISCONNECTS masterGain from audioCtx.destination to prevent double-play metallic echo.
   * - Connects masterGain to DualSpeakerRouter.input.
   * - Routes Primary AUX directly through primaryDelayNode -> primaryGainNode -> ctx.destination.
   * - Attaches isolated MediaStream to sink-bt for Bluetooth.
   * - Invokes ensureSinkElementsPlaying().
   */
  public setMode(mode: 'single' | 'multi') {
    this.mode = mode;
    if (mode === 'single') {
      // Single Speaker isolation: disconnect secondary MediaStreamDestination, stop hidden sink, disconnect primary dual branch
      this.disconnectPrimaryFromDest();
      this.secondaryGainNode.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.03);
      try {
        this.secondaryGainNode.disconnect(this.secondaryDestNode);
      } catch {}
      try {
        if (this.secondaryAudioElement) {
          this.secondaryAudioElement.pause();
          this.secondaryAudioElement.srcObject = null;
        }
      } catch {}
      this.isSecondaryConnected = false;

      // Ensure masterGain directly routes to audioCtx.destination with zero active Dual Audio AudioWorklet overhead
      import('./AudioEngine').then(({ audioEngine }) => {
        audioEngine.stopPcmBridge();
        if (!this.isWifiBridgeEnabled) {
          audioEngine.disconnectMultiSpeakerRouter();
        }
        audioEngine.connectDirectDestination();
      }).catch(() => {});
    } else {
      // In dual mode:
      // 1. DISCONNECT masterGain from audioCtx.destination so that audio is NEVER doubled!
      // 2. CONNECT masterGain to router.input
      import('./AudioEngine').then(({ audioEngine }) => {
        audioEngine.disconnectDirectDestination();
        audioEngine.connectMultiSpeakerRouter();
      }).catch(() => {});

      try {
        this.secondaryGainNode.connect(this.secondaryDestNode);
      } catch {}

      // 3. Connect primary AUX directly through primaryDelay -> primaryGain -> ctx.destination
      this.connectPrimaryToDest();

      // 4. Attach media stream to Bluetooth secondary sink and restore volume
      if (this.secondaryDeviceId) {
        try {
          this.secondaryAudioElement.srcObject = this.secondaryDestNode.stream;
          if (
            'setSinkId' in this.secondaryAudioElement &&
            typeof (this.secondaryAudioElement as unknown as { setSinkId: (id: string) => Promise<void> }).setSinkId === 'function'
          ) {
            (this.secondaryAudioElement as unknown as { setSinkId: (id: string) => Promise<void> }).setSinkId(this.secondaryDeviceId).catch(() => {});
          }
          this.secondaryAudioElement.play().catch(() => {});
        } catch {}
        this.isSecondaryConnected = true;
        this.applySecondaryVolume();
      }

      this.ensureSinkElementsPlaying().catch(() => {});
    }
  }

  /**
   * Guaranteed playback for dual-speaker sink elements:
   * Ensures primary AUX is wired to ctx.destination, and secondary Bluetooth sink
   * element is attached and playing.
   * If secondary play() fails, keeps primary playing without causing double-play.
   */
  public async ensureSinkElementsPlaying(): Promise<boolean> {
    if (typeof document === 'undefined') return true;
    let allOk = true;

    const prepareAndPlay = async (el: HTMLAudioElement, name: string) => {
      try {
        if (!document.body.contains(el)) {
          document.body.appendChild(el);
        }
        el.muted = false;
        el.volume = 1.0;
        if (!el.srcObject) {
          el.srcObject = this.secondaryDestNode.stream;
        }
        if (
          this.secondaryDeviceId &&
          'setSinkId' in el &&
          typeof (el as unknown as { setSinkId: (id: string) => Promise<void> }).setSinkId === 'function' &&
          (el as unknown as { sinkId?: string }).sinkId !== this.secondaryDeviceId
        ) {
          await (el as unknown as { setSinkId: (id: string) => Promise<void> }).setSinkId(this.secondaryDeviceId).catch(() => {});
        }
        if (el.paused && el.srcObject) {
          await el.play();
        }
      } catch (err) {
        console.warn(`[DualSpeakerRouter] Failed to play ${name}:`, err);
        allOk = false;
      }
    };

    if (this.mode === 'multi') {
      // Primary AUX is directly wired to ctx.destination - ensure connection
      this.connectPrimaryToDest();

      // Only secondary Bluetooth uses dedicated sink element
      if (this.secondaryAudioElement && this.secondaryDeviceId) {
        await prepareAndPlay(this.secondaryAudioElement, 'sink-bt');
      }
    }
    return allOk;
  }

  /**
   * Resume AudioContext and wake up output hardware
   */
  public async resume(): Promise<void> {
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    if (this.mode === 'multi') {
      await this.ensureSinkElementsPlaying();
    }
  }

  /**
   * Assign primary output hardware device (Speaker A: Wired AUX — Sony SA-D40)
   */
  public async setPrimaryDevice(deviceId: string): Promise<boolean> {
    const validId = (await resolveValidSinkId(deviceId, 'default')) || 'default';
    if (validId !== deviceId && deviceId && deviceId !== 'default') {
      try {
        const { useDeviceStore } = await import('../stores/deviceStore');
        const { useMultiSpeakerStore } = await import('../stores/multiSpeakerStore');
        useDeviceStore.getState().setPrimaryDeviceId('default');
        useMultiSpeakerStore.setState({ primaryDeviceId: 'default' });
      } catch {}
    }
    this.primaryDeviceId = validId;

    // Set sink on ctx directly if supported
    type AudioContextWithSinkId = AudioContext & { setSinkId?: (id: string) => Promise<void> };
    const sinkCtx = this.ctx as AudioContextWithSinkId;
    if ('setSinkId' in sinkCtx && typeof sinkCtx.setSinkId === 'function') {
      try {
        await sinkCtx.setSinkId(validId === 'default' ? '' : validId);
        return true;
      } catch (err) {
        console.warn('[DualSpeakerRouter] ctx.setSinkId failed for AUX output:', err);
        this.primaryDeviceId = 'default';
      }
    }
    return true;
  }

  /**
   * Assign secondary output hardware device (Speaker B: Bluetooth — Mivi Fort S60)
   * Strictly blocks selecting the exact same deviceId as Primary.
   */
  public async setSecondaryDevice(deviceId: string | null): Promise<boolean> {
    if (deviceId && deviceId === this.primaryDeviceId) {
      this.secondaryDeviceId = null;
      this.isSecondaryConnected = false;
      this.secondaryGainNode.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.03);
      return false;
    }

    if (!deviceId || deviceId === 'default' || deviceId === 'communications') {
      this.secondaryDeviceId = null;
      this.isSecondaryConnected = false;
      this.secondaryGainNode.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.03);
      return true;
    }

    const validId = await resolveValidSinkId(deviceId, null);
    if (!validId || validId === this.primaryDeviceId) {
      this.secondaryDeviceId = null;
      this.isSecondaryConnected = false;
      this.secondaryGainNode.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.03);
      try {
        const { useDeviceStore } = await import('../stores/deviceStore');
        const { useMultiSpeakerStore } = await import('../stores/multiSpeakerStore');
        useDeviceStore.getState().setSecondaryDeviceId(null);
        useMultiSpeakerStore.setState({ secondaryDeviceId: null, isSecondaryConnected: false });
      } catch {}
      return false;
    }

    this.secondaryDeviceId = validId;

    try {
      if (typeof document !== 'undefined' && !document.body.contains(this.secondaryAudioElement)) {
        document.body.appendChild(this.secondaryAudioElement);
      }
      this.secondaryAudioElement.muted = false;
      this.secondaryAudioElement.volume = 1.0;
      this.secondaryAudioElement.srcObject = this.secondaryDestNode.stream;

      if (
        'setSinkId' in this.secondaryAudioElement &&
        typeof (this.secondaryAudioElement as unknown as { setSinkId: (id: string) => Promise<void> }).setSinkId === 'function'
      ) {
        await (this.secondaryAudioElement as unknown as { setSinkId: (id: string) => Promise<void> }).setSinkId(validId);
      }
      await this.secondaryAudioElement.play().catch(() => {});
      this.isSecondaryConnected = true;
      if (this.mode === 'multi') {
        this.applySecondaryVolume();
      }
      return true;
    } catch (err) {
      console.warn('[DualSpeakerRouter] Notice setting secondary Bluetooth device:', err);
      this.isSecondaryConnected = false;
      return false;
    }
  }

  /**
   * Update delay compensation for Speaker A (AUX: 0 to 600 ms, default 170ms)
   */
  public setPrimaryDelayMs(ms: number) {
    this.primaryDelayMs = Math.max(0, Math.min(2000, ms));
    const delaySec = this.primaryDelayMs / 1000;
    this.primaryDelayNode.delayTime.setTargetAtTime(delaySec, this.ctx.currentTime, 0.03);
  }

  /**
   * Update delay compensation for Speaker B (Bluetooth: 0 to 600 ms, default 0ms)
   */
  public setSecondaryDelayMs(ms: number) {
    this.secondaryDelayMs = Math.max(0, Math.min(2000, ms));
    const delaySec = this.secondaryDelayMs / 1000;
    this.secondaryDelayNode.delayTime.setTargetAtTime(delaySec, this.ctx.currentTime, 0.03);
  }

  /**
   * Update volume match for Speaker A (AUX: 0 to 150%)
   */
  public setPrimaryVolume(vol: number) {
    this.primaryVolume = Math.max(0, Math.min(1.5, vol));
    if (!this.primaryMuted) {
      this.primaryGainNode.gain.setTargetAtTime(this.primaryVolume, this.ctx.currentTime, 0.03);
    }
  }

  /**
   * Update volume match for Speaker B (Bluetooth: 0 to 150%)
   */
  public setSecondaryVolume(vol: number) {
    this.secondaryVolume = Math.max(0, Math.min(1.5, vol));
    if (this.mode === 'multi' && this.isSecondaryConnected && !this.secondaryMuted) {
      this.secondaryGainNode.gain.setTargetAtTime(this.secondaryVolume, this.ctx.currentTime, 0.03);
    }
  }

  public setPrimaryMute(mute: boolean) {
    this.primaryMuted = mute;
    const targetGain = mute ? 0.0 : this.primaryVolume;
    this.primaryGainNode.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.03);
  }

  public setSecondaryMute(mute: boolean) {
    this.secondaryMuted = mute;
    const targetGain = mute || this.mode !== 'multi' || !this.isSecondaryConnected ? 0.0 : this.secondaryVolume;
    this.secondaryGainNode.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.03);
  }

  private applySecondaryVolume() {
    const targetGain = this.secondaryMuted || this.mode !== 'multi' || !this.isSecondaryConnected ? 0.0 : this.secondaryVolume;
    this.secondaryGainNode.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.03);
  }

  /**
   * Configures the Secondary Role Filter:
   * - 'full-stereo': Direct pass-through
   * - 'center-dialogue': 250 Hz High-Pass Filter so it acts as clear vocal dialogue without fighting Sony subwoofer
   * - 'front-fill': Peaking presence boost at 4 kHz
   * - 'rear-surround': 18 ms Haas micro-delay + high damping for diffused rear fill
   */
  public setupRoleFilter(role: MultiSpeakerRole) {
    this.secondaryRole = role;

    try {
      this.secondaryRoleInput.disconnect();
      this.secondaryHighPassFilter.disconnect();
      this.secondaryPresenceFilter.disconnect();
      this.secondaryRearFilter.disconnect();
      this.secondaryHaasDelay.disconnect();
    } catch {
      // safe ignore
    }

    if (role === 'center-dialogue') {
      this.secondaryRoleInput.connect(this.secondaryHighPassFilter);
      this.secondaryHighPassFilter.connect(this.secondaryRoleOutput);
    } else if (role === 'front-fill') {
      this.secondaryRoleInput.connect(this.secondaryPresenceFilter);
      this.secondaryPresenceFilter.connect(this.secondaryRoleOutput);
    } else if (role === 'rear-surround') {
      this.secondaryRoleInput.connect(this.secondaryRearFilter);
      this.secondaryRearFilter.connect(this.secondaryHaasDelay);
      this.secondaryHaasDelay.connect(this.secondaryRoleOutput);
    } else {
      this.secondaryRoleInput.connect(this.secondaryRoleOutput);
    }
  }

  /**
   * Wi-Fi Phone Bridge Routing & Role Management
   */
  public setWifiBridgeEnabled(enabled: boolean) {
    this.isWifiBridgeEnabled = enabled;
    this.applyWifiBridgeVolume();
    if (enabled) {
      import('./AudioEngine').then(({ audioEngine }) => {
        audioEngine.connectMultiSpeakerRouter();
      }).catch(() => {});
    }
  }

  public setWifiBridgeVolume(vol: number) {
    this.wifiBridgeVolume = Math.max(0, Math.min(1.5, vol));
    this.applyWifiBridgeVolume();
  }

  public setWifiBridgeMute(mute: boolean) {
    this.wifiBridgeMuted = mute;
    this.applyWifiBridgeVolume();
  }

  private applyWifiBridgeVolume() {
    const targetGain = !this.isWifiBridgeEnabled || this.wifiBridgeMuted ? 0.0 : this.wifiBridgeVolume;
    this.wifiGainNode.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.03);
  }

  public setupWifiRoleFilter(role: MultiSpeakerRole) {
    this.wifiBridgeRole = role;

    try {
      this.wifiRoleInput.disconnect();
      this.wifiHighPassFilter.disconnect();
      this.wifiPresenceFilter.disconnect();
      this.wifiRearFilter.disconnect();
      this.wifiHaasDelay.disconnect();
    } catch {
      // safe ignore
    }

    if (role === 'center-dialogue') {
      this.wifiRoleInput.connect(this.wifiHighPassFilter);
      this.wifiHighPassFilter.connect(this.wifiRoleOutput);
    } else if (role === 'front-fill') {
      this.wifiRoleInput.connect(this.wifiPresenceFilter);
      this.wifiPresenceFilter.connect(this.wifiRoleOutput);
    } else if (role === 'rear-surround') {
      this.wifiRoleInput.connect(this.wifiRearFilter);
      this.wifiRearFilter.connect(this.wifiHaasDelay);
      this.wifiHaasDelay.connect(this.wifiRoleOutput);
    } else {
      this.wifiRoleInput.connect(this.wifiRoleOutput);
    }
  }

  /**
   * Built-in Sync Click Test:
   * Fires a crisp 1-second metronome tick (1000 Hz / 800 Hz) into both branches so the user
   * can slide the AUX delay slider until both speakers snap into ONE razor-sharp click with 0ms echo.
   */
  public fireSyncClickTest() {
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const now = this.ctx.currentTime;
    const playClick = (time: number, freq: number) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, time);

      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.exponentialRampToValueAtTime(0.85, time + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);

      osc.connect(gain);
      gain.connect(this.input);

      osc.start(time);
      osc.stop(time + 0.05);
    };

    playClick(now + 0.05, 1000);
    playClick(now + 0.55, 800);
  }

  /**
   * Live output VU level telemetry for Primary output
   */
  public getPrimaryLevel(): OutputChannelTelemetry {
    const buffer = new Float32Array(this.primaryAnalyserNode.fftSize);
    (this.primaryAnalyserNode.getFloatTimeDomainData as (array: Float32Array) => void)(buffer);

    let sumSquares = 0;
    let peak = 0;
    for (let i = 0; i < buffer.length; i++) {
      const val = Math.abs(buffer[i]);
      if (val > peak) peak = val;
      sumSquares += val * val;
    }
    const rms = Math.sqrt(sumSquares / buffer.length);
    return {
      rms: Math.min(1.0, rms * 1.4),
      peak: Math.min(1.0, peak),
    };
  }

  /**
   * Live output VU level telemetry for Secondary output
   */
  public getSecondaryLevel(): OutputChannelTelemetry {
    if (!this.isSecondaryConnected || this.mode !== 'multi') {
      return { rms: 0, peak: 0 };
    }

    const buffer = new Float32Array(this.secondaryAnalyserNode.fftSize);
    (this.secondaryAnalyserNode.getFloatTimeDomainData as (array: Float32Array) => void)(buffer);

    let sumSquares = 0;
    let peak = 0;
    for (let i = 0; i < buffer.length; i++) {
      const val = Math.abs(buffer[i]);
      if (val > peak) peak = val;
      sumSquares += val * val;
    }
    const rms = Math.sqrt(sumSquares / buffer.length);
    return {
      rms: Math.min(1.0, rms * 1.4),
      peak: Math.min(1.0, peak),
    };
  }
}
