import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  nativeDualClient,
  type DualStemRouterConfig,
  type NativeDualDevice,
  type NativeDualStatus,
} from '../services/nativeDualClient';
import type { DualRoutingMode } from '../audio/AudioEngine';

export type StemKey = 'vocal' | 'instrument' | 'bass';
export type DualSpeakerKey = 'aux' | 'bluetooth';
export type DualStemPresetId =
  | 'balanced'
  | 'aux-bass-bt-stage'
  | 'bt-vocal-aux-band'
  | 'concert-3d'
  | 'custom';

export interface DualStemPresetDefinition {
  id: Exclude<DualStemPresetId, 'custom'>;
  label: string;
  subtitle: string;
  config: DualStemRouterConfig;
}

export const DEFAULT_STEM_ROUTER_CONFIG: DualStemRouterConfig = {
  aux: {
    vocal: 1.0,
    instrument: 1.0,
    bass: 1.0,
    enabled: { vocal: true, instrument: true, bass: true },
  },
  bluetooth: {
    vocal: 1.0,
    instrument: 1.0,
    bass: 1.0,
    enabled: { vocal: true, instrument: true, bass: true },
  },
};

export const DUAL_STEM_PRESETS: ReadonlyArray<DualStemPresetDefinition> = [
  {
    id: 'balanced',
    label: 'Balanced Mirror',
    subtitle: 'Full 100% Vocals, Instruments & Bass on both speakers',
    config: DEFAULT_STEM_ROUTER_CONFIG,
  },
  {
    id: 'aux-bass-bt-stage',
    label: 'AUX Sub-Bass + BT Stage',
    subtitle: 'AUX drives deep Bass & Band; Bluetooth lifts clean Vocals & Air',
    config: {
      aux: {
        vocal: 0.25,
        instrument: 0.85,
        bass: 1.35,
        enabled: { vocal: true, instrument: true, bass: true },
      },
      bluetooth: {
        vocal: 1.25,
        instrument: 1.0,
        bass: 0.2,
        enabled: { vocal: true, instrument: true, bass: true },
      },
    },
  },
  {
    id: 'bt-vocal-aux-band',
    label: 'BT Vocal Focus + AUX Band',
    subtitle: 'Lead Vocals upfront on Bluetooth; Instruments & Bass fill AUX',
    config: {
      aux: {
        vocal: 0.0,
        instrument: 1.1,
        bass: 1.2,
        enabled: { vocal: false, instrument: true, bass: true },
      },
      bluetooth: {
        vocal: 1.35,
        instrument: 0.55,
        bass: 0.0,
        enabled: { vocal: true, instrument: true, bass: false },
      },
    },
  },
  {
    id: 'concert-3d',
    label: '3D Concert Split',
    subtitle: 'Wide spatial layering across Subwoofer AUX & Airy Bluetooth',
    config: {
      aux: {
        vocal: 0.65,
        instrument: 1.15,
        bass: 1.3,
        enabled: { vocal: true, instrument: true, bass: true },
      },
      bluetooth: {
        vocal: 1.2,
        instrument: 0.9,
        bass: 0.45,
        enabled: { vocal: true, instrument: true, bass: true },
      },
    },
  },
];

function cloneStemRouterConfig(cfg: DualStemRouterConfig): DualStemRouterConfig {
  return {
    aux: { ...cfg.aux, enabled: { ...cfg.aux.enabled } },
    bluetooth: { ...cfg.bluetooth, enabled: { ...cfg.bluetooth.enabled } },
  };
}

function clampStemGainValue(val: number): number {
  if (!Number.isFinite(val)) return 1.0;
  return Math.max(0.0, Math.min(1.5, Math.round(val * 100) / 100));
}

function pushStemMatrixToStudio(config: DualStemRouterConfig): void {
  import('../audio/StemMixerEngine')
    .then(({ StemMixerEngine }) => {
      StemMixerEngine.getInstance()?.studioPlayer?.setDualStemMatrix(config);
    })
    .catch(() => {});
}

export interface SonarResult {
  success: boolean;
  measuredDelayMs: number;
  confidence: string;
  snr?: number;
  suggestedEqBands: number[];
  message?: string;
}

export interface NativeDualState {
  isNativeDualActive: boolean;
  routingMode: DualRoutingMode;
  roomOrbitHz: number;
  stemRouter: DualStemRouterConfig;
  stemRouterPreset: DualStemPresetId;
  devices: NativeDualDevice[];
  auxDeviceId: number | null;
  btDeviceId: number | null;
  auxDelayMs: number;
  auxVolume: number;
  btVolume: number;
  status: NativeDualStatus | null;
  isLoadingDevices: boolean;
  isSyncTesting: boolean;
  isAutoCalibrating: boolean;
  autoCalibrationResult: { offsetMs: number; confidence: string; details: string } | null;
  sonarResult: SonarResult | null;
  error: string | null;

  // Actions
  toggleNativeDual: (enable?: boolean) => Promise<void>;
  setRoutingMode: (mode: DualRoutingMode) => Promise<void>;
  setRoomOrbitHz: (hz: number) => void;
  applyStemRouterPreset: (presetId: Exclude<DualStemPresetId, 'custom'>) => Promise<void>;
  setSpeakerStemGain: (speaker: DualSpeakerKey, stem: StemKey, gain: number) => void;
  toggleSpeakerStemEnabled: (speaker: DualSpeakerKey, stem: StemKey) => void;
  resetStemRouter: () => void;
  syncStemRoutingTransport: () => Promise<void>;
  refreshDevices: (force?: boolean) => Promise<void>;
  setAuxDeviceId: (id: number | null) => void;
  setBtDeviceId: (id: number | null) => void;
  setAuxDelayMs: (delay: number) => Promise<void>;
  adjustAuxDelayMs: (delta: number) => Promise<void>;
  setAuxVolume: (vol: number) => Promise<void>;
  setBtVolume: (vol: number) => Promise<void>;
  runSyncClickTest: () => Promise<void>;
  runAutoSyncCalibration: () => Promise<{ offsetMs: number; confidence: string; details: string }>;
  runSonarAutoSync: () => Promise<SonarResult>;
  pollStatus: () => Promise<NativeDualStatus | null>;
}

function sanitizeDualError(err: unknown): string {
  if (!err) return '';
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes('PaErrorCode') ||
    msg.includes('WASAPI') ||
    msg.includes('DirectSound') ||
    msg.includes('MME') ||
    msg.includes('could not be opened') ||
    msg.includes('Invalid device') ||
    msg.includes('offline') ||
    msg.includes('unreachable')
  ) {
    return 'Bluetooth speaker is offline or sleeping. Power on your speaker to connect.';
  }
  return msg;
}

export const useNativeDualStore = create<NativeDualState>()(
  persist(
    (set, get) => ({
      isNativeDualActive: false,
      routingMode: 'mirror' as DualRoutingMode,
      roomOrbitHz: 0.25,
      stemRouter: cloneStemRouterConfig(DEFAULT_STEM_ROUTER_CONFIG),
      stemRouterPreset: 'balanced' as DualStemPresetId,
      devices: [],
      auxDeviceId: null,
      btDeviceId: null,
      auxDelayMs: 195.0,
      auxVolume: 1.0,
      btVolume: 1.0,
      status: null,
      isLoadingDevices: false,
      isSyncTesting: false,
      isAutoCalibrating: false,
      autoCalibrationResult: null,
      sonarResult: null,
      error: null,

      setRoutingMode: async (mode: DualRoutingMode) => {
        set({ routingMode: mode });
        const { audioEngine } = await import('../audio/AudioEngine');
        audioEngine.setDualRoutingModeConfig(mode, get().roomOrbitHz);
        if (get().isNativeDualActive) {
          const state = get();
          const channels = audioEngine.getDualBridgeChannels(mode);
          audioEngine.stopPcmBridge();
          await nativeDualClient.startPcmBridge({
            auxDeviceId: state.auxDeviceId,
            btDeviceId: state.btDeviceId,
            auxDelayMs: state.auxDelayMs,
            auxVolume: state.auxVolume,
            btVolume: state.btVolume,
            sampleRate: audioEngine.getSampleRate(),
            channels,
            stemRouter: state.stemRouter,
          });
          await audioEngine.startPcmBridge(undefined, mode);
        }
      },

      setRoomOrbitHz: (hz: number) => {
        const clamped = Math.max(0.1, Math.min(0.6, Math.round(hz * 100) / 100));
        set({ roomOrbitHz: clamped });
        import('../audio/AudioEngine').then(({ audioEngine }) => {
          audioEngine.setRoomOrbitHz(clamped);
        }).catch(() => {});
      },

      toggleNativeDual: async (enable) => {
        const nextState = enable !== undefined ? enable : !get().isNativeDualActive;
        set({ isNativeDualActive: nextState, error: null });

        if (nextState) {
          await get().refreshDevices();
          const state = get();
          if (state.auxDeviceId !== null || state.btDeviceId !== null) {
            try {
              const { audioEngine } = await import('../audio/AudioEngine');
              const channels = audioEngine.getDualBridgeChannels(state.routingMode);
              audioEngine.setDualRoutingModeConfig(state.routingMode, state.roomOrbitHz);
              pushStemMatrixToStudio(state.stemRouter);
              await nativeDualClient.startPcmBridge({
                auxDeviceId: state.auxDeviceId,
                btDeviceId: state.btDeviceId,
                auxDelayMs: state.auxDelayMs,
                auxVolume: state.auxVolume,
                btVolume: state.btVolume,
                sampleRate: audioEngine.getSampleRate(),
                channels,
                stemRouter: state.stemRouter,
              });
              await audioEngine.startPcmBridge(undefined, state.routingMode);
            } catch (e) {
              console.warn('[NativeDual] startPcmBridge notice on toggle:', e);
            }
          }
        } else {
          // Stop Python bridge cleanly before restoring local output gain to 1.0 (prevents double audio playback)
          try {
            await nativeDualClient.stop();
          } catch {}
          try {
            const { audioEngine } = await import('../audio/AudioEngine');
            audioEngine.stopPcmBridge();
          } catch {}
          set({ status: null, isSyncTesting: false });
        }
      },

      refreshDevices: async (force: boolean = false) => {
        set({ isLoadingDevices: true, error: null });
        try {
          const devs = await nativeDualClient.getDevices(force);
          set({ devices: devs, isLoadingDevices: false });

          // Auto-select defaults if not set, verifying device online status
          const state = get();
          let nextAux = state.auxDeviceId;
          let nextBt = state.btDeviceId;

          // If previously chosen device is disconnected/offline, reset it
          if (nextBt !== null) {
            const currentBt = devs.find((d) => d.id === nextBt);
            if (!currentBt || currentBt.isOnline === false) {
              nextBt = null;
            }
          }
          if (nextAux !== null) {
            const currentAux = devs.find((d) => d.id === nextAux);
            if (!currentAux || currentAux.isOnline === false) {
              nextAux = null;
            }
          }

          if (nextBt === null) {
            const btDev = devs.find((d) => d.type === 'bluetooth' && d.isOnline !== false);
            if (btDev) nextBt = btDev.id;
          }
          if (nextAux === null) {
            const wiredDev = devs.find((d) => d.type === 'wired' && d.isOnline !== false);
            if (wiredDev) nextAux = wiredDev.id;
          }

          set({ auxDeviceId: nextAux, btDeviceId: nextBt });
        } catch (err) {
          set({ error: sanitizeDualError(err), isLoadingDevices: false });
        }
      },

      setAuxDeviceId: (id) => {
        set({ auxDeviceId: id });
        const state = get();
        if (state.isNativeDualActive) {
          import('../audio/AudioEngine')
            .then(({ audioEngine }) =>
              nativeDualClient.startPcmBridge({
                auxDeviceId: id,
                btDeviceId: state.btDeviceId,
                auxDelayMs: state.auxDelayMs,
                auxVolume: state.auxVolume,
                btVolume: state.btVolume,
                sampleRate: audioEngine.getSampleRate(),
                channels: audioEngine.getDualBridgeChannels(state.routingMode),
                stemRouter: state.stemRouter,
              })
            )
            .catch(() => {});
        }
      },

      setBtDeviceId: (id) => {
        set({ btDeviceId: id });
        const state = get();
        if (state.isNativeDualActive) {
          import('../audio/AudioEngine')
            .then(({ audioEngine }) =>
              nativeDualClient.startPcmBridge({
                auxDeviceId: state.auxDeviceId,
                btDeviceId: id,
                auxDelayMs: state.auxDelayMs,
                auxVolume: state.auxVolume,
                btVolume: state.btVolume,
                sampleRate: audioEngine.getSampleRate(),
                channels: audioEngine.getDualBridgeChannels(state.routingMode),
                stemRouter: state.stemRouter,
              })
            )
            .catch(() => {});
        }
      },

      setAuxDelayMs: async (delay) => {
        const clamped = Math.max(0, Math.min(1000, Math.round(delay * 10) / 10));
        set({ auxDelayMs: clamped });
        try {
          await nativeDualClient.updateParams({ auxDelayMs: clamped });
        } catch {}
      },

      adjustAuxDelayMs: async (delta) => {
        const next = get().auxDelayMs + delta;
        await get().setAuxDelayMs(next);
      },

      setAuxVolume: async (vol) => {
        const clamped = Math.max(0, Math.min(1.5, vol));
        set({ auxVolume: clamped });
        nativeDualClient.setVolume({ auxVol: clamped }).catch(() => {});
      },

      setBtVolume: async (vol) => {
        const clamped = Math.max(0, Math.min(1.5, vol));
        set({ btVolume: clamped });
        nativeDualClient.setVolume({ btVol: clamped }).catch(() => {});
      },

      runSyncClickTest: async () => {
        const state = get();
        set({ isSyncTesting: true, error: null });
        try {
          await nativeDualClient.startSyncTest({
            auxDeviceId: state.auxDeviceId,
            btDeviceId: state.btDeviceId,
            auxDelayMs: state.auxDelayMs,
            auxVolume: state.auxVolume,
            btVolume: state.btVolume,
            durationSec: 10.0,
          });

          // Automatically clear isSyncTesting after 10.5s
          setTimeout(() => {
            if (get().isSyncTesting) {
              set({ isSyncTesting: false });
            }
          }, 10500);
        } catch (err) {
          set({ isSyncTesting: false, error: sanitizeDualError(err) });
        }
      },

      runAutoSyncCalibration: async () => {
        set({ isAutoCalibrating: true, error: null });
        try {
          const { autoCalibrationSuite } = await import('../audio/AutoCalibrationSuite');
          const result = await autoCalibrationSuite.runAutoSyncMeasurement();
          set({
            isAutoCalibrating: false,
            autoCalibrationResult: result,
            auxDelayMs: result.offsetMs,
          });
          return result;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          // If mic is denied or unavailable, apply reference 195ms Bluetooth A2DP baseline
          const fallback = {
            offsetMs: 195,
            confidence: 'medium' as const,
            details: `Acoustic chirp fallback applied (${msg || 'Bluetooth A2DP standard profile'}).`,
          };
          await get().setAuxDelayMs(195);
          set({
            isAutoCalibrating: false,
            autoCalibrationResult: fallback,
          });
          return fallback;
        }
      },

      runSonarAutoSync: async () => {
        set({ isAutoCalibrating: true, error: null });
        const state = get();
        try {
          const res = await nativeDualClient.sonarCalibrate({
            auxDeviceId: state.auxDeviceId,
            btDeviceId: state.btDeviceId,
          });
          set({
            isAutoCalibrating: false,
            sonarResult: res,
            ...(res.success && (res.confidence === 'high' || res.confidence === 'medium')
              ? { auxDelayMs: res.measuredDelayMs }
              : {}),
          });
          return res;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const fallback: SonarResult = {
            success: false,
            measuredDelayMs: Math.round(state.auxDelayMs),
            confidence: 'fallback',
            suggestedEqBands: [0.0, -1.5, 0.5, 0.5, 0.0, 0.0, 0.5, 1.0, 1.0, 1.5],
            message: `Sonar fallback kept (${msg || 'Mic unavailable'}).`,
          };
          set({ isAutoCalibrating: false, sonarResult: fallback });
          return fallback;
        }
      },

      applyStemRouterPreset: async (presetId) => {
        const preset = DUAL_STEM_PRESETS.find((p) => p.id === presetId);
        if (!preset) return;
        const nextConfig = cloneStemRouterConfig(preset.config);
        set({ stemRouter: nextConfig, stemRouterPreset: presetId });
        pushStemMatrixToStudio(nextConfig);

        const state = get();
        if (state.routingMode !== 'mirror') {
          await get().setRoutingMode('mirror');
        }
        if (get().isNativeDualActive) {
          nativeDualClient.updateStemRouter(nextConfig, true).catch((err) => {
            console.warn('[NativeDual] updateStemRouter preset notice:', err);
          });
        }
      },

      setSpeakerStemGain: (speaker, stem, gain) => {
        const current = get().stemRouter;
        const next = cloneStemRouterConfig(current);
        next[speaker][stem] = clampStemGainValue(gain);
        set({ stemRouter: next, stemRouterPreset: 'custom' });
        pushStemMatrixToStudio(next);

        if (get().routingMode !== 'mirror') {
          void get().setRoutingMode('mirror');
        }
        if (get().isNativeDualActive) {
          nativeDualClient.updateStemRouter(next).catch(() => {});
        }
      },

      toggleSpeakerStemEnabled: (speaker, stem) => {
        const current = get().stemRouter;
        const next = cloneStemRouterConfig(current);
        next[speaker].enabled[stem] = !next[speaker].enabled[stem];
        set({ stemRouter: next, stemRouterPreset: 'custom' });
        pushStemMatrixToStudio(next);

        if (get().routingMode !== 'mirror') {
          void get().setRoutingMode('mirror');
        }
        if (get().isNativeDualActive) {
          nativeDualClient.updateStemRouter(next, true).catch(() => {});
        }
      },

      resetStemRouter: () => {
        const next = cloneStemRouterConfig(DEFAULT_STEM_ROUTER_CONFIG);
        set({ stemRouter: next, stemRouterPreset: 'balanced' });
        pushStemMatrixToStudio(next);
        if (get().isNativeDualActive) {
          nativeDualClient.updateStemRouter(next, true).catch(() => {});
        }
      },

      syncStemRoutingTransport: async () => {
        const state = get();
        pushStemMatrixToStudio(state.stemRouter);
        if (!state.isNativeDualActive) return;
        try {
          const { audioEngine } = await import('../audio/AudioEngine');
          const desiredChannels = audioEngine.getDualBridgeChannels(state.routingMode);
          const activeChannels = state.status?.pcmChannels;
          if (activeChannels !== desiredChannels || state.routingMode === 'mirror') {
            audioEngine.stopPcmBridge();
            await nativeDualClient.startPcmBridge({
              auxDeviceId: state.auxDeviceId,
              btDeviceId: state.btDeviceId,
              auxDelayMs: state.auxDelayMs,
              auxVolume: state.auxVolume,
              btVolume: state.btVolume,
              sampleRate: audioEngine.getSampleRate(),
              channels: desiredChannels,
              stemRouter: state.stemRouter,
            });
            await audioEngine.startPcmBridge(undefined, state.routingMode);
          }
        } catch (err) {
          console.warn('[NativeDual] syncStemRoutingTransport notice:', err);
        }
      },

      pollStatus: async () => {
        if (!get().isNativeDualActive) {
          if (get().error) set({ error: null });
          return null;
        }
        try {
          const st = await nativeDualClient.getStatus();
          const rawError = st.error || null;
          const sanitizedError = rawError ? sanitizeDualError(rawError) : null;
          set({
            status: st,
            isSyncTesting: st.isSyncTest,
            error: sanitizedError,
          });
          return st;
        } catch {
          return null;
        }
      },
    }),
    {
      name: 'spatial-room-native-dual-store',
      partialize: (state) => ({
        auxDeviceId: state.auxDeviceId,
        btDeviceId: state.btDeviceId,
        auxDelayMs: state.auxDelayMs,
        auxVolume: state.auxVolume,
        btVolume: state.btVolume,
        routingMode: state.routingMode,
        roomOrbitHz: state.roomOrbitHz,
        stemRouter: state.stemRouter,
        stemRouterPreset: state.stemRouterPreset,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.isNativeDualActive = false;
          state.status = null;
          state.error = null;
          state.isSyncTesting = false;
          if (!state.stemRouter) {
            state.stemRouter = cloneStemRouterConfig(DEFAULT_STEM_ROUTER_CONFIG);
          }
          if (!state.stemRouterPreset) {
            state.stemRouterPreset = 'balanced';
          }
          pushStemMatrixToStudio(state.stemRouter);
        }
      },
    }
  )
);
