export interface NativeAudioDevice {
  index: number;
  name: string;
  sampleRate: number;
  channels: number;
  isDefault: boolean;
}

export interface NativeDeviceList {
  outputs: NativeAudioDevice[];
  loopbacks: NativeAudioDevice[];
}

export interface NativeSyncStatus {
  running: boolean;
  status: string;
  delayMs: number;
  gain: number;
  muted?: boolean;
  inRate?: number;
  outRate?: number;
  eqEnabled?: boolean;
  bassGain?: number;
  clarityGain?: number;
  chunkFrames?: number;
}

type MessageHandler = (data: unknown) => void;

export class NativeSyncClient {
  private ws: WebSocket | null = null;
  private url: string = 'ws://127.0.0.1:3012';
  private pendingResolvers: Array<{ resolve: MessageHandler; reject: (err: Error) => void }> = [];
  private isConnecting: boolean = false;
  private onStatusChangeCallbacks: Set<(status: NativeSyncStatus) => void> = new Set();
  private onConnectionChangeCallbacks: Set<(connected: boolean) => void> = new Set();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(url?: string) {
    if (url) this.url = url;
  }

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public onStatusChange(cb: (status: NativeSyncStatus) => void): () => void {
    this.onStatusChangeCallbacks.add(cb);
    return () => this.onStatusChangeCallbacks.delete(cb);
  }

  public onConnectionChange(cb: (connected: boolean) => void): () => void {
    this.onConnectionChangeCallbacks.add(cb);
    return () => this.onConnectionChangeCallbacks.delete(cb);
  }

  public async connect(): Promise<boolean> {
    if (this.isConnected()) return true;
    if (this.isConnecting) return false;

    this.isConnecting = true;

    return new Promise((resolve) => {
      let resolved = false;
      const finish = (ok: boolean) => {
        if (!resolved) {
          resolved = true;
          this.isConnecting = false;
          this.notifyConnectionChange(ok);
          resolve(ok);
        }
      };

      try {
        const socket = new WebSocket(this.url);

        const timeout = setTimeout(() => {
          if (socket.readyState === WebSocket.OPEN) {
            try {
              socket.close();
            } catch {}
          } else {
            socket.onopen = null;
            socket.onclose = null;
            socket.onerror = null;
            socket.onmessage = null;
          }
          finish(false);
        }, 1200);

        socket.onopen = () => {
          clearTimeout(timeout);
          this.ws = socket;
          finish(true);
        };

        socket.onmessage = (event) => {
          try {
            const parsed = JSON.parse(event.data);
            const handler = this.pendingResolvers.shift();
            if (handler) {
              if (parsed.ok) {
                handler.resolve(parsed.data);
              } else {
                handler.reject(new Error(parsed.error || 'Native Sync error'));
              }
            }
          } catch (err) {
            console.warn('[NativeSyncClient] Failed to parse WS message:', err);
          }
        };

        socket.onclose = () => {
          clearTimeout(timeout);
          this.ws = null;
          finish(false);
          this.drainPending(new Error('Connection closed'));
        };

        socket.onerror = () => {
          clearTimeout(timeout);
          finish(false);
        };
      } catch {
        finish(false);
      }
    });
  }

  private notifyConnectionChange(connected: boolean) {
    this.onConnectionChangeCallbacks.forEach((cb) => {
      try {
        cb(connected);
      } catch {}
    });
  }

  private drainPending(err: Error) {
    while (this.pendingResolvers.length > 0) {
      const item = this.pendingResolvers.shift();
      item?.reject(err);
    }
  }

  private async sendCommand<T>(cmd: Record<string, unknown>): Promise<T> {
    if (!this.isConnected()) {
      const ok = await this.connect();
      if (!ok || !this.ws) {
        throw new Error('Native Sync Engine is offline (ws://127.0.0.1:3012). Ensure Python engine is running.');
      }
    }

    return new Promise((resolve, reject) => {
      this.pendingResolvers.push({
        resolve: (data) => resolve(data as T),
        reject,
      });

      try {
        this.ws!.send(JSON.stringify(cmd));
      } catch (err) {
        this.pendingResolvers.pop();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  public async getDevices(): Promise<NativeDeviceList> {
    return this.sendCommand<NativeDeviceList>({ cmd: 'devices' });
  }

  public async start(auxIndex: number, loopbackIndex?: number): Promise<NativeSyncStatus> {
    const payload: Record<string, unknown> = { cmd: 'start', auxIndex };
    if (loopbackIndex !== undefined) {
      payload.loopbackIndex = loopbackIndex;
    }
    const status = await this.sendCommand<NativeSyncStatus>(payload);
    this.notifyStatus(status);
    return status;
  }

  public async stop(): Promise<NativeSyncStatus> {
    const status = await this.sendCommand<NativeSyncStatus>({ cmd: 'stop' });
    this.notifyStatus(status);
    return status;
  }

  public async setConfig(config: { delayMs?: number; gain?: number; muted?: boolean }): Promise<NativeSyncStatus> {
    const status = await this.sendCommand<NativeSyncStatus>({ cmd: 'config', ...config });
    this.notifyStatus(status);
    return status;
  }

  public async getStatus(): Promise<NativeSyncStatus> {
    const status = await this.sendCommand<NativeSyncStatus>({ cmd: 'status' });
    this.notifyStatus(status);
    return status;
  }

  public async triggerPulse(target: 'aux' | 'loopback' = 'aux'): Promise<boolean> {
    const res = await this.sendCommand<{ pulseTriggered: boolean }>({ cmd: 'pulse', target });
    return res.pulseTriggered;
  }

  public async setAutoDelay(delayMs: number): Promise<number> {
    const res = await this.sendCommand<{ delayMs: number }>({ cmd: 'auto_delay', delayMs });
    return res.delayMs;
  }

  public async setEq(config: { bassGain?: number; clarityGain?: number; enabled?: boolean }): Promise<{
    eqEnabled: boolean;
    bassGain: number;
    clarityGain: number;
  }> {
    return await this.sendCommand<{ eqEnabled: boolean; bassGain: number; clarityGain: number }>({
      cmd: 'eq',
      ...config,
    });
  }

  private notifyStatus(status: NativeSyncStatus) {
    this.onStatusChangeCallbacks.forEach((cb) => {
      try {
        cb(status);
      } catch {}
    });
  }

  public disconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      if (socket.readyState === WebSocket.OPEN) {
        try {
          socket.close();
        } catch {}
      } else {
        socket.onopen = null;
        socket.onclose = null;
        socket.onerror = null;
        socket.onmessage = null;
      }
    }
    this.isConnecting = false;
    this.notifyConnectionChange(false);
  }
}

export const nativeSyncClient = new NativeSyncClient();
