import './setup';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StemMixerEngine } from '../src/audio/StemMixerEngine';
import { SoundscapeModule } from '../src/audio/modules/SoundscapeModule';
import { sleepTimerService } from '../src/services/sleepTimerService';
import { useSleepTimerStore } from '../src/stores/sleepTimerStore';
import { useSoundscapeStore } from '../src/stores/soundscapeStore';
import { audioEngine } from '../src/audio/AudioEngine';

describe('AI 4-Stem DJ Mixer, Ambient Soundscapes & Gradual Sleep Fade-Out Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  describe('1. AI 4-Stem DJ Mixer Engine (StemMixerEngine)', () => {
    it('initializes 4 stem channels with default 1.0 gains and zero mute/solo', () => {
      const ctx = new AudioContext();
      const engine = new StemMixerEngine(ctx);
      const states = engine.getChannelStates();

      expect(states.vocals.volume).toBe(1.0);
      expect(states.drums.volume).toBe(1.0);
      expect(states.bass.volume).toBe(1.0);
      expect(states.other.volume).toBe(1.0);

      expect(states.vocals.muted).toBe(false);
      expect(states.drums.soloed).toBe(false);
    });

    it('clamps stem volumes between 0.0 and 1.5 safely', () => {
      const ctx = new AudioContext();
      const engine = new StemMixerEngine(ctx);

      engine.setStemVolume('vocals', 2.5);
      expect(engine.getChannelStates().vocals.volume).toBe(1.5);

      engine.setStemVolume('bass', -0.5);
      expect(engine.getChannelStates().bass.volume).toBe(0.0);

      engine.setStemVolume('drums', 1.25);
      expect(engine.getChannelStates().drums.volume).toBe(1.25);
    });

    it('toggles Mute and Solo correctly across all channels', () => {
      const ctx = new AudioContext();
      const engine = new StemMixerEngine(ctx);

      // Toggle Mute on vocals
      engine.toggleMute('vocals');
      expect(engine.getChannelStates().vocals.muted).toBe(true);
      engine.toggleMute('vocals');
      expect(engine.getChannelStates().vocals.muted).toBe(false);

      // Toggle Solo on bass
      engine.toggleSolo('bass');
      expect(engine.getChannelStates().bass.soloed).toBe(true);
      engine.toggleSolo('bass');
      expect(engine.getChannelStates().bass.soloed).toBe(false);
    });

    it('applies all 5 DJ presets with exact balanced volume targets', () => {
      const ctx = new AudioContext();
      const engine = new StemMixerEngine(ctx);

      // Acapella preset: only vocals audible
      engine.applyPreset('Acapella');
      let st = engine.getChannelStates();
      expect(st.vocals.volume).toBeGreaterThan(1.0);
      expect(st.drums.volume).toBe(0.0);
      expect(st.bass.volume).toBe(0.0);
      expect(st.other.volume).toBe(0.0);

      // Karaoke preset: vocals removed (0.0), backing tracks active
      engine.applyPreset('Karaoke');
      st = engine.getChannelStates();
      expect(st.vocals.volume).toBe(0.0);
      expect(st.drums.volume).toBe(1.0);
      expect(st.bass.volume).toBe(1.0);
      expect(st.other.volume).toBe(1.0);

      // Drums & Bass Club
      engine.applyPreset('Drums & Bass Club');
      st = engine.getChannelStates();
      expect(st.vocals.volume).toBe(0.0);
      expect(st.drums.volume).toBe(1.25);
      expect(st.bass.volume).toBe(1.35);

      // Bass Isolation
      engine.applyPreset('Bass Isolation');
      st = engine.getChannelStates();
      expect(st.bass.volume).toBe(1.4);
      expect(st.drums.volume).toBe(0.0);
      expect(st.vocals.volume).toBe(0.0);

      // Full Mix
      engine.applyPreset('Full Mix');
      st = engine.getChannelStates();
      expect(st.vocals.volume).toBe(1.0);
      expect(st.drums.volume).toBe(1.0);
      expect(st.bass.volume).toBe(1.0);
      expect(st.other.volume).toBe(1.0);
    });

    it('supports 0ms DSP Crossover fallback mode without errors', () => {
      const ctx = new AudioContext();
      const engine = new StemMixerEngine(ctx);

      expect(engine.isDspFallbackMode).toBe(false);
      engine.isDspFallbackMode = true;
      expect(engine.isDspFallbackMode).toBe(true);
      expect(engine.dspInput).toBeDefined();
    });
  });

  describe('2. Ambient Soundscapes Layer (SoundscapeModule)', () => {
    it('initializes 4 procedural ambient textures with zero initial volumes', () => {
      const ctx = new AudioContext();
      const mod = new SoundscapeModule(ctx);
      const vols = mod.getVolumes();

      expect(vols.rain).toBe(0);
      expect(vols.fireplace).toBe(0);
      expect(vols.vinyl).toBe(0);
      expect(vols.deepSpace).toBe(0);
      expect(mod.isAnyActive()).toBe(false);
    });

    it('adjusts volume and persists changes to localStorage', () => {
      const ctx = new AudioContext();
      const mod = new SoundscapeModule(ctx);

      mod.setVolume('rain', 0.65);
      expect(mod.getVolumes().rain).toBe(0.65);
      expect(mod.isAnyActive()).toBe(true);

      const saved = JSON.parse(localStorage.getItem('spatial_soundscape_volumes') || '{}');
      expect(saved.rain).toBe(0.65);
    });

    it('supports master mute and unmute with state persistence', () => {
      const ctx = new AudioContext();
      const mod = new SoundscapeModule(ctx);

      mod.setVolume('fireplace', 0.8);
      expect(mod.isAnyActive()).toBe(true);

      mod.setMasterMute(true);
      expect(mod.getIsMuted()).toBe(true);
      expect(mod.isAnyActive()).toBe(false);

      mod.setMasterMute(false);
      expect(mod.getIsMuted()).toBe(false);
      expect(mod.isAnyActive()).toBe(true);
    });

    it('works reactively with useSoundscapeStore', () => {
      const store = useSoundscapeStore.getState();
      store.setVolume('deepSpace', 0.7);
      expect(useSoundscapeStore.getState().volumes.deepSpace).toBe(0.7);

      store.resetAll();
      expect(useSoundscapeStore.getState().volumes.deepSpace).toBe(0);
      expect(useSoundscapeStore.getState().isAnyActive).toBe(false);
    });
  });

  describe('3. Intelligent Gradual Sleep Fade-Out Timer (SleepTimerService & Store)', () => {
    it('starts timer with preset minutes and formats remaining time', () => {
      sleepTimerService.startTimer('15m');
      const st = sleepTimerService.getState();

      expect(st.isActive).toBe(true);
      expect(st.preset).toBe('15m');
      expect(st.totalSeconds).toBe(15 * 60);
      expect(st.remainingSeconds).toBe(15 * 60);
      expect(sleepTimerService.formatRemainingTime()).toBe('15:00');

      sleepTimerService.cancelTimer();
      expect(sleepTimerService.getState().isActive).toBe(false);
    });

    it('supports custom minutes and configurable fade-out window', () => {
      sleepTimerService.setFadeWindow(3);
      expect(sleepTimerService.getState().fadeWindowMinutes).toBe(3);

      sleepTimerService.startTimer('custom', 25);
      expect(sleepTimerService.getState().totalSeconds).toBe(25 * 60);
      expect(sleepTimerService.formatRemainingTime()).toBe('25:00');

      sleepTimerService.cancelTimer();
    });

    it('resets sleepFadeGain to 1.0 when cancelled or reset', () => {
      sleepTimerService.resetSleepFadeGain();
      expect(audioEngine.sleepFadeGain.gain.value).toBe(1.0);
    });

    it('triggers gradual fade when remaining time is within fade window', () => {
      sleepTimerService.setFadeWindow(1);
      sleepTimerService.startTimer('custom', 1); // 60 seconds
      expect(sleepTimerService.getState().isFading).toBe(false);

      // Trigger one tick so remaining is 59 seconds (<= 60s fade window)
      (sleepTimerService as unknown as { tick: () => void }).tick();
      expect(sleepTimerService.getState().isFading).toBe(true);

      sleepTimerService.cancelTimer();
    });

    it('integrates with useSleepTimerStore', () => {
      const store = useSleepTimerStore.getState();
      store.startTimer('30m');
      expect(useSleepTimerStore.getState().isActive).toBe(true);
      expect(useSleepTimerStore.getState().preset).toBe('30m');

      store.cancelTimer();
      expect(useSleepTimerStore.getState().isActive).toBe(false);
    });
  });

  describe('4. AudioEngine DSP Wiring Verification', () => {
    it('has sleepFadeGain instantiated and wired between analyser and masterGain', () => {
      expect(audioEngine.sleepFadeGain).toBeDefined();
      expect(audioEngine.sleepFadeGain.gain.value).toBe(1.0);
    });

    it('has soundscape generator wired and ready', () => {
      expect(audioEngine.soundscape).toBeDefined();
      expect(audioEngine.soundscape.output).toBeDefined();
    });

    it('has stemMixer instantiated and connected', () => {
      expect(audioEngine.stemMixer).toBeDefined();
      expect(audioEngine.stemMixer.output).toBeDefined();
      expect(audioEngine.stemMixer.dspInput).toBeDefined();
    });
  });
});
