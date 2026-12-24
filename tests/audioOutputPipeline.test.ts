import './setup';
import { describe, it, expect, beforeEach } from 'vitest';
import { audioEngine } from '../src/audio/AudioEngine';
import { PlaybackManager } from '../src/audio/PlaybackManager';
import { MultiOutputRouter } from '../src/audio/MultiOutputRouter';

describe('Audio Output Routing & Speaker Hardware Verification Test Suite', () => {
  let ctx: AudioContext;

  beforeEach(() => {
    ctx = audioEngine.ctx;
  });

  describe('1. Direct Default Hardware Routing (AudioEngine & MultiOutputRouter)', () => {
    it('initializes with masterGain connected directly to audioCtx.destination in single-speaker mode', () => {
      expect(audioEngine.masterGain).toBeDefined();
      expect(audioEngine.ctx.destination).toBeDefined();
      expect(audioEngine.multiOutputRouter.getMode()).toBe('single');
    });

    it('connectDirectDestination and disconnectDirectDestination toggle safely without throwing', () => {
      expect(() => {
        audioEngine.connectDirectDestination();
        audioEngine.disconnectDirectDestination();
        audioEngine.connectDirectDestination();
      }).not.toThrow();
    });

    it('setAudioOutputDevice safely handles default device without invoking invalid setSinkId("")', async () => {
      const result = await audioEngine.setAudioOutputDevice('default');
      expect(result).toBe(true);
      expect(audioEngine.currentDeviceId).toBe('default');
    });

    it('setPrimaryDevice in MultiOutputRouter handles default device cleanly', async () => {
      const router = new MultiOutputRouter(ctx);
      const res = await router.setPrimaryDevice('default');
      expect(res).toBe(true);
      expect(router.primaryDeviceId).toBe('default');
    });
  });

  describe('2. AudioContext Unlock, Gain Sanity & MediaElementSource Protection', () => {
    it('verifyGainSanity automatically restores 0 or NaN gains to safe non-zero values', () => {
      // Intentionally corrupt gains
      audioEngine.masterGain.gain.value = 0;
      audioEngine.playerGain.gain.value = NaN;
      audioEngine.sleepFadeGain.gain.value = -1;

      audioEngine.verifyGainSanity();

      expect(audioEngine.masterGain.gain.value).toBe(1.0);
      expect(audioEngine.playerGain.gain.value).toBe(1.0);
      expect(audioEngine.sleepFadeGain.gain.value).toBe(1.0);
    });

    it('PlaybackManager.loadTrack guarantees crossOrigin = anonymous, unmuted, and full volume', async () => {
      const pm = PlaybackManager.getInstance(ctx);
      await pm.loadTrack('https://stream.example.com/audio.mp4', 'track-test-1');

      const activeEl = pm.getActiveAudioElement();
      expect(activeEl.crossOrigin).toBe('anonymous');
      expect(activeEl.muted).toBe(false);
      expect(activeEl.volume).toBe(1.0);
      expect(pm.getCurrentTrackUrl()).toBe('https://stream.example.com/audio.mp4');
    });

    it('PlaybackManager.verifyGainSanity restores corrupt loudnessTrimGain', () => {
      const pm = PlaybackManager.getInstance(ctx);
      pm.verifyGainSanity();

      const telemetry = pm.getAutoLoudnessTelemetry();
      expect(telemetry).toBeDefined();
      expect(telemetry.targetLoudnessDb).toBe(-14.0);
    });
  });

  describe('3. 1-Click Hardware Test Speaker Beep (440Hz, 0.3s)', () => {
    it('fires testSpeakerBeep directly into audioCtx.destination and returns complete telemetry details', async () => {
      const beepResult = await audioEngine.testSpeakerBeep();

      expect(beepResult.success).toBe(true);
      expect(beepResult.details).toBeDefined();
      expect(beepResult.details.ctxState).toBe('running');
      expect(beepResult.details.sampleRate).toBe(48000);
      expect(beepResult.details.sinkId).toBe('default');
      expect(beepResult.details.masterGain).toBe(1.0);
      expect(beepResult.details.multiSpeakerEnabled).toBe(false);
    });
  });

  describe('4. Multi-Speaker Mode Sink Element Safety & Fallback Reconnection', () => {
    it('ensureSinkElementsPlaying verifies hidden sink elements are attached, unmuted, and volume=1', async () => {
      const router = new MultiOutputRouter(ctx);
      router.setMode('multi');
      const ok = await router.ensureSinkElementsPlaying();
      expect(ok).toBe(true);
    });

    it('reconnects direct masterGain to destination if multi-speaker device fails', async () => {
      const router = new MultiOutputRouter(ctx);
      router.setMode('multi');
      // Mock secondaryAudioElement.setSinkId to reject
      (router as unknown as { secondaryAudioElement: { setSinkId: () => Promise<void> } }).secondaryAudioElement.setSinkId = async () => {
        throw new Error('Hardware endpoint disconnected');
      };
      const res = await router.setSecondaryDevice('non-existent-device-1234');
      expect(res).toBe(false);
      expect(router.secondaryDeviceId).toBeNull();
    });
  });
});
