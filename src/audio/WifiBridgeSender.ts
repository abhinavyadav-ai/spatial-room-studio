import { audioEngine } from './AudioEngine';
import { useAudioStore, type MasterPresetName } from '../stores/audioStore';
import { useMultiSpeakerStore } from '../stores/multiSpeakerStore';

const captureWorkletCode = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.packetSize = 512; // 512 stereo frames (~10.6ms at 48kHz)
    this.buffer = new Int16Array(this.packetSize * 2);
    this.index = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;

    const inL = input[0];
    const inR = input.length > 1 ? input[1] : input[0];
    const len = inL.length;

    for (let i = 0; i < len; i++) {
      const sL = Number.isFinite(inL[i]) ? Math.max(-1, Math.min(1, inL[i])) : 0;
      const sR = Number.isFinite(inR[i]) ? Math.max(-1, Math.min(1, inR[i])) : 0;

      this.buffer[this.index * 2] = Math.round(sL * 32767);
      this.buffer[this.index * 2 + 1] = Math.round(sR * 32767);
      this.index++;

      if (this.index >= this.packetSize) {
        const copy = new Int16Array(this.buffer);
        this.port.postMessage(copy.buffer, [copy.buffer]);
        this.index = 0;
      }
    }

    return true;
  }
}
registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
`;

export class WifiBridgeSender {
  private static instance: WifiBridgeSender | null = null;
  private _ctx: AudioContext | null = null;

  public inputNode: GainNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private dummySinkNode: GainNode | null = null;

  private ws: WebSocket | null = null;
  public isConnected: boolean = false;
  public isEnabled: boolean = false;
  private reconnectTimer: number | null = null;
  private reconnectAttempts: number = 0;

  private constructor() {}

  public static getInstance(): WifiBridgeSender {
    if (!WifiBridgeSender.instance) {
      WifiBridgeSender.instance = new WifiBridgeSender();
    }
    return WifiBridgeSender.instance;
  }

  public getInputNode(ctx: AudioContext): GainNode {
    if (!this.inputNode || this._ctx !== ctx) {
      this._ctx = ctx;
      this.inputNode = ctx.createGain();
      this.inputNode.gain.value = 1.0;
    }
    return this.inputNode;
  }

  private get ctx(): AudioContext {
    return this._ctx || audioEngine.ctx;
  }

  public async initialize(): Promise<void> {
    // Always connect WebSocket so we can receive mobile phone connections
    this.connectWs();

    if (!this.isEnabled) {
      return;
    }

    if (this.workletNode || this.scriptNode) {
      return;
    }

    audioEngine.ensureContextRunning();

    if (this.ctx.audioWorklet && typeof this.ctx.audioWorklet.addModule === 'function') {
      try {
        const blob = new Blob([captureWorkletCode], { type: 'application/javascript' });
        const blobUrl = URL.createObjectURL(blob);
        try {
          await this.ctx.audioWorklet.addModule(blobUrl);
        } finally {
          URL.revokeObjectURL(blobUrl);
        }

        this.workletNode = new AudioWorkletNode(this.ctx, 'pcm-capture-processor', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });

        this.workletNode.port.onmessage = (e) => {
          if (
            this.ws &&
            this.ws.readyState === WebSocket.OPEN &&
            this.isEnabled &&
            this.ws.bufferedAmount < 131072
          ) {
            this.ws.send(e.data);
          }
        };

        const input = this.getInputNode(this.ctx);
        audioEngine.multiOutputRouter.wifiGainNode.connect(input);
        input.connect(this.workletNode);

        this.dummySinkNode = this.ctx.createGain();
        this.dummySinkNode.gain.value = 0.0;
        this.workletNode.connect(this.dummySinkNode);
        this.dummySinkNode.connect(this.ctx.destination);
      } catch (err) {
        console.warn('[WifiBridgeSender] AudioWorklet initialization notice:', err);
      }
    }

    // High-reliability ScriptProcessorNode fallback if AudioWorklet unavailable
    if (!this.workletNode && !this.scriptNode) {
      try {
        const bufferSize = 1024;
        this.scriptNode = this.ctx.createScriptProcessor(bufferSize, 2, 2);
        const packetSize = 512;
        const pcmBuffer = new Int16Array(packetSize * 2);
        let pcmIdx = 0;

        this.scriptNode.onaudioprocess = (e) => {
          if (!this.isEnabled || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
          const inL = e.inputBuffer.getChannelData(0);
          const inR = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : inL;
          const len = inL.length;

          for (let i = 0; i < len; i++) {
            const sL = Number.isFinite(inL[i]) ? Math.max(-1, Math.min(1, inL[i])) : 0;
            const sR = Number.isFinite(inR[i]) ? Math.max(-1, Math.min(1, inR[i])) : 0;

            pcmBuffer[pcmIdx * 2] = Math.round(sL * 32767);
            pcmBuffer[pcmIdx * 2 + 1] = Math.round(sR * 32767);
            pcmIdx++;

            if (pcmIdx >= packetSize) {
              const copy = new Int16Array(pcmBuffer);
              if (this.ws.bufferedAmount < 131072) {
                this.ws.send(copy.buffer);
              }
              pcmIdx = 0;
            }
          }
        };

        const input = this.getInputNode(this.ctx);
        audioEngine.multiOutputRouter.wifiGainNode.connect(input);
        input.connect(this.scriptNode);

        this.dummySinkNode = this.ctx.createGain();
        this.dummySinkNode.gain.value = 0.0;
        this.scriptNode.connect(this.dummySinkNode);
        this.dummySinkNode.connect(this.ctx.destination);
      } catch (err) {
        console.warn('[WifiBridgeSender] ScriptProcessor fallback notice:', err);
      }
    }

    this.connectWs();
  }

  public connectWs() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    if (this.reconnectAttempts >= 3) {
      return;
    }

    try {
      // Connect to the local Node/Electron bridge server dynamically on the resolved port as host
      const port = useMultiSpeakerStore.getState().wifiBridgeStatus?.port || 3005;
      this.ws = new WebSocket(`ws://127.0.0.1:${port}/?role=host`);
      this.ws.binaryType = 'arraybuffer';

      this.ws.onopen = () => {
        this.isConnected = true;
        this.reconnectAttempts = 0;
        // Send initial audio stream parameters
        this.sendJson({
          type: 'config',
          sampleRate: this.ctx.sampleRate,
          channels: 2,
        });
        this.broadcastTrackInfo();
      };

      this.ws.onmessage = (event) => {
        if (typeof event.data === 'string') {
          try {
            const data = JSON.parse(event.data);
            this.handleRemoteMessage(data);
          } catch {
            // ignore
          }
        }
      };

      this.ws.onclose = () => {
        this.isConnected = false;
        if (!this.isEnabled) {
          return;
        }

        // Cap reconnection retries to avoid console flooding if bridge is unreachable
        if (this.reconnectAttempts >= 3) {
          return;
        }

        if (!this.reconnectTimer) {
          this.reconnectAttempts++;
          const delay = 4000;
          this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            if (this.isEnabled) {
              this.connectWs();
            }
          }, delay);
        }
      };

      this.ws.onerror = () => {
        // Handled silently
      };
    } catch {
      // Suppress unhandled error log when disabled or disconnected
    }
  }

  private handleRemoteMessage(data: { type: string; action?: string; value?: unknown; count?: number }) {
    if (data.type === 'client-count' && typeof data.count === 'number') {
      useMultiSpeakerStore.setState((prev) => ({
        wifiBridgeStatus: {
          ...prev.wifiBridgeStatus,
          connectedClients: data.count || 0,
        },
      }));
      // When a mobile speaker connects, automatically ensure bridge is enabled so audio flows with 0 delay!
      if (data.count > 0) {
        useMultiSpeakerStore.setState({ isWifiBridgeEnabled: true });
        audioEngine.multiOutputRouter.setWifiBridgeEnabled(true);
        if (!this.isEnabled) {
          this.setEnabled(true);
        }
      }
    } else if (data.type === 'command') {
      switch (data.action) {
        case 'play':
          audioEngine.play();
          break;
        case 'pause':
          audioEngine.pause();
          break;
        case 'toggle':
          audioEngine.togglePlay();
          break;
        case 'volume':
          if (typeof data.value === 'number') {
            audioEngine.setMasterVolume(data.value);
          }
          break;
        case 'preset':
          if (typeof data.value === 'string') {
            useAudioStore.getState().applyMasterPreset(data.value as MasterPresetName);
          }
          break;
        case 'next':
          useAudioStore.getState().nextTrack();
          break;
        case 'prev':
          useAudioStore.getState().prevTrack();
          break;
      }
      this.broadcastTrackInfo();
    }
  }

  public broadcastTrackInfo() {
    const audioState = useAudioStore.getState();
    const currentTrack = audioState.playlist[audioState.currentTrackIndex];

    this.sendJson({
      type: 'track-info',
      title: currentTrack ? currentTrack.title : 'Spatial Studio Master Mix',
      artist: currentTrack ? currentTrack.artist : 'Live Audio Stream',
      album: currentTrack ? currentTrack.album : 'Phase 5.5 Wi-Fi Phone Bridge',
      isPlaying: audioState.isPlaying,
      masterPreset: audioState.masterPreset,
      masterVolume: audioEngine.masterGain.gain.value,
    });
  }

  public sendJson(data: object) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(data));
      } catch {
        // ignore
      }
    }
  }

  private teardownAudioNodes() {
    if (this.dummySinkNode) {
      try {
        this.dummySinkNode.disconnect();
      } catch {}
      this.dummySinkNode = null;
    }
    if (this.workletNode) {
      try {
        this.workletNode.disconnect();
      } catch {}
      this.workletNode = null;
    }
    if (this.scriptNode) {
      try {
        this.scriptNode.disconnect();
      } catch {}
      this.scriptNode = null;
    }
    if (this.inputNode) {
      try {
        this.inputNode.disconnect();
      } catch {}
      this.inputNode = null;
    }
  }

  public setEnabled(enabled: boolean) {
    this.isEnabled = enabled;
    audioEngine.multiOutputRouter.setWifiBridgeEnabled(enabled);
    if (enabled) {
      this.reconnectAttempts = 0;
      this.initialize();
      this.broadcastTrackInfo();
    } else {
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      this.reconnectAttempts = 0;
      if (this.ws) {
        try {
          this.ws.onclose = null;
          this.ws.onerror = null;
          this.ws.close();
        } catch {}
        this.ws = null;
      }
      this.isConnected = false;
      this.teardownAudioNodes();
    }
  }
}

export const wifiBridgeSender = WifiBridgeSender.getInstance();
