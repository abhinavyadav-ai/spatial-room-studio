import { describe, it, expect } from 'vitest';
import { selfTestEngine } from '../src/audio/SelfTestEngine';

describe('12-Subsystem Full Audit Test Suite (Phases 1–6)', () => {
  it('runs the full 12-subsystem audit with 100% pass rate', async () => {
    const report = await selfTestEngine.runFullAudit();

    expect(report.totalTests).toBe(12);
    expect(report.passedTests).toBe(12);
    expect(report.failedTests).toBe(0);
    expect(report.allPassed).toBe(true);

    // Verify all 12 subsystems explicitly passed
    for (const sub of report.subsystems) {
      expect(sub.passed, `Subsystem #${sub.id} (${sub.name}) failed: ${sub.message}`).toBe(true);
    }
  });

  it('verifies AudioContext clock and latency reporting', async () => {
    const res = await selfTestEngine.testAudioContext();
    expect(res.passed).toBe(true);
    expect(res.details.length).toBeGreaterThan(0);
  });

  it('verifies 10-Band EQ and all 13 presets with <8ms ramping', async () => {
    const res = await selfTestEngine.testEqualizerAndPresets();
    expect(res.passed).toBe(true);
  });

  it('verifies Smart Bass harmonic drive and 26Hz subsonic filter', async () => {
    const res = await selfTestEngine.testSmartBass();
    expect(res.passed).toBe(true);
  });

  it('verifies Virtual Spatial Mid/Side matrix and 8D kill switch (<30ms snapback)', async () => {
    const res = await selfTestEngine.testSpatialAndEightD();
    expect(res.passed).toBe(true);
  });

  it('verifies 7 Master Presets atomic parameter synchronization', async () => {
    const res = await selfTestEngine.testMasterPresetsSync();
    expect(res.passed).toBe(true);
  });

  it('verifies dynamic room acoustics and standing wave modes against active profile', async () => {
    const res = await selfTestEngine.testRoomAcousticsAndModes();
    expect(res.passed).toBe(true);
  });

  it('verifies device manager enumeration and setSinkId support', async () => {
    const res = await selfTestEngine.testDeviceManagerAndSinkId();
    expect(res.passed).toBe(true);
  });

  it('verifies system audio mode and anti-feedback loop protection guard', async () => {
    const res = await selfTestEngine.testSystemAudioAndLoopGuard();
    expect(res.passed).toBe(true);
  });

  it('verifies multi-speaker dual-branch routing and role filters', async () => {
    const res = await selfTestEngine.testMultiSpeakerRouting();
    expect(res.passed).toBe(true);
  });

  it('verifies calibration procedural test signal generator', async () => {
    const res = await selfTestEngine.testCalibrationSignals();
    expect(res.passed).toBe(true);
  });

  it('verifies Wi-Fi phone bridge pipeline and role options', async () => {
    const res = await selfTestEngine.testWifiBridge();
    expect(res.passed).toBe(true);
  });

  it('verifies Zustand store persistence and 5 CSS custom-property themes', async () => {
    const res = await selfTestEngine.testStorePersistenceAndThemes();
    expect(res.passed).toBe(true);
  });
});
