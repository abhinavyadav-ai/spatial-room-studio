import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  nativeSyncClient,
  type NativeAudioDevice,
  type NativeDeviceList,
  type NativeSyncStatus,
} from '../services/nativeSyncClient';

export interface NativeSyncState {
  isAvailable: boolean;
  isConnecting: boolean;
  running: boolean;
  statusMsg: string;
  outputs: NativeAudioDevice[];
  loopbacks: NativeAudioDevice[];
  selectedLoopbackIndex: number | null;
  selectedAuxIndex: number | null;
  auxDeviceName: string | null;
  loopbackDeviceName: string | null;
  delayMs: number;
  gain: number;
  muted: boolean;
  inRate: number;
  outRate: number;
  bassGain: number;
  clarityGain: number;
  eqEnabled: boolean;
  chunkFrames: number;
  error: string | null;

  // Actions
  checkConnection: () => Promise<boolean>;
  refreshDevices: () => Promise<void>;
  setSelectedLoopbackIndex: (index: number | null) => void;
  setSelectedAuxIndex: (index: number | null) => void;
  setDelayMs: (ms: number) => Promise<void>;
  adjustDelayMs: (delta: number) => Promise<void>;
  setAutoDelay: (delayMs: number) => Promise<void>;
  triggerPulse: (target: 'aux' | 'loopback') => Promise<boolean>;
  setEq: (
    configOrBass?: { bassGain?: number; clarityGain?: number; enabled?: boolean; eqEnabled?: boolean } | number,
    clarityGain?: number,
    enabled?: boolean
  ) => Promise<void>;
  setGain: (gain: number) => Promise<void>;
  toggleMute: () => Promise<void>;
  startSync: () => Promise<boolean>;
  stopSync: () => Promise<boolean>;
  launchPythonHelper: () => Promise<boolean>;
}

export const useNativeSyncStore = create<NativeSyncState>()(
  persist(
    (set, get) => ({
      isAvailable: false,
      isConnecting: false,
      running: false,
      statusMsg: 'Offline — Click to Start',
      outputs: [],
      loopbacks: [],
      selectedLoopbackIndex: null,
      selectedAuxIndex: null,
      auxDeviceName: null,
      loopbackDeviceName: null,
      delayMs: 0.0,
      gain: 1.0,
      muted: false,
      inRate: 48000,
      outRate: 48000,
      bassGain: 2.5,
      clarityGain: 1.5,
      eqEnabled: true,
      chunkFrames: 256,
      error: null,

      checkConnection: async () => {
        set({ isConnecting: true, error: null });
        try {
          const connected = await nativeSyncClient.connect();
          set({ isAvailable: connected, isConnecting: false });

          if (connected) {
            await get().refreshDevices();
            const status = await nativeSyncClient.getStatus();
            set({
              running: status.running,
              statusMsg: status.status || (status.running ? 'Active' : 'Idle'),
              delayMs: status.delayMs ?? get().delayMs,
              gain: status.gain ?? get().gain,
              muted: status.muted ?? get().muted,
              inRate: status.inRate || get().inRate,
              outRate: status.outRate || get().outRate,
            });
          }
          return connected;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          set({ isAvailable: false, isConnecting: false, error: msg });
          return false;
        }
      },

      refreshDevices: async () => {
        try {
          const devList: NativeDeviceList = await nativeSyncClient.getDevices();
          set({
            outputs: devList.outputs || [],
            loopbacks: devList.loopbacks || [],
            error: null,
          });

          const state = get();

          // 1. Restore Loopback selection
          if (state.loopbackDeviceName) {
            const matchedLb = devList.loopbacks.find((d) => d.name === state.loopbackDeviceName);
            if (matchedLb) {
              set({ selectedLoopbackIndex: matchedLb.index });
            }
          }
          if (get().selectedLoopbackIndex === null && devList.loopbacks.length > 0) {
            // Prefer Bluetooth loopback (e.g. Mivi Fort S60) or default loopback
            const mivi = devList.loopbacks.find((d) => d.name.toLowerCase().includes('mivi') || d.name.toLowerCase().includes('fort'));
            const defaultLb = devList.loopbacks.find((d) => d.isDefault) || devList.loopbacks[0];
            const target = mivi || defaultLb;
            set({ selectedLoopbackIndex: target.index, loopbackDeviceName: target.name });
          }

          // 2. Restore AUX selection
          if (state.auxDeviceName) {
            const matchedAux = devList.outputs.find((d) => d.name === state.auxDeviceName);
            if (matchedAux) {
              set({ selectedAuxIndex: matchedAux.index });
            }
          }
          if (get().selectedAuxIndex === null && devList.outputs.length > 0) {
            // Prefer Cirrus Logic AUX / Realtek speakers (Sony SA-D40)
            const aux = devList.outputs.find(
              (d) =>
                d.name.toLowerCase().includes('cirrus') ||
                d.name.toLowerCase().includes('realtek') ||
                d.name.toLowerCase().includes('speakers')
            );
            const nonDefault = devList.outputs.find((d) => !d.isDefault) || devList.outputs[0];
            const target = aux || nonDefault;
            set({ selectedAuxIndex: target.index, auxDeviceName: target.name });
          }
        } catch (err) {
          console.warn('[NativeSyncStore] Failed to query devices:', err);
        }
      },

      setSelectedLoopbackIndex: (index: number | null) => {
        const dev = get().loopbacks.find((d) => d.index === index);
        set({ selectedLoopbackIndex: index, loopbackDeviceName: dev?.name || null });
      },

      setSelectedAuxIndex: (index: number | null) => {
        const dev = get().outputs.find((d) => d.index === index);
        set({ selectedAuxIndex: index, auxDeviceName: dev?.name || null });
      },

      setDelayMs: async (ms: number) => {
        const clamped = Math.max(0, Math.min(600, ms));
        set({ delayMs: clamped });
        if (get().isAvailable) {
          try {
            await nativeSyncClient.setConfig({ delayMs: clamped });
          } catch (err) {
            console.warn('[NativeSyncStore] Failed to send delay config:', err);
          }
        }
      },

      adjustDelayMs: async (delta: number) => {
        const newDelay = get().delayMs + delta;
        await get().setDelayMs(newDelay);
      },

      setAutoDelay: async (delayMs: number) => {
        const clamped = Math.max(0, Math.min(600, delayMs));
        set({ delayMs: clamped });
        if (get().isAvailable) {
          try {
            await nativeSyncClient.setAutoDelay(clamped);
          } catch (err) {
            console.warn('[NativeSyncStore] Failed to send auto delay:', err);
          }
        }
      },

      triggerPulse: async (target: 'aux' | 'loopback') => {
        if (!get().isAvailable) return false;
        try {
          return await nativeSyncClient.triggerPulse(target);
        } catch (err) {
          console.warn('[NativeSyncStore] Failed to trigger pulse:', err);
          return false;
        }
      },

      setEq: async (
        configOrBass?: { bassGain?: number; clarityGain?: number; enabled?: boolean; eqEnabled?: boolean } | number,
        clarityGain?: number,
        enabled?: boolean
      ) => {
        let newBass = get().bassGain;
        let newClarity = get().clarityGain;
        let newEnabled = get().eqEnabled;

        if (typeof configOrBass === 'object' && configOrBass !== null) {
          if (configOrBass.bassGain !== undefined) newBass = Math.max(-12, Math.min(12, configOrBass.bassGain));
          if (configOrBass.clarityGain !== undefined) newClarity = Math.max(-12, Math.min(12, configOrBass.clarityGain));
          if (configOrBass.enabled !== undefined) newEnabled = configOrBass.enabled;
          if (configOrBass.eqEnabled !== undefined) newEnabled = configOrBass.eqEnabled;
        } else {
          if (configOrBass !== undefined) newBass = Math.max(-12, Math.min(12, configOrBass));
          if (clarityGain !== undefined) newClarity = Math.max(-12, Math.min(12, clarityGain));
          if (enabled !== undefined) newEnabled = enabled;
        }

        set({ bassGain: newBass, clarityGain: newClarity, eqEnabled: newEnabled });
        if (get().isAvailable) {
          try {
            await nativeSyncClient.setEq({ bassGain: newBass, clarityGain: newClarity, enabled: newEnabled });
          } catch (err) {
            console.warn('[NativeSyncStore] Failed to send EQ config:', err);
          }
        }
      },

      setGain: async (gain: number) => {
        const clamped = Math.max(0, Math.min(1.5, gain));
        set({ gain: clamped });
        if (get().isAvailable) {
          try {
            await nativeSyncClient.setConfig({ gain: clamped });
          } catch (err) {
            console.warn('[NativeSyncStore] Failed to send gain config:', err);
          }
        }
      },

      toggleMute: async () => {
        const newMuted = !get().muted;
        set({ muted: newMuted });
        if (get().isAvailable) {
          try {
            await nativeSyncClient.setConfig({ muted: newMuted });
          } catch (err) {
            console.warn('[NativeSyncStore] Failed to send mute config:', err);
          }
        }
      },

      startSync: async () => {
        const { selectedAuxIndex, selectedLoopbackIndex } = get();
        if (selectedAuxIndex === null) {
          set({ error: 'Please select an AUX Output device.' });
          return false;
        }

        try {
          const res = await nativeSyncClient.start(selectedAuxIndex, selectedLoopbackIndex ?? undefined);
          set({
            running: res.running,
            statusMsg: res.status,
            inRate: res.inRate || 48000,
            outRate: res.outRate || 48000,
            error: null,
          });

          // Sync current delay and gain to the active engine
          await nativeSyncClient.setConfig({
            delayMs: get().delayMs,
            gain: get().gain,
            muted: get().muted,
          });

          return res.running;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          set({ error: msg, running: false });
          return false;
        }
      },

      stopSync: async () => {
        try {
          const res = await nativeSyncClient.stop();
          set({
            running: res.running,
            statusMsg: 'Stopped',
            error: null,
          });
          return true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          set({ error: msg });
          return false;
        }
      },

      launchPythonHelper: async () => {
        set({ isConnecting: true, error: null });
        if (typeof window !== 'undefined' && 'electronAPI' in window) {
          try {
            const electronApi = (window as unknown as { electronAPI: { nativeRouter?: { startProcess: () => Promise<boolean> }; nativeSync?: { startProcess: () => Promise<boolean> } } }).electronAPI;
            const api = electronApi?.nativeRouter || electronApi?.nativeSync;
            if (api?.startProcess) {
              const launched = await api.startProcess();
              if (launched) {
                await new Promise((r) => setTimeout(r, 1000));
                return await get().checkConnection();
              }
            }
          } catch (err) {
            console.warn('[NativeSyncStore] Electron launch failed:', err);
          }
        }
        set({
          isConnecting: false,
          error: 'Native Sync engine is offline (ws://127.0.0.1:3012). Run the Python helper to activate.',
        });
        return false;
      },
    }),
    {
      name: 'spatial-native-sync-storage',
      partialize: (state) => ({
        selectedLoopbackIndex: state.selectedLoopbackIndex,
        selectedAuxIndex: state.selectedAuxIndex,
        auxDeviceName: state.auxDeviceName,
        loopbackDeviceName: state.loopbackDeviceName,
        delayMs: state.delayMs,
        gain: state.gain,
        muted: state.muted,
      }),
    }
  )
);

// Register listeners on nativeSyncClient
if (typeof window !== 'undefined') {
  nativeSyncClient.onConnectionChange((connected) => {
    useNativeSyncStore.setState({ isAvailable: connected });
    if (connected) {
      useNativeSyncStore.getState().refreshDevices();
    }
  });

  nativeSyncClient.onStatusChange((status: NativeSyncStatus) => {
    useNativeSyncStore.setState({
      running: status.running,
      statusMsg: status.status || (status.running ? 'Active' : 'Stopped'),
      delayMs: status.delayMs,
      gain: status.gain,
    });
  });

  // Only connect when user explicitly requests native sync via the UI
}
