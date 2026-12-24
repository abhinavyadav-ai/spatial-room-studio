import { describe, it, expect, beforeEach } from 'vitest';
import { selfTestEngine } from '../src/audio/SelfTestEngine';
import { useRoomStore } from '../src/stores/roomStore';
import { useAudioStore } from '../src/stores/audioStore';
import {
  calculateRoomModes,
  DEFAULT_ROOM_DIMENSIONS,
  DEFAULT_ROOM_PROFILE,
} from '../src/types/room';

describe('Room Acoustics & Dimension Validation Audit Suite', () => {
  beforeEach(() => {
    useRoomStore.getState().resetToRecommended();
  });

  // Task 9.1: Matching dimensions (PASS)
  it('passes when room dimensions match active room profile (Standard 3.8m × 2.97m)', async () => {
    const roomState = useRoomStore.getState();
    expect(roomState.dimensions.length).toBe(3.8);
    expect(roomState.dimensions.width).toBe(2.97);

    const res = await selfTestEngine.testRoomAcousticsAndModes();

    expect(res.passed).toBe(true);
    expect(res.id).toBe(6);
    expect(res.message).toContain('Acoustic standing waves verified');

    // Verify detailed logging showing expected, actual, and source of each value (Task 7)
    const expectedLog = res.details.find((d) => d.startsWith('Expected Dimensions:'));
    const actualLog = res.details.find((d) => d.startsWith('Actual Dimensions:'));
    const matchLog = res.details.find((d) => d.startsWith('Dimensions Match Check:'));

    expect(expectedLog).toBeDefined();
    expect(expectedLog).toContain('3.80m × 2.97m × 2.80m');
    expect(expectedLog).toContain('Source: Active Profile');

    expect(actualLog).toBeDefined();
    expect(actualLog).toContain('3.80m × 2.97m × 2.80m');
    expect(actualLog).toContain('Source: useRoomStore.getState().dimensions');

    expect(matchLog).toContain('PASS');
  });

  it('passes when room dimensions are updated and match the active profile (e.g. 5.5m × 2.97m)', async () => {
    // Intentionally change room dimensions to 5.5m × 2.97m
    useRoomStore.getState().setDimensions({ length: 5.5, width: 2.97 });

    const roomState = useRoomStore.getState();
    expect(roomState.dimensions.length).toBe(5.5);
    expect(roomState.dimensions.width).toBe(2.97);
    expect(roomState.activeProfile.dimensions.length).toBe(5.5);

    // Audit validates against active room profile dynamically (Task 6)
    const res = await selfTestEngine.testRoomAcousticsAndModes();

    expect(res.passed).toBe(true);
    expect(res.details.some((d) => d.includes('5.50m × 2.97m'))).toBe(true);

    // Dynamic mode verification (343 / (2 * 5.5) = 31 Hz)
    expect(res.details.some((d) => d.includes('31 Hz'))).toBe(true);
    expect(res.details.some((d) => d.includes('58 Hz'))).toBe(true);
  });

  // Task 9.2: Length mismatch (FAIL)
  it('reports failure when there is a length mismatch between actual and expected dimensions', async () => {
    // Room is set to 5.5m length
    useRoomStore.getState().setDimensions({ length: 5.5, width: 2.97, height: 2.8 });

    // Validate against expected 3.8m length
    const res = await selfTestEngine.testRoomAcousticsAndModes({
      length: 3.8,
      width: 2.97,
      height: 2.8,
    });

    expect(res.passed).toBe(false);
    expect(res.message).toContain('Room dimensions mismatch (Length)');
    expect(res.message).toContain('expected 3.8m');
    expect(res.message).toContain('got 5.5m');

    // Check detailed failure log
    expect(res.details.some((d) => d.includes('Validation Failure:'))).toBe(true);
    expect(res.details.some((d) => d.includes('Expected Dimensions: 3.80m'))).toBe(true);
    expect(res.details.some((d) => d.includes('Actual Dimensions: 5.50m'))).toBe(true);
  });

  // Task 9.3: Width mismatch (FAIL)
  it('reports failure when there is a width mismatch between actual and expected dimensions', async () => {
    // Room is set to 2.97m width
    useRoomStore.getState().setDimensions({ length: 5.5, width: 2.97, height: 2.8 });

    // Validate against expected 3.5m width
    const res = await selfTestEngine.testRoomAcousticsAndModes({
      length: 5.5,
      width: 3.5,
      height: 2.8,
    });

    expect(res.passed).toBe(false);
    expect(res.message).toContain('Room dimensions mismatch (Width)');
    expect(res.message).toContain('expected 3.5m');
    expect(res.message).toContain('got 2.97m');

    // Check detailed failure log
    expect(res.details.some((d) => d.includes('Validation Failure:'))).toBe(true);
    expect(res.details.some((d) => d.includes('Expected Dimensions: 5.50m × 3.50m'))).toBe(true);
    expect(res.details.some((d) => d.includes('Actual Dimensions: 5.50m × 2.97m'))).toBe(true);
  });

  // Task 9.4: Profile update propagation (PASS)
  it('automatically updates dependent acoustic calculations when dimensions are changed', async () => {
    // Change room dimensions to 4.5m × 3.2m
    useRoomStore.getState().setDimensions(
      { length: 4.5, width: 3.2, height: 2.8 },
      'Studio Room 4.5m'
    );

    const store = useRoomStore.getState();
    expect(store.dimensions).toEqual({ length: 4.5, width: 3.2, height: 2.8 });
    expect(store.activeProfile.dimensions).toEqual({ length: 4.5, width: 3.2, height: 2.8 });

    // 1. Verify standing wave calculator modes (Task 4 & 8)
    const expectedLengthMode = Math.round(343 / (2 * 4.5)); // 38 Hz
    const expectedWidthMode = Math.round(343 / (2 * 3.2));  // 54 Hz
    const calculatedModes = store.getRoomModes();

    expect(calculatedModes.lengthModeHz).toBe(expectedLengthMode);
    expect(calculatedModes.widthModeHz).toBe(expectedWidthMode);

    // 2. Verify dependent Parametric EQ notches auto-update (Task 8)
    const audioState = useAudioStore.getState();
    const bands = audioState.parametricBands;

    expect(bands[0].frequency).toBe(expectedLengthMode);
    expect(bands[1].frequency).toBe(expectedWidthMode);
    expect(bands[0].gain).toBe(-3.5);
    expect(bands[1].gain).toBe(-3.5);
    expect(bands[0].Q).toBe(5.5);
    expect(bands[1].Q).toBe(5.5);

    // 3. Verify audit test passes cleanly with dynamic calculations (Task 6)
    const res = await selfTestEngine.testRoomAcousticsAndModes();
    expect(res.passed).toBe(true);
    expect(res.details.some((d) => d.includes(`${expectedLengthMode} Hz`))).toBe(true);
    expect(res.details.some((d) => d.includes(`${expectedWidthMode} Hz`))).toBe(true);
  });

  it('runs the full 12-subsystem audit with 100% pass rate when using active profile', async () => {
    const report = await selfTestEngine.runFullAudit();

    expect(report.totalTests).toBe(12);
    expect(report.passedTests).toBe(12);
    expect(report.failedTests).toBe(0);
    expect(report.allPassed).toBe(true);

    const roomSubsystem = report.subsystems.find((s) => s.id === 6);
    expect(roomSubsystem).toBeDefined();
    expect(roomSubsystem?.passed).toBe(true);
  });
});
