import './setup';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { audioEngine } from '../src/audio/AudioEngine';
import { useSettingsStore } from '../src/stores/settingsStore';

describe('Lossless Clarity Mastering Chain & Store Sync', () => {
  beforeEach(() => {
    audioEngine.setDirectMode(false);
    audioEngine.setDirectSafeMode(false);
    useSettingsStore.getState().setLosslessClarityEnabled(false);
  });

  it('toggles Lossless Clarity cleanly via settingsStore and updates AudioEngine DSP state', () => {
    expect(useSettingsStore.getState().losslessClarityEnabled).toBe(false);
    expect(audioEngine.isLosslessClarityEnabled()).toBe(false);

    useSettingsStore.getState().setLosslessClarityEnabled(true);
    expect(useSettingsStore.getState().losslessClarityEnabled).toBe(true);
    expect(audioEngine.isLosslessClarityEnabled()).toBe(true);
    expect(audioEngine.isAnyDspActive()).toBe(true);

    useSettingsStore.getState().setLosslessClarityEnabled(false);
    expect(useSettingsStore.getState().losslessClarityEnabled).toBe(false);
    expect(audioEngine.isLosslessClarityEnabled()).toBe(false);
  });

  it('updates every Lossless Clarity AudioParam with setTargetAtTime (0.03s) and respects Pure Direct bypass', () => {
    const internal = audioEngine as unknown as {
      clarityWetGain: { gain: { value: number; setTargetAtTime: (...args: number[]) => void } };
      clarityDryGain: { gain: { value: number; setTargetAtTime: (...args: number[]) => void } };
      clarityPreampGain: { gain: { value: number; setTargetAtTime: (...args: number[]) => void } };
      clarityRumbleHpf: { frequency: { value: number; setTargetAtTime: (...args: number[]) => void } };
      clarityMudFilter: { frequency: { value: number }; gain: { value: number; setTargetAtTime: (...args: number[]) => void } };
      clarityPresencePeak: { frequency: { value: number }; Q: { value: number }; gain: { value: number; setTargetAtTime: (...args: number[]) => void } };
      clarityAirShelf: { frequency: { value: number }; gain: { value: number; setTargetAtTime: (...args: number[]) => void } };
      clarityLimiter: { threshold: { value: number }; knee: { value: number }; ratio: { value: number } };
    };

    const spySubGain = vi.spyOn(internal.clarityMudFilter.gain, 'setTargetAtTime');
    const spyPresenceGain = vi.spyOn(internal.clarityPresencePeak.gain, 'setTargetAtTime');
    const spyAirGain = vi.spyOn(internal.clarityAirShelf.gain, 'setTargetAtTime');
    const spyPreamp = vi.spyOn(internal.clarityPreampGain.gain, 'setTargetAtTime');

    audioEngine.setLosslessClarityEnabled(true);

    expect(spySubGain).toHaveBeenLastCalledWith(-1.5, expect.any(Number), 0.03);
    expect(spyPresenceGain).toHaveBeenLastCalledWith(1.2, expect.any(Number), 0.03);
    expect(spyAirGain).toHaveBeenLastCalledWith(1.8, expect.any(Number), 0.03);
    expect(spyPreamp).toHaveBeenLastCalledWith(expect.closeTo(Math.pow(10, -2.5 / 20), 4), expect.any(Number), 0.03);

    expect(internal.clarityDryGain.gain.value).toBe(0);
    expect(internal.clarityWetGain.gain.value).toBe(1);
    expect(internal.clarityRumbleHpf.frequency.value).toBe(27);
    expect(internal.clarityMudFilter.frequency.value).toBe(280);
    expect(internal.clarityPresencePeak.frequency.value).toBe(3200);
    expect(internal.clarityPresencePeak.Q.value).toBe(0.9);
    expect(internal.clarityAirShelf.frequency.value).toBe(12500);
    expect(internal.clarityLimiter.threshold.value).toBe(-1.0);
    expect(internal.clarityLimiter.knee.value).toBe(6.0);
    expect(internal.clarityLimiter.ratio.value).toBe(4.0);

    // Pure Direct must cleanly dry-bypass Clarity without clicks
    audioEngine.setDirectMode(true);
    expect(internal.clarityDryGain.gain.value).toBe(1);
    expect(internal.clarityWetGain.gain.value).toBe(0);
    expect(audioEngine.isAnyDspActive()).toBe(false);
  });

  it('enforces Cinema Lounge green silk canvas budget, video stage mute/drift guard, and Opus 251 fidelity', () => {
    const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

    const waveSrc = read('src/components/cinema/GreenSilkWaveCanvas.tsx');
    expect(waveSrc).toContain("globalCompositeOperation = 'lighter'");
    expect(waveSrc).toContain('MAX_CANVAS_WIDTH = 1280');
    expect(waveSrc).toContain('1000 / 30');
    expect(waveSrc).not.toContain('webgl');
    expect(waveSrc).not.toContain('ctx.shadowBlur =');

    const videoSrc = read('src/components/cinema/CinemaVideoStage.tsx');
    expect(videoSrc).toContain('videoEl.muted = true');
    expect(videoSrc).toContain('DRIFT_THRESHOLD_SEC = 0.35');
    expect(videoSrc).toContain('Audio Track');

    const cinemaSrc = read('src/pages/AmbientCinemaMode.tsx');
    expect(cinemaSrc).toContain('Video Stage');
    expect(cinemaSrc).toContain('Floating Lyrics');
    expect(cinemaSrc).not.toContain('GreenSilkWaveCanvas');
    expect(cinemaSrc).not.toContain('AuroraPulseRing');
    expect(cinemaSrc).not.toContain('cinema-levitate');
    expect(cinemaSrc).not.toContain('backdrop-blur');

    const apiSrc = read('server/api.mjs');
    expect(apiSrc).toContain('251/bestaudio[acodec=opus]');
    expect(apiSrc).toContain("'/api/yt/resolve'");
    expect(apiSrc).toContain("'/api/audio/file-stream'");

    const electronSrc = read('electron/main.ts');
    expect(electronSrc).toContain('minWidth: 1280');
    expect(electronSrc).toContain('minHeight: 800');
    expect(electronSrc).toContain('disable-renderer-backgrounding');
    expect(electronSrc).toContain('disable-background-timer-throttling');
    expect(electronSrc).toContain('disable-backgrounding-occluded-windows');
  });
});
