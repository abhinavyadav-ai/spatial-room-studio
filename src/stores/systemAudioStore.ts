import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { WindowsAudioEnvironment } from '../types/electron';
import {
  SystemAudioService,
  type FeedbackRiskCheck,
  type WasapiLoopbackSource,
} from '../services/systemAudioService';
import { audioEngine } from '../audio/AudioEngine';
import { buildBackendWsUrl } from '../utils/backendUrl';

export type SystemAudioMode = 'virtual-cable' | 'wasapi-loopback';

interface SystemAudioState {
  mode: SystemAudioMode;
  isCapturing: boolean;
  nativeLoopbackActive: boolean;
  loopbackBackend: string;
  activeInputDeviceId: string;
  selectedLoopbackDeviceId: number | null;
  loopbackSources: WasapiLoopbackSource[];
  inputGain: number;
  droppedFrames: number;
  bufferOccupancyPct: number;
  blockedByFeedback: boolean;
  environment: WindowsAudioEnvironment | null;
  isScanningEnv: boolean;
  availableInputDevices: MediaDeviceInfo[];
  inputLevels: { leftRms: number; rightRms: number; peak: number };
  latencyMs: number;
  sampleRate: number;
  activeStream: MediaStream | null;
  errorMessage: string | null;
  feedbackRisk: FeedbackRiskCheck;

  // Actions
  scanEnvironment: () => Promise<void>;
  loadInputDevices: () => Promise<void>;
  loadWasapiLoopbackDevices: () => Promise<void>;
  setMode: (mode: SystemAudioMode) => void;
  setInputDeviceId: (id: string) => void;
  setSelectedLoopbackDeviceId: (id: number | null) => void;
  setInputGain: (gain: number) => void;
  startCapture: (outputLabel?: string) => Promise<boolean>;
  stopCapture: () => void;
  emergencyStopCapture: () => void;
  updateTelemetry: () => void;
  openSoundSettings: () => Promise<boolean>;
  openAppMixer: () => Promise<boolean>;
  openVirtualCableDownload: () => Promise<boolean>;
}

export const useSystemAudioStore = create<SystemAudioState>()(
  persist(
    (set, get) => ({
      mode: 'virtual-cable',
      isCapturing: false,
      nativeLoopbackActive: false,
      loopbackBackend: 'Dormant',
      activeInputDeviceId: 'default',
      selectedLoopbackDeviceId: null,
      loopbackSources: [],
      inputGain: 1.0,
      droppedFrames: 0,
      bufferOccupancyPct: 0,
      blockedByFeedback: false,
      environment: null,
      isScanningEnv: false,
      availableInputDevices: [],
      inputLevels: { leftRms: 0, rightRms: 0, peak: 0 },
      latencyMs: 0,
      sampleRate: 48000,
      activeStream: null,
      errorMessage: null,
      feedbackRisk: { hasRisk: false },

      scanEnvironment: async () => {
        set({ isScanningEnv: true, errorMessage: null });
        try {
          if (typeof window !== 'undefined' && window.electronAPI?.systemAudio) {
            const env = await window.electronAPI.systemAudio.detectEnvironment();
            set({ environment: env });
          } else {
            set({
              environment: {
                isWindows: true,
                hasVirtualCable: false,
                detectedDrivers: [],
                devices: [],
              },
            });
          }
          await get().loadWasapiLoopbackDevices();
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : String(err);
          set({ errorMessage: `Driver scan failed: ${message}` });
        } finally {
          set({ isScanningEnv: false });
        }
      },

      loadWasapiLoopbackDevices: async () => {
        const res = await SystemAudioService.enumerateWasapiLoopbackDevices();
        if (res.supported && res.loopbackSources.length > 0) {
          const curId = get().selectedLoopbackDeviceId;
          const validCur = curId !== null && res.loopbackSources.some((s) => s.id === curId);
          set({
            loopbackSources: res.loopbackSources,
            selectedLoopbackDeviceId: validCur ? curId : res.defaultLoopbackId,
          });
        }
      },

      loadInputDevices: async () => {
        const devices = await SystemAudioService.enumerateInputDevices();
        set({ availableInputDevices: devices });

        const currentId = get().activeInputDeviceId;
        if (!currentId || currentId === 'default') {
          const cableDevice = devices.find((d) =>
            d.label.toLowerCase().includes('cable') || d.label.toLowerCase().includes('vb-audio')
          );
          if (cableDevice) {
            set({ activeInputDeviceId: cableDevice.deviceId });
          }
        }
      },

      setMode: (mode: SystemAudioMode) => {
        const wasCapturing = get().isCapturing;
        if (wasCapturing) {
          get().stopCapture();
        }
        set({ mode, errorMessage: null, blockedByFeedback: false });
      },

      setInputDeviceId: (id: string) => {
        set({ activeInputDeviceId: id });
        if (get().isCapturing) {
          get().stopCapture();
          setTimeout(() => {
            get().startCapture();
          }, 150);
        }
      },

      setSelectedLoopbackDeviceId: (id: number | null) => {
        set({ selectedLoopbackDeviceId: id, blockedByFeedback: false, errorMessage: null });
        if (get().isCapturing && get().mode === 'wasapi-loopback') {
          get().stopCapture();
          setTimeout(() => {
            get().startCapture();
          }, 150);
        }
      },

      setInputGain: (gain: number) => {
        const clamped = Math.max(0.0, Math.min(2.0, Number(gain) || 1.0));
        set({ inputGain: clamped });
        if (get().nativeLoopbackActive) {
          SystemAudioService.setNativeWasapiLoopbackGain(clamped);
        }
      },

      startCapture: async (outputLabel: string = 'Speakers') => {
        const {
          mode,
          activeInputDeviceId,
          availableInputDevices,
          selectedLoopbackDeviceId,
          loopbackSources,
          inputGain,
        } = get();
        set({ errorMessage: null, blockedByFeedback: false });

        if (mode === 'wasapi-loopback') {
          const selectedLb =
            loopbackSources.find((s) => s.id === selectedLoopbackDeviceId) || loopbackSources[0];
          const inputLabel = selectedLb?.name || 'Windows WASAPI Loopback';

          const risk = SystemAudioService.checkFeedbackRisk(inputLabel, outputLabel);
          set({ feedbackRisk: risk });
          if (risk.hasRisk && risk.reason?.includes('Critical')) {
            set({ errorMessage: risk.reason, blockedByFeedback: true });
            return false;
          }

          try {
            const bufferFrames = audioEngine.getBufferFramesForProfile();
            const nativeRes = await SystemAudioService.startNativeWasapiLoopback({
              sourceDeviceId: selectedLb?.id ?? selectedLoopbackDeviceId,
              outputLabel,
              bufferFrames,
              inputGain,
              targetSampleRate: audioEngine.getSampleRate(),
            });

            if (nativeRes.blocked) {
              set({
                isCapturing: false,
                nativeLoopbackActive: false,
                blockedByFeedback: true,
                errorMessage: nativeRes.message || 'Feedback loop blocked.',
              });
              return false;
            }

            if (nativeRes.ok) {
              await audioEngine.connectWasapiLoopbackWs(buildBackendWsUrl('/api/system-audio/loopback-ws'));
              audioEngine.setInputSource('system-audio');

              set({
                isCapturing: true,
                nativeLoopbackActive: true,
                loopbackBackend: 'PyAudioWPatch WASAPI Loopback',
                sampleRate: nativeRes.status?.sampleRate || audioEngine.getSampleRate(),
                latencyMs: nativeRes.status?.estimatedLatencyMs || audioEngine.getPipelineLatencyMs(),
                droppedFrames: nativeRes.status?.droppedFrames || 0,
                bufferOccupancyPct: nativeRes.status?.bufferOccupancyPct || 0,
              });
              return true;
            }
          } catch (nativeErr) {
            console.warn('[SystemAudio] Native PyAudioWPatch loopback fallback check:', nativeErr);
          }
        }

        // Virtual Cable OR fallback Web DisplayMedia capture
        const selectedDevice = availableInputDevices.find((d) => d.deviceId === activeInputDeviceId);
        const inputLabel = selectedDevice?.label || (mode === 'virtual-cable' ? 'VB-Audio Virtual Cable' : 'System Loopback');
        const risk = SystemAudioService.checkFeedbackRisk(inputLabel, outputLabel);
        set({ feedbackRisk: risk });

        if (risk.hasRisk && risk.reason?.includes('Critical')) {
          set({ errorMessage: risk.reason, blockedByFeedback: true });
          return false;
        }

        try {
          const stream =
            mode === 'virtual-cable'
              ? await SystemAudioService.startVirtualCableCapture(activeInputDeviceId)
              : await SystemAudioService.startWasapiLoopbackCapture();

          const audioTracks = stream.getAudioTracks();
          if (audioTracks.length > 0) {
            audioTracks[0].onended = () => {
              get().stopCapture();
            };
          }

          audioEngine.setSystemAudioStream(stream);
          audioEngine.setInputSource('system-audio');

          set({
            isCapturing: true,
            nativeLoopbackActive: false,
            loopbackBackend: mode === 'virtual-cable' ? 'Virtual Cable WASAPI' : 'Browser Display Loopback',
            activeStream: stream,
            sampleRate: audioEngine.getSampleRate(),
            latencyMs: audioEngine.getPipelineLatencyMs(),
          });

          return true;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          set({
            isCapturing: false,
            nativeLoopbackActive: false,
            activeStream: null,
            errorMessage: `Capture failed: ${msg}.`,
          });
          return false;
        }
      },

      stopCapture: () => {
        const { activeStream, nativeLoopbackActive } = get();
        if (nativeLoopbackActive) {
          SystemAudioService.stopNativeWasapiLoopback();
        }
        audioEngine.disconnectWasapiLoopbackWs();
        SystemAudioService.stopStream(activeStream);
        audioEngine.setSystemAudioStream(null);
        audioEngine.setInputSource('player');

        set({
          isCapturing: false,
          nativeLoopbackActive: false,
          loopbackBackend: 'Dormant',
          activeStream: null,
          droppedFrames: 0,
          bufferOccupancyPct: 0,
          inputLevels: { leftRms: 0, rightRms: 0, peak: 0 },
        });
      },

      emergencyStopCapture: () => {
        SystemAudioService.stopNativeWasapiLoopback();
        audioEngine.disconnectWasapiLoopbackWs();
        SystemAudioService.stopStream(get().activeStream);
        audioEngine.setSystemAudioStream(null);
        audioEngine.setInputSource('player');
        set({
          isCapturing: false,
          nativeLoopbackActive: false,
          loopbackBackend: 'Dormant (Emergency Stopped)',
          activeStream: null,
          droppedFrames: 0,
          bufferOccupancyPct: 0,
          inputLevels: { leftRms: 0, rightRms: 0, peak: 0 },
        });
      },

      updateTelemetry: () => {
        const state = get();
        if (!state.isCapturing) {
          if (state.inputLevels.leftRms !== 0 || state.inputLevels.rightRms !== 0 || state.inputLevels.peak !== 0) {
            set({ inputLevels: { leftRms: 0, rightRms: 0, peak: 0 } });
          }
          return;
        }

        const levels = audioEngine.getInputLevel();
        const latency = audioEngine.getPipelineLatencyMs();
        set({ inputLevels: levels, latencyMs: latency });

        if (state.nativeLoopbackActive) {
          SystemAudioService.getNativeWasapiLoopbackStatus().then((st) => {
            if (!st || !get().nativeLoopbackActive) return;
            set({
              droppedFrames: st.droppedFrames,
              bufferOccupancyPct: st.bufferOccupancyPct,
              sampleRate: st.sampleRate || get().sampleRate,
              latencyMs: st.estimatedLatencyMs || latency,
              errorMessage: st.error || null,
            });
          });
        }
      },

      openSoundSettings: async () => {
        if (typeof window !== 'undefined' && window.electronAPI?.systemAudio) {
          return await window.electronAPI.systemAudio.openSoundSettings();
        }
        return false;
      },

      openAppMixer: async () => {
        if (typeof window !== 'undefined' && window.electronAPI?.systemAudio) {
          return await window.electronAPI.systemAudio.openAppMixer();
        }
        return false;
      },

      openVirtualCableDownload: async () => {
        if (typeof window !== 'undefined' && window.electronAPI?.systemAudio) {
          return await window.electronAPI.systemAudio.openVirtualCableDownload();
        } else {
          window.open('https://vb-audio.com/Cable/', '_blank');
          return true;
        }
      },
    }),
    {
      name: 'spatial-room-system-audio',
      partialize: (state) => ({
        mode: state.mode,
        activeInputDeviceId: state.activeInputDeviceId,
      }),
    }
  )
);
