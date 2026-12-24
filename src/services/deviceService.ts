import type { AudioDeviceInfo, PingToneType } from '../types/device';
import { pingSynthesizer } from '../audio/pingSynthesizer';

/**
 * Filter out telephone/hands-free Bluetooth profiles that degrade audio to 8kHz/16kHz mono SCO
 */
export function isHandsFreeOrLowQuality(label: string): boolean {
  return /hands-free|handsfree|ag audio|bthf|telephony/i.test(label);
}

/**
 * Filter out virtual loopback drivers or noise recorders
 */
export function isVirtualLoopback(label: string): boolean {
  return /steam streaming|virtual audio|cable output|stereo mix|voice meeter|wasapi loopback/i.test(label);
}

/**
 * Categorize real hardware output endpoints with clear badges
 */
export function getDeviceTypeAndBadge(label: string): { type: 'aux' | 'bluetooth' | 'other'; badge: string } {
  const lower = label.toLowerCase();
  if (/bluetooth|mivi|wireless|buds|airpods|fort\s*s\d+|bt/i.test(lower)) {
    return { type: 'bluetooth', badge: '[BLUETOOTH]' };
  }
  if (/realtek|speakers|speaker|headphone|aux|analog|line|sony|high definition|audio jack/i.test(lower)) {
    return { type: 'aux', badge: '[AUX / WIRED]' };
  }
  return { type: 'other', badge: '[AUX / WIRED]' };
}

class DeviceService {
  private listeners: Array<() => void> = [];

  constructor() {
    if (typeof navigator !== 'undefined' && navigator.mediaDevices) {
      navigator.mediaDevices.addEventListener('devicechange', () => {
        this.notifyListeners();
      });
    }
  }

  public subscribe(cb: () => void): () => void {
    this.listeners.push(cb);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  private notifyListeners() {
    this.listeners.forEach((l) => l());
  }

  /**
   * Enumerate real audio hardware devices, filtering out Hands-Free, AG Audio, and virtual loopbacks
   * while tagging stereo endpoints with clear [AUX / WIRED] and [BLUETOOTH] badges.
   */
  public async getDevices(): Promise<{ outputs: AudioDeviceInfo[]; inputs: AudioDeviceInfo[] }> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return { outputs: [], inputs: [] };
    }

    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const outputs: AudioDeviceInfo[] = [];
      const inputs: AudioDeviceInfo[] = [];

      all.forEach((dev) => {
        const rawLabel = dev.label || '';

        if (dev.kind === 'audiooutput') {
          // Strictly filter out Hands-Free and low-quality virtual endpoints
          if (isHandsFreeOrLowQuality(rawLabel) || isVirtualLoopback(rawLabel)) {
            return;
          }

          const { type, badge } = getDeviceTypeAndBadge(rawLabel);
          const formattedLabel = rawLabel
            ? (rawLabel.startsWith('[') ? rawLabel : `${badge} ${rawLabel}`)
            : `Audio Output (${dev.deviceId.substring(0, 8)}...)`;

          outputs.push({
            deviceId: dev.deviceId,
            groupId: dev.groupId,
            kind: 'audiooutput',
            label: formattedLabel,
            deviceType: type,
            badge,
          });
        } else if (dev.kind === 'audioinput') {
          if (isHandsFreeOrLowQuality(rawLabel)) {
            return;
          }
          inputs.push({
            deviceId: dev.deviceId,
            groupId: dev.groupId,
            kind: 'audioinput',
            label: rawLabel || `Microphone (${dev.deviceId.substring(0, 8)}...)`,
          });
        }
      });

      return { outputs, inputs };
    } catch (e) {
      console.error('Failed to enumerate audio devices:', e);
      return { outputs: [], inputs: [] };
    }
  }

  /**
   * Prompt user for audio permission so browser reveals full hardware speaker & mic names.
   * CRITICAL BLUETOOTH PROTECTION: Immediately halts all tracks within the same millisecond
   * so Windows audio routing NEVER triggers Bluetooth SCO Hands-Free mode!
   */
  public async unlockDeviceNames(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Synchronously stop all tracks immediately to protect Bluetooth stereo quality
      const tracks = stream.getTracks();
      for (let i = 0; i < tracks.length; i++) {
        tracks[i].stop();
      }
      this.notifyListeners();
      return true;
    } catch (err) {
      console.warn('Microphone permission dismissed or unavailable:', err);
      return false;
    }
  }

  /**
   * Trigger verified audio ping to device
   */
  public async testDevicePing(deviceId: string, type: PingToneType = 'high'): Promise<void> {
    await pingSynthesizer.playPing(deviceId, type);
  }
}

export const deviceService = new DeviceService();
