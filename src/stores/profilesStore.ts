import { create } from 'zustand';
import { useAudioStore, EQ_PRESETS, type EqPresetName } from './audioStore';
import { useNativeDualStore } from './nativeDualStore';
import { audioEngine } from '../audio/AudioEngine';
import type { SpatialMode, ReverbParams, EightDParams, VirtualSurroundParams } from '../types/spatial';
import type { SmartBassParams } from '../audio/modules/SmartBassModule';

export interface StudioProfileSnapshot {
  id: string;
  name: string;
  description: string;
  isBuiltIn?: boolean;
  isEqEnabled: boolean;
  eqPreset: EqPresetName;
  eqBands: number[];
  smartBassEnabled: boolean;
  smartBass: SmartBassParams;
  trebleEnabled: boolean;
  trebleAmount: number;
  spatialMode: SpatialMode;
  surroundEnabled: boolean;
  surroundParams: VirtualSurroundParams;
  eightDParams: EightDParams;
  reverbEnabled: boolean;
  reverbParams: ReverbParams;
  playbackSpeed: number;
  preservePitch: boolean;
  auxDelayMs: number;
  auxVolume: number;
  btVolume: number;
}

const PROFILES_STORAGE_KEY = 'spatial_studio_saved_profiles_v1';

export const BUILT_IN_PROFILES: StudioProfileSnapshot[] = [
  {
    id: 'builtin-night-lofi',
    name: 'Night Lo-Fi',
    description: 'Slowed 0.85x • Warm Hall Reverb (32%) • Pitch Drop',
    isBuiltIn: true,
    isEqEnabled: true,
    eqPreset: 'Bass Boost',
    eqBands: [...EQ_PRESETS['Bass Boost']],
    smartBassEnabled: true,
    smartBass: { intensity: 0.3, subBass: 0.25, midBass: 0.25, punch: 0.15, warmth: 0.45 },
    trebleEnabled: true,
    trebleAmount: -0.1,
    spatialMode: 'Spatial Music',
    surroundEnabled: true,
    surroundParams: { centerFocus: 0.6, sideWidth: 1.25, frontSoundstage: 1.0, rearSoundstage: 0.5, depth: 0.35 },
    eightDParams: { enabled: false, pattern: 'circular', rotationSpeed: 0.1, movementIntensity: 0.2, spatialDepth: 0.25, direction: 0, distance: 1.5 },
    reverbEnabled: true,
    reverbParams: { wetLevel: 0.32, roomType: 'hall' },
    playbackSpeed: 0.85,
    preservePitch: false,
    auxDelayMs: 195,
    auxVolume: 1.0,
    btVolume: 1.0,
  },
  {
    id: 'builtin-party-dual-bass',
    name: 'Party Dual Bass',
    description: '1.0x • Deep Sub Punch • Balanced AUX + BT Output',
    isBuiltIn: true,
    isEqEnabled: true,
    eqPreset: 'Deep Bass',
    eqBands: [...EQ_PRESETS['Deep Bass']],
    smartBassEnabled: true,
    smartBass: { intensity: 0.65, subBass: 0.55, midBass: 0.45, punch: 0.55, warmth: 0.25 },
    trebleEnabled: true,
    trebleAmount: 0.25,
    spatialMode: 'Wide Stereo',
    surroundEnabled: true,
    surroundParams: { centerFocus: 0.7, sideWidth: 1.2, frontSoundstage: 1.0, rearSoundstage: 0.2, depth: 0.15 },
    eightDParams: { enabled: false, pattern: 'circular', rotationSpeed: 0.1, movementIntensity: 0.2, spatialDepth: 0.25, direction: 0, distance: 1.5 },
    reverbEnabled: false,
    reverbParams: { wetLevel: 0.0, roomType: 'small' },
    playbackSpeed: 1.0,
    preservePitch: true,
    auxDelayMs: 195,
    auxVolume: 1.0,
    btVolume: 1.0,
  },
  {
    id: 'builtin-cinema-8d',
    name: 'Cinema 8D',
    description: '360° 8D Orbit • Virtual Surround • 18% Hall Space',
    isBuiltIn: true,
    isEqEnabled: true,
    eqPreset: 'Cinematic',
    eqBands: [...EQ_PRESETS['Cinematic']],
    smartBassEnabled: true,
    smartBass: { intensity: 0.35, subBass: 0.3, midBass: 0.25, punch: 0.35, warmth: 0.15 },
    trebleEnabled: true,
    trebleAmount: 0.18,
    spatialMode: '8D Audio',
    surroundEnabled: true,
    surroundParams: { centerFocus: 0.75, sideWidth: 1.2, frontSoundstage: 1.05, rearSoundstage: 0.7, depth: 0.45 },
    eightDParams: { enabled: true, pattern: 'circular', rotationSpeed: 0.14, movementIntensity: 0.35, spatialDepth: 0.45, direction: 0, distance: 1.5 },
    reverbEnabled: true,
    reverbParams: { wetLevel: 0.18, roomType: 'hall' },
    playbackSpeed: 1.0,
    preservePitch: true,
    auxDelayMs: 195,
    auxVolume: 1.0,
    btVolume: 1.0,
  },
];

function loadCustomProfiles(): StudioProfileSnapshot[] {
  try {
    const raw = localStorage.getItem(PROFILES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

function saveCustomProfiles(custom: StudioProfileSnapshot[]): void {
  try {
    localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(custom));
  } catch {}
}

interface ProfilesState {
  profiles: StudioProfileSnapshot[];
  activeProfileId: string | null;
  applyProfile: (id: string) => void;
  saveCurrentProfile: (name: string) => StudioProfileSnapshot | null;
  deleteProfile: (id: string) => void;
}

export const useProfilesStore = create<ProfilesState>((set, get) => ({
  profiles: [...BUILT_IN_PROFILES, ...loadCustomProfiles()],
  activeProfileId: null,

  applyProfile: (id) => {
    const target = get().profiles.find((p) => p.id === id);
    if (!target) return;

    const audio = useAudioStore.getState();
    audio.setEqEnabled(target.isEqEnabled);
    audioEngine.equalizer.setBands([...target.eqBands]);
    audio.setSmartBassEnabled(target.smartBassEnabled);
    audio.setSmartBass({ ...target.smartBass });
    audio.setTrebleEnabled(target.trebleEnabled);
    audio.setTrebleAmount(target.trebleAmount);
    audio.setSpatialMode(target.spatialMode);
    audio.setSurroundEnabled(target.surroundEnabled);
    audio.setSurroundParams({ ...target.surroundParams });
    audio.setEightDParams({ ...target.eightDParams });
    audio.setReverbEnabled(target.reverbEnabled);
    audio.setReverbParams({ ...target.reverbParams });
    audio.setPlaybackSpeed(target.playbackSpeed);
    audio.setPreservePitch(target.preservePitch);

    useAudioStore.setState({
      eqBands: [...target.eqBands],
      eqPreset: target.eqPreset,
    });

    const dual = useNativeDualStore.getState();
    dual.setAuxDelayMs(target.auxDelayMs);
    dual.setAuxVolume(target.auxVolume);
    dual.setBtVolume(target.btVolume);

    set({ activeProfileId: id });
  },

  saveCurrentProfile: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const audio = useAudioStore.getState();
    const dual = useNativeDualStore.getState();

    const snapshot: StudioProfileSnapshot = {
      id: `custom-${Date.now()}`,
      name: trimmed,
      description: `${audio.playbackSpeed.toFixed(2)}x • ${audio.spatialMode} • Dual ${Math.round(dual.auxDelayMs)}ms`,
      isBuiltIn: false,
      isEqEnabled: audio.isEqEnabled,
      eqPreset: audio.eqPreset,
      eqBands: [...audio.eqBands],
      smartBassEnabled: audio.smartBassEnabled,
      smartBass: { ...audio.smartBass },
      trebleEnabled: audio.trebleEnabled,
      trebleAmount: audio.trebleAmount,
      spatialMode: audio.spatialMode,
      surroundEnabled: audio.surroundEnabled,
      surroundParams: { ...audio.surroundParams },
      eightDParams: { ...audio.eightDParams },
      reverbEnabled: audio.reverbEnabled,
      reverbParams: { ...audio.reverbParams },
      playbackSpeed: audio.playbackSpeed,
      preservePitch: audio.preservePitch,
      auxDelayMs: dual.auxDelayMs,
      auxVolume: dual.auxVolume,
      btVolume: dual.btVolume,
    };

    const nextCustom = [...loadCustomProfiles(), snapshot];
    saveCustomProfiles(nextCustom);
    set({
      profiles: [...BUILT_IN_PROFILES, ...nextCustom],
      activeProfileId: snapshot.id,
    });
    return snapshot;
  },

  deleteProfile: (id) => {
    const nextCustom = loadCustomProfiles().filter((p) => p.id !== id);
    saveCustomProfiles(nextCustom);
    set((state) => ({
      profiles: [...BUILT_IN_PROFILES, ...nextCustom],
      activeProfileId: state.activeProfileId === id ? null : state.activeProfileId,
    }));
  },
}));
