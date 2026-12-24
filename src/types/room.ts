export type SpeakerId =
  | 'mivi-soundbar'
  | 'sony-fl'
  | 'sony-fr'
  | 'sony-rl'
  | 'sony-rr'
  | 'sony-sub'
  | 'listener';

export type RoomLayoutPreset = 'music' | 'cinema' | 'gaming' | 'spatial';

export type ListenerModelType = 'chair' | 'bed' | 'sofa';

export interface Vec3 {
  x: number; // Width axis (-W/2 to +W/2)
  y: number; // Height axis (0 to 2.8m)
  z: number; // Length axis (-L/2 Front wall to +L/2 Rear wall)
}

export interface RoomEntity {
  id: SpeakerId;
  label: string;
  role: 'soundbar' | 'satellite' | 'subwoofer' | 'listener';
  position: Vec3;
  color: string;
}

export interface RoomDimensions {
  length: number; // in meters (e.g. 3.8m or custom)
  width: number;  // in meters (e.g. 2.97m or custom)
  height: number; // in meters (e.g. 2.8m or custom)
}

export interface RoomProfile {
  id: string;
  name: string;
  dimensions: RoomDimensions;
  description?: string;
  isDefault?: boolean;
}

export const DEFAULT_ROOM_DIMENSIONS: RoomDimensions = {
  length: 3.8,
  width: 2.97,
  height: 2.8,
};

export const DEFAULT_ROOM_PROFILE: RoomProfile = {
  id: 'standard-reference-studio',
  name: 'Standard Reference Studio (3.8m × 2.97m)',
  dimensions: { ...DEFAULT_ROOM_DIMENSIONS },
  description: 'Calibrated reference baseline acoustics (3.8m × 2.97m × 2.8m)',
  isDefault: true,
};

export const PRESET_ROOM_PROFILES: RoomProfile[] = [
  DEFAULT_ROOM_PROFILE,
  {
    id: 'large-studio-room',
    name: 'Large Studio / Living Space (5.5m × 2.97m)',
    dimensions: { length: 5.5, width: 2.97, height: 2.8 },
    description: 'Extended length space (5.5m × 2.97m × 2.8m)',
  },
  {
    id: 'compact-bedroom-studio',
    name: 'Compact Bedroom Studio (3.0m × 2.5m)',
    dimensions: { length: 3.0, width: 2.5, height: 2.5 },
    description: 'Nearfield listening space (3.0m × 2.5m × 2.5m)',
  },
];

export interface ClearanceWarning {
  entityId: SpeakerId;
  warning: string;
  severity: 'warning' | 'critical';
}

export function distanceMeters(a: Vec3, b: Vec3): number {
  return Number(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z).toFixed(2));
}

export function calculateRoomModes(length: number, width: number) {
  const speedOfSound = 343;
  return {
    lengthModeHz: Math.round(speedOfSound / (2 * Math.max(length, 1))),
    widthModeHz: Math.round(speedOfSound / (2 * Math.max(width, 1))),
  };
}

export function checkClearanceWarnings(
  entities: RoomEntity[],
  dimensions: RoomDimensions
): ClearanceWarning[] {
  const warnings: ClearanceWarning[] = [];
  const halfL = dimensions.length / 2;
  const halfW = dimensions.width / 2;

  for (const entity of entities) {
    if (entity.role === 'listener') continue;

    const distLeft = Math.abs(entity.position.x - (-halfW));
    const distRight = Math.abs(halfW - entity.position.x);
    const distFront = Math.abs(entity.position.z - (-halfL));
    const distRear = Math.abs(halfL - entity.position.z);

    const minWallDist = Math.min(distLeft, distRight, distFront, distRear);

    // Subwoofer corner or wall proximity
    if (entity.role === 'subwoofer') {
      const isCorner =
        (distLeft < 0.35 || distRight < 0.35) && (distFront < 0.35 || distRear < 0.35);
      if (isCorner) {
        warnings.push({
          entityId: entity.id,
          warning: 'Subwoofer in corner: expect heavy room-mode boom (+6dB to +12dB bass peak). Move at least 0.4m out.',
          severity: 'warning',
        });
      } else if (minWallDist < 0.2) {
        warnings.push({
          entityId: entity.id,
          warning: 'Subwoofer flush against wall: causes boomy port reflection.',
          severity: 'warning',
        });
      }
    } else {
      // Satellites
      if (minWallDist < 0.12) {
        warnings.push({
          entityId: entity.id,
          warning: `${entity.label} is pressed against the wall. Maintain at least 0.15m air gap.`,
          severity: 'warning',
        });
      }
    }
  }

  return warnings;
}

export function generateRecommendedLayout(
  length: number,
  width: number,
  preset: RoomLayoutPreset
): RoomEntity[] {
  const halfL = length / 2;
  const halfW = width / 2;

  // 38% rule from rear wall for Music/Spatial; slightly closer for Gaming/Cinema
  const listenerZ =
    preset === 'gaming'
      ? -halfL + Math.min(1.6, length * 0.42)
      : preset === 'cinema'
      ? halfL - length * 0.34
      : halfL - length * 0.38;

  const frontSpread = Math.min(halfW - 0.35, preset === 'spatial' ? halfW * 0.78 : halfW * 0.7);
  const rearSpread = Math.min(halfW - 0.25, halfW * 0.82);

  return [
    {
      id: 'mivi-soundbar',
      label: 'Mivi Fort S60',
      role: 'soundbar',
      position: { x: 0, y: 0.85, z: -halfL + 0.15 },
      color: '#38bdf8',
    },
    {
      id: 'sony-fl',
      label: 'Sony SA-D40 FL',
      role: 'satellite',
      position: { x: -frontSpread, y: 0.95, z: -halfL + 0.3 },
      color: '#818cf8',
    },
    {
      id: 'sony-fr',
      label: 'Sony SA-D40 FR',
      role: 'satellite',
      position: { x: frontSpread, y: 0.95, z: -halfL + 0.3 },
      color: '#818cf8',
    },
    {
      id: 'sony-sub',
      label: 'Sony SA-D40 Sub',
      role: 'subwoofer',
      position: { x: -Math.min(halfW - 0.35, 1.1), y: 0.2, z: -halfL + 0.35 },
      color: '#f43f5e',
    },
    {
      id: 'sony-rl',
      label: 'Sony SA-D40 RL',
      role: 'satellite',
      position: { x: -rearSpread, y: 1.15, z: Math.min(halfL - 0.35, listenerZ + 0.9) },
      color: '#a855f7',
    },
    {
      id: 'sony-rr',
      label: 'Sony SA-D40 RR',
      role: 'satellite',
      position: { x: rearSpread, y: 1.15, z: Math.min(halfL - 0.35, listenerZ + 0.9) },
      color: '#a855f7',
    },
    {
      id: 'listener',
      label: 'Listening Position',
      role: 'listener',
      position: { x: 0, y: 0.95, z: listenerZ },
      color: '#10b981',
    },
  ];
}
