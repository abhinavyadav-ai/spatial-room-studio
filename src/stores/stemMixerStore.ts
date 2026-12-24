import { create } from 'zustand';
import {
  StemMixerEngine,
  type StemType,
  type StemPresetName,
  type StemChannelState,
} from '../audio/StemMixerEngine';
import { audioEngine } from '../audio/AudioEngine';
import { getBackendHttpBase } from '../utils/backendUrl';

export interface StemMixerState {
  // Engine availability & Demucs status
  demucsAvailable: boolean;
  demucsVersion: string;
  installCmd: string;
  statusMessage: string;
  isCheckingAvailability: boolean;
  availabilityChecked: boolean;

  // Active separation job
  activeTrackId: string | null;
  activeTrackTitle: string;
  status: 'idle' | 'separating' | 'completed' | 'error';
  progress: number; // 0 to 100
  error: string | null;
  activeMode: 'demucs' | 'dsp-fallback';

  // Mixer Channels
  channels: Record<StemType, StemChannelState>;
  activePreset: StemPresetName | null;

  // Transport
  isPlaying: boolean;
  currentTime: number;
  duration: number;

  // Actions
  checkAvailability: (force?: boolean) => Promise<void>;
  startSeparation: (
    filePathOrOpts:
      | string
      | { filePath?: string; fileBlob?: Blob; fileName?: string; trackId: string; videoId?: string; title?: string },
    trackId?: string,
    title?: string
  ) => Promise<void>;
  pollSeparationProgress: (trackId: string) => Promise<void>;
  setStemVolume: (type: StemType, volume: number) => void;
  toggleMute: (type: StemType) => void;
  toggleSolo: (type: StemType) => void;
  applyPreset: (preset: StemPresetName) => void;
  togglePlay: () => Promise<void>;
  seek: (seconds: number) => void;
  setMode: (mode: 'demucs' | 'dsp-fallback') => void;
  updateMetrics: () => void;
  reset: () => void;
}

let progressPollInterval: number | null = null;
let metricsUpdateInterval: number | null = null;

// Fast direct backend port 3005 with companion URL support
async function getBridgeBaseUrl(): Promise<string> {
  return getBackendHttpBase(3005);
}

export const useStemMixerStore = create<StemMixerState>((set, get) => {
  const engine = audioEngine.stemMixer || StemMixerEngine.getInstance(audioEngine.ctx);

  return {
    demucsAvailable: false,
    demucsVersion: '',
    installCmd: 'pip install demucs',
    statusMessage: "Demucs AI not installed — Live Real-Time 4-Stem DSP is active now; run 'pip install demucs' for studio WAV separation",
    isCheckingAvailability: false,
    availabilityChecked: false,

    activeTrackId: null,
    activeTrackTitle: 'No Track Selected',
    status: 'idle',
    progress: 0,
    error: null,
    activeMode: 'dsp-fallback',

    channels: engine.getChannelStates(),
    activePreset: 'Full Mix',

    isPlaying: false,
    currentTime: 0,
    duration: 0,

    checkAvailability: async (force = false) => {
      if (get().availabilityChecked && !force) return;
      set({ isCheckingAvailability: true });
      try {
        const baseUrl = await getBridgeBaseUrl();
        const res = await fetch(`${baseUrl}/api/stems/check`, {
          signal: AbortSignal.timeout(4000),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            available: boolean;
            demucsVersion?: string;
            installCmd?: string;
            message?: string;
            error?: string;
          };
          set({
            demucsAvailable: data.available === true,
            demucsVersion: data.demucsVersion || 'htdemucs',
            installCmd: data.installCmd || 'pip install demucs',
            statusMessage:
              data.message ||
              (data.available
                ? 'Demucs 4-Stem AI is ready for studio separation.'
                : "Demucs AI not installed — Live Real-Time 4-Stem DSP is active now; run 'pip install demucs' for studio WAV separation"),
            isCheckingAvailability: false,
            availabilityChecked: true,
            error: data.available ? null : data.error || null,
          });
          return;
        }
      } catch (e) {
        console.warn('Could not check Demucs availability:', e);
      }
      set({
        demucsAvailable: false,
        isCheckingAvailability: false,
        availabilityChecked: true,
      });
    },

    startSeparation: async (filePathOrOpts, legacyTrackId, legacyTitle) => {
      if (progressPollInterval) {
        clearInterval(progressPollInterval);
        progressPollInterval = null;
      }

      const opts =
        typeof filePathOrOpts === 'string'
          ? { filePath: filePathOrOpts, trackId: legacyTrackId || 'track', title: legacyTitle }
          : filePathOrOpts;

      const safeTrackId = String(opts.trackId || opts.videoId || 'track').replace(/[^a-zA-Z0-9_-]/g, '_');

      set({
        activeTrackId: safeTrackId,
        activeTrackTitle: opts.title || 'Loaded Audio Track',
        status: 'separating',
        progress: 5,
        error: null,
      });

      try {
        const baseUrl = await getBridgeBaseUrl();

        // Check Demucs availability before running heavy extraction
        await get().checkAvailability(true);
        if (!get().demucsAvailable) {
          set({
            status: 'error',
            progress: 0,
            error:
              "Demucs AI not installed — Live Real-Time 4-Stem DSP is active now; run 'pip install demucs' for studio WAV separation",
            activeMode: 'dsp-fallback',
          });
          return;
        }

        let localFilePath = opts.filePath && !opts.filePath.startsWith('blob:') && !opts.filePath.startsWith('http')
          ? opts.filePath
          : undefined;

        // Upload local blob if running in browser context without filesystem path
        if (!localFilePath && !opts.videoId && opts.fileBlob && opts.fileBlob.size > 0) {
          const ext = (opts.fileName?.split('.').pop() || 'mp3').replace(/[^a-zA-Z0-9]/g, '') || 'mp3';
          const upRes = await fetch(
            `${baseUrl}/api/stems/upload-input?trackId=${encodeURIComponent(safeTrackId)}&ext=${encodeURIComponent(ext)}`,
            {
              method: 'POST',
              body: opts.fileBlob,
            }
          );
          if (upRes.ok) {
            const upData = (await upRes.json()) as { localFilePath?: string };
            if (upData.localFilePath) {
              localFilePath = upData.localFilePath;
            }
          }
        }

        const res = await fetch(`${baseUrl}/api/stems/extract`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            trackId: safeTrackId,
            videoId: opts.videoId,
            localFilePath,
            title: opts.title,
          }),
        });

        if (!res.ok) {
          throw new Error(`Separation request failed with HTTP ${res.status}`);
        }

        const initialData = (await res.json()) as {
          status?: string;
          progress?: number;
          stems?: Record<StemType, string>;
          error?: string;
        };

        if (initialData.status === 'ready' && initialData.stems) {
          const stemUrls: Record<StemType, string> = {
            vocals: `${baseUrl}${initialData.stems.vocals}`,
            drums: `${baseUrl}${initialData.stems.drums}`,
            bass: `${baseUrl}${initialData.stems.bass}`,
            other: `${baseUrl}${initialData.stems.other}`,
          };
          await engine.loadStems(stemUrls);
          set({
            status: 'completed',
            progress: 100,
            channels: engine.getChannelStates(),
            duration: engine.getDuration(),
            activeMode: 'demucs',
            error: null,
          });
          return;
        }

        // Start polling progress
        get().pollSeparationProgress(safeTrackId);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        set({
          status: 'error',
          progress: 0,
          error: msg,
          activeMode: 'dsp-fallback',
        });
      }
    },

    pollSeparationProgress: async (trackId: string) => {
      if (progressPollInterval) clearInterval(progressPollInterval);

      const poll = async () => {
        try {
          const baseUrl = await getBridgeBaseUrl();
          const res = await fetch(`${baseUrl}/api/stems/status?trackId=${encodeURIComponent(trackId)}`);
          if (res.ok) {
            const data = (await res.json()) as {
              status: 'idle' | 'processing' | 'ready' | 'completed' | 'error';
              progress: number;
              message?: string;
              error?: string;
              stems?: Record<StemType, string>;
            };

            const normalizedStatus =
              data.status === 'ready' || data.status === 'completed'
                ? 'completed'
                : data.status === 'processing'
                ? 'separating'
                : data.status;

            set({
              status: normalizedStatus,
              progress: data.progress || 0,
              error: data.error || null,
            });

            if (normalizedStatus === 'completed' && data.stems) {
              if (progressPollInterval) {
                clearInterval(progressPollInterval);
                progressPollInterval = null;
              }

              const stemUrls: Record<StemType, string> = {
                vocals: `${baseUrl}${data.stems.vocals || `/api/stems/file/${encodeURIComponent(trackId)}/vocals`}`,
                drums: `${baseUrl}${data.stems.drums || `/api/stems/file/${encodeURIComponent(trackId)}/drums`}`,
                bass: `${baseUrl}${data.stems.bass || `/api/stems/file/${encodeURIComponent(trackId)}/bass`}`,
                other: `${baseUrl}${data.stems.other || `/api/stems/file/${encodeURIComponent(trackId)}/other`}`,
              };

              await engine.loadStems(stemUrls);
              set({
                channels: engine.getChannelStates(),
                duration: engine.getDuration(),
                activeMode: 'demucs',
              });
            } else if (normalizedStatus === 'error') {
              if (progressPollInterval) {
                clearInterval(progressPollInterval);
                progressPollInterval = null;
              }
              set({ activeMode: 'dsp-fallback' });
            }
          }
        } catch {
          // ignore network glitch
        }
      };

      await poll();
      progressPollInterval = window.setInterval(poll, 1000);
    },

    setStemVolume: (type, volume) => {
      engine.setStemVolume(type, volume);
      set({
        channels: engine.getChannelStates(),
        activePreset: null,
      });
    },

    toggleMute: (type) => {
      engine.toggleMute(type);
      set({
        channels: engine.getChannelStates(),
        activePreset: null,
      });
    },

    toggleSolo: (type) => {
      engine.toggleSolo(type);
      set({
        channels: engine.getChannelStates(),
        activePreset: null,
      });
    },

    applyPreset: (preset) => {
      engine.applyPreset(preset);
      set({
        channels: engine.getChannelStates(),
        activePreset: preset,
      });
    },

    togglePlay: async () => {
      engine.togglePlay();
      const isPlaying = engine.studioPlayer.getIsPlaying();
      set({ isPlaying });

      if (isPlaying && !metricsUpdateInterval) {
        metricsUpdateInterval = window.setInterval(() => {
          get().updateMetrics();
        }, 100);
      } else if (!isPlaying && metricsUpdateInterval) {
        clearInterval(metricsUpdateInterval);
        metricsUpdateInterval = null;
      }
    },

    seek: (seconds) => {
      engine.seek(seconds);
      set({ currentTime: seconds });
    },

    setMode: (mode) => {
      set({ activeMode: mode });
      engine.isDspFallbackMode = mode === 'dsp-fallback';
    },

    updateMetrics: () => {
      set({
        channels: engine.getChannelStates(),
        currentTime: engine.getCurrentTime(),
        duration: engine.getDuration() || get().duration,
      });
    },

    reset: () => {
      if (progressPollInterval) {
        clearInterval(progressPollInterval);
        progressPollInterval = null;
      }
      if (metricsUpdateInterval) {
        clearInterval(metricsUpdateInterval);
        metricsUpdateInterval = null;
      }
      engine.pause();
      set({
        activeTrackId: null,
        activeTrackTitle: 'No Track Selected',
        status: 'idle',
        progress: 0,
        error: null,
        isPlaying: false,
        currentTime: 0,
        duration: 0,
      });
    },
  };
});
