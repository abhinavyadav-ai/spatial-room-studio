import { readSpeakerCorrection } from '../audio/speakerCorrection';
import { getBackendHttpBase } from '../utils/backendUrl';

export interface StemMixGains {
  vocal: number;
  instrument: number;
  bass: number;
  enabled: {
    vocal: boolean;
    instrument: boolean;
    bass: boolean;
  };
}

export interface DualStemRouterConfig {
  aux: StemMixGains;
  bluetooth: StemMixGains;
}

export interface NativeDualDevice {
  id: number;
  name: string;
  type: 'bluetooth' | 'wired';
  hostapi: string;
  defaultSampleRate: number;
  maxChannels?: number;
  isOnline?: boolean;
}

export interface NativeDualStatus {
  playing: boolean;
  paused: boolean;
  isSyncTest: boolean;
  positionSec: number;
  auxDelayMs: number;
  auxVolume: number;
  btVolume: number;
  driftMs: number;
  driftCorrectionPpm?: number;
  auxBufferMs?: number;
  btBufferMs?: number;
  auxUnderruns?: number;
  btUnderruns?: number;
  pcmChannels?: number;
  auxSampleRate?: number;
  btSampleRate?: number;
  stemRouter?: DualStemRouterConfig;
  hardwareSyncNote?: string;
  activeAuxName: string | null;
  activeBtName: string | null;
  error: string | null;
  notice?: string | null;
}

export class NativeDualClient {
  private static instance: NativeDualClient | null = null;
  private activePort: number = 3005;

  private inFlightStatus: Promise<NativeDualStatus> | null = null;
  private inFlightDevices: Promise<NativeDualDevice[]> | null = null;
  private inFlightSpeakerTest: Promise<void> | null = null;
  private stemRouterTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingStemRouter: DualStemRouterConfig | null = null;
  private stemRouterWaiters: Array<{
    resolve: (v: DualStemRouterConfig) => void;
    reject: (e: unknown) => void;
  }> = [];

  private getBaseUrl(): string {
    const base = getBackendHttpBase(this.activePort);
    return base ? `${base}/api/native-dual` : '/api/native-dual';
  }

  public static getInstance(): NativeDualClient {
    if (!NativeDualClient.instance) {
      NativeDualClient.instance = new NativeDualClient();
    }
    return NativeDualClient.instance;
  }

  public prewarm(): void {
    fetch(`${this.getBaseUrl()}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(20000),
    }).catch(() => {});
  }

  public async getHealth(): Promise<{ ok: boolean; engine?: string }> {
    const res = await fetch(`${this.getBaseUrl()}/health`, {
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || err.details || `Health check failed: HTTP ${res.status}`);
    }
    return res.json();
  }

  public async getDevices(force: boolean = false): Promise<NativeDualDevice[]> {
    if (this.inFlightDevices) return this.inFlightDevices;
    this.inFlightDevices = (async () => {
      let lastErr: Error | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const url = force ? `${this.getBaseUrl()}/devices?force=true` : `${this.getBaseUrl()}/devices`;
          const res = await fetch(url, {
            signal: AbortSignal.timeout(30000),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.message || err.details || `Device query failed: HTTP ${res.status}`);
          }
          const data = await res.json();
          return data.devices || [];
        } catch (e) {
          lastErr = e instanceof Error ? e : new Error(String(e));
          if (attempt === 0) await new Promise((r) => setTimeout(r, 400));
        }
      }
      throw lastErr || new Error('Failed to fetch devices');
    })().finally(() => {
      this.inFlightDevices = null;
    });
    return this.inFlightDevices;
  }

  public async play(params: {
    source: string;
    auxDeviceId?: number | null;
    btDeviceId?: number | null;
    auxDeviceName?: string | null;
    btDeviceName?: string | null;
    auxDelayMs?: number;
    auxVolume?: number;
    btVolume?: number;
    seekSec?: number;
  }): Promise<void> {
    let lastErr: Error | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(`${this.getBaseUrl()}/play`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
          signal: AbortSignal.timeout(30000),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.message || err.details || `Play failed with HTTP ${res.status}`);
        }
        return;
      } catch (e) {
        lastErr = e instanceof Error ? e : new Error(String(e));
        if (attempt === 0) await new Promise((r) => setTimeout(r, 400));
      }
    }
    throw lastErr || new Error('Play command failed after retry');
  }

  public async pause(): Promise<void> {
    const res = await fetch(`${this.getBaseUrl()}/pause`, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`Pause failed: HTTP ${res.status}`);
  }

  public async resume(): Promise<void> {
    const res = await fetch(`${this.getBaseUrl()}/resume`, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`Resume failed: HTTP ${res.status}`);
  }

  public async stop(): Promise<void> {
    const res = await fetch(`${this.getBaseUrl()}/stop`, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`Stop failed: HTTP ${res.status}`);
  }

  public async seek(positionSec: number): Promise<void> {
    const res = await fetch(`${this.getBaseUrl()}/seek`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ positionSec }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`Seek failed: HTTP ${res.status}`);
  }

  public async updateParams(params: {
    auxDelayMs?: number;
    auxVolume?: number;
    btVolume?: number;
  }): Promise<void> {
    const res = await fetch(`${this.getBaseUrl()}/params`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`Param update failed: HTTP ${res.status}`);
  }

  private pendingVolPayload: { auxVol?: number; btVol?: number } | null = null;
  private isSendingVol: boolean = false;

  public async setVolume(params: { auxVol?: number; btVol?: number }): Promise<void> {
    this.pendingVolPayload = { ...(this.pendingVolPayload || {}), ...params };
    if (this.isSendingVol) return;

    this.isSendingVol = true;
    try {
      while (this.pendingVolPayload) {
        const payload = this.pendingVolPayload;
        this.pendingVolPayload = null;
        try {
          await fetch(`${this.getBaseUrl()}/volume`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(2000),
          });
        } catch (e) {
          console.debug('[NativeDualClient] setVolume notice:', e);
        }
      }
    } finally {
      this.isSendingVol = false;
    }
  }

  public async flush(): Promise<void> {
    try {
      await fetch(`${this.getBaseUrl()}/flush`, {
        method: 'POST',
        signal: AbortSignal.timeout(2000),
      });
    } catch (e) {
      console.debug('[NativeDualClient] flush notice:', e);
    }
  }

  public async updateDsp(params: {
    eqBands?: number[];
    bassDb?: number;
    trebleDb?: number;
    vocalDb?: number;
    pureDirect?: boolean;
  }): Promise<void> {
    try {
      await fetch(`${this.getBaseUrl()}/dsp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(5000),
      });
    } catch (e) {
      // Non-blocking notice for UI responsiveness
      console.debug('[NativeDualClient] updateDsp notice:', e);
    }
  }

  public async startSyncTest(params: {
    auxDeviceId?: number | null;
    btDeviceId?: number | null;
    auxDelayMs?: number;
    auxVolume?: number;
    btVolume?: number;
    durationSec?: number;
  }): Promise<void> {
    const res = await fetch(`${this.getBaseUrl()}/sync-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`Sync test failed: HTTP ${res.status}`);
  }

  public async testSpeaker(params: {
    speaker: 'aux' | 'bt';
    deviceId?: number | null;
    volume?: number;
    durationSec?: number;
  }): Promise<void> {
    if (this.inFlightSpeakerTest) return this.inFlightSpeakerTest;
    this.inFlightSpeakerTest = (async () => {
      try {
        const res = await fetch(`${this.getBaseUrl()}/test-speaker`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.message || err.details || `Test speaker failed: HTTP ${res.status}`);
        }
      } finally {
        this.inFlightSpeakerTest = null;
      }
    })();
    return this.inFlightSpeakerTest;
  }

  public async getStatus(): Promise<NativeDualStatus> {
    if (this.inFlightStatus) return this.inFlightStatus;
    this.inFlightStatus = (async () => {
      try {
        const res = await fetch(`${this.getBaseUrl()}/status`, {
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) throw new Error(`Status query failed: HTTP ${res.status}`);
        return await res.json();
      } finally {
        this.inFlightStatus = null;
      }
    })();
    return this.inFlightStatus;
  }

  public async uploadTemp(file: Blob): Promise<string> {
    const res = await fetch(`${this.getBaseUrl()}/upload-temp`, {
      method: 'POST',
      body: file,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`Upload failed: HTTP ${res.status}`);
    const data = await res.json();
    return data.filePath;
  }

  public async startPcmBridge(params: {
    auxDeviceId?: number | null;
    btDeviceId?: number | null;
    auxDeviceName?: string | null;
    btDeviceName?: string | null;
    auxDelayMs?: number;
    auxVolume?: number;
    btVolume?: number;
    sampleRate?: number;
    channels?: 2 | 4;
    stemRouter?: DualStemRouterConfig;
  }): Promise<{ ok: boolean; gen: number; status: string; tcpPort: number; channels?: number }> {
    const res = await fetch(`${this.getBaseUrl()}/start-pcm-bridge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...params, auxRoomGains: readSpeakerCorrection(params.auxDeviceName),
        btRoomGains: readSpeakerCorrection(params.btDeviceName) }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || err.details || `start-pcm-bridge failed: HTTP ${res.status}`);
    }
    return res.json();
  }

  public async sonarCalibrate(params: {
    auxDeviceId?: number | null;
    btDeviceId?: number | null;
    auxDeviceName?: string | null;
    btDeviceName?: string | null;
  }): Promise<{
    success: boolean;
    measuredDelayMs: number;
    confidence: string;
    snr?: number;
    suggestedEqBands: number[];
    message?: string;
  }> {
    const res = await fetch(`${this.getBaseUrl()}/sonar-calibrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `Sonar calibration failed: HTTP ${res.status}`);
    }
    return res.json();
  }

  public async getFidelityCapabilities(deviceId?: number | null): Promise<{
    device: number;
    name: string;
    defaultSampleRate: number;
    maxChannels: number;
    sharedSupported: { rates: number[]; formats: string[] };
    exclusiveSupported: { rates: number[]; formats: string[] };
    supports24Bit: boolean;
    supports32Bit: boolean;
  }> {
    const query = deviceId != null ? `?device=${encodeURIComponent(String(deviceId))}` : '';
    const res = await fetch(`${this.getBaseUrl()}/fidelity/capabilities${query}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `Capabilities probe failed: HTTP ${res.status}`);
    }
    return res.json();
  }

  public async updateStemRouter(
    config: DualStemRouterConfig,
    immediate = false,
  ): Promise<DualStemRouterConfig> {
    if (immediate) {
      if (this.stemRouterTimer !== null) {
        clearTimeout(this.stemRouterTimer);
        this.stemRouterTimer = null;
      }
      this.pendingStemRouter = null;
      const waiters = this.stemRouterWaiters.splice(0, this.stemRouterWaiters.length);
      try {
        const res = await fetch(`${this.getBaseUrl()}/stem-router`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(config),
          signal: AbortSignal.timeout(4000),
        });
        if (!res.ok) throw new Error(`stem-router failed: HTTP ${res.status}`);
        const data = (await res.json()) as { ok?: boolean } & DualStemRouterConfig;
        const normalized: DualStemRouterConfig = { aux: data.aux, bluetooth: data.bluetooth };
        for (const w of waiters) w.resolve(normalized);
        return normalized;
      } catch (err) {
        for (const w of waiters) w.reject(err);
        throw err;
      }
    }

    this.pendingStemRouter = config;
    return new Promise<DualStemRouterConfig>((resolve, reject) => {
      this.stemRouterWaiters.push({ resolve, reject });
      if (this.stemRouterTimer !== null) return;
      this.stemRouterTimer = setTimeout(async () => {
        this.stemRouterTimer = null;
        const payload = this.pendingStemRouter;
        this.pendingStemRouter = null;
        const waiters = this.stemRouterWaiters.splice(0, this.stemRouterWaiters.length);
        if (!payload) return;
        try {
          const res = await fetch(`${this.getBaseUrl()}/stem-router`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(4000),
          });
          if (!res.ok) throw new Error(`stem-router failed: HTTP ${res.status}`);
          const data = (await res.json()) as { ok?: boolean } & DualStemRouterConfig;
          const normalized: DualStemRouterConfig = { aux: data.aux, bluetooth: data.bluetooth };
          for (const w of waiters) w.resolve(normalized);
        } catch (err) {
          for (const w of waiters) w.reject(err);
        }
      }, 45);
    });
  }

  public async playChirp(speaker: 'aux' | 'bt', deviceId?: number | null, volume = 0.8): Promise<void> {
    try {
      await fetch(`${this.getBaseUrl()}/chirp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ speaker, deviceId, volume }),
        signal: AbortSignal.timeout(5000),
      });
    } catch (e) {
      console.warn('[NativeDualClient] playChirp notice:', e);
    }
  }
}

export const nativeDualClient = NativeDualClient.getInstance();
