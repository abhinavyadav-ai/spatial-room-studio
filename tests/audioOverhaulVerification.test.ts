import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import { audioEngine } from '../src/audio/AudioEngine';
import { PlaybackManager, mapPlaybackErrorToMessage } from '../src/audio/PlaybackManager';
import { performanceGovernor } from '../src/audio/PerformanceGovernor';
import { parseAudioMetadata, formatSourceQualityBadge } from '../src/utils/metadata/trackMetadata';
import { SystemAudioService } from '../src/services/systemAudioService';
import { useAudioStore } from '../src/stores/audioStore';
import { useSettingsStore } from '../src/stores/settingsStore';
import { bassEdgeGlowController } from '../src/services/bassEdgeGlowController';
import { safeSetAudioParam } from '../src/audio/utils/safeAudioParam';
import {
  clampVinylPlaybackRate,
  createDebouncedTransition,
  DebouncedRangeInput,
} from '../src/utils/uiAudioIsolation';
import { VinylArtworkDeck } from '../src/components/common/VinylArtworkDeck';
import {
  extractColorPairFromPixels,
  extractTrackAccentColors,
  DEFAULT_TRACK_ACCENTS,
} from '../src/utils/colorExtract';
import {
  clearRecoverySnapshot,
  loadRecoverableSession,
  markCleanShutdown,
  saveRecoverySnapshot,
} from '../src/utils/playbackRecovery';

function makeWavBlob(sampleRate: number, bitDepth: number, channels = 2): Blob {
  const bytes = new ArrayBuffer(44);
  const v = new DataView(bytes);
  const w = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  w(0, 'RIFF');
  v.setUint32(4, 36 + sampleRate * channels * (bitDepth / 8), true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, sampleRate, true);
  const blockAlign = channels * (bitDepth / 8);
  v.setUint32(28, sampleRate * blockAlign, true);
  v.setUint16(32, blockAlign, true);
  v.setUint16(34, bitDepth, true);
  w(36, 'data');
  v.setUint32(40, sampleRate * blockAlign, true);
  return new Blob([bytes], { type: 'audio/wav' });
}

function makeFlacBlob(sampleRate: number, bitDepth: number, channels = 2, totalSamples = 48000 * 3): Blob {
  // fLaC + STREAMINFO block header (last block=1, type=0, length=34) + 34 bytes
  const buf = new Uint8Array(4 + 4 + 34);
  buf[0] = 0x66; buf[1] = 0x4c; buf[2] = 0x61; buf[3] = 0x43; // fLaC
  buf[4] = 0x80; buf[5] = 0x00; buf[6] = 0x00; buf[7] = 0x22; // STREAMINFO len=34
  // bytes 8..17 min/max block & frame sizes = 0
  // bytes 18..25 packed: sampleRate(20b) | ch-1(3b) | bps-1(5b) | totalSamples(36b)
  const srHigh = (sampleRate >>> 4) & 0xffff;
  buf[18] = (srHigh >>> 8) & 0xff;
  buf[19] = srHigh & 0xff;
  const srLow4 = sampleRate & 0x0f;
  const chMinus1 = (channels - 1) & 0x07;
  const bpsMinus1 = (bitDepth - 1) & 0x1f;
  buf[20] = (srLow4 << 4) | (chMinus1 << 1) | ((bpsMinus1 >>> 4) & 0x01);
  buf[21] = ((bpsMinus1 & 0x0f) << 4) | 0x00;
  // totalSamples lower 32 bits in bytes 22..25
  const v = new DataView(buf.buffer);
  v.setUint32(22, totalSamples >>> 0, false);
  return new Blob([buf], { type: 'audio/flac' });
}

describe('Spatial Room Studio Overhaul Verification (Phases 1-9)', () => {
  beforeEach(() => {
    clearRecoverySnapshot();
  });

  it('Phase 1.2: maps all structured playback errors to actionable messages', () => {
    expect(mapPlaybackErrorToMessage(403)).toBe('Stream expired — reconnecting.');
    expect(mapPlaybackErrorToMessage(410)).toBe('Stream expired — reconnecting.');
    expect(mapPlaybackErrorToMessage('NETWORK_INTERRUPTED')).toBe('Network connection interrupted.');
    expect(mapPlaybackErrorToMessage('RESOLVER_UPDATE_REQUIRED')).toBe('YouTube resolver may require an update.');
    expect(mapPlaybackErrorToMessage('UNSUPPORTED_FORMAT')).toBe('Audio format not supported.');
    expect(mapPlaybackErrorToMessage('UNKNOWN')).toBe('Audio source unavailable.');
  });

  it('Phase 1.2 & 2.1: shares single AudioContext and updates buffer profiles & processing modes safely', () => {
    const pm = PlaybackManager.getInstance(audioEngine.ctx);
    expect(pm.getStatusSnapshot().state).toBeDefined();

    audioEngine.setBufferProfile('low-latency');
    expect(audioEngine.getBufferFramesForProfile()).toBe(1024);
    audioEngine.setBufferProfile('balanced');
    expect(audioEngine.getBufferFramesForProfile()).toBe(2048);
    audioEngine.setBufferProfile('maximum-stability');
    expect(audioEngine.getBufferFramesForProfile()).toBe(4096);

    useAudioStore.getState().setProcessingMode('pure');
    expect(audioEngine.getProcessingMode()).toBe('pure');
    expect(audioEngine.isDirectMode).toBe(true);

    useAudioStore.getState().setProcessingMode('immersive');
    expect(audioEngine.getProcessingMode()).toBe('immersive');
    expect(audioEngine.virtualSurround.getEnabled()).toBe(true);

    useAudioStore.getState().setProcessingMode('studio');
    expect(audioEngine.getProcessingMode()).toBe('studio');
    expect(audioEngine.isDirectMode).toBe(false);
  });

  it('Phase 2.1 & 8: returns complete real telemetry without fabricated output rates', () => {
    audioEngine.setActiveSourceMetadata({
      title: 'Test FLAC 24/96',
      codec: 'FLAC',
      bitDepth: 24,
      sampleRate: 96000,
      channels: 2,
      isLossless: true,
    });
    const health = audioEngine.getAudioEngineHealth();
    expect(health.sampleRate).toBe(48000);
    expect(health.processingSampleRate).toBe(48000);
    expect(health.outputSampleRate).toBeNull();
    expect(health.sourceMeta?.sampleRate).toBe(96000);
    expect(health.limiter.reductionDb).toBeGreaterThanOrEqual(0);
    expect(typeof health.truePeak.preventedClips).toBe('number');
  });

  it('Phase 4.1: genuinely parses binary FLAC and WAV lossless headers without fabricating metadata', async () => {
    const wavBlob = makeWavBlob(192000, 24, 2);
    const wavFile = new File([wavBlob], 'hi_res_test.wav', { type: 'audio/wav' });
    const wavMeta = await parseAudioMetadata(wavFile);
    expect(wavMeta.codec).toBe('WAV');
    expect(wavMeta.sampleRate).toBe(192000);
    expect(wavMeta.bitDepth).toBe(24);
    expect(wavMeta.isLossless).toBe(true);
    expect(wavMeta.sourceLabel).toContain('192 kHz');
    expect(wavMeta.sourceLabel).toContain('24-bit');

    const flacBlob = makeFlacBlob(96000, 24, 2, 96000 * 4);
    const flacFile = new File([flacBlob], 'studio_test.flac', { type: 'audio/flac' });
    const flacMeta = await parseAudioMetadata(flacFile);
    expect(flacMeta.codec).toBe('FLAC');
    expect(flacMeta.sampleRate).toBe(96000);
    expect(flacMeta.bitDepth).toBe(24);
    expect(flacMeta.duration).toBeCloseTo(4, 1);
    expect(flacMeta.isLossless).toBe(true);

    const unknownBadge = formatSourceQualityBadge({ codec: 'OPUS', isLossless: false });
    expect(unknownBadge).toBe('OPUS | LOSSY SOURCE');
  });

  it('Phase 5: blocks same-endpoint Windows loopback feedback loop while allowing distinct speakers', () => {
    const blocked = SystemAudioService.checkFeedbackRisk(
      'Speakers (2- Cirrus Logic High Definition Audio) [Loopback]',
      'Speakers (2- Cirrus Logic High Definition Audio)'
    );
    expect(blocked.hasRisk).toBe(true);
    expect(blocked.reason).toContain('Critical Feedback Loop Hazard');

    const safe = SystemAudioService.checkFeedbackRisk(
      'Speakers (2- Cirrus Logic High Definition Audio) [Loopback]',
      'Headphones (2- Cirrus Logic High Definition Audio)'
    );
    expect(safe.hasRisk).toBe(false);
  });

  it('Phase 6: enforces strict single-speaker isolation in DualSpeakerRouter', () => {
    audioEngine.multiOutputRouter.setMode('multi');
    expect(audioEngine.multiOutputRouter.getMode()).toBe('multi');
    audioEngine.multiOutputRouter.setMode('single');
    expect(audioEngine.multiOutputRouter.getMode()).toBe('single');
    expect(audioEngine.isPcmBridgeActive).toBe(false);
  });

  it('Phase 7 & 9: escalates governor without disabling user EQ and caps crash recovery volume <= 50%', () => {
    useAudioStore.getState().applyEqPreset('Bass Boost');
    performanceGovernor.applyLevel(4, 'Stress test');
    expect(performanceGovernor.getSnapshot().level).toBe(4);
    // User EQ remains strictly preserved!
    expect(useAudioStore.getState().isEqEnabled).toBe(true);
    expect(useAudioStore.getState().eqPreset).toBe('Bass Boost');
    performanceGovernor.applyLevel(0, null);

    saveRecoverySnapshot({
      trackId: 'BddP6PYo2gs',
      title: 'Test Track',
      source: 'youtube',
      positionSec: 42.5,
      volume: 0.95,
      processingMode: 'studio',
      masterPreset: 'BALANCED',
      primaryDeviceId: 'default',
      secondaryDeviceId: null,
    });
    const recovered = loadRecoverableSession();
    expect(recovered).not.toBeNull();
    expect(recovered!.volume).toBeLessThanOrEqual(0.5);
    expect(recovered!.positionSec).toBe(42.5);

    markCleanShutdown();
    expect(loadRecoverableSession()).toBeNull();
  });

  it('Phase 11 UI Store Stress: handles 60 rapid preset & mode transitions without state corruption', () => {
    const store = useAudioStore.getState();
    const presets = ['BALANCED', 'DEEP BASS', 'CINEMA', 'VOCAL', 'SPATIAL MUSIC'] as const;
    const modes = ['pure', 'studio', 'immersive'] as const;
    for (let i = 0; i < 60; i++) {
      store.applyMasterPreset(presets[i % presets.length]);
      store.setProcessingMode(modes[i % modes.length]);
    }
    const snap = audioEngine.getAudioEngineHealth();
    expect(Number.isFinite(snap.preampDb)).toBe(true);
    expect(snap.sampleRate).toBe(48000);
  });

  it('Animation & Live FX Engine: visualFxMode & vinylBrakeEnabled persist cleanly in settingsStore', () => {
    const classSet = new Set<string>();
    const vars = new Map<string, string>();
    const mockDoc = {
      body: {
        dataset: {} as Record<string, string>,
        classList: {
          toggle: (cls: string, force?: boolean) => {
            if (force) classSet.add(cls);
            else classSet.delete(cls);
          },
          contains: (cls: string) => classSet.has(cls),
        },
      },
      documentElement: {
        style: {
          setProperty: (k: string, v: string) => vars.set(k, v),
          getPropertyValue: (k: string) => vars.get(k) || '',
        },
      },
    };
    const origDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = mockDoc;

    try {
      const store = useSettingsStore.getState();
      expect(store.visualFxMode).toBe('lite');
      expect(store.vinylBrakeEnabled).toBe(false);

      store.setVisualFxMode('studio');
      expect(useSettingsStore.getState().visualFxMode).toBe('studio');
      expect(mockDoc.body.dataset.fxMode).toBe('studio');
      expect(classSet.has('fx-off')).toBe(false);

      store.setVisualFxMode('off');
      expect(useSettingsStore.getState().visualFxMode).toBe('off');
      expect(classSet.has('fx-off')).toBe(true);

      store.setVinylBrakeEnabled(true);
      expect(useSettingsStore.getState().vinylBrakeEnabled).toBe(true);
      expect(audioEngine.playbackManager.getVinylBrakeEnabled()).toBe(true);

      // Restore clean defaults
      store.setVisualFxMode('lite');
      store.setVinylBrakeEnabled(false);
    } finally {
      if (origDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = origDoc;
    }
  });

  it('Dynamic Album-Color Morphing: extracts & clamps vibrant accent pair and falls back safely', async () => {
    const vars = new Map<string, string>();
    const mockDoc = {
      documentElement: {
        style: {
          setProperty: (k: string, v: string) => vars.set(k, v),
          getPropertyValue: (k: string) => vars.get(k) || '',
        },
      },
    };
    const origDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = mockDoc;

    try {
      const pixels = new Uint8ClampedArray([
        255, 40, 80, 255,
        250, 45, 85, 255,
        30, 220, 255, 255,
        35, 210, 250, 255,
      ]);
      const pair = extractColorPairFromPixels(pixels);
      expect(pair.accent1).toMatch(/^#[0-9a-f]{6}$/i);
      expect(pair.accent2).toMatch(/^#[0-9a-f]{6}$/i);
      expect(pair.accent1).not.toBe(pair.accent2);

      const fallback = await extractTrackAccentColors('');
      expect(fallback).toEqual(DEFAULT_TRACK_ACCENTS);
      expect(vars.get('--track-accent-1')).toBe(DEFAULT_TRACK_ACCENTS.accent1);
    } finally {
      if (origDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = origDoc;
    }
  });

  it('Live DJ FX Pads & Bass Pulse Dormancy: activates/bypasses all 4 pre-master pads cleanly and halts loop when Off', () => {
    const pads = ['echo-out', 'underwater', 'hp-build', 'space-wash'] as const;
    pads.forEach((p) => audioEngine.setDjFxPad(p, true));
    let state = audioEngine.getDjFxStates();
    expect(state['echo-out']).toBe(true);
    expect(state['underwater']).toBe(true);
    expect(state['hp-build']).toBe(true);
    expect(state['space-wash']).toBe(true);

    audioEngine.clearAllDjFxPads();
    state = audioEngine.getDjFxStates();
    expect(state['echo-out']).toBe(false);
    expect(state['underwater']).toBe(false);
    expect(state['hp-build']).toBe(false);
    expect(state['space-wash']).toBe(false);

    // Verify dormancy rule on bass pulse / edge glow when playing stops or FX Off
    bassEdgeGlowController.setState({
      enabledInApp: false,
      enabledInCinema: false,
      bassPulseEnabled: false,
      isPlaying: true,
    });
    expect(bassEdgeGlowController.isRafRunning()).toBe(false);
  });

  it('Signature 6 FX: Tube Warmth, Beat-Stutter, Bass Boom, Radio Tuning, Stereo RMS, and dormant defaults verify cleanly', () => {
    const settings = useSettingsStore.getState();
    expect(settings.cinemaGlitchEnabled).toBe(false);
    expect(settings.cinemaGravityFieldEnabled).toBe(false);
    expect(settings.studioVuMetersEnabled).toBe(false);
    expect(settings.tubeWarmthEnabled).toBe(false);
    expect(settings.radioTuningTransitionEnabled).toBe(false);

    // Tube Warmth toggle & clean bypass
    settings.setTubeWarmthEnabled(true);
    expect(audioEngine.getTubeWarmthEnabled()).toBe(true);
    settings.setTubeWarmthEnabled(false);
    expect(audioEngine.getTubeWarmthEnabled()).toBe(false);

    // Stereo L/R RMS reading
    const rms = audioEngine.getStereoRmsLevels();
    expect(rms.left).toBeGreaterThanOrEqual(0);
    expect(rms.left).toBeLessThanOrEqual(1);
    expect(rms.right).toBeGreaterThanOrEqual(0);
    expect(rms.right).toBeLessThanOrEqual(1);

    // Beat-Stutter divisions (1/4, 1/8, 1/16) & release back to live
    audioEngine.setBeatStutter('1/4', 128);
    expect(audioEngine.getActiveBeatStutter()).toBe('1/4');
    audioEngine.setBeatStutter('1/8', 120);
    expect(audioEngine.getActiveBeatStutter()).toBe('1/8');
    audioEngine.setBeatStutter('1/16', 140);
    expect(audioEngine.getActiveBeatStutter()).toBe('1/16');
    audioEngine.setBeatStutter(null);
    expect(audioEngine.getActiveBeatStutter()).toBeNull();

    // Bass Impact Boom & Radio Tuning transition
    expect(() => audioEngine.triggerBassBoom()).not.toThrow();
    expect(() => audioEngine.playRadioTuningTransition()).not.toThrow();
    settings.setRadioTuningTransitionEnabled(true);
    expect(audioEngine.playbackManager.getRadioTuningEnabled()).toBe(true);
    settings.setRadioTuningTransitionEnabled(false);
    expect(audioEngine.playbackManager.getRadioTuningEnabled()).toBe(false);
  });

  it('Root-Cause Isolation Direct Safe Mode: bypasses DSP chain cleanly and reports accurate Audio Health diagnostics', () => {
    const settings = useSettingsStore.getState();
    expect(settings.directSafeMode).toBe(false);
    expect(audioEngine.getDiagnosticModeLabel()).toBe('Single DSP');

    settings.setDirectSafeMode(true);
    expect(audioEngine.isDirectSafeMode()).toBe(true);
    expect(audioEngine.getDiagnosticModeLabel()).toBe('Direct Safe');
    expect(audioEngine.getAudioEngineHealth().pcmBridgeActive).toBe(false);

    settings.setDirectSafeMode(false);
    expect(audioEngine.isDirectSafeMode()).toBe(false);
    expect(audioEngine.getDiagnosticModeLabel()).toBe('Single DSP');

    const bufAhead = audioEngine.playbackManager.getBufferedAheadSeconds();
    expect(Number.isFinite(bufAhead)).toBe(true);
    expect(bufAhead).toBeGreaterThanOrEqual(0);
  });

  it('Architectural Overhaul: enforces min bounds/show-gate, >=30ms AudioParam smoothing, 60ms debounced sliders, and playbackRate-synced VinylArtworkDeck', () => {
    // 1. Electron main window bootstrap geometry, CSS root lock & Python jitter/priority gates
    const mainTs = fs.readFileSync(path.resolve(process.cwd(), 'electron/main.ts'), 'utf8');
    expect(mainTs).toContain('minWidth: 1280');
    expect(mainTs).toContain('minHeight: 800');
    expect(mainTs).toContain('show: false');
    expect(mainTs).toContain("once('ready-to-show'");
    expect(mainTs).toContain('setVisualZoomLevelLimits(1, 1)');
    expect(mainTs).toContain('backgroundThrottling: false');

    const indexCss = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(indexCss).toContain('#root');
    expect(indexCss).not.toContain('--glass-blur: 24px');
    expect(indexCss).not.toContain('--glass-blur: 16px');

    const pyEngine = fs.readFileSync(path.resolve(process.cwd(), 'server/dual_audio_engine.py'), 'utf8');
    expect(pyEngine).toContain('PCM_PREFILL_FRAMES = int(0.160 * CANONICAL_SR)');
    expect(pyEngine).toContain('HIGH_PRIORITY_CLASS = 0x00000080');

    // 2. Strict >=30ms AudioParam exponential ramp enforcement
    const mockParam = {
      value: 0,
      cancelScheduledValues: vi.fn(),
      setTargetAtTime: vi.fn(),
    } as unknown as AudioParam;
    const mockCtx = { currentTime: 12.5 } as BaseAudioContext;
    safeSetAudioParam(mockParam, 0.75, mockCtx, 0, 1, 0.005);
    expect(mockParam.cancelScheduledValues).toHaveBeenCalledWith(12.5);
    expect(mockParam.setTargetAtTime).toHaveBeenCalledWith(0.75, 12.5, 0.03);

    // 3. Shared 60ms debounced transition helper batches rapid drags & supports immediate flush/cancel
    vi.useFakeTimers();
    const onSliderChange = vi.fn();
    try {
      const debouncer = createDebouncedTransition<number>(60, onSliderChange);
      debouncer.schedule(35);
      debouncer.schedule(55);
      debouncer.schedule(75);
      expect(onSliderChange).not.toHaveBeenCalled();

      vi.advanceTimersByTime(59);
      expect(onSliderChange).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(onSliderChange).toHaveBeenCalledTimes(1);
      expect(onSliderChange).toHaveBeenCalledWith(75);

      debouncer.schedule(90);
      debouncer.flush();
      expect(onSliderChange).toHaveBeenCalledTimes(2);
      expect(onSliderChange).toHaveBeenLastCalledWith(90);

      debouncer.schedule(100);
      debouncer.cancel();
      vi.advanceTimersByTime(100);
      expect(onSliderChange).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }

    const rangeHtml = renderToStaticMarkup(
      React.createElement(DebouncedRangeInput, {
        min: 0,
        max: 100,
        step: 1,
        value: 20,
        debounceMs: 60,
        onChange: () => {},
      })
    );
    expect(rangeHtml).toContain('type="range"');
    expect(rangeHtml).toContain('value="20"');

    // 4. GPU-safe VinylArtworkDeck tracks playbackRate & obeys Direct Safe / paused states
    expect(clampVinylPlaybackRate(0.1)).toBe(0.25);
    expect(clampVinylPlaybackRate(1.15)).toBe(1.15);
    expect(clampVinylPlaybackRate(4.0)).toBe(2.5);

    try {
      useAudioStore.getState().setPlaybackSpeed(0.78);
      expect(useAudioStore.getState().playbackSpeed).toBe(0.78);

      const playingHtml = renderToStaticMarkup(
        React.createElement(VinylArtworkDeck, {
          thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
          title: 'Test Track',
          isPlaying: true,
          visualFxMode: 'studio',
          playbackSpeed: useAudioStore.getState().playbackSpeed,
        })
      );
      expect(playingHtml).toContain('data-vinyl-spinning="true"');
      expect(playingHtml).toContain('data-playback-rate="0.78"');
      expect(playingHtml).toContain('translate3d(38%, 0, 0)');
      expect(playingHtml).not.toContain('backdrop-blur');

      const pausedHtml = renderToStaticMarkup(
        React.createElement(VinylArtworkDeck, {
          thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
          title: 'Test Track',
          isPlaying: false,
          visualFxMode: 'studio',
          playbackSpeed: 0.78,
        })
      );
      expect(pausedHtml).toContain('data-vinyl-spinning="false"');
      expect(pausedHtml).toContain('translate3d(14%, 0, 0)');

      const safeHtml = renderToStaticMarkup(
        React.createElement(VinylArtworkDeck, {
          thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
          title: 'Test Track',
          isPlaying: true,
          visualFxMode: 'studio',
          directSafe: true,
        })
      );
      expect(safeHtml).toContain('data-vinyl-spinning="false"');
    } finally {
      useAudioStore.getState().setPlaybackSpeed(1.0);
    }
  });
});
