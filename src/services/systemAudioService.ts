import { buildBackendUrl } from '../utils/backendUrl';

export interface FeedbackRiskCheck {
  hasRisk: boolean;
  reason?: string;
}

export interface WasapiLoopbackSource {
  id: number;
  name: string;
  baseName: string;
  sampleRate: number;
  channels: number;
  isDefaultOutput: boolean;
}

export interface WasapiLoopbackStatus {
  active: boolean;
  backend: string;
  sourceDeviceId: number | null;
  sourceDeviceName: string | null;
  sampleRate: number;
  channels: number;
  bufferFrames: number;
  inputGain: number;
  capturedFrames: number;
  droppedFrames: number;
  bufferOccupancyPct: number;
  estimatedLatencyMs: number;
  reconnectAttempts: number;
  levels: { leftRms: number; rightRms: number; peak: number };
  error: string | null;
}

const getLoopbackApiBase = () => buildBackendUrl('/api/system-audio/loopback');

export class SystemAudioService {
  /**
   * Method 1: Capture Virtual Audio Cable with pure studio quality
   * Disables AGC, echo cancellation, and noise suppression for transparent bit-accurate delivery
   */
  public static async startVirtualCableCapture(deviceId?: string): Promise<MediaStream> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Web Audio mediaDevices API is not supported in this environment.');
    }

    const constraints: MediaStreamConstraints = {
      audio: {
        deviceId: deviceId && deviceId !== 'default' ? { exact: deviceId } : undefined,
        autoGainControl: false,
        echoCancellation: false,
        noiseSuppression: false,
        channelCount: 2,
        sampleRate: 48000,
      },
      video: false,
    };

    return await navigator.mediaDevices.getUserMedia(constraints);
  }

  /**
   * Method 2: Capture Windows WASAPI Loopback via Electron getDisplayMedia handler
   * Immediately stops video track and routes pure loopback system audio
   */
  public static async startWasapiLoopbackCapture(): Promise<MediaStream> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      throw new Error('getDisplayMedia is not supported in this runtime.');
    }

    const stream = await navigator.mediaDevices.getDisplayMedia({
      audio: true,
      video: true,
    });

    // Terminate the video track immediately - we only need zero-latency audio loopback
    stream.getVideoTracks().forEach((track) => track.stop());

    if (stream.getAudioTracks().length === 0) {
      throw new Error('No audio loopback track captured. Ensure display media audio is granted.');
    }

    return stream;
  }

  /**
   * Safe stream teardown
   */
  public static stopStream(stream: MediaStream | null): void {
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
    }
  }

  /**
   * Query all available audio input endpoints (Virtual Cables, Mics, Loopbacks)
   */
  public static async enumerateInputDevices(): Promise<MediaDeviceInfo[]> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      return [];
    }

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices.filter((d) => d.kind === 'audioinput');
    } catch (err) {
      console.warn('Failed to enumerate audio input devices:', err);
      return [];
    }
  }

  /**
   * Native PyAudioWPatch WASAPI Loopback helpers (zero screen/video capture)
   */
  public static async enumerateWasapiLoopbackDevices(): Promise<{
    supported: boolean;
    loopbackSources: WasapiLoopbackSource[];
    defaultLoopbackId: number | null;
    error?: string;
  }> {
    try {
      const res = await fetch(`${getLoopbackApiBase()}/devices`, { cache: 'no-store' });
      if (!res.ok) {
        return { supported: false, loopbackSources: [], defaultLoopbackId: null, error: `HTTP ${res.status}` };
      }
      return await res.json();
    } catch (err) {
      return {
        supported: false,
        loopbackSources: [],
        defaultLoopbackId: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public static async startNativeWasapiLoopback(params: {
    sourceDeviceId?: number | null;
    outputLabel?: string;
    bufferFrames?: number;
    inputGain?: number;
    targetSampleRate?: number;
  }): Promise<{
    ok: boolean;
    blocked?: boolean;
    error?: string;
    message?: string;
    status?: WasapiLoopbackStatus;
  }> {
    const res = await fetch(`${getLoopbackApiBase()}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => ({ ok: false, message: `HTTP ${res.status}` }));
    return data;
  }

  public static async stopNativeWasapiLoopback(): Promise<void> {
    try {
      await fetch(`${getLoopbackApiBase()}/stop`, { method: 'POST' });
    } catch {
      // ignore on offline/shutdown
    }
  }

  public static async setNativeWasapiLoopbackGain(inputGain: number): Promise<void> {
    try {
      await fetch(`${getLoopbackApiBase()}/gain`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputGain }),
      });
    } catch {
      // ignore
    }
  }

  public static async getNativeWasapiLoopbackStatus(): Promise<WasapiLoopbackStatus | null> {
    try {
      const res = await fetch(`${getLoopbackApiBase()}/status`, { cache: 'no-store' });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  /**
   * Strictly detects and blocks feedback loops before they reach speakers
   */
  public static checkFeedbackRisk(inputLabel: string, outputLabel: string): FeedbackRiskCheck {
    if (!inputLabel || !outputLabel) return { hasRisk: false };

    const inLow = inputLabel.toLowerCase();
    const outLow = outputLabel.toLowerCase();

    // 0. Exact Windows endpoint loopback collision (e.g. Speakers [Loopback] -> Speakers)
    const cleanIn = inLow.replace(/\s*\[loopback\]\s*$/i, '').replace(/^default\s*-\s*/i, '').trim();
    const cleanOut = outLow.replace(/^default\s*-\s*/i, '').trim();
    if (
      cleanIn.length > 6 &&
      cleanOut.length > 6 &&
      !cleanOut.includes('cable') &&
      (cleanIn === cleanOut || cleanIn.includes(cleanOut) || cleanOut.includes(cleanIn))
    ) {
      return {
        hasRisk: true,
        reason: `Critical Feedback Loop Hazard: Loopback source "${inputLabel}" and active output "${outputLabel}" share the same endpoint. Select a different speaker or VB-Cable.`,
      };
    }

    // 1. Virtual Cable Loopback collision
    if (inLow.includes('cable') && outLow.includes('cable')) {
      return {
        hasRisk: true,
        reason:
          'Critical Feedback Loop Hazard: VB-Audio Cable is selected as both Input and Output! Route Output to your physical speakers (Sony SA-D40 or Mivi Soundbar) instead.',
      };
    }

    // 2. VoiceMeeter Loopback collision
    if (inLow.includes('voicemeeter') && outLow.includes('voicemeeter')) {
      return {
        hasRisk: true,
        reason:
          'Critical Feedback Loop Hazard: VoiceMeeter is selected as both Input and Output! Select a physical speaker for output.',
      };
    }

    // 3. Open Room Microphone -> Open Room Speaker feedback scream
    if (
      (inLow.includes('mic') || inLow.includes('microphone') || inLow.includes('array') || inLow.includes('input')) &&
      (outLow.includes('speaker') || outLow.includes('soundbar') || outLow.includes('realtek')) &&
      !outLow.includes('headphone') &&
      !outLow.includes('earphone')
    ) {
      return {
        hasRisk: true,
        reason:
          'Acoustic Feedback Warning: Live microphone input routed directly to room speakers may cause loud screeching feedback. Wear headphones or route Spotify/YouTube through VB-Audio Cable instead.',
      };
    }

    return { hasRisk: false };
  }
}
