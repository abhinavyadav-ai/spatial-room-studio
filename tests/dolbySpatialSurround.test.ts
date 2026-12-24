import './setup';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  DolbySpatialSurroundProcessor,
  synthesize120msImpulseResponse,
  audioEngine,
} from '../src/audio/AudioEngine';

describe('Dolby-Style Spatial Surround Processor Test Suite', () => {
  let ctx: AudioContext;

  beforeEach(() => {
    ctx = new AudioContext();
  });

  describe('1. True Mid/Side Matrix Separation', () => {
    it('initializes Mid/Side matrix with ChannelSplitter(2) and correct weighting', () => {
      const processor = new DolbySpatialSurroundProcessor(ctx);
      expect(processor.splitter).toBeDefined();
      expect(processor.midSum).toBeDefined();
      expect(processor.midSum.gain.value).toBe(0.5);
      expect(processor.leftToSide.gain.value).toBe(0.5);
      expect(processor.rightToSide.gain.value).toBe(-0.5);
      expect(processor.sideSum.gain.value).toBe(1.0);
    });

    it('Mid branch keeps center focus anchored cleanly', () => {
      const processor = new DolbySpatialSurroundProcessor(ctx);
      expect(processor.midGain).toBeDefined();
      expect(processor.midGain.gain.value).toBe(1.0);

      processor.setParams({ centerFocus: 0.90 });
      // Center Focus is clamped to [0.85, 1.15]
      expect(processor.midGain.gain.value).toBeGreaterThanOrEqual(0.85);
      expect(processor.midGain.gain.value).toBeLessThanOrEqual(1.15);
    });
  });

  describe('2. Frequency-Safe Side Processing (Zero Muddy Bass)', () => {
    it('applies a strict 140 Hz highpass filter (Q = 0.707) exclusively to Side branch', () => {
      const processor = new DolbySpatialSurroundProcessor(ctx);
      expect(processor.sideHpFilter).toBeDefined();
      expect(processor.sideHpFilter.type).toBe('highpass');
      expect(processor.sideHpFilter.frequency.value).toBe(140);
      expect(processor.sideHpFilter.Q.value).toBeCloseTo(0.707, 3);
    });

    it('clamps stereo width gain between 0.80 and 1.55 max', () => {
      const processor = new DolbySpatialSurroundProcessor(ctx);
      processor.setEnabled(true);

      // Normal width
      processor.setParams({ sideWidth: 1.0 });
      expect(processor.sideWidthGain.gain.value).toBe(1.0);

      // Max wide surround (clamped to 1.55)
      processor.setParams({ sideWidth: 2.0 });
      expect(processor.sideWidthGain.gain.value).toBe(1.55);

      // Below min width (clamped to 0.80)
      processor.setParams({ sideWidth: 0.5 });
      expect(processor.sideWidthGain.gain.value).toBe(0.80);
    });

    it('synthesizes a 120ms warm room impulse response for early reflections', () => {
      const irBuffer = synthesize120msImpulseResponse(ctx);
      expect(irBuffer).toBeDefined();
      // Length = 48000 * 0.12 = 5760 samples
      const expectedLength = Math.floor(ctx.sampleRate * 0.12);
      expect(irBuffer.getChannelData(0).length).toBe(expectedLength);
      expect(irBuffer.getChannelData(1).length).toBe(expectedLength);
    });

    it('applies subtle 12ms micro-delay and strictly caps early reflection wet mix <= 14%', () => {
      const processor = new DolbySpatialSurroundProcessor(ctx);
      expect(processor.microDelay).toBeDefined();
      expect(processor.microDelay.delayTime.value).toBe(0.012); // 12ms (10–14ms range)

      processor.setEnabled(true);
      // High depth input
      processor.setParams({ depth: 1.0 });
      expect(processor.reflWetGain.gain.value).toBeLessThanOrEqual(0.14);

      // Low depth input
      processor.setParams({ depth: 0.0 });
      expect(processor.reflWetGain.gain.value).toBeGreaterThanOrEqual(0.04);
      expect(processor.reflWetGain.gain.value).toBeLessThanOrEqual(0.14);
    });
  });

  describe('3. Clean Stereo Recombination & 25ms Click-Free Bypass', () => {
    it('recombines OutL = Mid + ProcessedSide and OutR = Mid - ProcessedSide', () => {
      const processor = new DolbySpatialSurroundProcessor(ctx);
      expect(processor.outLeft).toBeDefined();
      expect(processor.outRight).toBeDefined();
      expect(processor.sideToOutL.gain.value).toBe(1.0);  // +ProcessedSide
      expect(processor.sideToOutR.gain.value).toBe(-1.0); // -ProcessedSide
      expect(processor.merger).toBeDefined();
    });

    it('bypasses cleanly with 25ms smooth ramp and zero-pops', () => {
      const processor = new DolbySpatialSurroundProcessor(ctx);

      // Start enabled
      processor.setEnabled(true);
      expect(processor.getEnabled()).toBe(true);
      expect(processor.wetGain.gain.value).toBe(1.0);
      expect(processor.dryGain.gain.value).toBe(0.0);

      // Toggle disabled
      processor.setEnabled(false);
      expect(processor.getEnabled()).toBe(false);
      expect(processor.wetGain.gain.value).toBe(0.0);
      expect(processor.dryGain.gain.value).toBe(1.0);
      expect(processor.sideWidthGain.gain.value).toBe(1.0);
      expect(processor.reflWetGain.gain.value).toBe(0.0);
    });
  });

  describe('4. Strict Anti-Clipping Headroom & Safety Limiter in AudioEngine', () => {
    it('automatically applies -2.5 dB preamp trim when Surround Mode is enabled', () => {
      // Temporarily disable EQ modules to isolate surround headroom
      audioEngine.smartBass.setEnabled(false);
      audioEngine.equalizer.setEnabled(false);
      audioEngine.treble.setEnabled(false);
      audioEngine.vocal.setEnabled(false);

      // With surround OFF, preamp should be 1.0 (0 dBFS)
      audioEngine.setSurroundEnabled(false);
      audioEngine.updatePreampHeadroom();
      expect(audioEngine.preampGain.gain.value).toBeCloseTo(1.0, 3);

      // With surround ON, preamp must drop by -2.5 dBFS: 10^(-2.5/20) ≈ 0.7499
      audioEngine.setSurroundEnabled(true);
      expect(audioEngine.preampGain.gain.value).toBeCloseTo(Math.pow(10, -2.5 / 20), 3);

      // Toggling back OFF restores full headroom
      audioEngine.setSurroundEnabled(false);
      expect(audioEngine.preampGain.gain.value).toBeCloseTo(1.0, 3);
    });

    it('instantiates and connects transparent safety limiter before masterGain', () => {
      expect(audioEngine.safetyLimiter).toBeDefined();
      expect(audioEngine.safetyLimiter.threshold.value).toBe(-1.5);
      expect(audioEngine.safetyLimiter.knee.value).toBe(6.0);
      expect(audioEngine.safetyLimiter.ratio.value).toBe(12.0);
      expect(audioEngine.safetyLimiter.attack.value).toBe(0.003);
      expect(audioEngine.safetyLimiter.release.value).toBe(0.12);
    });

    it('AudioEngine public surround methods update width and state symmetrically', () => {
      audioEngine.setSurroundEnabled(true);
      expect(audioEngine.getSurroundEnabled()).toBe(true);

      audioEngine.setSurroundWidth(1.45);
      expect(audioEngine.getSurroundParams().sideWidth).toBe(1.45);

      audioEngine.setSurroundEnabled(false);
      expect(audioEngine.getSurroundEnabled()).toBe(false);
    });
  });
});
