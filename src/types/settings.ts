export type ThemeId =
  | 'royal-violet-glass'
  | 'midnight'
  | 'cyber-purple'
  | 'electric-blue'
  | 'dark-glass'
  | 'minimal-black';

export type SampleRate = 44100 | 48000 | 96000;
export type BufferSize = 256 | 512 | 1024 | 2048;
export type AudioQuality = 'standard' | 'studio' | 'audiophile';
export type ProcessingQuality = 'ultra-low' | 'balanced' | 'high-precision';
export type BufferProfile = 'low-latency' | 'balanced' | 'maximum-stability';
export type Language = 'en-US' | 'en-GB' | 'hi-IN';
export type VisualFxMode = 'off' | 'lite' | 'studio';

export interface AppSettings {
  theme: ThemeId;
  sampleRate: SampleRate;
  bufferSize: BufferSize;
  bufferProfile: BufferProfile;
  audioQuality: AudioQuality;
  processingQuality: ProcessingQuality;
  cpuSaverMode: boolean;
  gpuVisualEffects: boolean;
  visualFxMode: VisualFxMode;
  directSafeMode: boolean;
  losslessClarityEnabled: boolean;
  vinylBrakeEnabled: boolean;
  cinemaGlitchEnabled: boolean;
  cinemaGravityFieldEnabled: boolean;
  studioVuMetersEnabled: boolean;
  tubeWarmthEnabled: boolean;
  radioTuningTransitionEnabled: boolean;
  ambientEdgeGlow: boolean;
  cinemaEdgeGlow: boolean;
  launchOnStartup: boolean;
  minimizeToTray: boolean;
  language: Language;
}
