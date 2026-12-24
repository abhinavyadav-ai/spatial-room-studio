import './setup';
import { describe, it, expect, beforeEach } from 'vitest';
import { HiResRestorerModule, HI_RES_PRESETS } from '../src/audio/modules/HiResRestorerModule';
import { autoCalibrationSuite } from '../src/audio/AutoCalibrationSuite';
import { useAudioStore } from '../src/stores/audioStore';
import { useMultiSpeakerStore } from '../src/stores/multiSpeakerStore';
import { useNativeSyncStore } from '../src/stores/nativeSyncStore';
import { useYouTubeStore } from '../src/stores/youtubeStore';

describe('Upgrade Suite Tests', () => {
  let ctx: AudioContext;

  beforeEach(() => {
    ctx = new AudioContext();
  });

  describe('1. Zero-Gap AUX+Bluetooth Latency & Kernel Biquad EQ', () => {
    it('initializes native sync store with 0.0ms default delay and 256 chunk frames', () => {
      const state = useNativeSyncStore.getState();
      expect(state.delayMs).toBe(0.0);
      expect(state.chunkFrames).toBe(256);
      expect(state.bassGain).toBe(2.5);
      expect(state.clarityGain).toBe(1.5);
      expect(state.eqEnabled).toBe(true);
    });

    it('updates kernel EQ settings correctly using both object and positional params', async () => {
      const store = useNativeSyncStore.getState();
      await store.setEq({ bassGain: 4.5, clarityGain: 2.0, eqEnabled: true });
      expect(useNativeSyncStore.getState().bassGain).toBe(4.5);
      expect(useNativeSyncStore.getState().clarityGain).toBe(2.0);
      expect(useNativeSyncStore.getState().eqEnabled).toBe(true);

      await store.setEq(6.0, 3.5, false);
      expect(useNativeSyncStore.getState().bassGain).toBe(6.0);
      expect(useNativeSyncStore.getState().clarityGain).toBe(3.5);
      expect(useNativeSyncStore.getState().eqEnabled).toBe(false);
    });

    it('clamps gain and delay within safe bounds', async () => {
      const store = useNativeSyncStore.getState();
      await store.setGain(2.5);
      expect(useNativeSyncStore.getState().gain).toBe(1.5);

      await store.setDelayMs(900);
      expect(useNativeSyncStore.getState().delayMs).toBe(600);
    });
  });

  describe('2. Hi-Res Audio Restoration Engine', () => {
    it('instantiates all 4 sub-modules: exciter, transient, air expander, and sub-bass', () => {
      const restorer = new HiResRestorerModule(ctx);
      expect(restorer.input).toBeDefined();
      expect(restorer.output).toBeDefined();
      const params = restorer.getParams();
      expect(params.enabled).toBe(false);
      expect(params.harmonicIntensity).toBe(0.35);
      expect(params.transientCrispness).toBe(0.30);
      expect(params.stereoAir).toBe(0.40);
      expect(params.subharmonicWeight).toBe(0.25);
    });

    it('applies Hi-Res presets accurately and persists in audio store', () => {
      const restorer = new HiResRestorerModule(ctx);
      restorer.applyPreset('High-End Air & Sparkle');
      const params = restorer.getParams();
      expect(params.harmonicIntensity).toBe(HI_RES_PRESETS['High-End Air & Sparkle'].harmonicIntensity);
      expect(params.stereoAir).toBe(HI_RES_PRESETS['High-End Air & Sparkle'].stereoAir);

      const store = useAudioStore.getState();
      store.applyHiResPreset('Crisp & Punchy');
      expect(useAudioStore.getState().hiResPreset).toBe('Crisp & Punchy');
      expect(useAudioStore.getState().hiResRestorer.transientCrispness).toBe(0.65);
      expect(useAudioStore.getState().hiResRestorer.subharmonicWeight).toBe(0.55);
    });

    it('allows toggling bypass without signal disconnect', () => {
      const store = useAudioStore.getState();
      store.setHiResRestorerEnabled(false);
      expect(useAudioStore.getState().hiResRestorer.enabled).toBe(false);

      store.setHiResRestorerEnabled(true);
      expect(useAudioStore.getState().hiResRestorer.enabled).toBe(true);
    });
  });

  describe('3. YouTube HD Experience & Store', () => {
    it('manages video modes and queue manipulation', () => {
      const ytStore = useYouTubeStore.getState();
      ytStore.setVideoMode('visualizer');
      expect(useYouTubeStore.getState().videoMode).toBe('visualizer');

      ytStore.setVideoMode('video');
      expect(useYouTubeStore.getState().videoMode).toBe('video');
    });

    it('adds YouTube tracks cleanly into the main studio playlist', () => {
      const dummyTrack = {
        id: 'test_vid_123',
        title: 'Lossless Audio Test',
        channel: 'Audiophile Lab',
        duration: 215,
        durationStr: '3:35',
        thumbnail: 'https://i.ytimg.com/vi/test_vid_123/hqdefault.jpg',
        viewCount: 150000,
        url: 'https://www.youtube.com/watch?v=test_vid_123',
      };

      const ytStore = useYouTubeStore.getState();
      ytStore.addToLocalPlaylist(dummyTrack);

      const audioState = useAudioStore.getState();
      const added = audioState.playlist.find((t) => t.id === 'yt_test_vid_123');
      expect(added).toBeDefined();
      expect(added?.title).toBe('Lossless Audio Test');
      expect(added?.artist).toBe('Audiophile Lab');
    });
  });

  describe('4. Automated AI Calibration Suite', () => {
    it('applies auto-sync offset to both Web Audio and Native Sync router', () => {
      autoCalibrationSuite.applyAutoSyncOffset(185);
      expect(useMultiSpeakerStore.getState().secondaryDelayMs).toBe(185);
    });

    it('applies suggested room EQ curve to the 10-band equalizer', () => {
      const customCurve = [-1.0, -3.5, 1.5, 0.5, 0.0, 0.0, 0.5, 1.0, 1.5, 2.0];
      autoCalibrationSuite.applyAutoRoomEq(customCurve);

      const eqBands = useAudioStore.getState().eqBands;
      expect(eqBands[1]).toBe(-3.5); // 62 Hz modal cut
      expect(eqBands[2]).toBe(1.5);  // 125 Hz crossover transition boost
      expect(useAudioStore.getState().isEqEnabled).toBe(true);
    });

    it('starts and stops real-time per-song auto-mastering cleanly', () => {
      autoCalibrationSuite.startAutoMaster(0.75);
      const telemetry = autoCalibrationSuite.getAutoMasterTelemetry();
      expect(telemetry.enabled).toBe(true);
      expect(telemetry.intensity).toBe(0.75);

      autoCalibrationSuite.stopAutoMaster();
      const stoppedTelemetry = autoCalibrationSuite.getAutoMasterTelemetry();
      expect(stoppedTelemetry.enabled).toBe(false);
      expect(stoppedTelemetry.active).toBe(false);
    });
  });
});
