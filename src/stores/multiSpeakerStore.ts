import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { debouncedStorage } from '../utils/debouncedStorage';
import { audioEngine } from '../audio/AudioEngine';
import { calibrationEngine } from '../audio/CalibrationEngine';
import { wifiBridgeSender } from '../audio/WifiBridgeSender';
import { LatencyEstimator, type LatencyEstimateResult } from '../audio/latencyEstimator';
import type { MultiSpeakerRole, OutputChannelTelemetry } from '../audio/MultiOutputRouter';
import type { WifiBridgeStatus } from '../types/electron';

interface MultiSpeakerState {
  isEnabled: boolean;
  primaryDeviceId: string;
  secondaryDeviceId: string | null;
  primaryDelayMs: number;
  secondaryDelayMs: number;
  primaryVolume: number;
  secondaryVolume: number;
  primaryMuted: boolean;
  secondaryMuted: boolean;
  secondaryRole: MultiSpeakerRole;
  isSecondaryConnected: boolean;
  disconnectedBannerVisible: boolean;

  // Phase 5.5: Wi-Fi Phone Bridge States
  isWifiBridgeEnabled: boolean;
  wifiBridgeRole: MultiSpeakerRole;
  wifiBridgeVolume: number;
  wifiBridgeMuted: boolean;
  wifiBridgeStatus: WifiBridgeStatus;

  // Sync test states
  isClickTestActive: boolean;
  isEstimatingMicLatency: boolean;
  micEstimateResult: LatencyEstimateResult | null;

  // Real-time output VU meters
  primaryLevels: OutputChannelTelemetry;
  secondaryLevels: OutputChannelTelemetry;

  // Actions
  setIsEnabled: (enabled: boolean) => void;
  setPrimaryDevice: (deviceId: string) => Promise<boolean>;
  setSecondaryDevice: (deviceId: string | null) => Promise<boolean>;
  setPrimaryDelayMs: (ms: number) => void;
  setSecondaryDelayMs: (ms: number) => void;
  setPrimaryVolume: (vol: number) => void;
  setSecondaryVolume: (vol: number) => void;
  togglePrimaryMute: () => void;
  toggleSecondaryMute: () => void;
  setSecondaryRole: (role: MultiSpeakerRole) => void;

  // Phase 5.5: Wi-Fi Phone Bridge Actions
  toggleWifiBridge: () => Promise<void>;
  setWifiBridgeRole: (role: MultiSpeakerRole) => void;
  setWifiBridgeVolume: (vol: number) => void;
  toggleWifiBridgeMute: () => void;
  setWifiBridgeIp: (ip: string) => Promise<void>;
  refreshWifiBridgeStatus: () => Promise<void>;

  toggleClickTest: () => void;
  fireSyncClickTest: () => void;
  runMicLatencyEstimation: () => Promise<void>;
  applyEstimatedOffset: () => void;
  reconnectSecondary: () => Promise<boolean>;
  dismissDisconnectBanner: () => void;
  pollTelemetry: () => void;
}

async function fetchBridgeInfo(portCandidate: number = 3005): Promise<WifiBridgeStatus | null> {
  // 1. First try window.electronAPI
  if (window.electronAPI?.wifiBridge?.getStatus) {
    try {
      const status = await window.electronAPI.wifiBridge.getStatus();
      if (status && status.running) {
        return status;
      }
    } catch {
      // Electron API error or unavailable, fallback to REST
    }
  }

  // 2. Query ONLY active backend port 3005 (or relative /api/bridge-info via Vite proxy)
  const endpoints = ['/api/bridge-info', `http://127.0.0.1:${portCandidate}/api/bridge-info`];
  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint, {
        signal: AbortSignal.timeout(1200),
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.running) {
          return {
            running: true,
            lanUrl: data.phoneUrl || `http://${data.lanIp || '127.0.0.1'}:${data.port || portCandidate}/phone`,
            ip: data.lanIp || '127.0.0.1',
            port: data.port || portCandidate,
            qrDataUrl: '',
            connectedClients: data.connectedClients || 0,
            availableIps: data.availableIps || [],
          };
        }
      }
    } catch {
      // try next endpoint
    }
  }

  return null;
}

export const useMultiSpeakerStore = create<MultiSpeakerState>()(
  persist(
    (set, get) => ({
      isEnabled: false,
      primaryDeviceId: 'default',
      secondaryDeviceId: null,
      primaryDelayMs: 0,
      secondaryDelayMs: 0,
      primaryVolume: 1.0,
      secondaryVolume: 1.0,
      primaryMuted: false,
      secondaryMuted: false,
      secondaryRole: 'full-stereo',
      isSecondaryConnected: false,
      disconnectedBannerVisible: false,

      isClickTestActive: false,
      isEstimatingMicLatency: false,
      micEstimateResult: null,

      primaryLevels: { rms: 0, peak: 0 },
      secondaryLevels: { rms: 0, peak: 0 },

      // Phase 5.5: Wi-Fi Phone Bridge
      isWifiBridgeEnabled: false,
      wifiBridgeRole: 'full-stereo',
      wifiBridgeVolume: 1.0,
      wifiBridgeMuted: false,
      wifiBridgeStatus: {
        running: false,
        lanUrl: 'http://127.0.0.1:3005/phone',
        ip: '127.0.0.1',
        port: 3005,
        qrDataUrl: '',
        connectedClients: 0,
      },

      setIsEnabled: (enabled: boolean) => {
        set({ isEnabled: enabled });
        audioEngine.multiOutputRouter.setMode(enabled ? 'multi' : 'single');

        if (enabled && get().secondaryDeviceId) {
          audioEngine.multiOutputRouter.setSecondaryDevice(get().secondaryDeviceId);
          set({ isSecondaryConnected: true });
        }
      },

      setPrimaryDevice: async (deviceId: string) => {
        set({ primaryDeviceId: deviceId });
        return await audioEngine.multiOutputRouter.setPrimaryDevice(deviceId);
      },

      setSecondaryDevice: async (deviceId: string | null) => {
        if (deviceId && deviceId === get().primaryDeviceId) {
          return false;
        }

        set({ secondaryDeviceId: deviceId, disconnectedBannerVisible: false });
        const success = await audioEngine.multiOutputRouter.setSecondaryDevice(deviceId);
        set({ isSecondaryConnected: success && !!deviceId });
        return success;
      },

      setPrimaryDelayMs: (ms: number) => {
        const clamped = Math.max(0, Math.min(1500, ms));
        set({ primaryDelayMs: clamped });
        audioEngine.multiOutputRouter.setPrimaryDelayMs(clamped);
      },

      setSecondaryDelayMs: (ms: number) => {
        const clamped = Math.max(0, Math.min(1500, ms));
        set({ secondaryDelayMs: clamped });
        audioEngine.multiOutputRouter.setSecondaryDelayMs(clamped);
      },

      setPrimaryVolume: (vol: number) => {
        const clamped = Math.max(0, Math.min(1.5, vol));
        set({ primaryVolume: clamped });
        audioEngine.multiOutputRouter.setPrimaryVolume(clamped);
      },

      setSecondaryVolume: (vol: number) => {
        const clamped = Math.max(0, Math.min(1.5, vol));
        set({ secondaryVolume: clamped });
        audioEngine.multiOutputRouter.setSecondaryVolume(clamped);
      },

      togglePrimaryMute: () => {
        const next = !get().primaryMuted;
        set({ primaryMuted: next });
        audioEngine.multiOutputRouter.setPrimaryMute(next);
      },

      toggleSecondaryMute: () => {
        const next = !get().secondaryMuted;
        set({ secondaryMuted: next });
        audioEngine.multiOutputRouter.setSecondaryMute(next);
      },

      setSecondaryRole: (role: MultiSpeakerRole) => {
        set({ secondaryRole: role });
        audioEngine.multiOutputRouter.setupRoleFilter(role);
      },

      // Phase 5.5: Wi-Fi Phone Bridge Actions
      toggleWifiBridge: async () => {
        const next = !get().isWifiBridgeEnabled;
        set({ isWifiBridgeEnabled: next });
        audioEngine.multiOutputRouter.setWifiBridgeEnabled(next);
        wifiBridgeSender.setEnabled(next);

        if (window.electronAPI?.wifiBridge) {
          try {
            if (next) {
              const status = await window.electronAPI.wifiBridge.start();
              set({ wifiBridgeStatus: status });
            } else {
              const status = await window.electronAPI.wifiBridge.getStatus();
              set({ wifiBridgeStatus: status });
            }
            return;
          } catch (err) {
            console.warn('Failed to toggle Wi-Fi bridge server via Electron:', err);
          }
        }

        // Browser REST fallback
        const status = await fetchBridgeInfo(get().wifiBridgeStatus?.port || 3005);
        if (status) {
          set({ wifiBridgeStatus: status });
        }
      },

      setWifiBridgeRole: (role: MultiSpeakerRole) => {
        set({ wifiBridgeRole: role });
        audioEngine.multiOutputRouter.setupWifiRoleFilter(role);
      },

      setWifiBridgeVolume: (vol: number) => {
        const clamped = Math.max(0, Math.min(1.5, vol));
        set({ wifiBridgeVolume: clamped });
        audioEngine.multiOutputRouter.setWifiBridgeVolume(clamped);
      },

      toggleWifiBridgeMute: () => {
        const next = !get().wifiBridgeMuted;
        set({ wifiBridgeMuted: next });
        audioEngine.multiOutputRouter.setWifiBridgeMute(next);
      },

      setWifiBridgeIp: async (ip: string) => {
        if (window.electronAPI?.wifiBridge?.setIp) {
          try {
            const status = await window.electronAPI.wifiBridge.setIp(ip);
            set({ wifiBridgeStatus: status });
            return;
          } catch (err) {
            console.warn('Failed to set Wi-Fi bridge IP via Electron:', err);
          }
        }

        // Browser REST fallback
        const port = get().wifiBridgeStatus?.port || 3005;
        try {
          const res = await fetch(`http://localhost:${port}/api/set-ip?ip=${encodeURIComponent(ip)}`);
          if (res.ok) {
            const status = await fetchBridgeInfo(port);
            if (status) set({ wifiBridgeStatus: status });
          }
        } catch (err) {
          console.warn('Failed to set Wi-Fi bridge IP via REST:', err);
        }
      },

      refreshWifiBridgeStatus: async () => {
        const port = get().wifiBridgeStatus?.port || 3005;
        const status = await fetchBridgeInfo(port);
        if (status) {
          set({ wifiBridgeStatus: status });
        } else {
          set((state) => ({
            wifiBridgeStatus: {
              ...state.wifiBridgeStatus,
              running: false,
            },
          }));
        }
      },

      toggleClickTest: () => {
        if (get().isClickTestActive) {
          calibrationEngine.stopTestSignal();
          set({ isClickTestActive: false });
        } else {
          calibrationEngine.startTestSignal('sync-click');
          set({ isClickTestActive: true });
        }
      },

      fireSyncClickTest: () => {
        audioEngine.dualSpeakerRouter.fireSyncClickTest();
      },

      runMicLatencyEstimation: async () => {
        set({ isEstimatingMicLatency: true, micEstimateResult: null });

        try {
          const result = await LatencyEstimator.estimateAcousticOffset(
            audioEngine.ctx,
            (buf) => {
              // Play on Primary
              const src = audioEngine.ctx.createBufferSource();
              src.buffer = buf;
              src.connect(audioEngine.multiOutputRouter.input);
              src.start();
            },
            (buf) => {
              // Play on Secondary
              const src = audioEngine.ctx.createBufferSource();
              src.buffer = buf;
              src.connect(audioEngine.multiOutputRouter.input);
              src.start();
            }
          );

          set({ micEstimateResult: result });
        } catch (err) {
          console.warn('Microphone latency estimation failed:', err);
          set({
            micEstimateResult: {
              offsetMs: 0,
              confidence: 'low',
              details: err instanceof Error ? err.message : 'Microphone measurement interrupted',
            },
          });
        } finally {
          set({ isEstimatingMicLatency: false });
        }
      },

      applyEstimatedOffset: () => {
        const result = get().micEstimateResult;
        if (!result || result.offsetMs <= 0) return;

        // Apply delay compensation:
        // Wireless secondary speaker lags by offsetMs -> add delay to wired Primary
        get().setPrimaryDelayMs(result.offsetMs);
        get().setSecondaryDelayMs(0);
      },

      reconnectSecondary: async () => {
        const secId = get().secondaryDeviceId;
        if (!secId) return false;

        const success = await audioEngine.multiOutputRouter.setSecondaryDevice(secId);
        set({
          isSecondaryConnected: success,
          disconnectedBannerVisible: !success,
        });
        return success;
      },

      dismissDisconnectBanner: () => {
        set({ disconnectedBannerVisible: false });
      },

      pollTelemetry: () => {
        const primary = audioEngine.multiOutputRouter.getPrimaryLevel();
        const secondary = audioEngine.multiOutputRouter.getSecondaryLevel();
        const prevPrimary = get().primaryLevels;
        const prevSecondary = get().secondaryLevels;

        // Skip state update if both were zero and remain zero to prevent idle re-renders
        if (
          primary.rms === 0 &&
          primary.peak === 0 &&
          prevPrimary.rms === 0 &&
          prevPrimary.peak === 0 &&
          secondary.rms === 0 &&
          secondary.peak === 0 &&
          prevSecondary.rms === 0 &&
          prevSecondary.peak === 0
        ) {
          return;
        }

        set({ primaryLevels: primary, secondaryLevels: secondary });
      },
    }),
    {
      name: 'spatial-multi-speaker-storage',
      storage: createJSONStorage(() => debouncedStorage),
      partialize: (state) => ({
        isEnabled: state.isEnabled,
        primaryDeviceId: state.primaryDeviceId,
        secondaryDeviceId: state.secondaryDeviceId,
        primaryDelayMs: state.primaryDelayMs,
        secondaryDelayMs: state.secondaryDelayMs,
        primaryVolume: state.primaryVolume,
        secondaryVolume: state.secondaryVolume,
        primaryMuted: state.primaryMuted,
        secondaryMuted: state.secondaryMuted,
        secondaryRole: state.secondaryRole,
        isWifiBridgeEnabled: state.isWifiBridgeEnabled,
        wifiBridgeRole: state.wifiBridgeRole,
        wifiBridgeVolume: state.wifiBridgeVolume,
        wifiBridgeMuted: state.wifiBridgeMuted,
      }),
    }
  )
);

// Register disconnect listeners and sync initial Wi-Fi bridge state
if (typeof window !== 'undefined') {
  setTimeout(() => {
    try {
      // Sync initial stored Wi-Fi bridge state to multiOutputRouter
      const state = useMultiSpeakerStore.getState();
      audioEngine.multiOutputRouter.setWifiBridgeVolume(state.wifiBridgeVolume);
      audioEngine.multiOutputRouter.setWifiBridgeMute(state.wifiBridgeMuted);
      audioEngine.multiOutputRouter.setupWifiRoleFilter(state.wifiBridgeRole);
      if (state.isWifiBridgeEnabled) {
        audioEngine.multiOutputRouter.setWifiBridgeEnabled(true);
        wifiBridgeSender.setEnabled(true);
      }

      // Fetch initial Wi-Fi status from Electron IPC
      if (window.electronAPI?.wifiBridge) {
        window.electronAPI.wifiBridge
          .getStatus()
          .then((status) => {
            useMultiSpeakerStore.setState({ wifiBridgeStatus: status });
          })
          .catch(() => {});
      }

      audioEngine.multiOutputRouter.setSecondaryListeners(
        () => {
          // On secondary disconnect
          useMultiSpeakerStore.setState({
            isSecondaryConnected: false,
            disconnectedBannerVisible: true,
          });
        },
        () => {
          // On secondary reconnect
          useMultiSpeakerStore.setState({
            isSecondaryConnected: true,
            disconnectedBannerVisible: false,
          });
        }
      );
    } catch (err) {
      console.warn('Deferred multi-speaker initialization warning:', err);
    }
  }, 0);
}
