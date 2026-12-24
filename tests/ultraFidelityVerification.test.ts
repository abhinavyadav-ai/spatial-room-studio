import { describe, expect, it } from 'vitest';
import workletSource from '../src/audio/ultra-fidelity.worklet.js?raw';
import { fidelityProfiles } from '../src/audio/UltraFidelity';
import { audioEngine } from '../src/audio/AudioEngine';

interface WorkletInstance {
  port: {
    onmessage: ((event: { data: unknown }) => void) | null;
    postMessage: (data: unknown) => void;
  };
  messages: unknown[];
  process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
}

function createWorkletRegistry(sr: number) {
  const ctors: Record<string, new () => WorkletInstance & { port: { postMessage: (d: unknown) => void } }> = {};

  class MockAudioWorkletProcessor {
    messages: unknown[] = [];
    port: {
      onmessage: ((event: { data: unknown }) => void) | null;
      postMessage: (data: unknown) => void;
    };
    constructor() {
      this.port = {
        onmessage: null,
        postMessage: (data: unknown) => {
          this.messages.push(data);
        },
      };
    }
  }

  const registerProcessor = (name: string, ctor: typeof MockAudioWorkletProcessor) => {
    ctors[name] = ctor as unknown as new () => WorkletInstance & { port: { postMessage: (d: unknown) => void } };
  };

  const fn = new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', workletSource);
  fn(MockAudioWorkletProcessor, registerProcessor, sr);

  const create = (name: string) => {
    const inst = new ctors[name]();
    return {
      inst,
      send: (data: unknown) => inst.port.onmessage?.({ data }),
      messages: inst.messages,
    };
  };

  return { create };
}

function runBlocks(
  proc: WorkletInstance,
  left: Float32Array,
  right: Float32Array,
  blockSize = 128
): { outL: Float32Array; outR: Float32Array } {
  const outL = new Float32Array(left.length);
  const outR = new Float32Array(right.length);
  for (let offset = 0; offset < left.length; offset += blockSize) {
    const len = Math.min(blockSize, left.length - offset);
    const inL = left.subarray(offset, offset + len);
    const inR = right.subarray(offset, offset + len);
    const oL = new Float32Array(len);
    const oR = new Float32Array(len);
    proc.process([[inL, inR]], [[oL, oR]]);
    outL.set(oL, offset);
    outR.set(oR, offset);
  }
  return { outL, outR };
}

function measureToneMetrics(signal: Float32Array, sr: number, freqHz: number, startIdx = 2048) {
  const n = signal.length - startIdx;
  let sum = 0;
  for (let i = startIdx; i < signal.length; i++) sum += signal[i];
  const dc = sum / n;

  // Coherent projection at exact fundamental frequency
  const w = (2 * Math.PI * freqHz) / sr;
  let cSum = 0;
  let sSum = 0;
  for (let i = 0; i < n; i++) {
    const x = signal[startIdx + i] - dc;
    cSum += x * Math.cos(w * i);
    sSum += x * Math.sin(w * i);
  }
  const a = (2 * cSum) / n;
  const b = (2 * sSum) / n;

  let sigPower = 0;
  let noisePower = 0;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const x = signal[startIdx + i] - dc;
    const fund = a * Math.cos(w * i) + b * Math.sin(w * i);
    const err = x - fund;
    sigPower += fund * fund;
    noisePower += err * err;
    const abs = Math.abs(signal[startIdx + i]);
    if (abs > peak) peak = abs;
  }
  const thdPlusNDb = 10 * Math.log10(Math.max(1e-16, noisePower / Math.max(1e-16, sigPower)));
  return { dc, peak, thdPlusNDb, snrDb: -thdPlusNDb };
}

describe('Phase 17 Ultra Fidelity X Objective DSP Verification', () => {
  it('handles digital silence with zero energy, zero NaN/Inf, and zero DC offset', () => {
    const reg = createWorkletRegistry(48000);
    const { inst: fx, send: sendFx } = reg.create('ultra-fidelity-x');
    const { inst: lim } = reg.create('ultra-fidelity-output');
    sendFx({ ...fidelityProfiles['AUDIOPHILE X'], intensity: 0.8, restoration: true, speakerFloor: 55, bypass: false });

    const silence = new Float32Array(24000);
    const s1 = runBlocks(fx, silence, silence);
    const s2 = runBlocks(lim, s1.outL, s1.outR);

    for (let i = 0; i < s2.outL.length; i++) {
      expect(Number.isFinite(s2.outL[i])).toBe(true);
      expect(Number.isFinite(s2.outR[i])).toBe(true);
      expect(s2.outL[i]).toBe(0);
      expect(s2.outR[i]).toBe(0);
    }
  });

  it('maintains bit-exact unity passthrough in PURE FIDELITY / bypassed protection mode', () => {
    const reg = createWorkletRegistry(96000);
    const { inst: fx, send: sendFx } = reg.create('ultra-fidelity-x');
    const { inst: lim, send: sendLim } = reg.create('ultra-fidelity-output');

    sendFx({ ...fidelityProfiles['PURE FIDELITY'], intensity: 0, restoration: false, speakerFloor: 55, bypass: true });
    sendLim(true); // Bit-perfect bypassed protection

    const len = 8192;
    const inL = new Float32Array(len);
    const inR = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      inL[i] = Math.sin((2 * Math.PI * 997 * i) / 96000) * 0.7;
      inR[i] = Math.cos((2 * Math.PI * 1500 * i) / 96000) * 0.5;
    }

    const s1 = runBlocks(fx, inL, inR);
    const s2 = runBlocks(lim, s1.outL, s1.outR);

    let maxErr = 0;
    for (let i = 0; i < len; i++) {
      maxErr = Math.max(maxErr, Math.abs(s2.outL[i] - inL[i]), Math.abs(s2.outR[i] - inR[i]));
    }
    expect(maxErr).toBe(0);
  });

  it('achieves clean THD+N and SNR on 1 kHz pure sine wave in PURE FIDELITY and STUDIO REFERENCE', () => {
    const sr = 48000;
    // 1. PURE FIDELITY: mathematically Float32-clean (>130 dB SNR)
    {
      const reg = createWorkletRegistry(sr);
      const { inst: fx, send: sendFx } = reg.create('ultra-fidelity-x');
      sendFx({
        ...fidelityProfiles['PURE FIDELITY'],
        intensity: 0,
        restoration: false,
        speakerFloor: 55,
        bypass: true,
      });

      const len = 24000;
      const tone = new Float32Array(len);
      for (let i = 0; i < len; i++) tone[i] = 0.25 * Math.sin((2 * Math.PI * 1000 * i) / sr);

      const { outL } = runBlocks(fx, tone, tone);
      const metrics = measureToneMetrics(outL, sr, 1000, 9600);
      expect(Math.abs(metrics.dc)).toBeLessThan(1e-6);
      expect(metrics.snrDb).toBeGreaterThan(120);
      expect(metrics.thdPlusNDb).toBeLessThan(-120);
    }

    // 2. STUDIO REFERENCE (after envelope settle): clean low-distortion linear-filtered pass
    {
      const reg = createWorkletRegistry(sr);
      const { inst: fx, send: sendFx } = reg.create('ultra-fidelity-x');
      sendFx({
        ...fidelityProfiles['STUDIO REFERENCE'],
        intensity: 0.65,
        restoration: false,
        speakerFloor: 55,
        bypass: false,
      });

      const len = 120000; // 2.5s settle (>5x 450ms RMS time constant)
      const tone = new Float32Array(len);
      for (let i = 0; i < len; i++) tone[i] = 0.25 * Math.sin((2 * Math.PI * 1000 * i) / sr);

      const { outL } = runBlocks(fx, tone, tone);
      const metrics = measureToneMetrics(outL, sr, 1000, 96000);
      expect(Math.abs(metrics.dc)).toBeLessThan(1e-6);
      expect(metrics.snrDb).toBeGreaterThan(95);
      expect(metrics.thdPlusNDb).toBeLessThan(-95);
    }
  });

  it('prevents digital clipping and catches inter-sample true peaks near -1.0 dBTP ceiling', () => {
    const sr = 48000;
    const reg = createWorkletRegistry(sr);
    const { inst: lim, messages } = reg.create('ultra-fidelity-output');

    // Pattern [+0.95, +0.95, -0.95, -0.95] at Fs/4 creates ~1.34 (+2.5 dBTP) inter-sample peak!
    const len = 24576;
    const interSampleHot = new Float32Array(len);
    const pattern = [0.95, 0.95, -0.95, -0.95];
    for (let i = 0; i < len; i++) {
      interSampleHot[i] = pattern[i % 4];
    }

    const { outL, outR } = runBlocks(lim, interSampleHot, interSampleHot);
    const lastReport = messages[messages.length - 1] as {
      inputPeak: number;
      gain: number;
      postOvers: number;
      dcOffset: number;
    };

    expect(lastReport).toBeDefined();
    expect(lastReport.inputPeak).toBeGreaterThan(1.1); // Inter-sample peak detected!
    expect(lastReport.gain).toBeLessThan(0.85);
    expect(Math.abs(lastReport.dcOffset)).toBeLessThan(1e-4);

    // Steady state after initial lookahead fill must strictly stay <= -1.0 dBTP (<= 0.892) and never clip > 1.0
    const targetCeiling = Math.pow(10, -1.0 / 20);
    for (let i = 512; i < len; i++) {
      expect(Math.abs(outL[i])).toBeLessThanOrEqual(targetCeiling);
      expect(Math.abs(outR[i])).toBeLessThanOrEqual(targetCeiling);
    }
  });

  it('scrubs NaN and Infinity faults immediately without corrupting downstream samples', () => {
    const reg = createWorkletRegistry(48000);
    const { inst: fx, send: sendFx } = reg.create('ultra-fidelity-x');
    const { inst: lim } = reg.create('ultra-fidelity-output');
    sendFx({ ...fidelityProfiles['AUDIOPHILE X'], intensity: 0.7, restoration: true, speakerFloor: 55, bypass: false });

    const len = 4096;
    const inL = new Float32Array(len);
    const inR = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      inL[i] = 0.2 * Math.sin((2 * Math.PI * 440 * i) / 48000);
      inR[i] = inL[i];
    }
    inL[300] = Number.NaN;
    inR[301] = Number.POSITIVE_INFINITY;
    inL[302] = Number.NEGATIVE_INFINITY;

    const s1 = runBlocks(fx, inL, inR);
    const s2 = runBlocks(lim, s1.outL, s1.outR);

    for (let i = 0; i < len; i++) {
      expect(Number.isFinite(s2.outL[i])).toBe(true);
      expect(Number.isFinite(s2.outR[i])).toBe(true);
      expect(Math.abs(s2.outL[i])).toBeLessThanOrEqual(1.0);
    }
  });

  it('measures stereo phase correlation accurately for mono (+1) and inverted polarity (-1)', () => {
    const sr = 48000;
    const len = 30000;
    const monoL = new Float32Array(len);
    const invR = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const v = 0.3 * Math.sin((2 * Math.PI * 500 * i) / sr);
      monoL[i] = v;
      invR[i] = -v;
    }

    const regMono = createWorkletRegistry(sr);
    const m1 = regMono.create('ultra-fidelity-x');
    m1.send({ ...fidelityProfiles['AUDIOPHILE X'], intensity: 0.5, restoration: false, speakerFloor: 55, bypass: false });
    runBlocks(m1.inst, monoL, monoL);
    expect(Number(m1.messages[m1.messages.length - 1])).toBeGreaterThan(0.99);

    const regInv = createWorkletRegistry(sr);
    const m2 = regInv.create('ultra-fidelity-x');
    m2.send({ ...fidelityProfiles['AUDIOPHILE X'], intensity: 0.5, restoration: false, speakerFloor: 55, bypass: false });
    runBlocks(m2.inst, monoL, invR);
    expect(Number(m2.messages[m2.messages.length - 1])).toBeLessThan(-0.99);
  });

  it('stays numerically stable across all Hi-Res sample rates (44.1 to 192 kHz) and preserves transients', () => {
    const rates = [44100, 48000, 88200, 96000, 176400, 192000];
    for (const sr of rates) {
      const reg = createWorkletRegistry(sr);
      const { inst: fx, send: sendFx } = reg.create('ultra-fidelity-x');
      const { inst: lim } = reg.create('ultra-fidelity-output');
      sendFx({ ...fidelityProfiles['CRYSTAL VOICE'], intensity: 0.65, restoration: false, speakerFloor: 65, bypass: false });

      const len = 4096;
      const inL = new Float32Array(len);
      // Dirac impulse + damped log sweep energy
      inL[512] = 0.5;
      for (let i = 1000; i < len; i++) {
        inL[i] = 0.15 * Math.sin((2 * Math.PI * (200 + i * 0.5) * i) / sr);
      }
      const s1 = runBlocks(fx, inL, inL);
      const s2 = runBlocks(lim, s1.outL, s1.outR);

      // Peak of Dirac impulse delayed by 32-sample lookahead stays strong (transient preserved)
      let impulsePeak = 0;
      for (let i = 512; i < 580; i++) {
        impulsePeak = Math.max(impulsePeak, Math.abs(s2.outL[i]));
      }
      expect(impulsePeak).toBeGreaterThan(0.45);
      for (let i = 0; i < len; i++) {
        expect(Number.isFinite(s2.outL[i])).toBe(true);
      }
    }
  });

  it('reports honest bit-perfect and resampling provenance telemetry without fabrication', () => {
    audioEngine.setActiveSourceMetadata({
      title: 'HiRes Test Track',
      codec: 'FLAC',
      sampleRate: 96000,
      bitDepth: 24,
      channels: 2,
      isLossless: true,
    });

    const telemetry = audioEngine.getAudiophileTelemetry();
    expect(telemetry.sourceCodec).toBe('FLAC');
    expect(telemetry.sourceBitDepth).toBe(24);
    expect(telemetry.sourceSampleRate).toBe(96000);
    expect(telemetry.isSourceLossless).toBe(true);
    expect(telemetry.processingFormat).toBe('Float32');
    // Standard WebAudio shared mixer path must NOT fake a Bit-Perfect Verified badge
    expect(telemetry.bitPerfectVerified).toBe(false);
    // If context sampleRate !== 96000, resamplingActive must honestly reflect it
    expect(telemetry.resamplingActive).toBe(telemetry.processingSampleRate !== 96000);
  });
});
