import { describe, it, expect } from 'vitest';
import {
  calculateRoomModes,
  distanceMeters,
  generateRecommendedLayout,
  checkClearanceWarnings,
  type RoomLayoutPreset,
  type Vec3,
} from '../src/types/room';

describe('Acoustics & Room Resonance Calculations', () => {
  it('calculates exact room resonance modes for 3.8m x 2.97m space', () => {
    const modes = calculateRoomModes(3.8, 2.97);
    // 343 / (2 * 3.8) = 45.13 -> 45 Hz
    expect(modes.lengthModeHz).toBe(45);
    // 343 / (2 * 2.97) = 57.74 -> 58 Hz
    expect(modes.widthModeHz).toBe(58);
  });

  it('calculates Euclidean distance accurately', () => {
    const p1: Vec3 = { x: 0, y: 0, z: 0 };
    const p2: Vec3 = { x: 3, y: 4, z: 0 };
    expect(distanceMeters(p1, p2)).toBe(5);

    const p3: Vec3 = { x: 1, y: 2, z: 2 };
    // sqrt(1 + 4 + 4) = 3
    expect(distanceMeters(p1, p3)).toBe(3);
  });

  it('ensures recommended layout coordinates stay strictly inside room boundaries', () => {
    const length = 3.8;
    const width = 2.97;
    const halfL = length / 2;
    const halfW = width / 2;

    const presets: RoomLayoutPreset[] = ['music', 'cinema', 'gaming', 'spatial'];

    for (const preset of presets) {
      const entities = generateRecommendedLayout(length, width, preset);
      expect(entities.length).toBe(7);

      for (const entity of entities) {
        expect(entity.position.x).toBeGreaterThanOrEqual(-halfW);
        expect(entity.position.x).toBeLessThanOrEqual(halfW);
        expect(entity.position.z).toBeGreaterThanOrEqual(-halfL);
        expect(entity.position.z).toBeLessThanOrEqual(halfL);
        expect(entity.position.y).toBeGreaterThanOrEqual(0);
        expect(entity.position.y).toBeLessThanOrEqual(2.8);
      }
    }
  });

  it('triggers clearance warning when subwoofer is placed into a corner', () => {
    const dims = { length: 3.8, width: 2.97, height: 2.8 };
    const halfL = dims.length / 2;
    const halfW = dims.width / 2;

    const entities = generateRecommendedLayout(dims.length, dims.width, 'music');
    const sub = entities.find((e) => e.role === 'subwoofer')!;
    // Place right into corner
    sub.position.x = -halfW + 0.1;
    sub.position.z = -halfL + 0.1;

    const warnings = checkClearanceWarnings(entities, dims);
    expect(warnings.some((w) => w.entityId === 'sony-sub' && w.warning.includes('corner'))).toBe(true);
  });
});
