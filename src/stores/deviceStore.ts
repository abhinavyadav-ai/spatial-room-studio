import { create } from 'zustand';
import { debouncedStorage } from '../utils/debouncedStorage';
import type { AudioDeviceInfo, PingToneType } from '../types/device';
import { deviceService } from '../services/deviceService';

interface DeviceState {
  outputs: AudioDeviceInfo[];
  inputs: AudioDeviceInfo[];
  primaryDeviceId: string | null;
  secondaryDeviceId: string | null;
  isUnlocked: boolean;
  testingDeviceId: string | null;
  isLoading: boolean;

  // Actions
  refreshDevices: () => Promise<void>;
  setPrimaryDeviceId: (id: string | null) => void;
  setSecondaryDeviceId: (id: string | null) => void;
  unlockDeviceNames: () => Promise<boolean>;
  playPingTest: (deviceId: string, type?: PingToneType) => Promise<void>;
}

const STORAGE_KEY = 'spatial_studio_devices_v1';

function loadPersistedDeviceIds() {
  try {
    const raw = debouncedStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (e) {
    console.warn('Failed to load device assignments from localStorage', e);
  }
  return { primary: 'default', secondary: null };
}

const saved = loadPersistedDeviceIds();

export const useDeviceStore = create<DeviceState>((set, get) => ({
  outputs: [],
  inputs: [],
  primaryDeviceId: saved.primary,
  secondaryDeviceId: saved.secondary,
  isUnlocked: false,
  testingDeviceId: null,
  isLoading: false,

  refreshDevices: async () => {
    set({ isLoading: true });
    const { outputs, inputs } = await deviceService.getDevices();

    // Check if device labels are unlocked (labels are non-empty)
    const hasLabels = outputs.some((o) => o.label && !o.label.startsWith('Audio Output ('));

    // Validate primary device: if not found in outputs, fall back to default or outputs[0]
    let primary = get().primaryDeviceId;
    const outputIds = new Set(outputs.map((o) => o.deviceId));

    if (primary && primary !== 'default' && outputs.length > 0 && !outputIds.has(primary)) {
      primary = 'default';
    } else if (!primary && outputs.length > 0) {
      primary = outputs[0].deviceId;
    }

    // Validate secondary device: if missing or same as primary, silently reset to null
    let secondary = get().secondaryDeviceId;
    if (secondary) {
      if (secondary === primary || (secondary !== 'default' && outputs.length > 0 && !outputIds.has(secondary))) {
        secondary = null;
      }
    }

    // Persist verified devices back to localStorage
    try {
      debouncedStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ primary, secondary }),
        350
      );
    } catch {}

    set({
      outputs,
      inputs,
      isUnlocked: hasLabels,
      primaryDeviceId: primary,
      secondaryDeviceId: secondary,
      isLoading: false,
    });
  },

  setPrimaryDeviceId: (primaryDeviceId) => {
    let secondary = get().secondaryDeviceId;
    if (secondary === primaryDeviceId) {
      secondary = null;
    }
    set({ primaryDeviceId, secondaryDeviceId: secondary });
    try {
      debouncedStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          primary: primaryDeviceId,
          secondary,
        }),
        350
      );
    } catch {}
  },

  setSecondaryDeviceId: (secondaryDeviceId) => {
    // If user tries to set secondary to same as primary, silently set to null
    const safeSecondary = secondaryDeviceId === get().primaryDeviceId ? null : secondaryDeviceId;
    set({ secondaryDeviceId: safeSecondary });
    try {
      debouncedStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          primary: get().primaryDeviceId,
          secondary: safeSecondary,
        }),
        350
      );
    } catch {}
  },

  unlockDeviceNames: async () => {
    const success = await deviceService.unlockDeviceNames();
    if (success) {
      await get().refreshDevices();
    }
    return success;
  },

  playPingTest: async (deviceId: string, type: PingToneType = 'high') => {
    set({ testingDeviceId: deviceId });
    try {
      await deviceService.testDevicePing(deviceId, type);
    } finally {
      setTimeout(() => {
        if (get().testingDeviceId === deviceId) {
          set({ testingDeviceId: null });
        }
      }, 500);
    }
  },
}));

// Auto-wire device service subscription
if (typeof window !== 'undefined') {
  deviceService.subscribe(() => {
    useDeviceStore.getState().refreshDevices();
  });
  // Initial device query
  useDeviceStore.getState().refreshDevices();
}
