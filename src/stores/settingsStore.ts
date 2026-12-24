import { create } from 'zustand';
import { debouncedStorage } from '../utils/debouncedStorage';
import type { AppSettings, ThemeId, SampleRate, BufferSize, BufferProfile, AudioQuality, ProcessingQuality, Language, VisualFxMode } from '../types/settings';
import { applyTheme } from '../utils/theme';
import { audioEngine } from '../audio/AudioEngine';

export function applyVisualFxMode(mode: VisualFxMode): void {
  if (typeof document === 'undefined') return;
  document.body.dataset.fxMode = mode;
  document.body.classList.toggle('fx-off', mode === 'off');
}

interface SettingsState extends AppSettings {
  setTheme: (theme: ThemeId) => void;
  setSampleRate: (rate: SampleRate) => void;
  setBufferSize: (size: BufferSize) => void;
  setBufferProfile: (profile: BufferProfile) => void;
  setAudioQuality: (quality: AudioQuality) => void;
  setProcessingQuality: (quality: ProcessingQuality) => void;
  setCpuSaverMode: (enabled: boolean) => void;
  setGpuVisualEffects: (enabled: boolean) => void;
  setVisualFxMode: (mode: VisualFxMode) => void;
  setDirectSafeMode: (enabled: boolean) => void;
  setLosslessClarityEnabled: (enabled: boolean) => void;
  setVinylBrakeEnabled: (enabled: boolean) => void;
  setCinemaGlitchEnabled: (enabled: boolean) => void;
  setCinemaGravityFieldEnabled: (enabled: boolean) => void;
  setStudioVuMetersEnabled: (enabled: boolean) => void;
  setTubeWarmthEnabled: (enabled: boolean) => void;
  setRadioTuningTransitionEnabled: (enabled: boolean) => void;
  setAmbientEdgeGlow: (enabled: boolean) => void;
  setCinemaEdgeGlow: (enabled: boolean) => void;
  setLaunchOnStartup: (enabled: boolean) => void;
  setMinimizeToTray: (enabled: boolean) => void;
  setLanguage: (lang: Language) => void;
  exportBackupJson: () => string;
  importBackupJson: (rawJson: string) => boolean;
  resetDefaults: () => void;
}

const STORAGE_KEY = 'spatial_studio_settings_v1';

function saveSettings(settings: AppSettings) {
  debouncedStorage.setItem(STORAGE_KEY, JSON.stringify(settings), 350);
}

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'royal-violet-glass',
  sampleRate: 48000,
  bufferSize: 512,
  bufferProfile: 'maximum-stability',
  audioQuality: 'studio',
  processingQuality: 'balanced',
  cpuSaverMode: false,
  gpuVisualEffects: true,
  visualFxMode: 'lite',
  directSafeMode: false,
  losslessClarityEnabled: false,
  vinylBrakeEnabled: false,
  cinemaGlitchEnabled: false,
  cinemaGravityFieldEnabled: false,
  studioVuMetersEnabled: false,
  tubeWarmthEnabled: false,
  radioTuningTransitionEnabled: false,
  ambientEdgeGlow: false,
  cinemaEdgeGlow: false,
  launchOnStartup: false,
  minimizeToTray: true,
  language: 'en-US',
};

function loadInitialSettings(): AppSettings {
  try {
    const raw = debouncedStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_SETTINGS, ...parsed };
    }
  } catch (e) {
    console.warn('Failed to parse settings from localStorage', e);
  }
  return DEFAULT_SETTINGS;
}

const initial = loadInitialSettings();
// Apply loaded theme and FX mode right away
if (typeof document !== 'undefined') {
  applyTheme(initial.theme);
  applyVisualFxMode(initial.visualFxMode || 'lite');
}
audioEngine.setBufferProfile(initial.bufferProfile || 'maximum-stability');
if (typeof (audioEngine as { setDirectSafeMode?: (v: boolean) => void })?.setDirectSafeMode === 'function') {
  (audioEngine as { setDirectSafeMode: (v: boolean) => void }).setDirectSafeMode(Boolean(initial.directSafeMode));
}
if (typeof (audioEngine as { setLosslessClarityEnabled?: (v: boolean) => void })?.setLosslessClarityEnabled === 'function') {
  (audioEngine as { setLosslessClarityEnabled: (v: boolean) => void }).setLosslessClarityEnabled(Boolean(initial.losslessClarityEnabled));
}
if (typeof (audioEngine.playbackManager as { setVinylBrakeEnabled?: (v: boolean) => void })?.setVinylBrakeEnabled === 'function') {
  (audioEngine.playbackManager as { setVinylBrakeEnabled: (v: boolean) => void }).setVinylBrakeEnabled(Boolean(initial.vinylBrakeEnabled));
}
if (typeof (audioEngine.playbackManager as { setRadioTuningEnabled?: (v: boolean) => void })?.setRadioTuningEnabled === 'function') {
  (audioEngine.playbackManager as { setRadioTuningEnabled: (v: boolean) => void }).setRadioTuningEnabled(Boolean(initial.radioTuningTransitionEnabled));
}
(audioEngine as { setTubeWarmthEnabled?: (v: boolean) => void })?.setTubeWarmthEnabled?.(Boolean(initial.tubeWarmthEnabled));

export const useSettingsStore = create<SettingsState>((set, get) => ({
  ...initial,

  setTheme: (theme: ThemeId) => {
    applyTheme(theme);
    set({ theme });
    saveSettings({ ...get(), theme });
  },

  setSampleRate: (sampleRate: SampleRate) => {
    set({ sampleRate });
    saveSettings({ ...get(), sampleRate });
  },

  setBufferSize: (bufferSize: BufferSize) => {
    set({ bufferSize });
    saveSettings({ ...get(), bufferSize });
  },

  setBufferProfile: (bufferProfile: BufferProfile) => {
    audioEngine.setBufferProfile(bufferProfile);
    set({ bufferProfile });
    saveSettings({ ...get(), bufferProfile });
  },

  setAudioQuality: (audioQuality: AudioQuality) => {
    set({ audioQuality });
    saveSettings({ ...get(), audioQuality });
  },

  setProcessingQuality: (processingQuality: ProcessingQuality) => {
    set({ processingQuality });
    saveSettings({ ...get(), processingQuality });
  },

  setCpuSaverMode: (cpuSaverMode: boolean) => {
    set({ cpuSaverMode });
    saveSettings({ ...get(), cpuSaverMode });
  },

  setGpuVisualEffects: (gpuVisualEffects: boolean) => {
    set({ gpuVisualEffects });
    saveSettings({ ...get(), gpuVisualEffects });
  },

  setVisualFxMode: (visualFxMode: VisualFxMode) => {
    applyVisualFxMode(visualFxMode);
    set({ visualFxMode });
    saveSettings({ ...get(), visualFxMode });
  },

  setDirectSafeMode: (directSafeMode: boolean) => {
    (audioEngine as { setDirectSafeMode?: (v: boolean) => void })?.setDirectSafeMode?.(directSafeMode);
    set({ directSafeMode });
    saveSettings({ ...get(), directSafeMode });
  },

  setLosslessClarityEnabled: (losslessClarityEnabled: boolean) => {
    (audioEngine as { setLosslessClarityEnabled?: (v: boolean) => void })?.setLosslessClarityEnabled?.(
      losslessClarityEnabled,
    );
    set({ losslessClarityEnabled });
    saveSettings({ ...get(), losslessClarityEnabled });
  },

  setVinylBrakeEnabled: (vinylBrakeEnabled: boolean) => {
    if (typeof (audioEngine as { setDirectSafeMode?: (v: boolean) => void })?.setDirectSafeMode === 'function') {
  (audioEngine as { setDirectSafeMode: (v: boolean) => void }).setDirectSafeMode(Boolean(initial.directSafeMode));
}
if (typeof (audioEngine as { setLosslessClarityEnabled?: (v: boolean) => void })?.setLosslessClarityEnabled === 'function') {
  (audioEngine as { setLosslessClarityEnabled: (v: boolean) => void }).setLosslessClarityEnabled(Boolean(initial.losslessClarityEnabled));
}
if (typeof (audioEngine.playbackManager as { setVinylBrakeEnabled?: (v: boolean) => void })?.setVinylBrakeEnabled === 'function') {
      (audioEngine.playbackManager as { setVinylBrakeEnabled: (v: boolean) => void }).setVinylBrakeEnabled(vinylBrakeEnabled);
    }
    set({ vinylBrakeEnabled });
    saveSettings({ ...get(), vinylBrakeEnabled });
  },

  setCinemaGlitchEnabled: (cinemaGlitchEnabled: boolean) => {
    set({ cinemaGlitchEnabled });
    saveSettings({ ...get(), cinemaGlitchEnabled });
  },

  setCinemaGravityFieldEnabled: (cinemaGravityFieldEnabled: boolean) => {
    set({ cinemaGravityFieldEnabled });
    saveSettings({ ...get(), cinemaGravityFieldEnabled });
  },

  setStudioVuMetersEnabled: (studioVuMetersEnabled: boolean) => {
    set({ studioVuMetersEnabled });
    saveSettings({ ...get(), studioVuMetersEnabled });
  },

  setTubeWarmthEnabled: (tubeWarmthEnabled: boolean) => {
    (audioEngine as { setTubeWarmthEnabled?: (v: boolean) => void })?.setTubeWarmthEnabled?.(tubeWarmthEnabled);
    set({ tubeWarmthEnabled });
    saveSettings({ ...get(), tubeWarmthEnabled });
  },

  setRadioTuningTransitionEnabled: (radioTuningTransitionEnabled: boolean) => {
    (audioEngine.playbackManager as { setRadioTuningEnabled?: (v: boolean) => void })?.setRadioTuningEnabled?.(radioTuningTransitionEnabled);
    set({ radioTuningTransitionEnabled });
    saveSettings({ ...get(), radioTuningTransitionEnabled });
  },

  setAmbientEdgeGlow: (ambientEdgeGlow: boolean) => {
    set({ ambientEdgeGlow });
    saveSettings({ ...get(), ambientEdgeGlow });
  },

  setCinemaEdgeGlow: (cinemaEdgeGlow: boolean) => {
    set({ cinemaEdgeGlow });
    saveSettings({ ...get(), cinemaEdgeGlow });
  },

  setLaunchOnStartup: (launchOnStartup: boolean) => {
    set({ launchOnStartup });
    saveSettings({ ...get(), launchOnStartup });
    if (window.electronAPI?.setStartupBehavior) {
      window.electronAPI.setStartupBehavior(launchOnStartup);
    }
  },

  setMinimizeToTray: (minimizeToTray: boolean) => {
    set({ minimizeToTray });
    saveSettings({ ...get(), minimizeToTray });
    if (window.electronAPI?.setMinimizeToTray) {
      window.electronAPI.setMinimizeToTray(minimizeToTray);
    }
  },

  setLanguage: (language: Language) => {
    set({ language });
    saveSettings({ ...get(), language });
  },

  exportBackupJson: () => {
    const backupData = {
      appName: 'Spatial Room Studio',
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      settings: {
        theme: get().theme,
        sampleRate: get().sampleRate,
        bufferSize: get().bufferSize,
        audioQuality: get().audioQuality,
        processingQuality: get().processingQuality,
        cpuSaverMode: get().cpuSaverMode,
        gpuVisualEffects: get().gpuVisualEffects,
        visualFxMode: get().visualFxMode,
        directSafeMode: get().directSafeMode,
        losslessClarityEnabled: get().losslessClarityEnabled,
        vinylBrakeEnabled: get().vinylBrakeEnabled,
        cinemaGlitchEnabled: get().cinemaGlitchEnabled,
        cinemaGravityFieldEnabled: get().cinemaGravityFieldEnabled,
        studioVuMetersEnabled: get().studioVuMetersEnabled,
        tubeWarmthEnabled: get().tubeWarmthEnabled,
        radioTuningTransitionEnabled: get().radioTuningTransitionEnabled,
        launchOnStartup: get().launchOnStartup,
        minimizeToTray: get().minimizeToTray,
        language: get().language,
      },
      roomStorage: localStorage.getItem('spatial_room_store_v1'),
      audioStorage: localStorage.getItem('spatial_studio_audio_store_v1'),
      multiSpeakerStorage: localStorage.getItem('spatial_studio_multispeaker_v1'),
    };
    return JSON.stringify(backupData, null, 2);
  },

  importBackupJson: (rawJson: string) => {
    try {
      const parsed = JSON.parse(rawJson);
      if (!parsed || parsed.appName !== 'Spatial Room Studio') {
        console.warn('Invalid Spatial Room Studio backup payload');
        return false;
      }

      if (parsed.settings) {
        const nextSettings: AppSettings = {
          ...DEFAULT_SETTINGS,
          ...parsed.settings,
        };
        applyTheme(nextSettings.theme);
        applyVisualFxMode(nextSettings.visualFxMode || 'lite');
        (audioEngine as { setDirectSafeMode?: (v: boolean) => void })?.setDirectSafeMode?.(Boolean(nextSettings.directSafeMode));
        (audioEngine as { setTubeWarmthEnabled?: (v: boolean) => void })?.setTubeWarmthEnabled?.(Boolean(nextSettings.tubeWarmthEnabled));
        (audioEngine.playbackManager as { setRadioTuningEnabled?: (v: boolean) => void })?.setRadioTuningEnabled?.(Boolean(nextSettings.radioTuningTransitionEnabled));
        set({ ...nextSettings });
        localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSettings));
      }

      if (parsed.roomStorage) {
        localStorage.setItem('spatial_room_store_v1', parsed.roomStorage);
      }
      if (parsed.audioStorage) {
        localStorage.setItem('spatial_studio_audio_store_v1', parsed.audioStorage);
      }
      if (parsed.multiSpeakerStorage) {
        localStorage.setItem('spatial_studio_multispeaker_v1', parsed.multiSpeakerStorage);
      }

      return true;
    } catch (e) {
      console.error('Failed to restore backup JSON:', e);
      return false;
    }
  },

  resetDefaults: () => {
    applyTheme(DEFAULT_SETTINGS.theme);
    applyVisualFxMode(DEFAULT_SETTINGS.visualFxMode);
    if (typeof (audioEngine as { setDirectSafeMode?: (v: boolean) => void })?.setDirectSafeMode === 'function') {
  (audioEngine as { setDirectSafeMode: (v: boolean) => void }).setDirectSafeMode(Boolean(initial.directSafeMode));
}
if (typeof (audioEngine as { setLosslessClarityEnabled?: (v: boolean) => void })?.setLosslessClarityEnabled === 'function') {
  (audioEngine as { setLosslessClarityEnabled: (v: boolean) => void }).setLosslessClarityEnabled(Boolean(initial.losslessClarityEnabled));
}
if (typeof (audioEngine.playbackManager as { setVinylBrakeEnabled?: (v: boolean) => void })?.setVinylBrakeEnabled === 'function') {
      (audioEngine.playbackManager as { setVinylBrakeEnabled: (v: boolean) => void }).setVinylBrakeEnabled(DEFAULT_SETTINGS.vinylBrakeEnabled);
    }
    (audioEngine as { setDirectSafeMode?: (v: boolean) => void })?.setDirectSafeMode?.(DEFAULT_SETTINGS.directSafeMode);
    (audioEngine as { setTubeWarmthEnabled?: (v: boolean) => void })?.setTubeWarmthEnabled?.(DEFAULT_SETTINGS.tubeWarmthEnabled);
    (audioEngine.playbackManager as { setRadioTuningEnabled?: (v: boolean) => void })?.setRadioTuningEnabled?.(DEFAULT_SETTINGS.radioTuningTransitionEnabled);
    set({ ...DEFAULT_SETTINGS });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_SETTINGS));
  },
}));
