import { describe, it, expect } from 'vitest';
import { useSettingsStore } from '../src/stores/settingsStore';
import { audioEngine } from '../src/audio/AudioEngine';

describe('Phase 6: Studio Diagnostics, Settings Backup, and Performance Optimization', () => {
  it('exports studio backup profile containing required schema keys and metadata', () => {
    const rawJson = useSettingsStore.getState().exportBackupJson();
    const parsed = JSON.parse(rawJson);

    expect(parsed).toBeDefined();
    expect(parsed.appName).toBe('Spatial Room Studio');
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.exportedAt).toBeDefined();
    expect(parsed.settings).toBeDefined();
    expect(parsed.settings.theme).toBeDefined();
    expect(parsed.settings.sampleRate).toBeDefined();
    expect(parsed.settings.minimizeToTray).toBe(true);
  });

  it('rejects invalid or corrupted studio backup JSON imports', () => {
    const invalidJson1 = '{"appName": "WrongApp", "schemaVersion": 1}';
    const success1 = useSettingsStore.getState().importBackupJson(invalidJson1);
    expect(success1).toBe(false);

    const invalidJson2 = 'not valid json string {';
    const success2 = useSettingsStore.getState().importBackupJson(invalidJson2);
    expect(success2).toBe(false);
  });

  it('accepts and restores valid studio backup JSON imports', () => {
    const validJson = JSON.stringify({
      appName: 'Spatial Room Studio',
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      settings: {
        theme: 'cyber-purple',
        sampleRate: 96000,
        bufferSize: 256,
        audioQuality: 'audiophile',
        processingQuality: 'high-precision',
        cpuSaverMode: true,
        gpuVisualEffects: false,
        launchOnStartup: true,
        minimizeToTray: true,
        language: 'en-US',
      },
    });

    const success = useSettingsStore.getState().importBackupJson(validJson);
    expect(success).toBe(true);

    const state = useSettingsStore.getState();
    expect(state.theme).toBe('cyber-purple');
    expect(state.sampleRate).toBe(96000);
    expect(state.bufferSize).toBe(256);
    expect(state.cpuSaverMode).toBe(true);
    expect(state.gpuVisualEffects).toBe(false);
  });

  it('audio engine health telemetry reports running state, active DSP modules, and latency', () => {
    const health = audioEngine.getAudioEngineHealth();
    expect(health).toBeDefined();
    expect(health.sampleRate).toBeGreaterThan(0);
    expect(health.baseLatencyMs).toBeGreaterThan(0);
    expect(health.activeModules).toContain('10-Band Peaking/Shelving EQ');
    expect(health.activeModules).toContain('SmartBass Harmonic Generator');
    expect(health.activeModules).toContain('Transparent Anti-Clip Limiter');
    expect(health.activeModules).toContain('MultiOutputRouter (Dual Sink + Wi-Fi Bridge)');
  });

  it('audio engine self-test executes diagnostic tick and confirms node connectivity', () => {
    const result = audioEngine.runSelfTest();
    expect(result.success).toBe(true);
    expect(result.details.length).toBeGreaterThan(0);
    expect(result.details.some((d) => d.includes('AudioContext clock verified'))).toBe(true);
    expect(result.details.some((d) => d.includes('All 12 DSP filter & routing modules instantiated'))).toBe(true);
    expect(result.details.some((d) => d.includes('Anti-Clipping Limiter online'))).toBe(true);
  });
});
