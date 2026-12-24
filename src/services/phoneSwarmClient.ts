import { audioEngine } from '../audio/AudioEngine';
import { useAudioStore } from '../stores/audioStore';
import { useYouTubeStore } from '../stores/youtubeStore';
import { useNativeDualStore } from '../stores/nativeDualStore';
import { vibeAutoDjService, type AutoDjMoodId } from './vibeAutoDjService';
import { getTrackThumbnail } from '../utils/getTrackThumbnail';
import { buildBackendUrl, buildBackendWsUrl } from '../utils/backendUrl';

export type SwarmStemMode = 'full' | 'vocals' | 'ambient';

export interface PhoneSwarmStatus {
  connectedToServer: boolean;
  connectedPhones: number;
  lanIp: string;
  remoteUrl: string;
  pin: string;
  qrSvg: string;
  streamingAudio: boolean;
  streamingStrobe: boolean;
  stemMode: SwarmStemMode;
  isModalOpen: boolean;
}

type SwarmListener = (status: PhoneSwarmStatus) => void;

class PhoneSwarmClient {
  private static instance: PhoneSwarmClient | null = null;

  private ws: WebSocket | null = null;
  private status: PhoneSwarmStatus = {
    connectedToServer: false,
    connectedPhones: 0,
    lanIp: '127.0.0.1',
    remoteUrl: 'http://127.0.0.1:3005/remote',
    pin: '0000',
    qrSvg: '',
    streamingAudio: false,
    streamingStrobe: false,
    stemMode: 'full',
    isModalOpen: false,
  };

  private captureNode: ScriptProcessorNode | null = null;
  private captureTapGain: GainNode | null = null;
  private captureFilterNodes: AudioNode[] = [];
  private strobeTimer: ReturnType<typeof setInterval> | null = null;
  private strobeBins: Uint8Array<ArrayBuffer> | null = null;
  private storeUnsubscribers: Array<() => void> = [];
  private listeners: Set<SwarmListener> = new Set();

  public static getInstance(): PhoneSwarmClient {
    if (!PhoneSwarmClient.instance) {
      PhoneSwarmClient.instance = new PhoneSwarmClient();
    }
    return PhoneSwarmClient.instance;
  }

  public getStatus(): PhoneSwarmStatus {
    return { ...this.status };
  }

  public subscribe(listener: SwarmListener): () => void {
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

  public async refreshServerInfo(): Promise<void> {
    try {
      const res = await fetch(buildBackendUrl('/api/remote/info'), {
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return;
      const data = await res.json();
      this.status = {
        ...this.status,
        lanIp: data.lanIp || this.status.lanIp,
        remoteUrl: data.remoteUrl || this.status.remoteUrl,
        pin: data.pin || this.status.pin,
        qrSvg: data.qrSvg || this.status.qrSvg,
        connectedPhones: typeof data.connectedPhones === 'number' ? data.connectedPhones : this.status.connectedPhones,
      };
      this.notify();
    } catch {}
  }

  public ensureHostConnection(): void {
    if (typeof window === 'undefined') return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      const sock = new WebSocket(buildBackendWsUrl('/api/remote/ws?role=host'));
      sock.binaryType = 'arraybuffer';

      sock.onopen = () => {
        this.status.connectedToServer = true;
        this.attachStoreSync();
        this.pushHostState();
        this.notify();
      };

      sock.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'phone-count') {
            this.status.connectedPhones = Number(msg.count) || 0;
            this.notify();
          } else if (msg.type === 'cmd') {
            this.handlePhoneCommand(msg);
          }
        } catch {}
      };

      sock.onclose = () => {
        this.status.connectedToServer = false;
        this.ws = null;
        this.notify();
      };

      sock.onerror = () => {};
      this.ws = sock;
    } catch {}
  }

  public setStreamingAudio(enabled: boolean): void {
    const next = Boolean(enabled);
    if (next === this.status.streamingAudio) return;
    this.status.streamingAudio = next;

    if (next) {
      this.ensureHostConnection();
      this.startAudioCaptureTap();
    } else {
      this.stopAudioCaptureTap();
    }
    this.notify();
  }

  public setStreamingStrobe(enabled: boolean): void {
    const next = Boolean(enabled);
    if (next === this.status.streamingStrobe) return;
    this.status.streamingStrobe = next;

    if (next) {
      this.ensureHostConnection();
      this.startStrobeLoop();
    } else {
      this.stopStrobeLoop();
    }
    this.notify();
  }

  public setStemMode(mode: SwarmStemMode): void {
    this.status.stemMode = mode;
    if (this.status.streamingAudio) {
      this.stopAudioCaptureTap();
      this.startAudioCaptureTap();
    }
    this.notify();
  }

  public setModalOpen(open: boolean): void {
    this.status.isModalOpen = Boolean(open);
    this.notify();
  }

  public stopAllStreaming(): void {
    this.setStreamingAudio(false);
    this.setStreamingStrobe(false);
  }

  private pushHostState(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const yt = useYouTubeStore.getState();
    const audio = useAudioStore.getState();
    const dual = useNativeDualStore.getState();
    const currentYt = yt.currentTrack;
    const currentLocal = audio.playlist[audio.currentTrackIndex];
    const title = currentYt?.title || currentLocal?.title || 'Spatial Room Studio';
    const artist = currentYt?.channel || currentLocal?.artist || 'No active track';
    const cover = getTrackThumbnail(currentYt || currentLocal);

    this.ws.send(
      JSON.stringify({
        type: 'host-state',
        title,
        artist,
        cover,
        auxVolume: dual.auxVolume,
        btVolume: dual.btVolume,
      })
    );
  }

  private attachStoreSync(): void {
    if (this.storeUnsubscribers.length > 0) return;
    const u1 = useYouTubeStore.subscribe(() => this.pushHostState());
    const u2 = useAudioStore.subscribe(() => this.pushHostState());
    const u3 = useNativeDualStore.subscribe(() => this.pushHostState());
    this.storeUnsubscribers.push(u1, u2, u3);
  }

  private handlePhoneCommand(cmd: Record<string, any>): void {
    const yt = useYouTubeStore.getState();
    const audio = useAudioStore.getState();
    const dual = useNativeDualStore.getState();

    switch (cmd.action) {
      case 'play-pause':
        if (yt.currentTrack) yt.togglePlay();
        else audio.togglePlay();
        break;
      case 'next':
        if (yt.currentTrack) yt.nextTrack();
        else audio.nextTrack();
        break;
      case 'prev':
        if (yt.currentTrack) yt.prevTrack();
        else audio.prevTrack();
        break;
      case 'set-eq':
        if (typeof cmd.preset === 'string') {
          audio.applyEqPreset(cmd.preset as Parameters<typeof audio.applyEqPreset>[0]);
        }
        break;
      case 'set-vibe':
        if (typeof cmd.moodId === 'string') {
          vibeAutoDjService.activateMood(cmd.moodId as AutoDjMoodId);
        }
        break;
      case 'set-aux-vol':
        if (typeof cmd.volume === 'number') {
          dual.setAuxVolume(cmd.volume);
        }
        break;
      case 'set-bt-vol':
        if (typeof cmd.volume === 'number') {
          dual.setBtVolume(cmd.volume);
        }
        break;
      case 'set-stem-mode':
        if (cmd.mode === 'full' || cmd.mode === 'vocals' || cmd.mode === 'ambient') {
          this.setStemMode(cmd.mode);
        }
        break;
      default:
        break;
    }
  }

  private startAudioCaptureTap(): void {
    if (this.captureNode) return;
    const ctx = audioEngine.ctx;
    const tap = ctx.createGain();
    tap.gain.value = 1.0;
    const nodes: AudioNode[] = [];

    if (this.status.stemMode === 'ambient') {
      audioEngine.ambientMixer.output.connect(tap);
    } else if (this.status.stemMode === 'vocals') {
      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 280;
      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 4200;
      audioEngine.sleepFadeGain.connect(hpf);
      hpf.connect(lpf);
      lpf.connect(tap);
      nodes.push(hpf, lpf);
    } else {
      audioEngine.sleepFadeGain.connect(tap);
    }

    const sp = ctx.createScriptProcessor(2048, 1, 1);
    const ratio = ctx.sampleRate / 24000;
    const lpAlpha = Math.min(1, 24000 / Math.max(24000, ctx.sampleRate * 2));
    let lpState = 0;
    sp.onaudioprocess = (ev) => {
      if (
        !this.status.streamingAudio ||
        !this.ws ||
        this.ws.readyState !== WebSocket.OPEN ||
        this.ws.bufferedAmount >= 131072
      ) {
        return;
      }
      const input = ev.inputBuffer.getChannelData(0);
      const outLen = Math.max(1, Math.floor(input.length / ratio));
      const packet = new Uint8Array(2 + outLen * 2);
      packet[0] = 0x41; // 'A' audio tag
      packet[1] = this.status.stemMode === 'vocals' ? 1 : this.status.stemMode === 'ambient' ? 2 : 0;
      const pcmView = new DataView(packet.buffer, 2);
      let prevIn = lpState;
      for (let i = 0; i < outLen; i++) {
        const srcPos = Math.min(input.length - 1, i * ratio);
        const i0 = Math.floor(srcPos);
        const i1 = Math.min(input.length - 1, i0 + 1);
        const frac = srcPos - i0;
        const raw = input[i0] * (1 - frac) + input[i1] * frac;
        prevIn += lpAlpha * ((Number.isFinite(raw) ? raw : 0) - prevIn);
        const clamped = prevIn > 1 ? 1 : prevIn < -1 ? -1 : prevIn;
        pcmView.setInt16(i * 2, Math.round(clamped * 32767), true);
      }
      lpState = prevIn;
      this.ws.send(packet.buffer);
    };

    const muteSink = ctx.createGain();
    muteSink.gain.value = 0;
    tap.connect(sp);
    sp.connect(muteSink);
    muteSink.connect(ctx.destination);

    this.captureTapGain = tap;
    this.captureFilterNodes = [...nodes, muteSink];
    this.captureNode = sp;
  }

  private stopAudioCaptureTap(): void {
    if (this.captureNode) {
      this.captureNode.onaudioprocess = null;
      try {
        this.captureNode.disconnect();
      } catch {}
      this.captureNode = null;
    }
    if (this.captureTapGain) {
      try {
        audioEngine.sleepFadeGain.disconnect(this.captureTapGain);
      } catch {}
      try {
        audioEngine.ambientMixer.output.disconnect(this.captureTapGain);
      } catch {}
      try {
        this.captureTapGain.disconnect();
      } catch {}
      this.captureTapGain = null;
    }
    for (const n of this.captureFilterNodes) {
      try {
        audioEngine.sleepFadeGain.disconnect(n);
      } catch {}
      try {
        n.disconnect();
      } catch {}
    }
    this.captureFilterNodes = [];
  }

  private startStrobeLoop(): void {
    if (this.strobeTimer !== null) return;
    const analyser = audioEngine.analyserNode;
    if (!this.strobeBins || this.strobeBins.length !== analyser.frequencyBinCount) {
      this.strobeBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    }

    const packet = new Uint8Array(4);
    packet[0] = 0x53; // 'S' strobe tag
    this.strobeTimer = setInterval(() => {
      if (
        !this.status.streamingStrobe ||
        !this.ws ||
        this.ws.readyState !== WebSocket.OPEN ||
        this.ws.bufferedAmount >= 65536 ||
        !this.strobeBins
      ) {
        return;
      }
      analyser.getByteFrequencyData(this.strobeBins);
      const hzPerBin = audioEngine.ctx.sampleRate / analyser.fftSize;
      const start = Math.max(1, Math.floor(32 / hzPerBin));
      const end = Math.min(this.strobeBins.length - 1, Math.ceil(95 / hzPerBin));
      let sum = 0;
      const cnt = Math.max(1, end - start + 1);
      for (let i = start; i <= end; i++) sum += this.strobeBins[i];
      packet[1] = Math.min(255, Math.round(sum / cnt));
      packet[2] = audioEngine.dropDetector.getStatus().state === 'DROP HIT' ? 1 : 0;
      packet[3] = 0;
      this.ws.send(packet.buffer);
    }, 50); // 20 Hz lightweight 4-byte pulses
  }

  private stopStrobeLoop(): void {
    if (this.strobeTimer !== null) {
      clearInterval(this.strobeTimer);
      this.strobeTimer = null;
    }
  }
}

export const phoneSwarmClient = PhoneSwarmClient.getInstance();
