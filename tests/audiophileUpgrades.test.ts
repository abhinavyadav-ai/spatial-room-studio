import './setup';
import { describe, it, expect, beforeEach } from 'vitest';
import { AmpSignatureModule } from '../src/audio/modules/AmpSignatureModule';
import {
  ParametricEQModule,
  DEFAULT_PARAMETRIC_BANDS,
} from '../src/audio/modules/ParametricEQModule';
import { PlaybackManager } from '../src/audio/PlaybackManager';
import { useAudioStore } from '../src/stores/audioStore';

describe('Audiophile DSP & Playback Upgrades Test Suite', () => {
  let ctx: AudioContext;

  beforeEach(() => {
    ctx = new AudioContext();
  });

  describe('1. Triple Amp Sound Signature Module (AmpSignatureModule)', () => {
    it('initializes with bypass mode and drive=0.5', () => {
      const amp = new AmpSignatureModule(ctx);
      expect(amp.input).toBeDefined();
      expect(amp.output).toBeDefined();
      const params = amp.getParams();
      expect(params.mode).toBe('bypass');
      expect(params.drive).toBe(0.5);
      expect(params.tubeWarmthBloomDb).toBe(1.2);
      expect(params.tubeHighRollOffDb).toBe(-1.0);
      expect(params.opAmpClarityShelfDb).toBe(0.8);
    });

    it('switches between OP-Amp, Tube, Hybrid, and Bypass modes cleanly', () => {
      const amp = new AmpSignatureModule(ctx);

      amp.setMode('op-amp');
      expect(amp.getParams().mode).toBe('op-amp');

      amp.setMode('tube');
      expect(amp.getParams().mode).toBe('tube');

      amp.setMode('bypass');
      expect(amp.getParams().mode).toBe('bypass');

      amp.setMode('hybrid');
      expect(amp.getParams().mode).toBe('hybrid');
    });

    it('updates drive and generates new saturation curve without error', () => {
      const amp = new AmpSignatureModule(ctx);
      amp.setDrive(0.85);
      expect(amp.getParams().drive).toBe(0.85);

      amp.setDrive(1.5); // should clamp to 1.0
      expect(amp.getParams().drive).toBe(1.0);

      amp.setDrive(-0.5); // should clamp to 0.0
      expect(amp.getParams().drive).toBe(0.0);
    });

    it('integrates with audioStore amp state and actions', () => {
      const store = useAudioStore.getState();
      store.setAmpMode('tube');
      expect(useAudioStore.getState().ampMode).toBe('tube');

      store.setAmpDrive(0.72);
      expect(useAudioStore.getState().ampDrive).toBe(0.72);

      store.setAmpMode('op-amp');
      expect(useAudioStore.getState().ampMode).toBe('op-amp');
    });
  });

  describe('2. Surgical Parametric EQ Module (ParametricEQModule)', () => {
    it('initializes with 8 default parametric bands', () => {
      const peq = new ParametricEQModule(ctx);
      expect(peq.input).toBeDefined();
      expect(peq.output).toBeDefined();
      expect(peq.isEnabled()).toBe(true);

      const bands = peq.getBands();
      expect(bands).toHaveLength(8);
      expect(bands[0].id).toBe(1);
      expect(bands[0].type).toBe('lowshelf');
      expect(bands[7].id).toBe(8);
      expect(bands[7].type).toBe('highshelf');
    });

    it('updates individual band frequency, gain, Q, and filter type', () => {
      const peq = new ParametricEQModule(ctx);
      peq.setBand(2, {
        frequency: 440,
        gain: 3.5,
        Q: 2.8,
        type: 'peaking',
        enabled: true,
      });

      const band = peq.getBands()[2];
      expect(band.frequency).toBe(440);
      expect(band.gain).toBe(3.5);
      expect(band.Q).toBe(2.8);
      expect(band.type).toBe('peaking');
      expect(band.enabled).toBe(true);
    });

    it('1-click applies room resonance notches for length and width modes', () => {
      const peq = new ParametricEQModule(ctx);
      // For 3.8m x 2.97m space -> 45 Hz and 58 Hz
      peq.applyRoomResonanceNotches(45, 58);

      const bands = peq.getBands();
      // Band 0 (Length Mode)
      expect(bands[0].frequency).toBe(45);
      expect(bands[0].gain).toBe(-3.5);
      expect(bands[0].Q).toBe(5.5);
      expect(bands[0].type).toBe('peaking');
      expect(bands[0].enabled).toBe(true);

      // Band 1 (Width Mode)
      expect(bands[1].frequency).toBe(58);
      expect(bands[1].gain).toBe(-3.5);
      expect(bands[1].Q).toBe(5.5);
      expect(bands[1].type).toBe('peaking');
      expect(bands[1].enabled).toBe(true);
    });

    it('computes combined frequency response curve across given points', () => {
      const peq = new ParametricEQModule(ctx);
      const testFreqs = new Float32Array([50, 100, 1000, 10000]);
      const response = peq.getCombinedFrequencyResponse(testFreqs);

      expect(response).toBeInstanceOf(Float32Array);
      expect(response).toHaveLength(4);
      // Mock filter returns mag=1.0, 20*log10(1) = 0 dB
      for (let i = 0; i < response.length; i++) {
        expect(response[i]).toBeCloseTo(0, 1);
      }

      // When bypassed, returns all 0 dB immediately
      peq.setEnabled(false);
      const bypassedResponse = peq.getCombinedFrequencyResponse(testFreqs);
      for (let i = 0; i < bypassedResponse.length; i++) {
        expect(bypassedResponse[i]).toBe(0);
      }
    });

    it('resets bands back to factory defaults', () => {
      const peq = new ParametricEQModule(ctx);
      peq.setBand(0, { frequency: 999, gain: 12 });
      peq.resetBands();
      expect(peq.getBands()[0].frequency).toBe(DEFAULT_PARAMETRIC_BANDS[0].frequency);
      expect(peq.getBands()[0].gain).toBe(DEFAULT_PARAMETRIC_BANDS[0].gain);
    });

    it('integrates with audioStore parametric EQ actions', () => {
      const store = useAudioStore.getState();
      store.setEqMode('parametric');
      expect(useAudioStore.getState().eqMode).toBe('parametric');

      store.setParametricEqEnabled(true);
      expect(useAudioStore.getState().isParametricEqEnabled).toBe(true);

      store.applyRoomResonanceNotches(45, 58);
      const bands = useAudioStore.getState().parametricBands;
      expect(bands[0].frequency).toBe(45);
      expect(bands[0].gain).toBe(-3.5);
      expect(bands[1].frequency).toBe(58);
      expect(bands[1].gain).toBe(-3.5);

      store.resetParametricEq();
      expect(useAudioStore.getState().parametricBands[0].gain).toBe(0);
    });
  });

  describe('3. Plexamp-Style Sweet Fades & Auto-Loudness (PlaybackManager)', () => {
    it('initializes dual deck audio architecture with independent gains and analysers', () => {
      const pm = new PlaybackManager(ctx);
      expect(pm.output).toBeDefined();
      expect(pm.getActiveAudioElement()).toBeDefined();
      expect(pm.getInactiveAudioElement()).toBeDefined();
    });

    it('configures Sweet Fades duration and state in store and playback manager', () => {
      const pm = new PlaybackManager(ctx);
      pm.setSweetFades({ enabled: true, crossfadeDurationSec: 5.0 });

      const store = useAudioStore.getState();
      store.setSweetFadesEnabled(true);
      store.setSweetFadeDurationSec(4.5);
      expect(useAudioStore.getState().sweetFadesEnabled).toBe(true);
      expect(useAudioStore.getState().sweetFadeDurationSec).toBe(4.5);
    });

    it('provides accurate Auto-Loudness telemetry and clamps gain trim safely', () => {
      const pm = new PlaybackManager(ctx);
      pm.setAutoLoudnessEnabled(true);

      const initialTelemetry = pm.getAutoLoudnessTelemetry();
      expect(initialTelemetry.enabled).toBe(true);
      expect(initialTelemetry.targetLoudnessDb).toBe(-14.0);
      expect(initialTelemetry.appliedTrimDb).toBe(0.0);

      // Simulate a very loud track at -6 dB (trim should clamp to -6 dB / 0.5x)
      pm.applyAutoLoudness('track_loud_1', -6.0, 1.0);
      const loudTelemetry = pm.getAutoLoudnessTelemetry();
      expect(loudTelemetry.appliedTrimDb).toBe(-6.0);
      expect(loudTelemetry.isLeveling).toBe(true);

      // Verify cached in localStorage
      expect(localStorage.getItem('track_loudness_track_loud_1')).toBe('-6.0');

      // Simulate a quiet track at -25 dB (target -14 -> diff = +11 dB, clamps to +3.0 dB / 1.4x)
      pm.applyAutoLoudness('track_quiet_2', -25.0, 1.0);
      const quietTelemetry = pm.getAutoLoudnessTelemetry();
      expect(quietTelemetry.appliedTrimDb).toBe(3.0);
      expect(quietTelemetry.isLeveling).toBe(true);

      // When disabled, trim resets to 0.0 dB
      pm.setAutoLoudnessEnabled(false);
      const disabledTelemetry = pm.getAutoLoudnessTelemetry();
      expect(disabledTelemetry.enabled).toBe(false);
      expect(disabledTelemetry.appliedTrimDb).toBe(0.0);
    });

    it('integrates with audioStore Auto-Loudness actions', () => {
      const store = useAudioStore.getState();
      store.setAutoLoudnessEnabled(true);
      expect(useAudioStore.getState().autoLoudnessEnabled).toBe(true);

      store.setAutoLoudnessEnabled(false);
      expect(useAudioStore.getState().autoLoudnessEnabled).toBe(false);
    });
  });
});
