import type { EqPresetName } from '../stores/audioStore';
import { buildBackendUrl } from '../utils/backendUrl';

export interface DeviceAutoEqStatus {
  enabled: boolean;
  detectedDeviceLabel: string;
  matchedEqPreset: EqPresetName;
  deviceCategory: string;
  lastUpdatedAt: number | null;
}

type StatusListener = (status: DeviceAutoEqStatus) => void;

const STORAGE_KEY = 'spatial_studio_auto_device_eq_v1';

class DeviceAutoEqService {
  private static instance: DeviceAutoEqService | null = null;

  private status: DeviceAutoEqStatus = {
    enabled: false,
    detectedDeviceLabel: 'Not scanned (Off)',
    matchedEqPreset: 'Flat',
    deviceCategory: 'Inactive',
    lastUpdatedAt: null,
  };

  private debounceTimer: number | null = null;
  private listeners: Set<StatusListener> = new Set();
  private isListening = false;
  private lastAppliedSignature = '';

  private constructor() {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.enabled === true) {
          this.status.enabled = true;
        }
      }
    } catch {}
  }

  public static getInstance(): DeviceAutoEqService {
    if (!DeviceAutoEqService.instance) {
      DeviceAutoEqService.instance = new DeviceAutoEqService();
    }
    return DeviceAutoEqService.instance;
  }

  public getStatus(): DeviceAutoEqStatus {
    return { ...this.status };
  }

  public subscribe(listener: StatusListener): () => void {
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

  public initIfEnabled(): void {
    if (this.status.enabled) {
      this.attachDeviceListener();
      this.detectAndApplyProfile(false).catch(() => {});
    }
  }

  public setEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ enabled: next }));
      }
    } catch {}

    if (next) {
      this.status = {
        ...this.status,
        enabled: true,
        detectedDeviceLabel:
          this.status.detectedDeviceLabel === 'Not scanned (Off)'
            ? 'Scanning outputs...'
            : this.status.detectedDeviceLabel,
        deviceCategory: 'Scanning...',
      };
      this.notify();
      this.attachDeviceListener();
      this.detectAndApplyProfile(true).catch(() => {});
    } else {
      this.detachDeviceListener();
      this.lastAppliedSignature = '';
      this.status = {
        ...this.status,
        enabled: false,
        deviceCategory: 'Dormant (Off)',
      };
      this.notify();
    }
  }

  private handleDeviceChange = () => {
    if (!this.status.enabled) return;
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = window.setTimeout(() => {
      this.debounceTimer = null;
      this.detectAndApplyProfile(true).catch(() => {});
    }, 800);
  };

  private attachDeviceListener(): void {
    if (this.isListening || typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) {
      return;
    }
    navigator.mediaDevices.addEventListener('devicechange', this.handleDeviceChange);
    this.isListening = true;
  }

  private detachDeviceListener(): void {
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.isListening && typeof navigator !== 'undefined' && navigator.mediaDevices?.removeEventListener) {
      navigator.mediaDevices.removeEventListener('devicechange', this.handleDeviceChange);
    }
    this.isListening = false;
  }

  public classifyDeviceLabel(label: string): { preset: EqPresetName; category: string } {
    const low = (label || '').toLowerCase();
    if (/scarlett|focusrite|dac|fiio|asio|studio|motu|topping|ifi|audient/.test(low)) {
      return { preset: 'Flat', category: 'Studio DAC / Monitor' };
    }
    if (/hdmi|nvidia|display audio|lg|samsung|bravia|tv|monitor audio/.test(low)) {
      return { preset: 'Cinematic', category: 'HDMI / TV Audio' };
    }
    if (/bluetooth|mivi|airpods|buds|headphone|earphone|wh-|wf-|jbl|bose|sennheiser|beats|wireless/.test(low)) {
      return { preset: 'Acoustic', category: 'Bluetooth / Headphones' };
    }
    if (/sony|realtek|speaker|soundbar|aux|line out|subwoofer|high definition audio/.test(low)) {
      return { preset: 'Bass Boost', category: 'Desktop / AUX Speaker' };
    }
    return { preset: 'Studio', category: 'Default Output' };
  }

  public async detectAndApplyProfile(forceApply = false): Promise<DeviceAutoEqStatus> {
    if (!this.status.enabled) return this.getStatus();

    const labels: string[] = [];

    // 1. Check active Python AUX/BT names from /api/native-dual/status if active
    try {
      const res = await fetch(buildBackendUrl('/api/native-dual/status'), {
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) {
        const dual = (await res.json()) as {
          isPlaying?: boolean;
          auxDeviceName?: string;
          btDeviceName?: string;
        };
        if (dual.auxDeviceName) labels.push(dual.auxDeviceName);
        if (dual.btDeviceName) labels.push(dual.btDeviceName);
      }
    } catch {}

    // 2. Check Web MediaDevices enumerated audio outputs
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices) {
      try {
        const devs = await navigator.mediaDevices.enumerateDevices();
        const outputs = devs.filter((d) => d.kind === 'audiooutput' && d.label);
        const defaultOut = outputs.find((o) => o.deviceId === 'default') || outputs[0];
        if (defaultOut?.label) {
          labels.push(defaultOut.label);
        }
      } catch {}
    }

    const combinedLabel = labels.length > 0 ? Array.from(new Set(labels)).join(' + ') : 'System Default Speaker';
    const { preset, category } = this.classifyDeviceLabel(combinedLabel);

    this.status = {
      enabled: true,
      detectedDeviceLabel: combinedLabel,
      matchedEqPreset: preset,
      deviceCategory: category,
      lastUpdatedAt: Date.now(),
    };

    const signature = `${combinedLabel}::${preset}`;
    if (forceApply || signature !== this.lastAppliedSignature) {
      this.lastAppliedSignature = signature;
      try {
        const { useAudioStore } = await import('../stores/audioStore');
        useAudioStore.getState().applyEqPreset(preset);
      } catch {}
    }

    this.notify();
    return this.getStatus();
  }
}

export const deviceAutoEqService = DeviceAutoEqService.getInstance();
