import { create } from 'zustand';
import { debouncedStorage } from '../utils/debouncedStorage';
import { audioEngine, type AudioProcessingMode } from '../audio/AudioEngine';
import { useUnifiedTrackStore } from './unifiedTrackStore';
import { buildBackendUrl } from '../utils/backendUrl';
import type { SmartBassParams } from '../audio/modules/SmartBassModule';
import type { CompressorSettings } from '../audio/modules/DynamicsModule';
import type { HiResRestorerParams, HiResPreset } from '../audio/modules/HiResRestorerModule';
import { HI_RES_PRESETS } from '../audio/modules/HiResRestorerModule';
import type { AmpMode } from '../audio/modules/AmpSignatureModule';
import type { ParametricBandConfig } from '../audio/modules/ParametricEQModule';
import { DEFAULT_PARAMETRIC_BANDS } from '../audio/modules/ParametricEQModule';
import type { TrackMetadata } from '../utils/metadata/trackMetadata';
import type {
  SpatialMode,
  ReverbType,
  EightDPattern,
  EightDPreset,
  VirtualSurroundParams,
  ReverbParams,
  EightDParams,
  SpatialModeConfig,
} from '../types/spatial';

export type EqPresetName =
  | 'Flat'
  | 'Bass Boost'
  | 'Deep Bass'
  | 'Electronic'
  | 'Hip-Hop'
  | 'Bollywood'
  | 'Classical'
  | 'Vocal'
  | 'Rock'
  | 'Pop'
  | 'Acoustic'
  | 'Studio'
  | 'Cinematic'
  | 'Gaming'
  | 'Custom';

export type MasterPresetName =
  | 'BALANCED'
  | 'DEEP BASS'
  | 'SPATIAL MUSIC'
  | 'CINEMA'
  | 'CONCERT'
  | 'VOCAL'
  | '8D EXPERIENCE'
  | 'CUSTOM';

export type VisualizerType = 'waveform' | 'spectrum' | 'circular' | 'particles' | 'bass' | 'liquid-wave' | 'ferrofluid';

export type VibePresetName =
  | 'Normal (1.0x)'
  | 'Slowed + Reverb (0.85x)'
  | 'Deep Lo-Fi (0.78x)'
  | 'Nightcore (1.15x)'
  | 'Custom';

const AUTO_CROSSFADE_STORAGE_KEY = 'spatial_studio_auto_crossfade_v1';

export const SPATIAL_MODES: Record<SpatialMode, SpatialModeConfig> = {
  'Stereo': {
    mode: 'Stereo',
    label: 'Natural Stereo',
    badge: 'BYPASS',
    description: 'Natural stereo with studio effects bypassed.',
    surround: { centerFocus: 0.5, sideWidth: 1.0, frontSoundstage: 1.0, rearSoundstage: 0, depth: 0 },
    reverb: { wetLevel: 0, roomType: 'small' },
    eightDEnabled: false,
  },
  'Wide Stereo': {
    mode: 'Wide Stereo',
    label: 'Stereo Enhancement',
    badge: '120% WIDTH',
    description: 'Expanded side-channel soundstage for desktop stereo and soundbar speakers.',
    surround: { centerFocus: 0.70, sideWidth: 1.20, frontSoundstage: 1.0, rearSoundstage: 0.15, depth: 0.10 },
    reverb: { wetLevel: 0, roomType: 'small' },
    eightDEnabled: false,
  },
  'Virtual Surround': {
    mode: 'Virtual Surround',
    label: 'Virtual Surround',
    badge: 'ROOM CALIBRATED',
    description: 'Acoustically calibrated 3.8m × 2.97m space with balanced Haas rear soundstage diffusion.',
    surround: { centerFocus: 0.70, sideWidth: 1.10, frontSoundstage: 1.0, rearSoundstage: 0.40, depth: 0.20 },
    reverb: { wetLevel: 0.05, roomType: 'medium' },
    eightDEnabled: false,
  },
  'Spatial Music': {
    mode: 'Spatial Music',
    label: 'Spatial Music',
    badge: 'PANORAMIC',
    description: 'Deep soundstage depth and panoramic stereo field engineered for modern music mixes.',
    surround: { centerFocus: 0.65, sideWidth: 1.20, frontSoundstage: 1.0, rearSoundstage: 0.50, depth: 0.30 },
    reverb: { wetLevel: 0.05, roomType: 'medium' },
    eightDEnabled: false,
  },
  'Cinematic': {
    mode: 'Cinematic',
    label: 'Virtual Cinema',
    badge: 'IMMERSIVE',
    description: 'Home-theater blockbuster matrix with pinned center dialogue & atmospheric rear envelopment.',
    surround: { centerFocus: 0.75, sideWidth: 1.20, frontSoundstage: 1.05, rearSoundstage: 0.70, depth: 0.45 },
    reverb: { wetLevel: 0.08, roomType: 'medium' },
    eightDEnabled: false,
  },
  'Concert Hall': {
    mode: 'Concert Hall',
    label: 'Concert Hall',
    badge: 'HALL REVERB',
    description: 'Rich acoustic early reflections and expansive hall reverberation decay for live performances.',
    surround: { centerFocus: 0.60, sideWidth: 1.25, frontSoundstage: 0.95, rearSoundstage: 0.80, depth: 0.60 },
    reverb: { wetLevel: 0.10, roomType: 'hall' },
    eightDEnabled: false,
  },
  '8D Audio': {
    mode: '8D Audio',
    label: '8D Spatial Orbit',
    badge: '360° HRTF',
    description: 'Dynamic 360° HRTF orbital trajectory rotating smoothly around the listener position.',
    surround: { centerFocus: 0.65, sideWidth: 1.20, frontSoundstage: 1.0, rearSoundstage: 0.40, depth: 0.30 },
    reverb: { wetLevel: 0.06, roomType: 'medium' },
    eightDEnabled: true,
  },
  'Gaming Spatial': {
    mode: 'Gaming Spatial',
    label: 'Gaming Spatial',
    badge: 'PRECISION',
    description: 'Sharp directional cues, tight early reflections, and pinpoint center/front clarity for games.',
    surround: { centerFocus: 0.85, sideWidth: 1.15, frontSoundstage: 1.10, rearSoundstage: 0.55, depth: 0.15 },
    reverb: { wetLevel: 0.03, roomType: 'small' },
    eightDEnabled: false,
  },
};

export const EIGHT_D_PRESETS: Record<
  EightDPreset,
  {
    pattern: EightDPattern;
    rotationSpeed: number;
    movementIntensity: number;
    spatialDepth: number;
    description: string;
    reverbType?: ReverbType;
    reverbWet?: number;
  }
> = {
  'Slow Circle': {
    pattern: 'circular',
    rotationSpeed: 0.10,
    movementIntensity: 0.20,
    spatialDepth: 0.25,
    description: 'Hypnotic slow 360° circular orbit around listener position',
  },
  'Gentle Movement': {
    pattern: 'left-right',
    rotationSpeed: 0.08,
    movementIntensity: 0.15,
    spatialDepth: 0.20,
    description: 'Gentle horizontal arc across front and side soundstage',
  },
  'Full 8D': {
    pattern: 'circular',
    rotationSpeed: 0.28,
    movementIntensity: 0.55,
    spatialDepth: 0.55,
    description: 'Full-surround orbital rotation with pronounced HRTF trajectory',
  },
  'Concert Experience': {
    pattern: 'front-back',
    rotationSpeed: 0.12,
    movementIntensity: 0.25,
    spatialDepth: 0.40,
    description: 'Front-to-back depth sweep with stadium acoustic reflections',
    reverbType: 'hall',
    reverbWet: 0.10,
  },
  'Dream Experience': {
    pattern: 'circular',
    rotationSpeed: 0.06,
    movementIntensity: 0.35,
    spatialDepth: 0.65,
    description: 'Ethereal wide orbit floating through ambient reverberation space',
    reverbType: 'medium',
    reverbWet: 0.12,
  },
};

export const EQ_PRESETS: Record<EqPresetName, number[]> = {
  'Flat': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [5.5, 4.5, 3.0, 1.5, 0, 0, 0, 1.0, 2.0, 2.5],
  'Deep Bass': [8.0, 6.5, 4.0, 1.5, 0, -1.0, 0, 1.5, 2.0, 1.0],
  'Electronic': [6.0, 5.0, 2.0, -1.0, -2.0, 1.0, 3.0, 4.0, 5.5, 6.0],
  'Hip-Hop': [7.0, 6.0, 3.5, 1.0, -1.0, 0.5, 2.0, 3.5, 4.5, 4.0],
  'Bollywood': [4.0, 3.0, 1.5, -0.5, 0.5, 2.5, 3.5, 4.0, 4.5, 3.5],
  'Classical': [4.5, 3.5, 2.5, 1.5, -0.5, -0.5, 1.5, 3.0, 4.0, 4.5],
  'Vocal': [-3.0, -2.0, -1.0, 1.5, 3.5, 4.5, 3.5, 2.0, 1.0, 0.5],
  'Rock': [5.0, 4.0, 2.5, 0.5, -1.0, 1.0, 3.0, 4.5, 5.0, 5.5],
  'Pop': [3.0, 2.5, 1.0, 0.5, 2.0, 3.0, 3.5, 3.0, 2.5, 3.0],
  'Acoustic': [3.0, 2.5, 1.5, 1.0, 1.5, 1.5, 2.0, 2.5, 3.0, 2.5],
  'Studio': [1.0, 0.5, 0.0, 0.0, 0.0, 0.0, 0.0, 0.5, 1.0, 1.5],
  'Cinematic': [6.5, 5.5, 3.0, 1.0, -1.5, 0.5, 2.0, 4.0, 5.5, 6.5],
  'Gaming': [6.0, 4.5, 2.0, -0.5, 1.0, 2.5, 4.0, 5.0, 5.5, 6.0],
  'Custom': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
};

export interface MasterPresetConfig {
  name: MasterPresetName;
  bass: number;
  subBass: number;
  treble: number;
  vocal: number;
  width: number;
  spatial: number; // Stored for Phase 3
  reverb: number;  // Stored for Phase 3
  description: string;
}

export const MASTER_PRESETS: Record<MasterPresetName, MasterPresetConfig> = {
  'BALANCED': {
    name: 'BALANCED',
    bass: 0.10,
    subBass: 0.10,
    treble: 0.05,
    vocal: 0.05,
    width: 1.05,
    spatial: 0.10,
    reverb: 0.03,
    description: 'Natural reference timbre with pristine clarity and gentle stereo width',
  },
  'DEEP BASS': {
    name: 'DEEP BASS',
    bass: 0.30,
    subBass: 0.25,
    treble: 0.05,
    vocal: 0.0,
    width: 1.05,
    spatial: 0.10,
    reverb: 0.03,
    description: 'Thunderous low-end punch for electronic, hip-hop, and movies',
  },
  'SPATIAL MUSIC': {
    name: 'SPATIAL MUSIC',
    bass: 0.15,
    subBass: 0.12,
    treble: 0.10,
    vocal: 0.10,
    width: 1.20,
    spatial: 0.25,
    reverb: 0.05,
    description: 'Expanded acoustic dimensions & panoramic stereo immersion',
  },
  'CINEMA': {
    name: 'CINEMA',
    bass: 0.25,
    subBass: 0.20,
    treble: 0.15,
    vocal: 0.15,
    width: 1.20,
    spatial: 0.30,
    reverb: 0.08,
    description: 'Home-theater blockbuster matrix with isolated dialogue & rich impacts',
  },
  'CONCERT': {
    name: 'CONCERT',
    bass: 0.20,
    subBass: 0.15,
    treble: 0.15,
    vocal: 0.15,
    width: 1.25,
    spatial: 0.35,
    reverb: 0.10,
    description: 'Stadium live reverberation dynamics and vibrant crowd acoustic stage',
  },
  'VOCAL': {
    name: 'VOCAL',
    bass: 0.05,
    subBass: 0.05,
    treble: 0.10,
    vocal: 0.20,
    width: 1.0,
    spatial: 0.05,
    reverb: 0.02,
    description: 'Clean speech & vocal separation cutting boxiness and sibilance',
  },
  '8D EXPERIENCE': {
    name: '8D EXPERIENCE',
    bass: 0.15,
    subBass: 0.10,
    treble: 0.10,
    vocal: 0.10,
    width: 1.30,
    spatial: 0.40,
    reverb: 0.08,
    description: 'High-dimension spatial trajectory simulation (Phase 2 preview)',
  },
  'CUSTOM': {
    name: 'CUSTOM',
    bass: 0.15,
    subBass: 0.10,
    treble: 0.05,
    vocal: 0.0,
    width: 1.10,
    spatial: 0.15,
    reverb: 0.05,
    description: 'User-calibrated customized parameter profile',
  },
};

interface AudioState {
  // Modules state
  isEqEnabled: boolean;
  eqPreset: EqPresetName;
  eqBands: number[];

  // Parametric EQ State
  eqMode: 'graphic' | 'parametric';
  isParametricEqEnabled: boolean;
  parametricBands: ParametricBandConfig[];

  // Triple Amp Sound Signature State
  ampMode: AmpMode;
  ampDrive: number;

  smartBassEnabled: boolean;
  smartBass: SmartBassParams;

  trebleEnabled: boolean;
  trebleAmount: number;

  vocalEnabled: boolean;
  vocalAmount: number;

  stereoEnabled: boolean;
  stereoBalance: number;
  stereoWidth: number;

  // Hi-Res Restorer State
  hiResRestorer: HiResRestorerParams;
  hiResPreset: HiResPreset;

  compressorEnabled: boolean;
  compressorSettings: CompressorSettings;

  limiterEnabled: boolean;
  masterPreset: MasterPresetName;

  // Phase 3 Spatial State
  spatialMode: SpatialMode;
  surroundEnabled: boolean;
  surroundParams: VirtualSurroundParams;
  reverbEnabled: boolean;
  reverbParams: ReverbParams;
  eightDParams: EightDParams;
  eightDPreset: EightDPreset;
  showOrbInRoom: boolean;

  // Music Player State
  playlist: TrackMetadata[];
  currentTrackIndex: number;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  repeatMode: 'off' | 'all' | 'one';
  isShuffled: boolean;
  activeVisualizer: VisualizerType;
  sweetFadesEnabled: boolean;
  sweetFadeDurationSec: number;
  autoLoudnessEnabled: boolean;
  playbackSpeed: number;
  preservePitch: boolean;
  vibePreset: VibePresetName;
  isDirectMode: boolean;
  processingMode: AudioProcessingMode;
  isCinemaOpen: boolean;

  // Actions
  setCinemaOpen: (open: boolean) => void;
  setBandGain: (index: number, gain: number) => void;
  applyEqPreset: (preset: EqPresetName) => void;
  resetEq: () => void;
  setEqEnabled: (enabled: boolean) => void;

  setEqMode: (mode: 'graphic' | 'parametric') => void;
  setParametricBand: (index: number, config: Partial<ParametricBandConfig>) => void;
  setParametricEqEnabled: (enabled: boolean) => void;
  resetParametricEq: () => void;
  applyRoomResonanceNotches: (lengthHz?: number, widthHz?: number) => void;

  setAmpMode: (mode: AmpMode) => void;
  setAmpDrive: (drive: number) => void;

  setSmartBass: (params: Partial<SmartBassParams>) => void;
  setSmartBassEnabled: (enabled: boolean) => void;
  loadRoomDefaults: () => void;

  setTrebleAmount: (amount: number) => void;
  setTrebleEnabled: (enabled: boolean) => void;

  setVocalAmount: (amount: number) => void;
  setVocalEnabled: (enabled: boolean) => void;

  setStereoBalance: (balance: number) => void;
  setStereoWidth: (width: number) => void;
  setStereoEnabled: (enabled: boolean) => void;

  setHiResRestorerEnabled: (enabled: boolean) => void;
  setHiResRestorerParams: (params: Partial<HiResRestorerParams>) => void;
  applyHiResPreset: (preset: HiResPreset) => void;

  setCompressorSettings: (settings: Partial<CompressorSettings>) => void;
  setCompressorEnabled: (enabled: boolean) => void;
  setLimiterEnabled: (enabled: boolean) => void;

  applyMasterPreset: (preset: MasterPresetName) => void;

  // Phase 3 Spatial Actions
  setSpatialMode: (mode: SpatialMode) => void;
  setSurroundEnabled: (enabled: boolean) => void;
  setSurroundParams: (params: Partial<VirtualSurroundParams>) => void;
  resetSurroundRoomDefaults: () => void;
  setReverbEnabled: (enabled: boolean) => void;
  setReverbParams: (params: Partial<ReverbParams>) => void;
  setEightDParams: (params: Partial<EightDParams>) => void;
  setEightDPreset: (preset: EightDPreset) => void;
  toggleEightD: () => void;
  setShowOrbInRoom: (show: boolean) => void;

  // Player Actions
  addTracksToPlaylist: (tracks: TrackMetadata[]) => void;
  removeTrack: (id: string) => void;
  playTrackAtIndex: (index: number) => Promise<void>;
  togglePlay: () => void;
  nextTrack: () => Promise<void>;
  prevTrack: () => Promise<void>;
  seek: (seconds: number) => void;
  setVolume: (vol: number) => void;
  setRepeatMode: (mode: 'off' | 'all' | 'one') => void;
  toggleShuffle: () => void;
  setActiveVisualizer: (type: VisualizerType) => void;
  setSweetFadesEnabled: (enabled: boolean) => void;
  setSweetFadeDurationSec: (sec: number) => void;
  setAutoLoudnessEnabled: (enabled: boolean) => void;
  setPlaybackSpeed: (speed: number) => void;
  setPreservePitch: (preserve: boolean) => void;
  applyVibePreset: (preset: Exclude<VibePresetName, 'Custom'>) => void;
  toggleDirectMode: () => void;
  setProcessingMode: (mode: AudioProcessingMode) => void;
  syncTime: (time: number, duration: number) => void;
}

const STORAGE_KEY = 'spatial_studio_audio_v2';

function loadInitialAudioState() {
  const fallback = {
    isEqEnabled: true,
    eqPreset: 'Flat' as EqPresetName,
    eqBands: [...EQ_PRESETS['Flat']],
    eqMode: 'graphic' as 'graphic' | 'parametric',
    isParametricEqEnabled: true,
    parametricBands: [...DEFAULT_PARAMETRIC_BANDS],
    ampMode: 'bypass' as AmpMode,
    ampDrive: 0.5,
    sweetFadesEnabled: false,
    sweetFadeDurationSec: 5.0,
    autoLoudnessEnabled: false,
    playbackSpeed: 1.0,
    preservePitch: true,
    vibePreset: 'Normal (1.0x)' as VibePresetName,
    smartBassEnabled: true,
    smartBass: { intensity: 0.15, subBass: 0.10, midBass: 0.15, punch: 0.20, warmth: 0.10 },
    trebleEnabled: true,
    trebleAmount: 0.05,
    vocalEnabled: false,
    vocalAmount: 0.0,
    stereoEnabled: true,
    stereoBalance: 0.0,
    stereoWidth: 1.10,
    hiResRestorer: {
      enabled: false,
      harmonicIntensity: 0.35,
      transientCrispness: 0.30,
      stereoAir: 0.40,
      subharmonicWeight: 0.25,
      wetDryMix: 0.60,
    },
    hiResPreset: 'Balanced Restoration' as HiResPreset,
    compressorEnabled: false,
    compressorSettings: { threshold: -24, knee: 12, ratio: 3, attack: 0.01, release: 0.25 },
    limiterEnabled: true,
    masterPreset: 'BALANCED' as MasterPresetName,
    volume: 1.0,
    repeatMode: 'off' as const,
    isShuffled: false,
    activeVisualizer: 'spectrum' as VisualizerType,
    isDirectMode: false,
    processingMode: 'studio' as AudioProcessingMode,

    // Phase 3 Spatial Audio Defaults (default off on startup for clean unity passthrough)
    spatialMode: 'Stereo' as SpatialMode,
    surroundEnabled: false,
    surroundParams: {
      centerFocus: 0.70,
      sideWidth: 1.10,
      frontSoundstage: 1.00,
      rearSoundstage: 0.40,
      depth: 0.20,
    },
    reverbEnabled: false,
    reverbParams: {
      wetLevel: 0.0,
      roomType: 'medium' as ReverbType,
    },
    eightDParams: {
      enabled: false,
      pattern: 'circular' as EightDPattern,
      rotationSpeed: 0.10,
      movementIntensity: 0.20,
      spatialDepth: 0.25,
      direction: 0,
      distance: 1.5,
    },
    eightDPreset: 'Slow Circle' as EightDPreset,
    showOrbInRoom: true,
  };

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const crossfadeRaw = localStorage.getItem(AUTO_CROSSFADE_STORAGE_KEY);
    const crossfadeParsed = crossfadeRaw ? JSON.parse(crossfadeRaw) : null;
    return {
      ...fallback,
      ...parsed,
      ...(crossfadeParsed && typeof crossfadeParsed.enabled === 'boolean'
        ? {
            sweetFadesEnabled: crossfadeParsed.enabled,
            sweetFadeDurationSec: Number(crossfadeParsed.durationSec) || fallback.sweetFadeDurationSec,
          }
        : {}),
    };
  } catch (e) {
    console.warn('Failed to load audio state from localStorage', e);
  }
  return fallback;
}

const initial = loadInitialAudioState();

export const useAudioStore = create<AudioState>((set, get) => {
  // Sync initial parameters to audioEngine after initialization microtask
  setTimeout(() => {
    try {
      audioEngine.equalizer.setBands(initial.eqBands);
      audioEngine.equalizer.setEnabled(initial.isEqEnabled);

      audioEngine.smartBass.setParams(initial.smartBass);
      audioEngine.smartBass.setEnabled(initial.smartBassEnabled);

      audioEngine.treble.setAmount(initial.trebleAmount);
      audioEngine.treble.setEnabled(initial.trebleEnabled);

      audioEngine.vocal.setAmount(initial.vocalAmount);
      audioEngine.vocal.setEnabled(initial.vocalEnabled);

      audioEngine.stereoBalance.setBalance(initial.stereoBalance);
      audioEngine.stereoBalance.setWidth(initial.stereoWidth);
      audioEngine.stereoBalance.setEnabled(initial.stereoEnabled);

      audioEngine.dynamics.setCompressorSettings(initial.compressorSettings);
      audioEngine.dynamics.setCompressorEnabled(initial.compressorEnabled);
      audioEngine.setSafetyLimiterEnabled(initial.limiterEnabled);
      audioEngine.playbackManager.setAutoLoudnessEnabled(false);
      audioEngine.setAutoVolumeLevelerEnabled(Boolean(initial.autoLoudnessEnabled));

      import('../services/deviceAutoEqService')
        .then(({ deviceAutoEqService }) => {
          deviceAutoEqService.initIfEnabled();
        })
        .catch(() => {});

      // Phase 3: Sync spatial audio modules to audioEngine
      audioEngine.virtualSurround.setParams(initial.surroundParams);
      audioEngine.virtualSurround.setEnabled(initial.surroundEnabled);

      audioEngine.reverb.setParams(initial.reverbParams);
      audioEngine.reverb.setEnabled(initial.reverbEnabled);

      audioEngine.eightD.setParams(initial.eightDParams);
      audioEngine.eightD.setEnabled(initial.eightDParams.enabled);

      // Sync Amp Signature, Hi-Res Restorer and Auto-Loudness
      audioEngine.ampSignature.setMode(initial.ampMode);
      audioEngine.ampSignature.setDrive(initial.ampDrive);
      audioEngine.hiResRestorer.setParams(initial.hiResRestorer);
      audioEngine.setPlaybackSpeed(initial.playbackSpeed);
      audioEngine.setPreservePitch(initial.preservePitch);
      audioEngine.setProcessingMode(initial.processingMode || (initial.isDirectMode ? 'pure' : 'studio'));

      audioEngine.setMasterVolume(initial.volume);
    } catch (e) {
      console.warn('Initial audio engine sync deferred warning:', e);
    }
  }, 0);

  const persist = (data: Partial<AudioState>) => {
    try {
      const current = get();
      const payload = {
        isEqEnabled: current.isEqEnabled,
        eqPreset: current.eqPreset,
        eqBands: current.eqBands,
        smartBassEnabled: current.smartBassEnabled,
        smartBass: current.smartBass,
        trebleEnabled: current.trebleEnabled,
        trebleAmount: current.trebleAmount,
        vocalEnabled: current.vocalEnabled,
        vocalAmount: current.vocalAmount,
        stereoEnabled: current.stereoEnabled,
        stereoBalance: current.stereoBalance,
        stereoWidth: current.stereoWidth,
        compressorEnabled: current.compressorEnabled,
        compressorSettings: current.compressorSettings,
        limiterEnabled: current.limiterEnabled,
        masterPreset: current.masterPreset,
        volume: current.volume,
        repeatMode: current.repeatMode,
        isShuffled: current.isShuffled,
        activeVisualizer: current.activeVisualizer,
        autoLoudnessEnabled: current.autoLoudnessEnabled,
        playbackSpeed: current.playbackSpeed,
        preservePitch: current.preservePitch,
        vibePreset: current.vibePreset,
        sweetFadesEnabled: current.sweetFadesEnabled,
        sweetFadeDurationSec: current.sweetFadeDurationSec,

        // Phase 3 persisted fields
        spatialMode: current.spatialMode,
        surroundEnabled: current.surroundEnabled,
        surroundParams: current.surroundParams,
        reverbEnabled: current.reverbEnabled,
        reverbParams: current.reverbParams,
        eightDParams: current.eightDParams,
        eightDPreset: current.eightDPreset,
        showOrbInRoom: current.showOrbInRoom,
        processingMode: current.processingMode,
        isDirectMode: current.isDirectMode,
        ...data,
      };
      debouncedStorage.setItem(STORAGE_KEY, JSON.stringify(payload), 350);
    } catch (e) {
      console.warn('Storage persist error:', e);
    }
  };

  const ensureDspActive = () => {
    audioEngine.ensureContextRunning();
    if (get().isDirectMode || get().processingMode === 'pure') {
      audioEngine.setProcessingMode('studio');
      set({ isDirectMode: false, processingMode: 'studio' });
    }
  };

  const syncNativeDualDsp = (overrideState?: Partial<AudioState>) => {
    try {
      import('./nativeDualStore').then(({ useNativeDualStore }) => {
        if (useNativeDualStore.getState().isNativeDualActive) {
          import('../services/nativeDualClient').then(({ nativeDualClient }) => {
            const state = { ...get(), ...overrideState };
            const bassBoost = state.smartBassEnabled ? (state.smartBass.intensity * 8.0) : 0.0;
            const trebleBoost = state.trebleEnabled ? (state.trebleAmount * 6.0) : 0.0;
            const vocalBoost = state.vocalEnabled ? (state.vocalAmount * 6.5) : 0.0;
            nativeDualClient.updateDsp({
              pureDirect: state.isDirectMode,
              eqBands: state.isEqEnabled ? state.eqBands : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
              bassDb: bassBoost,
              trebleDb: trebleBoost,
              vocalDb: vocalBoost,
            }).catch(() => {});
          }).catch(() => {});
        }
      }).catch(() => {});
    } catch {}
  };

  let activeBlobTrack: (TrackMetadata & { _objectUrl?: string }) | null = null;
  let localTrackSelectSeq = 0;

  return {
    ...initial,
    playlist: [],
    currentTrackIndex: -1,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    isDirectMode: Boolean(initial.isDirectMode),
    processingMode: (initial.processingMode || (initial.isDirectMode ? 'pure' : 'studio')) as AudioProcessingMode,
    isCinemaOpen: false,

    setCinemaOpen: (open: boolean) => set({ isCinemaOpen: open }),

    setBandGain: (index, gain) => {
      ensureDspActive();
      const newBands = [...get().eqBands];
      newBands[index] = gain;
      audioEngine.equalizer.setBandGain(index, gain);
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();
      const update = { eqBands: newBands, eqPreset: 'Custom' as EqPresetName, masterPreset: 'CUSTOM' as MasterPresetName };
      set(update);
      persist(update);
      syncNativeDualDsp(update);
    },

    applyEqPreset: (presetName) => {
      ensureDspActive();
      const bands = [...(EQ_PRESETS[presetName] || EQ_PRESETS['Flat'])];
      audioEngine.equalizer.setBands(bands);
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();
      const update = { eqPreset: presetName, eqBands: bands };
      set(update);
      persist(update);
      syncNativeDualDsp(update);
    },

    resetEq: () => {
      ensureDspActive();
      const flat = [...EQ_PRESETS['Flat']];
      audioEngine.equalizer.setBands(flat);
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();
      const update = { eqPreset: 'Flat' as EqPresetName, eqBands: flat };
      set(update);
      persist(update);
      syncNativeDualDsp(update);
    },

    setEqEnabled: (enabled) => {
      if (enabled) ensureDspActive();
      audioEngine.equalizer.setEnabled(enabled);
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();
      set({ isEqEnabled: enabled });
      persist({ isEqEnabled: enabled });
      syncNativeDualDsp({ isEqEnabled: enabled });
    },

    setEqMode: (eqMode) => {
      set({ eqMode });
      persist({ eqMode });
    },

    setParametricBand: (index, config) => {
      ensureDspActive();
      audioEngine.parametricEq.setBand(index, config);
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();
      const updated = audioEngine.parametricEq.getBands();
      set({ parametricBands: updated, isParametricEqEnabled: true });
      persist({ parametricBands: updated, isParametricEqEnabled: true });
    },

    setParametricEqEnabled: (enabled) => {
      if (enabled) ensureDspActive();
      audioEngine.parametricEq.setEnabled(enabled);
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();
      set({ isParametricEqEnabled: enabled });
      persist({ isParametricEqEnabled: enabled });
    },

    resetParametricEq: () => {
      ensureDspActive();
      audioEngine.parametricEq.resetBands();
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();
      const updated = audioEngine.parametricEq.getBands();
      set({ parametricBands: updated });
      persist({ parametricBands: updated });
    },

    applyRoomResonanceNotches: (lengthHz = 45, widthHz = 58) => {
      ensureDspActive();
      audioEngine.parametricEq.applyRoomResonanceNotches(lengthHz, widthHz);
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();
      const updated = audioEngine.parametricEq.getBands();
      set({ parametricBands: updated, isParametricEqEnabled: true });
      persist({ parametricBands: updated, isParametricEqEnabled: true });
    },

    setAmpMode: (ampMode) => {
      if (ampMode !== 'bypass') ensureDspActive();
      audioEngine.ampSignature.setMode(ampMode);
      audioEngine.syncDspRouting();
      set({ ampMode });
      persist({ ampMode });
    },

    setAmpDrive: (ampDrive) => {
      ensureDspActive();
      audioEngine.ampSignature.setDrive(ampDrive);
      audioEngine.syncDspRouting();
      set({ ampDrive });
      persist({ ampDrive });
    },

    setSmartBass: (params) => {
      ensureDspActive();
      const updated = { ...get().smartBass, ...params };
      audioEngine.smartBass.setParams(updated);
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();
      const update = { smartBass: updated, masterPreset: 'CUSTOM' as MasterPresetName };
      set(update);
      persist(update);
      syncNativeDualDsp(update);
    },

    setSmartBassEnabled: (enabled) => {
      if (enabled) ensureDspActive();
      audioEngine.smartBass.setEnabled(enabled);
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();
      set({ smartBassEnabled: enabled });
      persist({ smartBassEnabled: enabled });
      syncNativeDualDsp({ smartBassEnabled: enabled });
    },

    loadRoomDefaults: () => {
      ensureDspActive();
      // 3.8m x 2.97m room acoustic baseline: 15% intensity, 10% sub, 15% mid, 20% punch, 10% warmth
      const roomDefaults: SmartBassParams = {
        intensity: 0.15,
        subBass: 0.10,
        midBass: 0.15,
        punch: 0.20,
        warmth: 0.10,
      };
      audioEngine.smartBass.setParams(roomDefaults);
      audioEngine.smartBass.setEnabled(true);
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();
      const update = { smartBass: roomDefaults, smartBassEnabled: true };
      set(update);
      persist(update);
      syncNativeDualDsp(update);
    },

    setTrebleAmount: (amount) => {
      ensureDspActive();
      audioEngine.treble.setAmount(amount);
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();
      const update = { trebleAmount: amount, masterPreset: 'CUSTOM' as MasterPresetName };
      set(update);
      persist(update);
      syncNativeDualDsp(update);
    },

    setTrebleEnabled: (enabled) => {
      if (enabled) ensureDspActive();
      audioEngine.treble.setEnabled(enabled);
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();
      set({ trebleEnabled: enabled });
      persist({ trebleEnabled: enabled });
      syncNativeDualDsp({ trebleEnabled: enabled });
    },

    setVocalAmount: (amount) => {
      ensureDspActive();
      audioEngine.vocal.setAmount(amount);
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();
      const update = { vocalAmount: amount, masterPreset: 'CUSTOM' as MasterPresetName };
      set(update);
      persist(update);
      syncNativeDualDsp(update);
    },

    setVocalEnabled: (enabled) => {
      if (enabled) ensureDspActive();
      audioEngine.vocal.setEnabled(enabled);
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();
      set({ vocalEnabled: enabled });
      persist({ vocalEnabled: enabled });
      syncNativeDualDsp({ vocalEnabled: enabled });
    },

    setStereoBalance: (balance) => {
      ensureDspActive();
      audioEngine.stereoBalance.setBalance(balance);
      audioEngine.syncDspRouting();
      set({ stereoBalance: balance });
      persist({ stereoBalance: balance });
    },

    setStereoWidth: (width) => {
      ensureDspActive();
      audioEngine.stereoBalance.setWidth(width);
      audioEngine.syncDspRouting();
      set({ stereoWidth: width, masterPreset: 'CUSTOM' });
      persist({ stereoWidth: width, masterPreset: 'CUSTOM' });
    },

    setStereoEnabled: (enabled) => {
      if (enabled) ensureDspActive();
      audioEngine.stereoBalance.setEnabled(enabled);
      audioEngine.syncDspRouting();
      set({ stereoEnabled: enabled });
      persist({ stereoEnabled: enabled });
    },

    setHiResRestorerEnabled: (enabled) => {
      audioEngine.hiResRestorer.setParams({ enabled });
      const updated = { ...get().hiResRestorer, enabled };
      set({ hiResRestorer: updated });
      persist({ hiResRestorer: updated });
    },

    setHiResRestorerParams: (params) => {
      const updated = { ...get().hiResRestorer, ...params };
      audioEngine.hiResRestorer.setParams(updated);
      set({ hiResRestorer: updated });
      persist({ hiResRestorer: updated });
    },

    applyHiResPreset: (presetName) => {
      const preset = HI_RES_PRESETS[presetName];
      if (!preset) return;
      const updated = { ...preset, enabled: true };
      audioEngine.hiResRestorer.setParams(updated);
      set({ hiResRestorer: updated, hiResPreset: presetName });
      persist({ hiResRestorer: updated, hiResPreset: presetName });
    },

    setCompressorSettings: (settings) => {
      const updated = { ...get().compressorSettings, ...settings };
      audioEngine.dynamics.setCompressorSettings(updated);
      set({ compressorSettings: updated });
      persist({ compressorSettings: updated });
    },

    setCompressorEnabled: (enabled) => {
      audioEngine.dynamics.setCompressorEnabled(enabled);
      set({ compressorEnabled: enabled });
      persist({ compressorEnabled: enabled });
    },

    setLimiterEnabled: (enabled) => {
      audioEngine.setSafetyLimiterEnabled(enabled);
      set({ limiterEnabled: enabled });
      persist({ limiterEnabled: enabled });
    },

    applyMasterPreset: (presetName) => {
      const cfg = MASTER_PRESETS[presetName];
      if (!cfg) return;
      ensureDspActive();

      // 10-Band EQ Curve Assignment for Master Acoustic Presets
      let targetEqBands = [...EQ_PRESETS['Flat']];
      let targetEqPreset: EqPresetName = 'Flat';

      if (presetName === 'BALANCED') {
        targetEqBands = [...EQ_PRESETS['Flat']];
        targetEqPreset = 'Flat';
      } else if (presetName === 'DEEP BASS') {
        targetEqBands = [...EQ_PRESETS['Deep Bass']];
        targetEqPreset = 'Deep Bass';
      } else if (presetName === 'SPATIAL MUSIC') {
        targetEqBands = [...EQ_PRESETS['Electronic']];
        targetEqPreset = 'Electronic';
      } else if (presetName === 'CINEMA') {
        targetEqBands = [...EQ_PRESETS['Cinematic']];
        targetEqPreset = 'Cinematic';
      } else if (presetName === 'CONCERT') {
        targetEqBands = [4.5, 3.5, 2.0, 0.5, -0.5, 1.0, 2.5, 3.5, 4.5, 5.0];
        targetEqPreset = 'Classical';
      } else if (presetName === 'VOCAL') {
        targetEqBands = [...EQ_PRESETS['Vocal']];
        targetEqPreset = 'Vocal';
      } else if (presetName === '8D EXPERIENCE') {
        targetEqBands = [...EQ_PRESETS['Pop']];
        targetEqPreset = 'Pop';
      }

      audioEngine.equalizer.setBands(targetEqBands);
      audioEngine.equalizer.setEnabled(true);

      // Apply real parameters
      const smartBass: SmartBassParams = {
        intensity: cfg.bass,
        subBass: cfg.subBass,
        midBass: cfg.bass,
        punch: Math.min(1.0, cfg.bass * 1.2),
        warmth: 0.10,
      };

      audioEngine.smartBass.setParams(smartBass);
      audioEngine.smartBass.setEnabled(true);

      audioEngine.treble.setAmount(cfg.treble);
      audioEngine.treble.setEnabled(cfg.treble > 0);

      audioEngine.vocal.setAmount(cfg.vocal);
      audioEngine.vocal.setEnabled(cfg.vocal > 0);

      audioEngine.stereoBalance.setWidth(cfg.width);
      audioEngine.stereoBalance.setEnabled(true);

      // Phase 3: Spatial, Reverb & 8D wiring for Master Presets
      let targetSpatialMode: SpatialMode = 'Virtual Surround';
      let surroundParams: VirtualSurroundParams = {
        centerFocus: 0.70,
        sideWidth: cfg.width,
        frontSoundstage: 1.00,
        rearSoundstage: 0.40,
        depth: 0.20,
      };
      let reverbParams: ReverbParams = {
        wetLevel: cfg.reverb,
        roomType: 'medium',
      };
      let eightDEnabled = false;

      if (presetName === 'BALANCED') {
        targetSpatialMode = 'Virtual Surround';
        surroundParams = { centerFocus: 0.70, sideWidth: 1.10, frontSoundstage: 1.00, rearSoundstage: 0.40, depth: 0.20 };
        reverbParams = { wetLevel: 0.05, roomType: 'small' };
      } else if (presetName === 'DEEP BASS') {
        targetSpatialMode = 'Virtual Surround';
        surroundParams = { centerFocus: 0.75, sideWidth: 1.05, frontSoundstage: 1.00, rearSoundstage: 0.30, depth: 0.15 };
        reverbParams = { wetLevel: 0.03, roomType: 'small' };
      } else if (presetName === 'SPATIAL MUSIC') {
        targetSpatialMode = 'Spatial Music';
        surroundParams = { centerFocus: 0.65, sideWidth: 1.20, frontSoundstage: 1.00, rearSoundstage: 0.50, depth: 0.30 };
        reverbParams = { wetLevel: 0.05, roomType: 'medium' };
      } else if (presetName === 'CINEMA') {
        targetSpatialMode = 'Cinematic';
        surroundParams = { centerFocus: 0.75, sideWidth: 1.20, frontSoundstage: 1.05, rearSoundstage: 0.70, depth: 0.45 };
        reverbParams = { wetLevel: 0.08, roomType: 'medium' };
      } else if (presetName === 'CONCERT') {
        targetSpatialMode = 'Concert Hall';
        surroundParams = { centerFocus: 0.60, sideWidth: 1.25, frontSoundstage: 0.95, rearSoundstage: 0.80, depth: 0.60 };
        reverbParams = { wetLevel: 0.10, roomType: 'hall' };
      } else if (presetName === 'VOCAL') {
        targetSpatialMode = 'Wide Stereo';
        surroundParams = { centerFocus: 0.90, sideWidth: 1.05, frontSoundstage: 1.10, rearSoundstage: 0.20, depth: 0.10 };
        reverbParams = { wetLevel: 0.02, roomType: 'small' };
      } else if (presetName === '8D EXPERIENCE') {
        targetSpatialMode = '8D Audio';
        surroundParams = { centerFocus: 0.65, sideWidth: 1.25, frontSoundstage: 1.00, rearSoundstage: 0.40, depth: 0.30 };
        reverbParams = { wetLevel: 0.08, roomType: 'medium' };
        eightDEnabled = true;
      }

      audioEngine.virtualSurround.setParams(surroundParams);
      audioEngine.virtualSurround.setEnabled(true);

      audioEngine.reverb.setParams(reverbParams);
      audioEngine.reverb.setEnabled(reverbParams.wetLevel > 0);

      const eightDParams = { ...get().eightDParams, enabled: eightDEnabled };
      audioEngine.eightD.setEnabled(eightDEnabled);
      audioEngine.updatePreampHeadroom();
      audioEngine.syncDspRouting();

      const updated = {
        masterPreset: presetName,
        eqBands: targetEqBands,
        eqPreset: targetEqPreset,
        isEqEnabled: true,
        smartBass,
        smartBassEnabled: true,
        trebleAmount: cfg.treble,
        trebleEnabled: cfg.treble > 0,
        vocalAmount: cfg.vocal,
        vocalEnabled: cfg.vocal > 0,
        stereoWidth: cfg.width,
        stereoEnabled: true,
        spatialMode: targetSpatialMode,
        surroundParams,
        surroundEnabled: true,
        reverbParams,
        reverbEnabled: reverbParams.wetLevel > 0,
        eightDParams,
      };

      set(updated);
      persist(updated);
      syncNativeDualDsp(updated);
    },

    setSpatialMode: (mode) => {
      const config = SPATIAL_MODES[mode];
      if (!config) return;
      ensureDspActive();

      audioEngine.virtualSurround.setParams(config.surround);
      audioEngine.virtualSurround.setEnabled(mode !== 'Stereo');

      audioEngine.reverb.setParams(config.reverb);
      audioEngine.reverb.setEnabled(config.reverb.wetLevel > 0);

      const updated8D = { ...get().eightDParams, enabled: config.eightDEnabled };
      audioEngine.eightD.setParams(updated8D);
      audioEngine.eightD.setEnabled(config.eightDEnabled);
      audioEngine.syncDspRouting();

      const updated = {
        spatialMode: mode,
        surroundParams: config.surround,
        surroundEnabled: mode !== 'Stereo',
        reverbParams: config.reverb,
        reverbEnabled: config.reverb.wetLevel > 0,
        eightDParams: updated8D,
        masterPreset: 'CUSTOM' as MasterPresetName,
      };

      set(updated);
      persist(updated);
    },

    setSurroundEnabled: (enabled) => {
      if (enabled) ensureDspActive();
      audioEngine.virtualSurround.setEnabled(enabled);
      set({ surroundEnabled: enabled, masterPreset: 'CUSTOM' });
      persist({ surroundEnabled: enabled, masterPreset: 'CUSTOM' });
    },

    setSurroundParams: (params) => {
      ensureDspActive();
      const updated = { ...get().surroundParams, ...params };
      audioEngine.virtualSurround.setParams(updated);
      set({ surroundParams: updated, masterPreset: 'CUSTOM' });
      persist({ surroundParams: updated, masterPreset: 'CUSTOM' });
    },

    resetSurroundRoomDefaults: () => {
      ensureDspActive();
      const roomDefaults: VirtualSurroundParams = {
        centerFocus: 0.70,
        sideWidth: 1.10,
        frontSoundstage: 1.00,
        rearSoundstage: 0.40,
        depth: 0.20,
      };
      const roomReverb: ReverbParams = {
        wetLevel: 0.05,
        roomType: 'medium',
      };
      audioEngine.virtualSurround.setParams(roomDefaults);
      audioEngine.virtualSurround.setEnabled(true);
      audioEngine.reverb.setParams(roomReverb);
      audioEngine.reverb.setEnabled(true);

      const updated = {
        surroundParams: roomDefaults,
        surroundEnabled: true,
        reverbParams: roomReverb,
        reverbEnabled: true,
        spatialMode: 'Virtual Surround' as SpatialMode,
      };
      set(updated);
      persist(updated);
    },

    setReverbEnabled: (enabled) => {
      if (enabled) ensureDspActive();
      audioEngine.reverb.setEnabled(enabled);
      set({ reverbEnabled: enabled, masterPreset: 'CUSTOM' });
      persist({ reverbEnabled: enabled, masterPreset: 'CUSTOM' });
    },

    setReverbParams: (params) => {
      ensureDspActive();
      const updated = { ...get().reverbParams, ...params };
      audioEngine.reverb.setParams(updated);
      set({ reverbParams: updated, masterPreset: 'CUSTOM' });
      persist({ reverbParams: updated, masterPreset: 'CUSTOM' });
    },

    setEightDParams: (params) => {
      ensureDspActive();
      const updated = { ...get().eightDParams, ...params };
      audioEngine.eightD.setParams(updated);
      set({ eightDParams: updated, masterPreset: 'CUSTOM' });
      persist({ eightDParams: updated, masterPreset: 'CUSTOM' });
    },

    setEightDPreset: (presetName) => {
      ensureDspActive();
      const preset = EIGHT_D_PRESETS[presetName];
      if (!preset) return;

      const updated8D: EightDParams = {
        ...get().eightDParams,
        enabled: true,
        pattern: preset.pattern,
        rotationSpeed: preset.rotationSpeed,
        movementIntensity: preset.movementIntensity,
        spatialDepth: preset.spatialDepth,
      };
      audioEngine.eightD.setParams(updated8D);
      audioEngine.eightD.setEnabled(true);

      let reverbUpdate: Partial<ReverbParams> | null = null;
      if (preset.reverbType && preset.reverbWet !== undefined) {
        reverbUpdate = { roomType: preset.reverbType, wetLevel: preset.reverbWet };
        audioEngine.reverb.setParams(reverbUpdate);
        audioEngine.reverb.setEnabled(true);
      }

      const updated = {
        eightDPreset: presetName,
        eightDParams: updated8D,
        spatialMode: '8D Audio' as SpatialMode,
        masterPreset: 'CUSTOM' as MasterPresetName,
        ...(reverbUpdate ? { reverbParams: { ...get().reverbParams, ...reverbUpdate }, reverbEnabled: true } : {}),
      };

      set(updated);
      persist(updated);
    },

    toggleEightD: () => {
      const next = !get().eightDParams.enabled;
      get().setEightDParams({ enabled: next });
    },

    setShowOrbInRoom: (show) => {
      set({ showOrbInRoom: show });
      persist({ showOrbInRoom: show });
    },

    addTracksToPlaylist: (tracks) => {
      const current = get().playlist;
      const updated = [...current, ...tracks];
      set({ playlist: updated });

      // If nothing is playing, auto-load first added track
      if (get().currentTrackIndex === -1 && updated.length > 0) {
        get().playTrackAtIndex(0);
      }
    },

    removeTrack: (id) => {
      const { playlist, currentTrackIndex } = get();
      const removed = playlist.find((t) => t.id === id);
      if (removed) {
        const objUrl = (removed as unknown as { _objectUrl?: string })._objectUrl;
        if (objUrl?.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(objUrl);
          } catch {}
        }
        if (removed.coverArtUrl?.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(removed.coverArtUrl);
          } catch {}
        }
      }

      const isCurrent = playlist[currentTrackIndex]?.id === id;
      const updated = playlist.filter((t) => t.id !== id);

      if (isCurrent) {
        audioEngine.pause();
        if (updated.length > 0) {
          const nextIdx = Math.min(currentTrackIndex, updated.length - 1);
          set({ playlist: updated });
          get().playTrackAtIndex(nextIdx);
          return;
        } else {
          audioEngine.loadTrackUrl('');
          set({ playlist: [], currentTrackIndex: -1, isPlaying: false, currentTime: 0, duration: 0 });
          return;
        }
      }

      let newIdx = currentTrackIndex;
      if (newIdx >= updated.length) {
        newIdx = Math.max(0, updated.length - 1);
      }
      set({ playlist: updated, currentTrackIndex: updated.length === 0 ? -1 : newIdx });
    },

    playTrackAtIndex: async (index) => {
      const { playlist } = get();
      if (index < 0 || index >= playlist.length) return;

      const selectSeq = ++localTrackSelectSeq;
      const track = playlist[index];

      // Deactivate YouTube store so Right Panel and dock immediately display the local track
      try {
        const { useYouTubeStore } = await import('./youtubeStore');
        if (selectSeq !== localTrackSelectSeq) return;
        const ytStore = useYouTubeStore.getState();
        if (ytStore.isPlaying || ytStore.currentTrack) {
          useYouTubeStore.setState({ isPlaying: false, currentTrack: null });
        }
      } catch {}

      if (selectSeq !== localTrackSelectSeq) return;

      // Ensure active input source is 'player' and immediately silence prior audio before paint yield
      audioEngine.setInputSource('player');
      try {
        audioEngine.playbackManager?.pause();
        const el = audioEngine.getAudioElement();
        if (el) el.currentTime = 0;
      } catch {}
      await audioEngine.ensureRunning();
      if (selectSeq !== localTrackSelectSeq) return;

      // 1. Optimistic UI update first (<5ms)
      set({
        currentTrackIndex: index,
        isPlaying: true,
        duration: track.duration,
        currentTime: 0,
      });

      try {
        const { useUnifiedTrackStore } = await import('./unifiedTrackStore');
        if (selectSeq !== localTrackSelectSeq) return;
        useUnifiedTrackStore.getState().setActiveTrack({
          id: track.id,
          title: track.title,
          artist: track.artist,
          duration: track.duration,
          thumbnail: track.coverArtUrl,
          source: 'local',
          rawTrack: track,
        });
      } catch {}

      if (selectSeq !== localTrackSelectSeq) return;

      // Create or reuse track blob/stream URL (persisted cleanly while track remains in playlist)
      let objectUrl = (track as unknown as { _objectUrl?: string })._objectUrl;
      if (!objectUrl) {
        if (track.needsBackendDecode && track.filePath) {
          objectUrl = buildBackendUrl(`/api/audio/decode-stream?path=${encodeURIComponent(track.filePath)}`);
          (track as unknown as { _objectUrl?: string })._objectUrl = objectUrl;
        } else if (track.fileBlob && track.fileBlob.size > 0) {
          objectUrl = URL.createObjectURL(track.fileBlob);
          (track as unknown as { _objectUrl?: string })._objectUrl = objectUrl;
        } else if (track.id.startsWith('yt_')) {
          const ytId = track.id.replace('yt_', '');
          const { youtubeClient } = await import('../services/youtubeClient');
          if (selectSeq !== localTrackSelectSeq) return;
          objectUrl = await youtubeClient.getAudioStreamUrl(ytId);
          (track as unknown as { _objectUrl?: string })._objectUrl = objectUrl;
        } else if (track.filePath) {
          objectUrl = buildBackendUrl(`/api/audio/file-stream?path=${encodeURIComponent(track.filePath)}`);
          (track as unknown as { _objectUrl?: string })._objectUrl = objectUrl;
        }
      }

      if (selectSeq !== localTrackSelectSeq) return;

      if (!objectUrl) {
        console.warn('[AudioStore] Unable to resolve valid audio stream URL for track:', track.id);
        return;
      }

      audioEngine.setActiveSourceMetadata({
        title: track.title,
        codec: track.codec || track.formatBadge || 'Local Audio',
        sampleRate: track.sampleRate ?? null,
        bitDepth: track.bitDepth ?? null,
        channels: track.channels ?? 2,
        bitrateKbps: track.bitrateKbps ?? null,
        isLossless: Boolean(track.isLossless),
        fileSize: track.fileSize ?? null,
      });

      await audioEngine.loadTrackUrl(objectUrl, track.id, track.filePath);
      if (selectSeq !== localTrackSelectSeq) return;
      if (activeBlobTrack && activeBlobTrack !== track && activeBlobTrack._objectUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(activeBlobTrack._objectUrl);
        delete activeBlobTrack._objectUrl;
      }
      activeBlobTrack = objectUrl.startsWith('blob:') ? track : null;
      audioEngine.hydrateFromStore(get());
      await audioEngine.play();
    },

    togglePlay: () => {
      const { playlist, currentTrackIndex, isPlaying } = get();
      if (playlist.length === 0) return;

      if (currentTrackIndex === -1 && playlist.length > 0) {
        get().playTrackAtIndex(0);
        return;
      }

      if (isPlaying) {
        audioEngine.pause();
        set({ isPlaying: false });
        import('./unifiedTrackStore').then(({ useUnifiedTrackStore }) => useUnifiedTrackStore.getState().setIsPlaying(false)).catch(() => {});
      } else {
        audioEngine.play();
        set({ isPlaying: true });
        import('./unifiedTrackStore').then(({ useUnifiedTrackStore }) => useUnifiedTrackStore.getState().setIsPlaying(true)).catch(() => {});
      }
    },

    nextTrack: async () => {
      const { playlist, currentTrackIndex, isShuffled, sweetFadesEnabled, isPlaying } = get();
      if (playlist.length === 0) return;

      let nextIdx = currentTrackIndex + 1;
      if (isShuffled) {
        nextIdx = Math.floor(Math.random() * playlist.length);
      } else if (nextIdx >= playlist.length) {
        nextIdx = 0;
      }

      const nextTrack = playlist[nextIdx];
      if (nextTrack) {
        const seq = ++localTrackSelectSeq;
        let nextUrl = (nextTrack as unknown as { _objectUrl?: string })._objectUrl;
        if (!nextUrl) {
          if (nextTrack.fileBlob && nextTrack.fileBlob.size > 0) {
            nextUrl = URL.createObjectURL(nextTrack.fileBlob);
            (nextTrack as unknown as { _objectUrl?: string })._objectUrl = nextUrl;
          } else if (nextTrack.id.startsWith('yt_')) {
            const ytId = nextTrack.id.replace('yt_', '');
            const { youtubeClient } = await import('../services/youtubeClient');
            if (seq !== localTrackSelectSeq) return;
            nextUrl = await youtubeClient.getAudioStreamUrl(ytId);
            (nextTrack as unknown as { _objectUrl?: string })._objectUrl = nextUrl;
          }
        }
        if (seq !== localTrackSelectSeq) return;
        if (nextUrl && sweetFadesEnabled && isPlaying) {
          audioEngine.playbackManager.triggerSweetFade(nextUrl, nextTrack.id, get().sweetFadeDurationSec);
          set({
            currentTrackIndex: nextIdx,
            isPlaying: true,
            duration: nextTrack.duration,
            currentTime: 0,
          });
        } else {
          await get().playTrackAtIndex(nextIdx);
        }
      }
    },

    toggleDirectMode: () => {
      const next = !get().isDirectMode;
      const nextMode: AudioProcessingMode = next ? 'pure' : 'studio';
      audioEngine.setProcessingMode(nextMode);
      const update = { isDirectMode: next, processingMode: nextMode };
      set(update);
      persist(update);
      syncNativeDualDsp({ isDirectMode: next });
    },

    setProcessingMode: (mode: AudioProcessingMode) => {
      audioEngine.ensureContextRunning();
      audioEngine.setProcessingMode(mode);
      const nextDirect = mode === 'pure';
      const update: Partial<AudioState> = {
        processingMode: mode,
        isDirectMode: nextDirect,
      };
      if (mode === 'immersive') {
        update.surroundEnabled = true;
      }
      set(update);
      persist(update);
      syncNativeDualDsp({ isDirectMode: nextDirect });
    },

    prevTrack: async () => {
      const { playlist, currentTrackIndex } = get();
      if (playlist.length === 0) return;

      // If > 3 seconds in, restart track
      const audio = audioEngine.getAudioElement();
      if (audio.currentTime > 3) {
        audio.currentTime = 0;
        return;
      }

      let prevIdx = currentTrackIndex - 1;
      if (prevIdx < 0) {
        prevIdx = playlist.length - 1;
      }
      await get().playTrackAtIndex(prevIdx);
    },

    seek: (seconds) => {
      audioEngine.seek(seconds);
      set({ currentTime: seconds });
    },

    setVolume: (vol) => {
      audioEngine.setMasterVolume(vol);
      set({ volume: vol });
      persist({ volume: vol });
    },

    setRepeatMode: (repeatMode) => {
      set({ repeatMode });
      persist({ repeatMode });
    },

    toggleShuffle: () => {
      const next = !get().isShuffled;
      set({ isShuffled: next });
      persist({ isShuffled: next });
    },

    setActiveVisualizer: (activeVisualizer) => {
      set({ activeVisualizer });
      persist({ activeVisualizer });
    },

    setSweetFadesEnabled: (enabled) => {
      audioEngine.playbackManager.setSweetFades({ enabled });
      set({ sweetFadesEnabled: enabled });
      persist({ sweetFadesEnabled: enabled });
      try {
        localStorage.setItem(
          AUTO_CROSSFADE_STORAGE_KEY,
          JSON.stringify({ enabled, durationSec: get().sweetFadeDurationSec })
        );
      } catch {}
    },

    setSweetFadeDurationSec: (sec) => {
      audioEngine.playbackManager.setSweetFades({ durationSec: sec });
      set({ sweetFadeDurationSec: sec });
      persist({ sweetFadeDurationSec: sec });
      try {
        localStorage.setItem(
          AUTO_CROSSFADE_STORAGE_KEY,
          JSON.stringify({ enabled: get().sweetFadesEnabled, durationSec: sec })
        );
      } catch {}
    },

    setAutoLoudnessEnabled: (enabled) => {
      if (enabled) ensureDspActive();
      audioEngine.playbackManager.setAutoLoudnessEnabled(false);
      audioEngine.setAutoVolumeLevelerEnabled(enabled);
      set({ autoLoudnessEnabled: enabled });
      persist({ autoLoudnessEnabled: enabled });
    },

    setPlaybackSpeed: (speed) => {
      const clamped = Math.max(0.65, Math.min(1.35, Math.round(speed * 100) / 100));
      audioEngine.setPlaybackSpeed(clamped);
      const update = { playbackSpeed: clamped, vibePreset: 'Custom' as VibePresetName };
      set(update);
      persist(update);
    },

    setPreservePitch: (preserve) => {
      audioEngine.setPreservePitch(preserve);
      const update = { preservePitch: preserve, vibePreset: 'Custom' as VibePresetName };
      set(update);
      persist(update);
    },

    applyVibePreset: (preset) => {
      if (preset !== 'Normal (1.0x)') ensureDspActive();
      let playbackSpeed = 1.0;
      let preservePitch = true;
      let wetLevel = 0.0;
      let roomType: ReverbType = 'medium';
      let reverbEnabled = false;

      switch (preset) {
        case 'Normal (1.0x)':
          playbackSpeed = 1.0;
          preservePitch = true;
          wetLevel = 0.0;
          roomType = 'medium';
          reverbEnabled = false;
          break;
        case 'Slowed + Reverb (0.85x)':
          playbackSpeed = 0.85;
          preservePitch = false;
          wetLevel = 0.32;
          roomType = 'hall';
          reverbEnabled = true;
          break;
        case 'Deep Lo-Fi (0.78x)':
          playbackSpeed = 0.78;
          preservePitch = false;
          wetLevel = 0.45;
          roomType = 'medium';
          reverbEnabled = true;
          break;
        case 'Nightcore (1.15x)':
          playbackSpeed = 1.15;
          preservePitch = false;
          wetLevel = 0.08;
          roomType = 'small';
          reverbEnabled = true;
          break;
      }

      audioEngine.setPlaybackSpeed(playbackSpeed);
      audioEngine.setPreservePitch(preservePitch);
      audioEngine.reverb.setParams({ wetLevel, roomType });
      audioEngine.reverb.setEnabled(reverbEnabled);

      const update = {
        playbackSpeed,
        preservePitch,
        vibePreset: preset,
        reverbEnabled,
        reverbParams: { wetLevel, roomType },
      };
      set(update);
      persist(update);
    },

    syncTime: (time, duration) => {
      set({ currentTime: time, duration: duration || get().duration });
    },
  };
});

// Auto-wire PlaybackManager single-authority timeupdate, state, and track-end callbacks
if (typeof window !== 'undefined') {
  setTimeout(() => {
    try {
      let ytStoreModulePromise: Promise<typeof import('./youtubeStore')> | null = null;
      const getYtStoreModule = () => {
        if (!ytStoreModulePromise) {
          ytStoreModulePromise = import('./youtubeStore');
        }
        return ytStoreModulePromise;
      };
      let cachedYtModule: typeof import('./youtubeStore') | null = null;
      getYtStoreModule().then((m) => { cachedYtModule = m; }).catch(() => {});

      const pm = audioEngine.playbackManager;

      pm.onTrackTransition = () => {
        const ytState = cachedYtModule?.useYouTubeStore.getState();
        const audioState = useAudioStore.getState();
        if (ytState?.currentTrack && (audioState.currentTrackIndex === -1 || ytState.isPlaying)) {
          ytState.nextTrackWithCrossfade();
        } else {
          audioState.nextTrack();
        }
      };

      pm.onTimeUpdate = (time, duration) => {
        useAudioStore.getState().syncTime(time, duration);
        useUnifiedTrackStore.getState().syncTime(time, duration);

        const ytStore = cachedYtModule?.useYouTubeStore;
        if (ytStore) {
          const ytState = ytStore.getState();
          if (ytState.currentTrack) {
            let activeChapter: string | null = ytState.currentChapter;
            if (ytState.chapters && ytState.chapters.length > 0) {
              activeChapter = null;
              for (let i = ytState.chapters.length - 1; i >= 0; i--) {
                if (time >= ytState.chapters[i].start) {
                  activeChapter = ytState.chapters[i].title;
                  break;
                }
              }
            }
            ytStore.setState({
              currentTime: time,
              duration: duration > 0 ? duration : (ytState.duration || ytState.currentTrack.duration),
              currentChapter: activeChapter,
            });
          }
        }
      };

      pm.onPlaybackStateChange = (state, snap) => {
        const ytStore = cachedYtModule?.useYouTubeStore;
        const ytActive = Boolean(ytStore?.getState().currentTrack);
        const isNowPlaying = state === 'PLAYING';
        const isSettledOff = state === 'PAUSED' || state === 'IDLE' || state === 'ERROR';

        if (ytActive && ytStore) {
          ytStore.setState({
            playbackState: state,
            playbackError: snap.errorMessage,
            ...(isNowPlaying ? { isPlaying: true } : isSettledOff ? { isPlaying: false } : {}),
          });
        } else if (isNowPlaying || isSettledOff) {
          useAudioStore.setState({ isPlaying: isNowPlaying });
        }

        if (isNowPlaying) {
          useUnifiedTrackStore.getState().setIsPlaying(true);
        } else if (isSettledOff) {
          useUnifiedTrackStore.getState().setIsPlaying(false);
        }
      };

      pm.onTrackEnded = () => {
        const ytState = cachedYtModule?.useYouTubeStore.getState();
        const audioState = useAudioStore.getState();
        if (ytState?.currentTrack && (audioState.currentTrackIndex === -1 || ytState.isPlaying)) {
          ytState.nextTrack();
          return;
        }
        const { repeatMode, nextTrack, currentTrackIndex, playlist } = audioState;
        const activeEl = pm.getActiveAudioElement();
        if (repeatMode === 'one') {
          activeEl.currentTime = 0;
          void pm.play();
        } else if (repeatMode === 'all') {
          void nextTrack();
        } else if (currentTrackIndex + 1 < playlist.length) {
          void nextTrack();
        } else {
          useAudioStore.setState({ isPlaying: false, currentTime: 0 });
          useUnifiedTrackStore.getState().setIsPlaying(false);
        }
      };
    } catch (err) {
      console.warn('PlaybackManager callbacks deferred warning:', err);
    }
  }, 0);
}
