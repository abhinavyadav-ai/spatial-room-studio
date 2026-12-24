export type SpatialMode =
  | 'Stereo'
  | 'Wide Stereo'
  | 'Virtual Surround'
  | 'Spatial Music'
  | 'Cinematic'
  | 'Concert Hall'
  | '8D Audio'
  | 'Gaming Spatial';

export type ReverbType = 'small' | 'medium' | 'hall';

export type EightDPattern = 'circular' | 'left-right' | 'front-back';

export type EightDPreset =
  | 'Slow Circle'
  | 'Gentle Movement'
  | 'Full 8D'
  | 'Concert Experience'
  | 'Dream Experience';

export interface VirtualSurroundParams {
  centerFocus: number;     // 0.0 to 1.0 (default 0.70)
  sideWidth: number;       // 0.5 to 2.0 (default 1.10)
  frontSoundstage: number; // 0.0 to 1.5 (default 1.00)
  rearSoundstage: number;  // 0.0 to 1.5 (default 0.40)
  depth: number;           // 0.0 to 1.0 (default 0.20)
}

export interface ReverbParams {
  wetLevel: number;        // 0.0 to 0.5 (default 0.05)
  roomType: ReverbType;    // 'small' | 'medium' | 'hall'
}

export interface EightDParams {
  enabled: boolean;
  pattern: EightDPattern;
  rotationSpeed: number;     // 0.0 to 1.0 (default 0.10)
  movementIntensity: number; // 0.0 to 1.0 (default 0.20)
  spatialDepth: number;      // 0.0 to 1.0 (default 0.25)
  direction: number;         // -180 to +180 deg (manual direction when 8D is off)
  distance: number;          // 0.5 to 5.0 meters (manual distance when 8D is off)
}

export interface SpatialCoordinates {
  x: number;     // -1.0 to +1.0
  z: number;     // -1.0 to +1.0
  angle: number; // 0 to 2*PI radians
}

export interface SpatialModeConfig {
  mode: SpatialMode;
  label: string;
  badge: string;
  description: string;
  surround: VirtualSurroundParams;
  reverb: ReverbParams;
  eightDEnabled: boolean;
}
