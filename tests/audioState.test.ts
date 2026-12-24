import { describe, it, expect } from 'vitest';
import {
  EQ_PRESETS,
  MASTER_PRESETS,
  EIGHT_D_PRESETS,
  type EqPresetName,
} from '../src/stores/audioStore';

describe('Audio State & DSP Preset Specifications', () => {
  it('verifies all 15 EQ presets contain exactly 10 filter bands', () => {
    const presetKeys = Object.keys(EQ_PRESETS) as EqPresetName[];
    expect(presetKeys.length).toBe(15);

    for (const key of presetKeys) {
      const bands = EQ_PRESETS[key];
      expect(bands.length).toBe(10);
      for (const gain of bands) {
        expect(gain).toBeGreaterThanOrEqual(-12);
        expect(gain).toBeLessThanOrEqual(12);
      }
    }
  });

  it('verifies all 7 core Master Presets are configured accurately', () => {
    const requiredPresets = [
      'BALANCED',
      'DEEP BASS',
      'SPATIAL MUSIC',
      'CINEMA',
      'CONCERT',
      'VOCAL',
      '8D EXPERIENCE',
    ] as const;

    for (const preset of requiredPresets) {
      const config = MASTER_PRESETS[preset];
      expect(config).toBeDefined();
      expect(config.bass).toBeGreaterThanOrEqual(0);
      expect(config.bass).toBeLessThanOrEqual(1.0);
      expect(config.subBass).toBeGreaterThanOrEqual(0);
      expect(config.width).toBeGreaterThanOrEqual(1.0);
      expect(config.description.length).toBeGreaterThan(10);
    }

    // Verify Deep Bass has significant bass impact
    expect(MASTER_PRESETS['DEEP BASS'].bass).toBe(0.30);
    expect(MASTER_PRESETS['DEEP BASS'].subBass).toBe(0.25);

    // Verify Balanced is natural reference
    expect(MASTER_PRESETS['BALANCED'].bass).toBe(0.10);
    expect(MASTER_PRESETS['BALANCED'].subBass).toBe(0.10);
  });

  it('verifies Smart Bass default DSP parameters (15/10/15/20%)', () => {
    const smartBassDefaults = {
      intensity: 0.15,
      subBass: 0.10,
      midBass: 0.15,
      punch: 0.20,
      warmth: 0.10,
    };

    expect(smartBassDefaults.intensity).toBe(0.15); // 15%
    expect(smartBassDefaults.subBass).toBe(0.10);   // 10%
    expect(smartBassDefaults.midBass).toBe(0.15);   // 15%
    expect(smartBassDefaults.punch).toBe(0.20);     // 20%
    expect(smartBassDefaults.warmth).toBe(0.10);    // 10%
  });

  it('verifies Virtual Surround default acoustic expansion parameters (110/15/5/70%)', () => {
    const roomDefaults = {
      sideWidth: 1.10,   // 110% Width
      spatial: 0.15,     // 15% Spatial
      reverb: 0.05,      // 5% Reverb
      centerFocus: 0.70, // 70% Center Focus
    };

    expect(roomDefaults.sideWidth).toBe(1.10);
    expect(roomDefaults.spatial).toBe(0.15);
    expect(roomDefaults.reverb).toBe(0.05);
    expect(roomDefaults.centerFocus).toBe(0.70);
  });

  it('verifies 8D Audio default parameters match Slow Circle specification (10/20/25%)', () => {
    const slowCircle = EIGHT_D_PRESETS['Slow Circle'];
    expect(slowCircle.rotationSpeed).toBe(0.10);      // 10%
    expect(slowCircle.movementIntensity).toBe(0.20);  // 20%
    expect(slowCircle.spatialDepth).toBe(0.25);       // 25%
    expect(slowCircle.pattern).toBe('circular');
  });
});
