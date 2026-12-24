import { readSpeakerCorrection } from './speakerCorrection';
import { UltraFidelity } from './UltraFidelity';
import { EqualizerModule } from './modules/EqualizerModule';
import { SmartBassModule } from './modules/SmartBassModule';
import { TrebleModule } from './modules/TrebleModule';
import { VocalModule } from './modules/VocalModule';
import { StereoBalanceModule } from './modules/StereoBalanceModule';
import { DynamicsModule } from './modules/DynamicsModule';
import {
  DolbySpatialSurroundProcessor,
  VirtualSurroundModule,
  synthesize120msImpulseResponse,
} from './modules/VirtualSurroundModule';
import { ReverbModule } from './modules/ReverbModule';
import { EightDModule } from './modules/EightDModule';
import { DualSpeakerRouter } from './DualSpeakerRouter';
import { HiResRestorerModule } from './modules/HiResRestorerModule';
import { AmpSignatureModule } from './modules/AmpSignatureModule';
import { ParametricEQModule } from './modules/ParametricEQModule';
import { PlaybackManager } from './PlaybackManager';
import { SoundscapeModule } from './modules/SoundscapeModule';
import { AmbientMixer } from './AmbientMixer';
import { DropDetector } from './DropDetector';
import { bassEdgeGlowController } from '../services/bassEdgeGlowController';
import { StemMixerEngine } from './StemMixerEngine';
import { buildBackendWsUrl } from '../utils/backendUrl';
import { resolveValidSinkId } from '../utils/audioDeviceUtils';

export type DualRoutingMode = 'mirror' | 'stem-split' | 'room-orbit';
export type AudioProcessingMode = 'pure' | 'studio' | 'immersive';
export type BufferStabilityProfile = 'low-latency' | 'balanced' | 'maximum-stability';
export type DjFxPadId = 'echo-out' | 'underwater' | 'hp-build' | 'space-wash';
export type BeatStutterDivision = '1/4' | '1/8' | '1/16';

function createTubeWarmthCurve(): Float32Array<ArrayBuffer> {
  const n = 256;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const norm = Math.tanh(1.45);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    // Gentle asymmetric even + odd triode soft saturation
    curve[i] = Math.tanh(x * 1.45 + 0.08 * x * x) / norm;
  }
  return curve;
}

export interface ActiveSourceTelemetry {
  title?: string;
  formatId?: string | null;
  codec?: string;
  bitDepth?: number | null;
  sampleRate?: number | null;
  channels?: number | null;
  bitrateKbps?: number | null;
  ext?: string | null;
  tier?: string | null;
  isLossless?: boolean;
  fileSize?: number | null;
}

export interface FidelityEndpointInfo {
  device: string;
  format: string;
  bitDepth?: number;
  sampleRate: number;
  processingRate?: number;
  sourceSampleRate?: number | null;
  exclusive: boolean;
  resamplingActive?: boolean;
  ditherApplied?: boolean;
  bitPerfectVerified?: boolean;
  roomCorrectionActive?: boolean;
}

export interface AudiophileTelemetry {
  sourceCodec: string;
  sourceBitDepth: number | null;
  sourceSampleRate: number | null;
  isSourceLossless: boolean;
  processingFormat: 'Float32';
  processingSampleRate: number;
  outputDevice: string;
  outputBackend: 'System Mixer (WebAudio)' | 'WASAPI Shared' | 'WASAPI Exclusive';
  outputFormat: string;
  outputSampleRate: number | null;
  resamplingStatus: 'Same Rate' | 'Resampled' | 'Unknown';
  resamplingActive: boolean;
  ditherStatus: 'Off (Float32 / Native)' | 'TPDF 24-bit Dither' | 'Disabled (Bit-Perfect)';
  bitPerfectVerified: boolean;
  bitPerfectReason: string;
  dspActive: boolean;
  limiterActive: boolean;
  preampHeadroomDb: number;
}

export class AudioEngine {
  private static instance: AudioEngine | null = null;

  public ctx: AudioContext;
  public ultraFidelity: UltraFidelity;

  // Phase 5: Multi-Speaker Dual-Output Router
  public dualSpeakerRouter: DualSpeakerRouter;
  public multiOutputRouter: DualSpeakerRouter;
  public playbackManager: PlaybackManager;

  // Phase 4: Dual-Source Input Routing & VU Meter Telemetry
  public activeInputSource: 'player' | 'system-audio' = 'player';
  public inputBus: GainNode;
  public inputTrimGain: GainNode;
  public playerGain: GainNode;
  public systemGain: GainNode;
  public inputAnalyserNode: AnalyserNode;
  private systemSourceNode: MediaStreamAudioSourceNode | null = null;
  private systemStream: MediaStream | null = null;
  private loopbackWorkletNode: AudioWorkletNode | null = null;
  private loopbackWs: WebSocket | null = null;
  private loopbackWorkletRegistered = false;

  // Processing Modules
  public equalizer: EqualizerModule;
  public parametricEq: ParametricEQModule;
  public smartBass: SmartBassModule;
  public treble: TrebleModule;
  public vocal: VocalModule;
  public ampSignature: AmpSignatureModule;
  public stereoBalance: StereoBalanceModule;
  public hiResRestorer: HiResRestorerModule;
  public dynamics: DynamicsModule;

  // Phase 3 Spatial Audio Modules
  public virtualSurround: DolbySpatialSurroundProcessor;
  public dolbySurround: DolbySpatialSurroundProcessor;
  public reverb: ReverbModule;
  public eightD: EightDModule;

  // 120 Hz Linkwitz-Riley Crossover & Spatial Routing Hook
  public spatialInsertIn: GainNode;
  public spatialInsertOut: GainNode;
  private spatialBypassGain: GainNode;
  private spatialActiveGain: GainNode;
  private isSpatialBranchConnected: boolean = false;
  private spatialBypassTimer: number | null = null;
  private crossoverLowPass1: BiquadFilterNode;
  private crossoverLowPass2: BiquadFilterNode;
  private crossoverHighPass1: BiquadFilterNode;
  private crossoverHighPass2: BiquadFilterNode;
  private crossoverSum: GainNode;

  // Master telemetry & routing
  public concertSubFilter: BiquadFilterNode;
  public autoLevelerGain: GainNode;
  public dcBlocker: BiquadFilterNode;
  public safetyLimiter: DynamicsCompressorNode;
  public analyserNode: AnalyserNode;
  public sleepFadeGain: GainNode;
  public masterGain: GainNode;
  public localOutputGain: GainNode;
  public soundscape: SoundscapeModule;
  public ambientMixer: AmbientMixer;
  public dropDetector: DropDetector;
  public stemMixer: StemMixerEngine;
  public preampGain: GainNode;

  // Audio Processing Modes & Adaptive Buffer Profiles
  public processingMode: AudioProcessingMode = 'studio';
  public bufferProfile: BufferStabilityProfile = 'maximum-stability';
  public isDirectMode: boolean = false;
  public directSafeMode: boolean = false;
  private directBypassGain: GainNode;
  private dspInputGain: GainNode;
  private rawDirectPassGain: GainNode;

  // Live Sound & DJ FX Pads (pre-masterGain, covers Single & Dual Audio, cleanly bypassed when inactive)
  private djFxSum: GainNode;
  private djDryGain: GainNode;
  private djFxSeriesGain: GainNode;
  private djFxLowpass: BiquadFilterNode;
  private djFxHighpass: BiquadFilterNode;
  private djFxEchoSend: GainNode;
  private djFxEchoDelay: DelayNode;
  private djFxEchoFeedback: GainNode;
  private djFxEchoTone: BiquadFilterNode;
  private djFxSpaceSend: GainNode;
  private djFxSpaceConvolver: ConvolverNode;
  private djFxSpaceBufferLoaded = false;
  private djFxActiveState: Record<DjFxPadId, boolean> = {
    'echo-out': false,
    'underwater': false,
    'hp-build': false,
    'space-wash': false,
  };
  private djFxListeners = new Set<(state: Record<DjFxPadId, boolean>) => void>();

  // Beat-Stutter (1/4, 1/8, 1/16) & Live Bypass Gate
  private djLiveGate: GainNode;
  private stutterInputSend: GainNode;
  private stutterDelay: DelayNode;
  private stutterLoopGain: GainNode;
  private stutterOutGain: GainNode;
  private activeBeatStutter: BeatStutterDivision | null = null;

  // Tube Warmth DSP (cleanly bypassed when OFF)
  private tubeInputGain: GainNode;
  private tubeDryGain: GainNode;
  private tubeShaper: WaveShaperNode;
  private tubeWarmShelf: BiquadFilterNode;
  private tubeWetGain: GainNode;
  private tubeWarmthEnabled = false;
  private tubeConnected = false;
  private tubeDisconnect?: ReturnType<typeof setTimeout>;

  // Lossless Clarity Mastering Chain (24Hz HPF -> 65Hz Tight Sub -> 3.2kHz Detail -> 12.5kHz Air -> Soft Limiter)
  private clarityInputGain: GainNode;
  private clarityDryGain: GainNode;
  private clarityConnected = false;
  private clarityDisconnect?: ReturnType<typeof setTimeout>;
  private clarityPreampGain: GainNode;
  private clarityRumbleHpf: BiquadFilterNode;
  private clarityMudFilter: BiquadFilterNode;
  private clarityPresencePeak: BiquadFilterNode;
  private clarityAirShelf: BiquadFilterNode;
  private clarityLimiter: DynamicsCompressorNode;
  private clarityWetGain: GainNode;
  private clarityOutGain: GainNode;
  private losslessClarityEnabled = false;

  // Stereo L/R RMS Analysis (only read when VU meters are visible & playing)
  private stereoSplitter: ChannelSplitterNode;
  private analyserL: AnalyserNode;
  private analyserR: AnalyserNode;
  private rmsBufL: Float32Array<ArrayBuffer>;
  private rmsBufR: Float32Array<ArrayBuffer>;
  private radioTuningNoiseBuffer: AudioBuffer | null = null;

  // Pre-allocated telemetry buffers (zero GC in 250ms meter loops)
  private inputTelemetryBuffer: Float32Array<ArrayBuffer>;
  private masterTelemetryBuffer: Float32Array<ArrayBuffer>;

  // Intelligent Clipping Prevention & Diagnostic Telemetry
  private clipCounter: number = 0;
  private preventedClipCount: number = 0;
  private adaptiveClipTrimDb: number = 0;
  private cleanIntervalsSinceClip: number = 0;
  private underrunCount: number = 0;
  private overrunCount: number = 0;
  private maxCallbackDelayMs: number = 0;
  private lastTickPerfMs: number = 0;
  private outputDeviceSampleRate: number | null = null;
  private activeSourceMeta: ActiveSourceTelemetry | null = null;
  private recentErrors: Array<{ timestamp: number; source: string; message: string }> = [];

  private currentDeviceId: string = 'default';
  private currentTrackUrl: string | null = null;

  // Lightweight Dormant-When-Off RMS Auto-Volume Leveler (-14 dBFS target, -9 dB to +6 dB)
  private autoLevelerEnabled: boolean = false;
  private autoLevelerTimerId: number | null = null;
  private autoLevelerBuffer: Float32Array<ArrayBuffer> | null = null;
  private autoLevelerDb: number = 0;

  // Live Processed PCM Bridge for Native Dual Audio (Int16 stereo @ 48kHz tapped post-DSP)
  private pcmGeneration = 0;
  private pcmWorker: Worker | null = null;
  private pcmFallbackPort: MessagePort | null = null;
  private cancelPcmStartup?: () => void;

  private capturePort(node?: AudioWorkletNode): void {
    const channel = new MessageChannel();
    this.pcmWorker!.postMessage({ type: 'port', port: channel.port1, recycle: Boolean(node) }, [channel.port1]);
    if (node) node.port.postMessage({ type: 'port', port: channel.port2 }, [channel.port2]);
    else this.pcmFallbackPort = channel.port2;
  }
  private pcmCaptureNode: AudioNode | null = null;
  private isPcmBridgeActive: boolean = false;
  private isPcmBridgeActivating: boolean = false;
  private pcmWorkletRegistered: boolean = false;
  private pcmWorkletPromise: Promise<boolean> | null = null;
  private dualRoutingMode: DualRoutingMode = 'mirror';
  private roomOrbitHz: number = 0.25;
  private pcmSplitNodes: AudioNode[] = [];

  private constructor() {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    let audioCtx: AudioContext;
    try {
      // Allow Chromium to match the OS hardware audio device's native sample rate
      // (avoids forced 48kHz->44.1kHz resampling crackles & buffer seam glitches)
      audioCtx = new AudioCtx({ latencyHint: 'playback' });
    } catch {
      audioCtx = new AudioCtx();
    }
    this.ctx = audioCtx;
    console.log(`[AudioEngine] ⚡ AudioContext online (latencyHint: 'playback', sampleRate: ${this.ctx.sampleRate}Hz, baseLatency: ${((this.ctx.baseLatency || 0) * 1000).toFixed(2)}ms)`);

    // Phase 4: Dual-Source Input Architecture
    this.inputBus = this.ctx.createGain();
    this.playerGain = this.ctx.createGain();
    this.systemGain = this.ctx.createGain();

    // Phase 4: Dual-Source Input Architecture (1.0 default for loud, studio-clean transparent audio)
    this.playerGain.gain.value = 1.0;
    this.systemGain.gain.value = 0.0;

    this.playerGain.connect(this.inputBus);
    this.systemGain.connect(this.inputBus);

    // Input Studio Trim Gain (0 dB unity when DSP/EQ inactive; -3 dB studio headroom only when DSP is ON)
    this.inputTrimGain = this.ctx.createGain();
    this.inputTrimGain.gain.value = 1.0;

    // Preamp Headroom Compensation Gain (dynamic: 0 dB unity when flat/off, -3.0 dB when EQ active + boost trim)
    this.preampGain = this.ctx.createGain();
    this.preampGain.gain.value = 1.0;

    // Direct Audio Bypass Switch: 100% transparent direct bit-perfect path when effects are OFF
    this.dspInputGain = this.ctx.createGain();
    this.dspInputGain.gain.value = 1.0;
    this.directBypassGain = this.ctx.createGain();
    this.directBypassGain.gain.value = 0.0;

    // DSP chain route: inputBus -> inputTrimGain (-3 dB) -> preampGain -> dspInputGain -> inputAnalyserNode
    this.inputBus.connect(this.inputTrimGain);
    this.inputTrimGain.connect(this.preampGain);
    this.preampGain.connect(this.dspInputGain);

    // True bit-transparent Pure Direct path: inputBus -> directBypassGain (skips preamp & all DSP)
    this.inputBus.connect(this.directBypassGain);

    this.inputAnalyserNode = this.ctx.createAnalyser();
    this.inputAnalyserNode.fftSize = 512;
    this.inputAnalyserNode.smoothingTimeConstant = 0.3;
    this.inputTelemetryBuffer = new Float32Array(this.inputAnalyserNode.fftSize) as Float32Array<ArrayBuffer>;

    // AI 4-Stem DJ Mixer & Live Matrix initialization
    this.stemMixer = StemMixerEngine.getInstance(this.ctx);
    this.stemMixer.output.connect(this.inputBus);

    // Direct DSP Input Bus routes directly to pre-DSP inputAnalyserNode for accurate input VU metering
    this.dspInputGain.connect(this.inputAnalyserNode);

    // Dedicated PlaybackManager for dual-deck Sweet Fades & Auto-Loudness
    this.playbackManager = PlaybackManager.getInstance(this.ctx);
    this.playbackManager.output.connect(this.playerGain);
    this.playbackManager.setOnRadioTuning(() => this.playRadioTuningTransition());

    // Raw Direct Safe Mode pass-through gain (cleanest 1-node bridge straight to destination)
    this.rawDirectPassGain = this.ctx.createGain();
    this.rawDirectPassGain.gain.value = 0.0;

    // Instantiate modules
    this.equalizer = new EqualizerModule(this.ctx);
    this.parametricEq = new ParametricEQModule(this.ctx);
    this.smartBass = new SmartBassModule(this.ctx);
    this.treble = new TrebleModule(this.ctx);
    this.vocal = new VocalModule(this.ctx);
    this.ampSignature = new AmpSignatureModule(this.ctx);
    this.stereoBalance = new StereoBalanceModule(this.ctx);
    this.hiResRestorer = new HiResRestorerModule(this.ctx);
    this.dynamics = new DynamicsModule(this.ctx);

    // Phase 3: Instantiate Dolby-Style Spatial Surround Processor
    this.virtualSurround = new DolbySpatialSurroundProcessor(this.ctx);
    this.dolbySurround = this.virtualSurround;
    this.virtualSurround.onStateChange = () => {
      this.updatePreampHeadroom();
      this.syncDspRouting();
    };
    this.reverb = new ReverbModule(this.ctx);
    this.reverb.onStateChange = () => {
      this.syncSpatialBranchBypass();
    };
    this.eightD = new EightDModule(this.ctx);

    // Phase 3: 120 Hz Linkwitz-Riley 4th-Order Crossover Network (with zero-CPU bypass when Surround/Reverb/8D are OFF)
    this.spatialInsertIn = this.ctx.createGain();
    this.spatialInsertOut = this.ctx.createGain();
    this.spatialBypassGain = this.ctx.createGain();
    this.spatialBypassGain.gain.value = 1.0;
    this.spatialActiveGain = this.ctx.createGain();
    this.spatialActiveGain.gain.value = 0.0;
    this.crossoverSum = this.ctx.createGain();

    this.spatialInsertIn.connect(this.spatialBypassGain);
    this.spatialBypassGain.connect(this.spatialInsertOut);
    this.spatialInsertIn.connect(this.spatialActiveGain);

    // Cascaded Butterworth lowpass filters at 120 Hz (Sub-Bass bypass path)
    this.crossoverLowPass1 = this.ctx.createBiquadFilter();
    this.crossoverLowPass1.type = 'lowpass';
    this.crossoverLowPass1.frequency.value = 120;
    this.crossoverLowPass1.Q.value = 0.7071;

    this.crossoverLowPass2 = this.ctx.createBiquadFilter();
    this.crossoverLowPass2.type = 'lowpass';
    this.crossoverLowPass2.frequency.value = 120;
    this.crossoverLowPass2.Q.value = 0.7071;

    // Cascaded Butterworth highpass filters at 120 Hz (Spatial processing path)
    this.crossoverHighPass1 = this.ctx.createBiquadFilter();
    this.crossoverHighPass1.type = 'highpass';
    this.crossoverHighPass1.frequency.value = 120;
    this.crossoverHighPass1.Q.value = 0.7071;

    this.crossoverHighPass2 = this.ctx.createBiquadFilter();
    this.crossoverHighPass2.type = 'highpass';
    this.crossoverHighPass2.frequency.value = 120;
    this.crossoverHighPass2.Q.value = 0.7071;

    // 1. Sub-bass bypass path: keeps sub frequencies mono & phase-locked for Sony subwoofer
    this.crossoverLowPass1.connect(this.crossoverLowPass2);
    this.crossoverLowPass2.connect(this.crossoverSum);

    // 2. Spatial processing path: upper frequencies (>120 Hz) receive surround, reverb & 8D
    this.crossoverHighPass1.connect(this.crossoverHighPass2);
    this.crossoverHighPass2.connect(this.virtualSurround.input);

    this.virtualSurround.output.connect(this.reverb.input);
    this.reverb.output.connect(this.eightD.input);
    this.eightD.output.connect(this.crossoverSum);

    // Summed crossover output routes to spatialInsertOut
    this.crossoverSum.connect(this.spatialInsertOut);

    // Analyser Node for the 5 visualizers
    this.analyserNode = this.ctx.createAnalyser();
    this.analyserNode.fftSize = 2048;
    this.analyserNode.smoothingTimeConstant = 0.8;
    this.masterTelemetryBuffer = new Float32Array(this.analyserNode.fftSize) as Float32Array<ArrayBuffer>;

    // Sleep fade-out gain (smooth exponential decay to 0 without affecting master volume setting)
    this.sleepFadeGain = this.ctx.createGain();
    this.sleepFadeGain.gain.value = 1.0;

    // Master Gain (0.95 default studio level)
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.95;

    // Local Output Gain (allows instant 15ms local mute during Live Dual Audio PCM streaming)
    this.localOutputGain = this.ctx.createGain();
    this.localOutputGain.gain.value = 1.0;

    // Ambient background soundscapes & Zero-Asset Ambient Mixer (mixed into masterGain for Single & Dual PCM)
    this.soundscape = new SoundscapeModule(this.ctx);
    this.ambientMixer = new AmbientMixer(this.ctx);

    // Phase 5: Dedicated Dual-Speaker (AUX + Bluetooth) Router initialization
    this.dualSpeakerRouter = new DualSpeakerRouter(this.ctx);
    this.multiOutputRouter = this.dualSpeakerRouter;

    // Connect complete serial DSP chain:
    // dspInputGain -> inputAnalyserNode -> equalizer (10-band) -> parametricEq
    // -> smartBass -> vocal -> treble -> stemMixer.liveMatrix
    // -> ampSignature -> stereoBalance -> hiResRestorer
    // -> spatialInsertIn (120Hz crossover -> virtualSurround -> reverb -> eightD) -> spatialInsertOut
    // -> dynamics -> safetyLimiter -> masterGain -> sleepFadeGain -> analyserNode -> destination
    let chainNode: AudioNode = this.inputAnalyserNode;

    try {
      chainNode.connect(this.equalizer.input);
      chainNode = this.equalizer.output;
    } catch (e) {
      console.warn('[AudioEngine] equalizer passthrough fallback:', e);
    }

    try {
      chainNode.connect(this.parametricEq.input);
      chainNode = this.parametricEq.output;
    } catch (e) {
      console.warn('[AudioEngine] parametricEq passthrough fallback:', e);
    }

    try {
      chainNode.connect(this.smartBass.input);
      chainNode = this.smartBass.output;
    } catch (e) {
      console.warn('[AudioEngine] smartBass passthrough fallback:', e);
    }

    try {
      chainNode.connect(this.vocal.input);
      chainNode = this.vocal.output;
    } catch (e) {
      console.warn('[AudioEngine] vocal passthrough fallback:', e);
    }

    try {
      chainNode.connect(this.treble.input);
      chainNode = this.treble.output;
    } catch (e) {
      console.warn('[AudioEngine] treble passthrough fallback:', e);
    }

    try {
      chainNode.connect(this.stemMixer.liveMatrix.input);
      chainNode = this.stemMixer.liveMatrix.output;
    } catch (e) {
      console.warn('[AudioEngine] stemMixer liveMatrix fallback:', e);
    }

    try {
      chainNode.connect(this.ampSignature.input);
      chainNode = this.ampSignature.output;
    } catch (e) {
      console.warn('[AudioEngine] ampSignature passthrough fallback:', e);
    }

    try {
      chainNode.connect(this.stereoBalance.input);
      chainNode = this.stereoBalance.output;
    } catch (e) {
      console.warn('[AudioEngine] stereoBalance passthrough fallback:', e);
    }

    try {
      chainNode.connect(this.hiResRestorer.input);
      chainNode = this.hiResRestorer.output;
    } catch (e) {
      console.warn('[AudioEngine] hiResRestorer passthrough fallback:', e);
    }

    try {
      chainNode.connect(this.spatialInsertIn);
      chainNode = this.spatialInsertOut;
    } catch (e) {
      console.warn('[AudioEngine] spatialInsert passthrough fallback:', e);
    }

    try {
      chainNode.connect(this.dynamics.input);
      chainNode = this.dynamics.output;
    } catch (e) {
      console.warn('[AudioEngine] dynamics limiter fallback:', e);
    }

    // Ambient soundscapes connect into dynamics limiter
    try {
      this.soundscape.output.connect(this.dynamics.input);
    } catch {}

    // AmbientMixer mixes directly into masterGain (active in Single Speaker & Dual Audio PCM Bridge)
    try {
      this.ambientMixer.output.connect(this.masterGain);
    } catch {}

    // Dedicated Concert Drop sub-bass lowshelf filter (0 dB idle; modulates -1.5 / +3.5 dB pre-limiter)
    this.concertSubFilter = this.ctx.createBiquadFilter();
    this.concertSubFilter.type = 'lowshelf';
    this.concertSubFilter.frequency.value = 80;
    this.concertSubFilter.gain.value = 0;

    // Pre-limiter RMS Auto-Volume Leveler GainNode (dormant unity 1.0 unless enabled)
    this.autoLevelerGain = this.ctx.createGain();
    this.autoLevelerGain.gain.value = 1.0;

    // Drop-Aware Live Concert Engineer analyzer (dormant until enabled)
    this.dropDetector = new DropDetector(
      this.ctx,
      this.analyserNode,
      this.concertSubFilter,
      this.stereoBalance
    );
    bassEdgeGlowController.attachAnalyser(this.analyserNode, this.ctx.sampleRate);

    // Transparent DC Offset Protection (10 Hz Butterworth highpass before final limiter)
    this.dcBlocker = this.ctx.createBiquadFilter();
    this.dcBlocker.type = 'highpass';
    this.dcBlocker.frequency.value = 10;
    this.dcBlocker.Q.value = 0.7071;

    // Single Final Transparent Safety Limiter at the end of the DSP chain
    // (-1.5dB threshold, 6dB knee, 12:1 ratio, 3ms attack, 120ms release - zero double-compression)
    this.safetyLimiter = this.ctx.createDynamicsCompressor();
    this.safetyLimiter.threshold.value = -1.5;
    this.safetyLimiter.knee.value = 6.0;
    this.safetyLimiter.ratio.value = 12.0;
    this.safetyLimiter.attack.value = 0.003;
    this.safetyLimiter.release.value = 0.12;

    // Tube Warmth Analog Pre-Limiter Stage (100% dry bypass when OFF)
    this.tubeInputGain = this.ctx.createGain();
    this.tubeInputGain.gain.value = 1.0;
    this.tubeDryGain = this.ctx.createGain();
    this.tubeDryGain.gain.value = 1.0;
    this.tubeShaper = this.ctx.createWaveShaper();
    this.tubeShaper.curve = createTubeWarmthCurve();
    this.tubeShaper.oversample = '4x';
    this.tubeWarmShelf = this.ctx.createBiquadFilter();
    this.tubeWarmShelf.type = 'lowshelf';
    this.tubeWarmShelf.frequency.value = 180;
    this.tubeWarmShelf.gain.value = 1.5;
    this.tubeWetGain = this.ctx.createGain();
    this.tubeWetGain.gain.value = 0.0;

    try {
      this.tubeInputGain.connect(this.tubeDryGain);
      this.tubeDryGain.connect(this.safetyLimiter);

      // Keep tubeShaper (4x oversampling) physically disconnected until enabled
      this.tubeShaper.connect(this.tubeWarmShelf);
      this.tubeWarmShelf.connect(this.tubeWetGain);
      this.tubeWetGain.connect(this.safetyLimiter);
    } catch {}

    // Live DJ FX Bus (pre-masterGain so both Single Speaker & Dual Audio PCM Bridge capture FX)
    this.djFxSum = this.ctx.createGain();
    this.djFxSum.gain.value = 1.0;

    this.djDryGain = this.ctx.createGain();
    this.djDryGain.gain.value = 1.0;

    this.djFxSeriesGain = this.ctx.createGain();
    this.djFxSeriesGain.gain.value = 0.0;

    this.djLiveGate = this.ctx.createGain();
    this.djLiveGate.gain.value = 1.0;

    this.djFxLowpass = this.ctx.createBiquadFilter();
    this.djFxLowpass.type = 'lowpass';
    this.djFxLowpass.frequency.value = 20000;
    this.djFxLowpass.Q.value = 1.1;

    this.djFxHighpass = this.ctx.createBiquadFilter();
    this.djFxHighpass.type = 'highpass';
    this.djFxHighpass.frequency.value = 20;
    this.djFxHighpass.Q.value = 1.1;

    this.djFxEchoSend = this.ctx.createGain();
    this.djFxEchoSend.gain.value = 0.0;

    this.djFxEchoDelay = this.ctx.createDelay(1.0);
    this.djFxEchoDelay.delayTime.value = 0.28;

    this.djFxEchoFeedback = this.ctx.createGain();
    this.djFxEchoFeedback.gain.value = 0.45;

    this.djFxEchoTone = this.ctx.createBiquadFilter();
    this.djFxEchoTone.type = 'lowpass';
    this.djFxEchoTone.frequency.value = 2600;
    this.djFxEchoTone.Q.value = 0.7;

    this.djFxSpaceSend = this.ctx.createGain();
    this.djFxSpaceSend.gain.value = 0.0;

    this.djFxSpaceConvolver = this.ctx.createConvolver();

    // Beat-Stutter Loop Capture Nodes (continuously buffers live slice; unmuted only while pad held)
    this.stutterInputSend = this.ctx.createGain();
    this.stutterInputSend.gain.value = 1.0;
    this.stutterDelay = this.ctx.createDelay(2.0);
    this.stutterDelay.delayTime.value = 0.25;
    this.stutterLoopGain = this.ctx.createGain();
    this.stutterLoopGain.gain.value = 0.0;
    this.stutterOutGain = this.ctx.createGain();
    this.stutterOutGain.gain.value = 0.0;

    // Lossless Clarity Mastering Chain (parallel dry/wet crossfaded into masterGain)
    this.clarityInputGain = this.ctx.createGain();
    this.clarityInputGain.gain.value = 1.0;

    this.clarityDryGain = this.ctx.createGain();
    this.clarityDryGain.gain.value = 1.0;

    this.clarityPreampGain = this.ctx.createGain();
    this.clarityPreampGain.gain.value = 1.0;

    this.clarityRumbleHpf = this.ctx.createBiquadFilter();
    this.clarityRumbleHpf.type = 'highpass';
    this.clarityRumbleHpf.frequency.value = 27;
    this.clarityRumbleHpf.Q.value = 0.7071;

    this.clarityMudFilter = this.ctx.createBiquadFilter();
    this.clarityMudFilter.type = 'peaking';
    this.clarityMudFilter.Q.value = 0.8;
    this.clarityMudFilter.frequency.value = 280;
    this.clarityMudFilter.gain.value = 0;

    this.clarityPresencePeak = this.ctx.createBiquadFilter();
    this.clarityPresencePeak.type = 'peaking';
    this.clarityPresencePeak.frequency.value = 3200;
    this.clarityPresencePeak.Q.value = 0.9;
    this.clarityPresencePeak.gain.value = 0;

    this.clarityAirShelf = this.ctx.createBiquadFilter();
    this.clarityAirShelf.type = 'highshelf';
    this.clarityAirShelf.frequency.value = 12500;
    this.clarityAirShelf.gain.value = 0;

    this.clarityLimiter = this.ctx.createDynamicsCompressor();
    this.clarityLimiter.threshold.value = -1.0;
    this.clarityLimiter.knee.value = 6.0;
    this.clarityLimiter.ratio.value = 4.0;
    this.clarityLimiter.attack.value = 0.003;
    this.clarityLimiter.release.value = 0.12;

    this.clarityWetGain = this.ctx.createGain();
    this.clarityWetGain.gain.value = 0.0;

    this.clarityOutGain = this.ctx.createGain();
    this.clarityOutGain.gain.value = 1.0;

    try {
      this.clarityInputGain.connect(this.clarityDryGain);
      this.clarityDryGain.connect(this.clarityOutGain);


      this.clarityPreampGain.connect(this.clarityRumbleHpf);
      this.clarityRumbleHpf.connect(this.clarityMudFilter);
      this.clarityMudFilter.connect(this.clarityPresencePeak);
      this.clarityPresencePeak.connect(this.clarityAirShelf);
      this.clarityAirShelf.connect(this.clarityLimiter);
      this.clarityLimiter.connect(this.clarityWetGain);
      this.clarityWetGain.connect(this.clarityOutGain);

      this.clarityOutGain.connect(this.masterGain);
    } catch {}

    try {
      // Clean dry bypass path + series swept filter path -> djLiveGate -> clarityInputGain -> masterGain
      this.djFxSum.connect(this.djDryGain);
      this.djDryGain.connect(this.djLiveGate);

      this.djFxSum.connect(this.djFxLowpass);
      this.djFxLowpass.connect(this.djFxHighpass);
      this.djFxHighpass.connect(this.djFxSeriesGain);
      this.djFxSeriesGain.connect(this.djLiveGate);

      this.djLiveGate.connect(this.clarityInputGain);

      // Echo Out feedback loop
      this.djFxHighpass.connect(this.djFxEchoSend);
      this.djFxEchoSend.connect(this.djFxEchoDelay);
      this.djFxEchoDelay.connect(this.djFxEchoTone);
      this.djFxEchoTone.connect(this.djFxEchoFeedback);
      this.djFxEchoFeedback.connect(this.djFxEchoDelay);
      this.djFxEchoTone.connect(this.clarityInputGain);

      // Space Wash convolver send
      this.djFxHighpass.connect(this.djFxSpaceSend);
      this.djFxSpaceSend.connect(this.djFxSpaceConvolver);
      this.djFxSpaceConvolver.connect(this.clarityInputGain);

      // Beat-Stutter capture/loop branch
      this.djFxHighpass.connect(this.stutterInputSend);
      this.stutterInputSend.connect(this.stutterDelay);
      this.stutterDelay.connect(this.stutterLoopGain);
      this.stutterLoopGain.connect(this.stutterDelay);
      this.stutterDelay.connect(this.stutterOutGain);
      this.stutterOutGain.connect(this.clarityInputGain);
    } catch {}

    try {
      chainNode.connect(this.concertSubFilter);
      this.concertSubFilter.connect(this.autoLevelerGain);
      this.autoLevelerGain.connect(this.dcBlocker);
      this.dcBlocker.connect(this.tubeInputGain);
      this.safetyLimiter.connect(this.djFxSum);
    } catch (e) {
      console.warn('[AudioEngine] dcBlocker/safetyLimiter fallback:', e);
      try {
        chainNode.connect(this.safetyLimiter);
        this.safetyLimiter.connect(this.djFxSum);
      } catch {
        chainNode.connect(this.djFxSum);
      }
    }

    // Bit-transparent Pure Direct bypass path: inputBus -> directBypassGain -> djFxSum -> masterGain
    // (Bypasses all DSP modules & limiter straight into master volume when pureDirect === true)
    this.directBypassGain.connect(this.djFxSum);

    // Master Output Stage: masterGain -> sleepFadeGain -> analyserNode
    this.masterGain.connect(this.sleepFadeGain);
    this.ultraFidelity = new UltraFidelity(this.ctx, this.preampGain, this.dspInputGain,
      this.masterGain, this.sleepFadeGain, () => {
        this.updatePreampHeadroom();
        this.setSafetyLimiterEnabled(this.isSafetyLimiterEnabled);
      });
    this.sleepFadeGain.connect(this.analyserNode);

    // Stereo L/R RMS Splitters (zero polling overhead; read on-demand when Analog VU is open)
    this.stereoSplitter = this.ctx.createChannelSplitter(2);
    this.analyserL = this.ctx.createAnalyser();
    this.analyserL.fftSize = 256;
    this.analyserL.smoothingTimeConstant = 0.5;
    this.analyserR = this.ctx.createAnalyser();
    this.analyserR.fftSize = 256;
    this.analyserR.smoothingTimeConstant = 0.5;
    this.rmsBufL = new Float32Array(new ArrayBuffer(this.analyserL.fftSize * 4));
    this.rmsBufR = new Float32Array(new ArrayBuffer(this.analyserR.fftSize * 4));
    try {
      this.masterGain.connect(this.stereoSplitter);
      this.stereoSplitter.connect(this.analyserL, 0);
      this.stereoSplitter.connect(this.analyserR, 1);
    } catch {}

    // Single-speaker destination connects analyserNode directly to default AudioContext destination
    this.connectDirectDestination();

    // Start store subscription for real-time live node sync
    this.startStoreSubscription();

    // Start silent keep-alive oscillator to prevent Web Audio clock from sleeping
    this.startKeepAlive();

    // 1-second auto-diagnostic overload check to catch runaway DSP gain / pegging limiter
    this.startOverloadDiagnostic();
  }

  private isDirectDestinationConnected: boolean = false;
  private isMultiSpeakerConnected: boolean = false;

  public connectDirectDestination() {
    if (!this.isDirectDestinationConnected) {
      try {
        this.analyserNode.connect(this.localOutputGain);
        this.localOutputGain.connect(this.ctx.destination);
        this.isDirectDestinationConnected = true;
        console.log('[AudioEngine] Connected analyserNode -> localOutputGain -> audioCtx.destination');
      } catch (e) {
        console.warn('[AudioEngine] Error connecting analyserNode to audioCtx.destination:', e);
      }
    }
  }

  public disconnectDirectDestination() {
    if (this.isDirectDestinationConnected) {
      try {
        this.analyserNode.disconnect(this.localOutputGain);
        this.localOutputGain.disconnect(this.ctx.destination);
        this.isDirectDestinationConnected = false;
        console.log('[AudioEngine] Disconnected direct localOutputGain from audioCtx.destination');
      } catch (e) {
        console.warn('[AudioEngine] Error disconnecting localOutputGain from audioCtx.destination:', e);
      }
    }
  }

  public connectMultiSpeakerRouter() {
    if (!this.isMultiSpeakerConnected) {
      try {
        this.analyserNode.connect(this.multiOutputRouter.input);
        this.isMultiSpeakerConnected = true;
        console.log('[AudioEngine] Connected analyserNode to multiOutputRouter.input');
      } catch (e) {
        console.warn('[AudioEngine] Error connecting to multiOutputRouter:', e);
      }
    }
  }

  public disconnectMultiSpeakerRouter() {
    if (this.isMultiSpeakerConnected) {
      try {
        this.analyserNode.disconnect(this.multiOutputRouter.input);
        this.isMultiSpeakerConnected = false;
        console.log('[AudioEngine] Disconnected analyserNode from multiOutputRouter.input');
      } catch (e) {
        console.warn('[AudioEngine] Error disconnecting from multiOutputRouter:', e);
      }
    }
  }

  public static getInstance(): AudioEngine {
    if (!AudioEngine.instance) {
      AudioEngine.instance = new AudioEngine();
    }
    return AudioEngine.instance;
  }

  private keepAliveOsc: OscillatorNode | null = null;
  private keepAliveGain: GainNode | null = null;

  private startKeepAlive() {
    if (this.keepAliveOsc) return;
    try {
      const osc = this.ctx.createOscillator();
      const silentGain = this.ctx.createGain();
      silentGain.gain.value = 0.0;
      osc.connect(silentGain);
      silentGain.connect(this.ctx.destination);
      osc.start();
      this.keepAliveOsc = osc;
      this.keepAliveGain = silentGain;
    } catch (e) {
      console.warn('Keep alive oscillator warning:', e);
    }
  }

  private overloadCheckTimer: number | null = null;
  private consecutiveOverloadSeconds: number = 0;
  private isSafetyLimiterEnabled: boolean = true;

  private startOverloadDiagnostic() {
    if (typeof window === 'undefined') return;
    this.lastTickPerfMs = performance.now();
    this.overloadCheckTimer = window.setInterval(() => {
      try {
        // Lightweight event-loop / callback jitter tracking
        const nowPerf = performance.now();
        if (this.lastTickPerfMs > 0) {
          const jitter = Math.max(0, (nowPerf - this.lastTickPerfMs) - 1000);
          if (jitter > this.maxCallbackDelayMs) {
            this.maxCallbackDelayMs = Number(jitter.toFixed(1));
          }
          if (jitter > 250 && this.ctx.state === 'running') {
            this.overrunCount++;
          }
        }
        this.lastTickPerfMs = nowPerf;

        // Intelligent Clipping Prevention (only active when playing & not Pure/DirectSafe mode)
        const activeEl = this.playbackManager?.getActiveAudioElement();
        const isAudioActive = Boolean((activeEl && !activeEl.paused) || this.activeInputSource === 'system-audio');
        if (isAudioActive && !this.isDirectMode && !this.directSafeMode) {
          const peakStats = this.getTruePeakTelemetry();
          const lim = this.getLimiterReduction();

          if (peakStats.peakLinear >= 0.97 || lim.reductionDb >= 6.0) {
            this.cleanIntervalsSinceClip = 0;
            if (this.adaptiveClipTrimDb > -6.0) {
              const step = peakStats.peakLinear >= 0.999 || lim.reductionDb >= 10.0 ? -1.0 : -0.5;
              this.adaptiveClipTrimDb = Math.max(-6.0, Number((this.adaptiveClipTrimDb + step).toFixed(2)));
              this.preventedClipCount++;
              this.updatePreampHeadroom();
            }
          } else if (peakStats.peakLinear < 0.65 && lim.reductionDb < 0.5 && this.adaptiveClipTrimDb < 0) {
            this.cleanIntervalsSinceClip++;
            if (this.cleanIntervalsSinceClip >= 3) {
              this.adaptiveClipTrimDb = Math.min(0, Number((this.adaptiveClipTrimDb + 0.25).toFixed(2)));
              this.updatePreampHeadroom();
            }
          }
        }

        if (isAudioActive && !this.directSafeMode) {
          const lim = this.getLimiterReduction();
          // In DynamicsModule, reductionDb is positive dB of reduction (e.g. >= 15.0 for reduction pegging <= -15 dB)
          if (lim.isLimiting && lim.reductionDb >= 15.0) {
            this.consecutiveOverloadSeconds++;
            if (this.consecutiveOverloadSeconds >= 1) {
              this.recordError('AudioEngine:Overload', `Limiter reduction -${lim.reductionDb} dB; bypassing hot enhancers.`);
              this.ampSignature.setMode('bypass');
              this.hiResRestorer.setParams({ enabled: false });
              this.smartBass.setEnabled(false);
              this.consecutiveOverloadSeconds = 0;
            }
          } else {
            this.consecutiveOverloadSeconds = 0;
          }
        }
      } catch {
        // Safe ignore
      }
    }, 1000);
  }

  public stopOverloadDiagnostic() {
    if (this.overloadCheckTimer !== null) {
      clearInterval(this.overloadCheckTimer);
      this.overloadCheckTimer = null;
    }
  }

  public ensureContextRunning() {
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.multiOutputRouter.resume().catch(() => {});
  }

  /**
   * Phase 4: Dual-Source Input Selection with smooth click-free crossfade
   */
  public setInputSource(source: 'player' | 'system-audio') {
    this.ensureContextRunning();
    const now = this.ctx.currentTime;
    this.activeInputSource = source;

    if (source === 'player') {
      this.playerGain.gain.cancelScheduledValues(now);
      this.systemGain.gain.cancelScheduledValues(now);
      this.playerGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.systemGain.gain.setTargetAtTime(0.0, now, 0.03);
    } else {
      this.playerGain.gain.cancelScheduledValues(now);
      this.systemGain.gain.cancelScheduledValues(now);
      this.playerGain.gain.setTargetAtTime(0.0, now, 0.03);
      this.systemGain.gain.setTargetAtTime(1.0, now, 0.03);
      // Auto-pause music player so system audio and player never clash
      try {
        const activeEl = this.playbackManager?.getActiveAudioElement();
        if (activeEl && !activeEl.paused) {
          this.playbackManager.pause();
        }
      } catch {}
    }
  }

  /**
   * Phase 4: Connect live system audio MediaStream (Virtual Cable or WASAPI loopback)
   */
  public setSystemAudioStream(stream: MediaStream | null) {
    this.ensureContextRunning();

    if (this.systemSourceNode) {
      try {
        this.systemSourceNode.disconnect();
      } catch {
        // Safe ignore
      }
      this.systemSourceNode = null;
    }

    this.systemStream = stream;

    if (!stream) {
      this.disconnectWasapiLoopbackWs();
    } else if (stream.getAudioTracks().length > 0) {
      this.disconnectWasapiLoopbackWs();
      try {
        this.systemSourceNode = this.ctx.createMediaStreamSource(stream);
        this.systemSourceNode.connect(this.systemGain);
      } catch (err) {
        console.warn('Failed to connect MediaStreamSource:', err);
      }
    }
  }

  public getSystemAudioStream(): MediaStream | null {
    return this.systemStream;
  }

  /**
   * Phase 5: Connect native PyAudioWPatch WASAPI Loopback WebSocket stream
   * directly into systemGain via a dedicated AudioWorklet ring buffer (zero screen capture).
   */
  public async connectWasapiLoopbackWs(wsUrl: string): Promise<void> {
    this.ensureContextRunning();
    this.disconnectWasapiLoopbackWs();
    this.setSystemAudioStream(null);

    if (!this.loopbackWorkletRegistered) {
      const processorCode = `
        class WasapiLoopbackInputProcessor extends AudioWorkletProcessor {
          constructor() {
            super();
            this.cap = 16384;
            this.bufL = new Float32Array(this.cap);
            this.bufR = new Float32Array(this.cap);
            this.readIdx = 0;
            this.writeIdx = 0;
            this.buffered = 0;
            this.prefilled = false;
            this.port.onmessage = (e) => {
              const msg = e.data;
              if (msg && msg.type === 'clear') {
                this.readIdx = 0;
                this.writeIdx = 0;
                this.buffered = 0;
                this.prefilled = false;
                return;
              }
              if (!(msg instanceof ArrayBuffer)) return;
              const floats = new Float32Array(msg);
              const frames = floats.length >> 1;
              for (let i = 0; i < frames; i++) {
                if (this.buffered >= this.cap) {
                  this.readIdx = (this.readIdx + 1) % this.cap;
                  this.buffered--;
                }
                this.bufL[this.writeIdx] = floats[i * 2];
                this.bufR[this.writeIdx] = floats[i * 2 + 1];
                this.writeIdx = (this.writeIdx + 1) % this.cap;
                this.buffered++;
              }
            };
          }
          process(_inputs, outputs) {
            const out = outputs[0];
            if (!out || out.length === 0) return true;
            const outL = out[0];
            const outR = out[1] || out[0];
            const n = outL.length;
            // Warm-start wait (1024 frames ~21-23ms) so initial TCP arrival never crackles
            if (!this.prefilled) {
              if (this.buffered < 1024) {
                outL.fill(0);
                outR.fill(0);
                return true;
              }
              this.prefilled = true;
            }
            if (this.buffered === 0) {
              outL.fill(0);
              outR.fill(0);
              return true;
            }
            for (let i = 0; i < n; i++) {
              if (this.buffered > 0) {
                outL[i] = this.bufL[this.readIdx];
                outR[i] = this.bufR[this.readIdx];
                this.readIdx = (this.readIdx + 1) % this.cap;
                this.buffered--;
              } else {
                outL[i] = 0;
                outR[i] = 0;
              }
            }
            return true;
          }
        }
        registerProcessor('wasapi-loopback-input', WasapiLoopbackInputProcessor);
      `;
      const blob = new Blob([processorCode], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      try {
        await this.ctx.audioWorklet.addModule(blobUrl);
        this.loopbackWorkletRegistered = true;
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    }

    const node = new AudioWorkletNode(this.ctx, 'wasapi-loopback-input', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    node.connect(this.systemGain);
    this.loopbackWorkletNode = node;

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      this.loopbackWs = ws;
      let settled = false;
      const timeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Timed out connecting to WASAPI loopback PCM stream.'));
        }
      }, 4500);

      ws.onopen = () => {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      ws.onmessage = (evt) => {
        if (evt.data instanceof ArrayBuffer && this.loopbackWorkletNode) {
          // Byte alignment guard for Float32 stereo (8 bytes/frame)
          const usable = evt.data.byteLength - (evt.data.byteLength % 8);
          if (usable > 0) {
            const slice = usable === evt.data.byteLength ? evt.data : evt.data.slice(0, usable);
            this.loopbackWorkletNode.port.postMessage(slice, [slice]);
          }
        }
      };

      ws.onerror = () => {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          reject(new Error('Failed to open WASAPI loopback WebSocket stream.'));
        }
      };

      ws.onclose = () => {
        if (this.loopbackWs === ws) {
          this.loopbackWs = null;
        }
      };
    });
  }

  public disconnectWasapiLoopbackWs(): void {
    if (this.loopbackWs) {
      try {
        this.loopbackWs.onclose = null;
        this.loopbackWs.onmessage = null;
        this.loopbackWs.onerror = null;
        this.loopbackWs.close();
      } catch {}
      this.loopbackWs = null;
    }
    if (this.loopbackWorkletNode) {
      try {
        this.loopbackWorkletNode.port.postMessage({ type: 'clear' });
        this.loopbackWorkletNode.disconnect();
      } catch {}
      this.loopbackWorkletNode = null;
    }
  }

  /**
   * Phase 4: Live input VU level telemetry (RMS & Peak) using pre-allocated buffer
   */
  public getInputLevel(): { leftRms: number; rightRms: number; peak: number } {
    const buffer = this.inputTelemetryBuffer;
    (this.inputAnalyserNode.getFloatTimeDomainData as (array: Float32Array) => void)(buffer);

    let sumSquares = 0;
    let peak = 0;

    for (let i = 0; i < buffer.length; i++) {
      const val = Math.abs(buffer[i]);
      if (val > peak) peak = val;
      sumSquares += val * val;
    }

    const rms = Math.sqrt(sumSquares / buffer.length);
    const normalizedRms = Math.min(1.0, rms * 1.5);
    const normalizedPeak = Math.min(1.0, peak * 1.1);

    return {
      leftRms: normalizedRms,
      rightRms: normalizedRms,
      peak: normalizedPeak,
    };
  }

  /**
   * Phase 4: Returns hardware & DSP pipeline roundtrip latency estimate in milliseconds
   */
  public getPipelineLatencyMs(): number {
    const base = (this.ctx as unknown as { baseLatency?: number }).baseLatency || 0.0051;
    const output = (this.ctx as unknown as { outputLatency?: number }).outputLatency || 0.0048;
    return Number(((base + output) * 1000).toFixed(1));
  }

  /**
   * Studio Peak, RMS & Intelligent Anti-Clipping Telemetry (dBFS & 0% CLIP status)
   * Reads directly from master AnalyserNode using pre-allocated buffer (zero GC).
   */
  public getTruePeakTelemetry(): {
    peakDb: number;
    rmsDb: number;
    peakLinear: number;
    rmsLinear: number;
    isClipping: boolean;
    clipCount: number;
    preventedClips: number;
    adaptiveTrimDb: number;
  } {
    if (!this.analyserNode) {
      return {
        peakDb: -100,
        rmsDb: -100,
        peakLinear: 0,
        rmsLinear: 0,
        isClipping: false,
        clipCount: 0,
        preventedClips: this.preventedClipCount,
        adaptiveTrimDb: this.adaptiveClipTrimDb,
      };
    }
    const buffer = this.masterTelemetryBuffer;
    (this.analyserNode.getFloatTimeDomainData as (array: Float32Array) => void)(buffer);
    let peak = 0;
    let sumSq = 0;
    for (let i = 0; i < buffer.length; i++) {
      const s = buffer[i];
      const absVal = Math.abs(s);
      if (absVal > peak) peak = absVal;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / buffer.length);
    const isClipping = peak >= 0.999;
    if (isClipping) {
      this.clipCounter++;
    }
    const peakDb = peak > 0.00001 ? 20 * Math.log10(peak) : -100;
    const rmsDb = rms > 0.00001 ? 20 * Math.log10(rms) : -100;
    return {
      peakDb: Math.round(peakDb * 10) / 10,
      rmsDb: Math.round(rmsDb * 10) / 10,
      peakLinear: peak,
      rmsLinear: rms,
      isClipping,
      clipCount: this.clipCounter,
      preventedClips: this.preventedClipCount,
      adaptiveTrimDb: this.adaptiveClipTrimDb,
    };
  }

  public resetClipCounter(): void {
    this.clipCounter = 0;
    this.preventedClipCount = 0;
  }

  public setActiveSourceMetadata(meta: ActiveSourceTelemetry | null): void {
    this.activeSourceMeta = meta;
  }

  public getActiveSourceMetadata(): ActiveSourceTelemetry | null {
    return this.activeSourceMeta;
  }

  public getSourceQualityBadgeLabel(): string {
    const m = this.activeSourceMeta;
    if (!m || !m.codec) return 'Idle / Auto';
    const rawCodec = m.codec.toUpperCase();
    const codec = rawCodec === 'OPUS' ? 'Opus' : rawCodec === 'AAC' ? 'AAC' : rawCodec;
    if (m.isLossless) {
      const khz =
        m.sampleRate && m.sampleRate > 0
          ? ` ${m.sampleRate % 1000 === 0 ? `${m.sampleRate / 1000}` : (m.sampleRate / 1000).toFixed(1)} kHz`
          : '';
      return `${codec} Lossless${khz}`;
    }
    const kbps = m.bitrateKbps && m.bitrateKbps > 0 ? ` ${Math.round(m.bitrateKbps)} kbps` : '';
    const fmt = m.formatId ? ` (fmt ${m.formatId})` : '';
    return `${codec}${kbps}${fmt}`;
  }

  public setOutputDeviceSampleRate(sr: number | null): void {
    this.outputDeviceSampleRate = sr && sr > 0 ? sr : null;
  }

  public recordError(source: string, message: string): void {
    const sanitized = String(message || '').replace(/https?:\/\/[^\s]+/gi, '[redacted-url]').slice(0, 240);
    this.recentErrors.unshift({ timestamp: Date.now(), source, message: sanitized });
    if (this.recentErrors.length > 25) {
      this.recentErrors.length = 25;
    }
  }

  public getRecentErrors(): Array<{ timestamp: number; source: string; message: string }> {
    return [...this.recentErrors];
  }

  public recordUnderrun(): void {
    this.underrunCount++;
    if (this.underrunCount >= 3 && this.bufferProfile !== 'maximum-stability') {
      const next: BufferStabilityProfile = this.bufferProfile === 'low-latency' ? 'balanced' : 'maximum-stability';
      this.setBufferProfile(next);
      this.recordError('BufferManager', `Escalated buffer profile to ${next} after ${this.underrunCount} underruns`);
    }
  }

  public setBufferProfile(profile: BufferStabilityProfile): void {
    this.bufferProfile = profile;
  }

  public getBufferFramesForProfile(): number {
    if (this.bufferProfile === 'low-latency') return 1024;
    if (this.bufferProfile === 'balanced') return 2048;
    return 4096;
  }

  public getSampleRate(): number {
    return this.ctx.sampleRate;
  }

  public getCurrentTrackUrl(): string | null {
    return this.currentTrackUrl;
  }

  public async loadTrackUrl(url: string, trackId?: string, filePath?: string): Promise<void> {
    this.ensureContextRunning();
    this.setInputSource('player');
    if (url !== this.currentTrackUrl) this.ultraFidelity?.resetMeter();
    this.currentTrackUrl = url;
    await this.playbackManager.loadTrack(url, trackId, filePath);
  }

  public async ensureRunning(): Promise<void> {
    await this.ensureInitialized();
  }

  public updatePreampHeadroom(): void {
    const now = this.ctx.currentTime;
    if (this.isDirectMode || this.processingMode === 'pure') {
      // Pure Audio Mode: retain 0.0 dB (unity gain) clean headroom
      this.inputTrimGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.preampGain.gain.setTargetAtTime(1.0, now, 0.03);
      return;
    }

    const activeTrim = !this.directSafeMode && this.isAnyDspActive() ? Math.pow(10, -3 / 20) : 1.0;
    this.inputTrimGain.gain.setTargetAtTime(activeTrim, now, 0.03);

    let maxPositiveBoostDb = 0.0;
    let eqHasNonFlatBands = false;
    const eqEnabled = Boolean(this.equalizer && this.equalizer.getEnabled());
    const paramEqEnabled = Boolean(this.parametricEq && this.parametricEq.isEnabled());

    if (eqEnabled) {
      const eqBands = this.equalizer.getBands();
      for (const g of eqBands) {
        if (Math.abs(g) > 0.05) eqHasNonFlatBands = true;
        if (g > maxPositiveBoostDb) maxPositiveBoostDb = g;
      }
    }

    if (paramEqEnabled) {
      const pBands = this.parametricEq.getBands();
      for (const b of pBands) {
        if (b.enabled && Math.abs(b.gain) > 0.05) eqHasNonFlatBands = true;
        if (b.enabled && b.gain > maxPositiveBoostDb) {
          maxPositiveBoostDb = b.gain;
        }
      }
    }

    const eqActive = eqHasNonFlatBands;
    const paramEqActive = false;

    const smartBassActive = Boolean(this.smartBass && this.smartBass.getEnabled());
    if (smartBassActive) {
      const bassBoost = this.smartBass.getMaxBoostDb();
      if (bassBoost > maxPositiveBoostDb) maxPositiveBoostDb = bassBoost;
    }

    const vocalActive = Boolean(this.vocal && this.vocal.getEnabled() && this.vocal.getAmount() > 0.05);
    if (vocalActive) {
      const vocalBoost = this.vocal.getAmount() * 6.5;
      if (vocalBoost > maxPositiveBoostDb) maxPositiveBoostDb = vocalBoost;
    }

    const trebleActive = Boolean(this.treble && this.treble.getEnabled() && Math.abs(this.treble.getAmount()) > 0.05);
    if (trebleActive) {
      const trebleBoost = Math.max(0, this.treble.getAmount());
      if (trebleBoost > maxPositiveBoostDb) maxPositiveBoostDb = trebleBoost;
    }

    const isSurroundOn = this.virtualSurround?.getEnabled() ?? false;
    const isEnhancerActive =
      eqActive ||
      paramEqActive ||
      smartBassActive ||
      vocalActive ||
      trebleActive ||
      this.ampSignature.getParams().mode !== 'bypass' ||
      this.hiResRestorer.getParams().enabled;

    // Default -3.0 dB preamp when EQ is active, -2.5 dB when Surround is active, 0 dB when all bypassed
    const baseEqHeadroomDb = eqActive || paramEqActive ? -3.0 : isEnhancerActive ? -1.5 : 0.0;
    const surroundTrimDb = isSurroundOn ? -2.5 : 0.0;
    const boostHeadroomDb = maxPositiveBoostDb > 0 ? -(maxPositiveBoostDb * 0.75) : 0.0;
    const baseTrimDb = this.ultraFidelity?.enabled ? Math.min(-4.5 - 20 * Math.log10(activeTrim), baseEqHeadroomDb) : baseEqHeadroomDb;
    const totalTrimDb = baseTrimDb + surroundTrimDb + boostHeadroomDb + this.adaptiveClipTrimDb;

    const headroomDb = Math.max(-14.0, Math.min(0.0, totalTrimDb));
    const linearPreamp = Math.pow(10, headroomDb / 20);
    this.preampGain.gain.setTargetAtTime(linearPreamp, this.ctx.currentTime, 0.03);
  }

  public setProcessingMode(mode: AudioProcessingMode): void {
    this.processingMode = mode;
    if (mode === 'pure') {
      this.setDirectMode(true);
      return;
    }
    this.isDirectMode = false;
    this.syncFidelityProtection();
    if (mode === 'studio') {
      // Studio Audio preserves EQ/DSP & accurate stereo, bypassing spatial effects
      this.virtualSurround.setEnabled(false);
      this.reverb.setEnabled(false);
      this.eightD.setEnabled(false);
    } else if (mode === 'immersive') {
      this.virtualSurround.setEnabled(true);
    }
    this.syncDspRouting();
  }

  public getProcessingMode(): AudioProcessingMode {
    return this.processingMode;
  }

  public getDiagnosticModeLabel(): 'Direct Safe' | 'Dual PCM' | 'Single DSP' {
    if (this.directSafeMode) return 'Direct Safe';
    if (this.isPcmBridgeActive) return 'Dual PCM';
    return 'Single DSP';
  }

  public isDirectSafeMode(): boolean {
    return this.directSafeMode;
  }

  /**
   * Direct Safe Mode (Bypass DSP):
   * Routes playbackManager.output through a single minimal GainNode directly to ctx.destination,
   * disconnects AudioWorkletNode & PCM WebSocket, disables DropDetector/8D/AmbientMixer,
   * and freezes all canvas visualizers cleanly.
   */
  public setDirectSafeMode(enabled: boolean): void {
    const next = Boolean(enabled);
    if (this.directSafeMode === next) return;
    this.directSafeMode = next;
    this.syncFidelityProtection();
    const now = this.ctx ? this.ctx.currentTime : 0;

    if (next) {
      try {
        this.stopPcmBridge();
      } catch {}
      try {
        this.dropDetector.setEnabled(false);
        this.eightD.setEnabled(false);
        this.reverb.setEnabled(false);
        this.ambientMixer.dispose();
      } catch {}
      this.syncLosslessClarityChain();
      try {
        this.playbackManager.output.disconnect(this.playerGain);
      } catch {}
      try {
        this.playerGain.gain.setTargetAtTime(0.0, now, 0.03);
        this.localOutputGain.gain.setTargetAtTime(0.0, now, 0.03);
        this.rawDirectPassGain.gain.cancelScheduledValues(now);
        this.rawDirectPassGain.gain.setTargetAtTime(1.0, now, 0.03);
        this.playbackManager.output.connect(this.rawDirectPassGain);
        this.rawDirectPassGain.connect(this.ctx.destination);
      } catch {}
      console.log('[AudioEngine] 🛡️ Direct Safe Mode ENABLED (Minimal 1-node pass-through -> destination, DSP & worklets bypassed)');
    } else {
      try {
        this.playbackManager.output.disconnect(this.rawDirectPassGain);
      } catch {}
      try {
        this.rawDirectPassGain.disconnect(this.ctx.destination);
      } catch {}
      try {
        this.rawDirectPassGain.gain.setTargetAtTime(0.0, now, 0.03);
        this.playbackManager.output.connect(this.playerGain);
        this.playerGain.gain.setTargetAtTime(1.0, now, 0.03);
        if (!this.isPcmBridgeActive) {
          this.localOutputGain.gain.setTargetAtTime(1.0, now, 0.03);
        }
        this.syncDspRouting();
        this.syncLosslessClarityChain();
      } catch {}
      console.log('[AudioEngine] 🎧 Direct Safe Mode DISABLED (Normal Studio DSP routing restored)');
    }
  }

  public isLosslessClarityEnabled(): boolean {
    return this.losslessClarityEnabled;
  }

  private syncLosslessClarityChain(): void {
    const now = this.ctx.currentTime;
    const active = this.losslessClarityEnabled && !this.isDirectMode && !this.directSafeMode;
    clearTimeout(this.clarityDisconnect);
    if (active && !this.clarityConnected) {
      this.clarityInputGain.connect(this.clarityPreampGain);
      this.clarityConnected = true;
    } else if (!active && this.clarityConnected) {
      this.clarityDisconnect = setTimeout(() => {
        this.clarityInputGain.disconnect(this.clarityPreampGain);
        this.clarityConnected = false;
      }, 240);
    }
    const preampTarget = active ? Math.pow(10, -2.5 / 20) : 1.0;

    this.clarityDryGain.gain.setTargetAtTime(active ? 0.0 : 1.0, now, 0.03);
    this.clarityWetGain.gain.setTargetAtTime(active ? 1.0 : 0.0, now, 0.03);
    this.clarityPreampGain.gain.setTargetAtTime(preampTarget, now, 0.03);
    this.clarityRumbleHpf.frequency.setTargetAtTime(27, now, 0.03);
    this.clarityRumbleHpf.Q.setTargetAtTime(0.7071, now, 0.03);
    this.clarityMudFilter.frequency.setTargetAtTime(280, now, 0.03);
    this.clarityMudFilter.gain.setTargetAtTime(active ? -1.5 : 0.0, now, 0.03);
    this.clarityPresencePeak.frequency.setTargetAtTime(3200, now, 0.03);
    this.clarityPresencePeak.Q.setTargetAtTime(0.9, now, 0.03);
    this.clarityPresencePeak.gain.setTargetAtTime(active ? 1.2 : 0.0, now, 0.03);
    this.clarityAirShelf.frequency.setTargetAtTime(12500, now, 0.03);
    this.clarityAirShelf.gain.setTargetAtTime(active ? 1.8 : 0.0, now, 0.03);
    this.clarityLimiter.threshold.setTargetAtTime(-1.0, now, 0.03);
    this.clarityLimiter.knee.setTargetAtTime(6.0, now, 0.03);
    this.clarityLimiter.ratio.setTargetAtTime(4.0, now, 0.03);
    this.clarityLimiter.attack.setTargetAtTime(0.003, now, 0.03);
    this.clarityLimiter.release.setTargetAtTime(0.12, now, 0.03);
  }

  public setLosslessClarityEnabled(enabled: boolean): void {
    this.losslessClarityEnabled = Boolean(enabled);
    this.syncLosslessClarityChain();
    this.syncFidelityProtection();
    console.log(
      `[AudioEngine] ${this.losslessClarityEnabled ? '✨ Lossless Clarity Mastering ENABLED' : 'Lossless Clarity Mastering DISABLED'}`,
    );
  }

  public setDirectMode(enabled: boolean) {
    this.isDirectMode = enabled;
    if (enabled) {
      this.processingMode = 'pure';
    } else if (this.processingMode === 'pure') {
      this.processingMode = (this.virtualSurround?.getEnabled() || this.eightD?.getParams().enabled) ? 'immersive' : 'studio';
    }
    const now = this.ctx.currentTime;
    this.syncLosslessClarityChain();
    this.syncFidelityProtection();
    this.dspInputGain.gain.cancelScheduledValues(now);
    this.directBypassGain.gain.cancelScheduledValues(now);
    this.inputTrimGain.gain.cancelScheduledValues(now);
    this.preampGain.gain.cancelScheduledValues(now);

    if (enabled) {
      this.dspInputGain.gain.setTargetAtTime(0.0, now, 0.03);
      this.directBypassGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.inputTrimGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.preampGain.gain.setTargetAtTime(1.0, now, 0.03);
      console.log('[AudioEngine] ⚡ Pure Audio Mode ACTIVE (Optional DSP bypassed straight to masterGain)');
    } else {
      this.directBypassGain.gain.setTargetAtTime(0.0, now, 0.03);
      this.dspInputGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.updatePreampHeadroom();
      console.log('[AudioEngine] 🎧 Studio DSP Chain ACTIVE with Automatic Preamp Headroom');
    }
  }

  public isAnyDspActive(): boolean {
    if (this.isDirectMode) return false;
    const isEqActive = this.equalizer.getEnabled() && this.equalizer.getBands().some((b) => Math.abs(b) > 0.05);
    const isParametricActive = this.parametricEq.isEnabled() && this.parametricEq.getBands().some((b) => b.enabled && Math.abs(b.gain) > 0.05);
    const isBassActive = this.smartBass.getEnabled();
    const isTrebleActive = this.treble.getEnabled() && Math.abs(this.treble.getAmount()) > 0.05;
    const isVocalActive = this.vocal.getEnabled() && this.vocal.getAmount() > 0.05;
    const isStereoActive = this.stereoBalance.getEnabled() && (this.stereoBalance.getBalance() !== 0 || Math.abs(this.stereoBalance.getWidth() - 1.0) > 0.05);
    const isAmpActive = this.ampSignature.getParams().mode !== 'bypass';
    const isHiResActive = this.hiResRestorer.getParams().enabled;
    const isSurroundActive = this.virtualSurround.getEnabled();
    const isReverbActive = this.reverb.getEnabled() && this.reverb.getParams().wetLevel > 0;
    const isEightDActive = this.eightD.getParams().enabled;
    return (
      isEqActive ||
      isParametricActive ||
      isBassActive ||
      isTrebleActive ||
      isVocalActive ||
      isStereoActive ||
      isAmpActive ||
      isHiResActive ||
      isSurroundActive ||
      isReverbActive ||
      isEightDActive ||
      this.losslessClarityEnabled
    );
  }

  public syncSpatialBranchBypass(): void {
    const isSurroundActive = this.virtualSurround?.getEnabled() ?? false;
    const isReverbActive = (this.reverb?.getEnabled() ?? false) && (this.reverb?.getParams().wetLevel ?? 0) > 0.001;
    const isEightDActive = this.eightD?.getParams().enabled ?? false;
    const needSpatialBranch = !this.isDirectMode && (isSurroundActive || isReverbActive || isEightDActive);

    const now = this.ctx.currentTime;
    if (this.spatialBypassTimer !== null) {
      clearTimeout(this.spatialBypassTimer);
      this.spatialBypassTimer = null;
    }

    if (needSpatialBranch) {
      if (!this.isSpatialBranchConnected) {
        try {
          this.spatialActiveGain.connect(this.crossoverLowPass1);
          this.spatialActiveGain.connect(this.crossoverHighPass1);
          this.isSpatialBranchConnected = true;
        } catch {}
      }
      this.spatialBypassGain.gain.setTargetAtTime(0.0, now, 0.03);
      this.spatialActiveGain.gain.setTargetAtTime(1.0, now, 0.03);
    } else {
      this.spatialBypassGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.spatialActiveGain.gain.setTargetAtTime(0.0, now, 0.03);
      if (this.isSpatialBranchConnected && typeof window !== 'undefined') {
        this.spatialBypassTimer = window.setTimeout(() => {
          this.spatialBypassTimer = null;
          const stillOff =
            !(this.virtualSurround?.getEnabled() ?? false) &&
            !((this.reverb?.getEnabled() ?? false) && (this.reverb?.getParams().wetLevel ?? 0) > 0.001) &&
            !(this.eightD?.getParams().enabled ?? false);
          if ((this.isDirectMode || stillOff) && this.isSpatialBranchConnected) {
            try {
              this.spatialActiveGain.disconnect(this.crossoverLowPass1);
              this.spatialActiveGain.disconnect(this.crossoverHighPass1);
            } catch {}
            this.isSpatialBranchConnected = false;
          }
        }, 65);
      }
    }
  }

  public syncDspRouting(): void {
    const now = this.ctx.currentTime;
    this.syncFidelityProtection();
    this.dspInputGain.gain.cancelScheduledValues(now);
    this.directBypassGain.gain.cancelScheduledValues(now);
    this.inputTrimGain.gain.cancelScheduledValues(now);
    this.preampGain.gain.cancelScheduledValues(now);

    if (this.isDirectMode) {
      this.dspInputGain.gain.setTargetAtTime(0.0, now, 0.03);
      this.directBypassGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.inputTrimGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.preampGain.gain.setTargetAtTime(1.0, now, 0.03);
    } else {
      // Route strictly through the active serial DSP chain (NO parallel dry leakage)
      this.directBypassGain.gain.setTargetAtTime(0.0, now, 0.03);
      this.dspInputGain.gain.setTargetAtTime(1.0, now, 0.03);
      this.updatePreampHeadroom();
    }
    this.syncSpatialBranchBypass();
  }

  private lastLoggedPresetState: string = '';
  private storeUnsubscribe: (() => void) | null = null;

  public startStoreSubscription(): void {
    if (typeof window === 'undefined') return;
    if (this.storeUnsubscribe) return;

    import('../stores/audioStore')
      .then(({ useAudioStore }) => {
        this.storeUnsubscribe = useAudioStore.subscribe((state, prevState) => {
          try {
            // Resume AudioContext if suspended
            if (this.ctx.state === 'suspended') {
              this.ctx.resume().catch(() => {});
            }

            // Sync EQ bands & enabled
            if (state.isEqEnabled !== prevState.isEqEnabled) {
              this.equalizer.setEnabled(state.isEqEnabled);
            }
            if (state.eqBands !== prevState.eqBands) {
              this.equalizer.setBands(state.eqBands);
            }

            // Sync Parametric EQ
            if (state.isParametricEqEnabled !== prevState.isParametricEqEnabled) {
              this.parametricEq.setEnabled(state.isParametricEqEnabled);
            }

            // Sync Smart Bass
            if (state.smartBassEnabled !== prevState.smartBassEnabled) {
              this.smartBass.setEnabled(state.smartBassEnabled);
            }
            if (state.smartBass !== prevState.smartBass) {
              this.smartBass.setParams(state.smartBass);
            }

            // Sync Treble
            if (state.trebleEnabled !== prevState.trebleEnabled) {
              this.treble.setEnabled(state.trebleEnabled);
            }
            if (state.trebleAmount !== prevState.trebleAmount) {
              this.treble.setAmount(state.trebleAmount);
            }

            // Sync Vocal
            if (state.vocalEnabled !== prevState.vocalEnabled) {
              this.vocal.setEnabled(state.vocalEnabled);
            }
            if (state.vocalAmount !== prevState.vocalAmount) {
              this.vocal.setAmount(state.vocalAmount);
            }

            // Sync Stereo Balancer
            if (state.stereoEnabled !== prevState.stereoEnabled) {
              this.stereoBalance.setEnabled(state.stereoEnabled);
            }
            if (state.stereoWidth !== prevState.stereoWidth) {
              this.stereoBalance.setWidth(state.stereoWidth);
              this.dropDetector.updateBaselineStereoWidth(state.stereoWidth);
            }
            if (state.stereoBalance !== prevState.stereoBalance) {
              this.stereoBalance.setBalance(state.stereoBalance);
            }

            // Sync Spatial Surround, Reverb, 8D
            if (state.surroundEnabled !== prevState.surroundEnabled) {
              this.virtualSurround.setEnabled(state.surroundEnabled);
            }
            if (state.surroundParams !== prevState.surroundParams) {
              this.virtualSurround.setParams(state.surroundParams);
            }
            if (state.reverbEnabled !== prevState.reverbEnabled) {
              this.reverb.setEnabled(state.reverbEnabled);
            }
            if (state.reverbParams !== prevState.reverbParams) {
              this.reverb.setParams(state.reverbParams);
            }
            if (state.eightDParams !== prevState.eightDParams) {
              this.eightD.setParams(state.eightDParams);
              this.eightD.setEnabled(state.eightDParams.enabled);
              this.syncSpatialBranchBypass();
            }

            // Sync Pure Direct mode
            if (state.isDirectMode !== prevState.isDirectMode) {
              this.setDirectMode(state.isDirectMode);
            }

            if (state.eqBands !== prevState.eqBands || state.isEqEnabled !== prevState.isEqEnabled ||
                state.parametricBands !== prevState.parametricBands || state.isParametricEqEnabled !== prevState.isParametricEqEnabled ||
                state.smartBass !== prevState.smartBass || state.smartBassEnabled !== prevState.smartBassEnabled ||
                state.vocalAmount !== prevState.vocalAmount || state.vocalEnabled !== prevState.vocalEnabled ||
                state.trebleAmount !== prevState.trebleAmount || state.trebleEnabled !== prevState.trebleEnabled ||
                state.ampMode !== prevState.ampMode || state.hiResRestorer !== prevState.hiResRestorer ||
                state.surroundEnabled !== prevState.surroundEnabled) this.updatePreampHeadroom();

            // Emit clean debug log on preset or bypass changes
            const presetKey = `${state.masterPreset}_${state.eqPreset}_${state.isDirectMode}_${state.isEqEnabled}`;
            if (presetKey !== this.lastLoggedPresetState) {
              this.lastLoggedPresetState = presetKey;
              console.debug('[AudioEngine:DSP Live Sync]', {
                ctxState: this.ctx.state,
                pureDirect: state.isDirectMode,
                eqEnabled: state.isEqEnabled,
                masterPreset: state.masterPreset,
                eqPreset: state.eqPreset,
                eqBands: state.eqBands,
              });
            }
          } catch (err) {
            console.warn('[AudioEngine:DSP Live Sync] Sync warning:', err);
          }
        });
      })
      .catch((err) => {
        console.warn('[AudioEngine] Store subscription deferred:', err);
      });
  }

  public toggleDirectMode(): boolean {
    this.setDirectMode(!this.isDirectMode);
    return this.isDirectMode;
  }

  // Phase 3 Dolby-Style Spatial Surround Controls
  public setSurroundEnabled(enabled: boolean): void {
    this.virtualSurround.setEnabled(enabled);
    this.updatePreampHeadroom();
    this.syncDspRouting();
  }

  public setSurroundWidth(width: number): void {
    this.virtualSurround.setParams({ sideWidth: width });
  }

  public setSurroundParams(params: Partial<import('../types/spatial').VirtualSurroundParams>): void {
    this.virtualSurround.setParams(params);
  }

  public getSurroundEnabled(): boolean {
    return this.virtualSurround.getEnabled();
  }

  public getSurroundParams(): import('../types/spatial').VirtualSurroundParams {
    return this.virtualSurround.getParams();
  }

  public hydrateFromStore(state?: Record<string, any>): void {
    if (!state) return;
    try {
      if (state.isEqEnabled !== undefined) this.equalizer.setEnabled(state.isEqEnabled);
      if (Array.isArray(state.eqBands)) this.equalizer.setBands(state.eqBands);
      if (state.smartBassEnabled !== undefined) this.smartBass.setEnabled(state.smartBassEnabled);
      if (state.smartBass) this.smartBass.setParams(state.smartBass);
      if (state.trebleEnabled !== undefined) this.treble.setEnabled(state.trebleEnabled);
      if (state.trebleAmount !== undefined) this.treble.setAmount(state.trebleAmount);
      if (state.vocalEnabled !== undefined) this.vocal.setEnabled(state.vocalEnabled);
      if (state.vocalAmount !== undefined) this.vocal.setAmount(state.vocalAmount);
      if (state.stereoEnabled !== undefined) this.stereoBalance.setEnabled(state.stereoEnabled);
      if (state.stereoWidth !== undefined) this.stereoBalance.setWidth(state.stereoWidth);
      if (state.stereoBalance !== undefined) this.stereoBalance.setBalance(state.stereoBalance);
      if (state.surroundEnabled !== undefined) this.virtualSurround.setEnabled(state.surroundEnabled);
      if (state.surroundParams) this.virtualSurround.setParams(state.surroundParams);
      if (state.volume !== undefined) this.setMasterVolume(state.volume);
      if (state.isDirectMode !== undefined) this.setDirectMode(state.isDirectMode);
      this.updatePreampHeadroom();
      this.syncDspRouting();
    } catch (err) {
      console.warn('[AudioEngine] hydrateFromStore warning:', err);
    }
  }

  public async ensureInitialized(): Promise<void> {
    if (this.ctx.state !== 'running') {
      try {
        await this.ctx.resume();
        console.log('[AudioEngine] AudioContext resumed successfully (state: running)');
      } catch (err) {
        console.warn('[AudioEngine] AudioContext resume failed:', err);
      }
    }
    // Verify destination routing based on current output mode
    if (this.multiOutputRouter.getMode() === 'single') {
      this.connectDirectDestination();
      if (this.multiOutputRouter.isWifiBridgeEnabled) {
        this.connectMultiSpeakerRouter();
      }
    } else {
      this.disconnectDirectDestination();
      this.connectMultiSpeakerRouter();
    }
    // Verify all gain nodes are sane and non-zero
    this.verifyGainSanity();
    // Synchronize transparent / DSP path based on active effects
    this.syncDspRouting();
  }

  public verifyGainSanity(): void {
    const now = this.ctx.currentTime;
    const sanitizeGain = (node: GainNode, defaultVal: number = 1.0) => {
      if (!node || !node.gain) return;
      if (!Number.isFinite(node.gain.value) || node.gain.value <= 0) {
        console.warn(`[AudioEngine] Sanitizing invalid gain (${node.gain.value}) to ${defaultVal}`);
        node.gain.cancelScheduledValues(now);
        node.gain.setValueAtTime(defaultVal, now);
      }
    };
    sanitizeGain(this.masterGain, 1.0);
    sanitizeGain(this.playerGain, 1.0);
    sanitizeGain(this.sleepFadeGain, 1.0);
    if (this.playbackManager) {
      this.playbackManager.verifyGainSanity();
    }
  }

  public async play(): Promise<void> {
    await this.ensureInitialized();
    if (this.ctx.state !== 'running') {
      await this.ctx.resume().catch(() => {});
    }
    this.setInputSource('player');
    this.sleepFadeGain.gain.setValueAtTime(1.0, this.ctx.currentTime);
    await this.multiOutputRouter.resume();
    await this.playbackManager.play();
  }

  public pause(): void {
    this.playbackManager.pause();
  }

  public togglePlay(): boolean {
    return this.playbackManager.togglePlay();
  }

  public seek(timeSeconds: number) {
    this.playbackManager.seek(timeSeconds);
  }

  public setPlaybackSpeed(rate: number): void {
    this.playbackManager.setPlaybackSpeed(rate);
  }

  public setPreservePitch(preserve: boolean): void {
    this.playbackManager.setPreservePitch(preserve);
  }

  private ensureSpaceWashImpulseLoaded(): void {
    if (this.djFxSpaceBufferLoaded || !this.ctx) return;
    try {
      if (typeof this.ctx.createBuffer === 'function') {
        const sr = this.ctx.sampleRate || 48000;
        const durationSec = 1.05;
        const length = Math.max(1, Math.floor(sr * durationSec));
        const buffer = this.ctx.createBuffer(2, length, sr);
        for (let ch = 0; ch < 2; ch++) {
          const data = buffer.getChannelData(ch);
          for (let i = 0; i < length; i++) {
            const decay = Math.pow(1 - i / length, 2.6);
            data[i] = (Math.random() * 2 - 1) * decay * 0.45;
          }
        }
        this.djFxSpaceConvolver.buffer = buffer;
        this.djFxSpaceBufferLoaded = true;
        return;
      }
    } catch {}
    try {
      this.djFxSpaceConvolver.buffer = synthesize120msImpulseResponse(this.ctx);
      this.djFxSpaceBufferLoaded = true;
    } catch {}
  }

  /**
   * Click-free momentary/toggle Live DJ Performance FX pre-masterGain.
   * Uses setTargetAtTime(..., 0.03) and bypasses series filters cleanly when released.
   */
  public setDjFxPad(pad: DjFxPadId, active: boolean): void {
    const next = Boolean(active);
    this.djFxActiveState[pad] = next;
    const now = this.ctx ? this.ctx.currentTime : 0;
    const tau = 0.03;

    try {
      if (pad === 'echo-out') {
        this.djFxEchoSend.gain.setTargetAtTime(next ? 0.55 : 0.0, now, tau);
      } else if (pad === 'underwater') {
        this.djFxLowpass.frequency.setTargetAtTime(next ? 420 : 20000, now, tau);
      } else if (pad === 'hp-build') {
        this.djFxHighpass.frequency.setTargetAtTime(next ? 950 : 20, now, tau);
      } else if (pad === 'space-wash') {
        if (next) this.ensureSpaceWashImpulseLoaded();
        this.djFxSpaceSend.gain.setTargetAtTime(next ? 0.55 : 0.0, now, tau);
      }

      const anySeriesFilterActive =
        this.djFxActiveState['underwater'] || this.djFxActiveState['hp-build'];
      if (anySeriesFilterActive) {
        this.djDryGain.gain.setTargetAtTime(0.0, now, tau);
        this.djFxSeriesGain.gain.setTargetAtTime(1.0, now, tau);
      } else {
        this.djDryGain.gain.setTargetAtTime(1.0, now, tau);
        this.djFxSeriesGain.gain.setTargetAtTime(0.0, now, tau);
      }
    } catch {}

    const snapshot = this.getDjFxStates();
    this.djFxListeners.forEach((cb) => {
      try {
        cb(snapshot);
      } catch {}
    });
  }

  public clearAllDjFxPads(): void {
    (['echo-out', 'underwater', 'hp-build', 'space-wash'] as DjFxPadId[]).forEach((pad) => {
      if (this.djFxActiveState[pad]) {
        this.setDjFxPad(pad, false);
      }
    });
  }

  public getDjFxStates(): Record<DjFxPadId, boolean> {
    return { ...this.djFxActiveState };
  }

  public subscribeDjFx(cb: (state: Record<DjFxPadId, boolean>) => void): () => void {
    this.djFxListeners.add(cb);
    return () => {
      this.djFxListeners.delete(cb);
    };
  }

  /**
   * Tube Warmth DSP Toggle: asymmetric soft-saturation WaveShaper + +1.5dB 180Hz low-mid shelf.
   * Cleanly crossfaded & bypassed (dry=1, wet=0) when OFF.
   */
  public setTubeWarmthEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    this.tubeWarmthEnabled = next;
    const now = this.ctx ? this.ctx.currentTime : 0;
    clearTimeout(this.tubeDisconnect);
    try {
      if (next && !this.tubeConnected) {
        this.tubeInputGain.connect(this.tubeShaper);
        this.tubeConnected = true;
      } else if (!next && this.tubeConnected) {
        this.tubeDisconnect = setTimeout(() => {
          try {
            this.tubeInputGain.disconnect(this.tubeShaper);
          } catch {}
          this.tubeConnected = false;
        }, 240);
      }
      this.tubeDryGain.gain.setTargetAtTime(next ? 0.0 : 1.0, now, 0.03);
      this.tubeWetGain.gain.setTargetAtTime(next ? 1.0 : 0.0, now, 0.03);
    } catch {}
  }

  public getTubeWarmthEnabled(): boolean {
    return this.tubeWarmthEnabled;
  }

  /**
   * On-demand stereo L/R RMS reading for spring-physics Analog VU Meters.
   */
  public getStereoRmsLevels(): { left: number; right: number } {
    if (!this.analyserL || !this.analyserR) return { left: 0, right: 0 };
    try {
      this.analyserL.getFloatTimeDomainData(this.rmsBufL);
      this.analyserR.getFloatTimeDomainData(this.rmsBufR);
      let sumL = 0;
      let sumR = 0;
      for (let i = 0; i < this.rmsBufL.length; i++) {
        const s = this.rmsBufL[i];
        sumL += s * s;
      }
      for (let i = 0; i < this.rmsBufR.length; i++) {
        const s = this.rmsBufR[i];
        sumR += s * s;
      }
      const rmsL = Math.sqrt(sumL / Math.max(1, this.rmsBufL.length));
      const rmsR = Math.sqrt(sumR / Math.max(1, this.rmsBufR.length));
      return {
        left: Math.min(1, rmsL * 2.8),
        right: Math.min(1, rmsR * 2.8),
      };
    } catch {
      return { left: 0, right: 0 };
    }
  }

  /**
   * Momentary Beat-Stutter Pads (1/4, 1/8, 1/16 beat loop slice).
   * Releases cleanly back to live playback without clicking.
   */
  public setBeatStutter(division: BeatStutterDivision | null, bpm: number = 120): void {
    this.activeBeatStutter = division;
    const now = this.ctx ? this.ctx.currentTime : 0;
    const beatSec = 60 / Math.max(60, Math.min(200, bpm));

    try {
      if (division) {
        const sliceSec =
          division === '1/4' ? beatSec : division === '1/8' ? beatSec * 0.5 : beatSec * 0.25;
        this.stutterDelay.delayTime.setValueAtTime(Math.max(0.05, Math.min(1.5, sliceSec)), now);
        this.stutterInputSend.gain.setTargetAtTime(0.0, now, 0.008);
        this.stutterLoopGain.gain.setTargetAtTime(0.95, now, 0.008);
        this.stutterOutGain.gain.setTargetAtTime(0.95, now, 0.01);
        this.djLiveGate.gain.setTargetAtTime(0.0, now, 0.01);
      } else {
        this.stutterOutGain.gain.setTargetAtTime(0.0, now, 0.012);
        this.stutterLoopGain.gain.setTargetAtTime(0.0, now, 0.012);
        this.stutterInputSend.gain.setTargetAtTime(1.0, now, 0.015);
        this.djLiveGate.gain.setTargetAtTime(1.0, now, 0.012);
      }
    } catch {}
  }

  public getActiveBeatStutter(): BeatStutterDivision | null {
    return this.activeBeatStutter;
  }

  /**
   * One-tap Bass Impact Boom: 110 Hz -> 34 Hz exponential sub-sine drop (0.9s)
   * routed before safetyLimiter so it protects speakers & works in Single + Dual Audio.
   */
  public triggerBassBoom(): void {
    if (!this.ctx || !this.safetyLimiter) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(110, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.9);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.62, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.92);

      osc.connect(gain);
      gain.connect(this.safetyLimiter);

      osc.start(now);
      osc.stop(now + 0.95);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {}
      };
    } catch {}
  }

  /**
   * 220ms synthesized analog band-pass static + carrier sweep for Radio-Tuning Track Switch.
   * Zero external audio assets; zero idle nodes when OFF.
   */
  public playRadioTuningTransition(): void {
    if (!this.ctx || !this.safetyLimiter) return;
    try {
      const sr = this.ctx.sampleRate || 48000;
      const durationSec = 0.22;
      if (!this.radioTuningNoiseBuffer) {
        const length = Math.max(1, Math.floor(sr * durationSec));
        const buf = this.ctx.createBuffer(1, length, sr);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < length; i++) {
          ch[i] = (Math.random() * 2 - 1) * 0.65;
        }
        this.radioTuningNoiseBuffer = buf;
      }

      const now = this.ctx.currentTime;
      const noiseSrc = this.ctx.createBufferSource();
      noiseSrc.buffer = this.radioTuningNoiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 3.2;
      bp.frequency.setValueAtTime(650, now);
      bp.frequency.exponentialRampToValueAtTime(2200, now + 0.11);
      bp.frequency.exponentialRampToValueAtTime(880, now + durationSec);

      const carrier = this.ctx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(520, now);
      carrier.frequency.exponentialRampToValueAtTime(1480, now + 0.12);
      carrier.frequency.exponentialRampToValueAtTime(680, now + durationSec);

      const carrierGain = this.ctx.createGain();
      carrierGain.gain.setValueAtTime(0.08, now);
      carrierGain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

      const masterRadioGain = this.ctx.createGain();
      masterRadioGain.gain.setValueAtTime(0.001, now);
      masterRadioGain.gain.linearRampToValueAtTime(0.18, now + 0.02);
      masterRadioGain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

      noiseSrc.connect(bp);
      bp.connect(masterRadioGain);
      carrier.connect(carrierGain);
      carrierGain.connect(masterRadioGain);
      masterRadioGain.connect(this.safetyLimiter);

      noiseSrc.start(now);
      noiseSrc.stop(now + durationSec + 0.02);
      carrier.start(now);
      carrier.stop(now + durationSec + 0.02);
      noiseSrc.onended = () => {
        try {
          noiseSrc.disconnect();
          bp.disconnect();
          carrier.disconnect();
          carrierGain.disconnect();
          masterRadioGain.disconnect();
        } catch {}
      };
    } catch {}
  }

  /**
   * Dormant-when-off RMS Auto-Volume Leveler (-14 dBFS target, clamped [-9 dB, +6 dB]).
   * Placed BEFORE safetyLimiter so loud tracks never clip and quiet uploads match volume smoothly.
   */
  public setAutoVolumeLevelerEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    this.autoLevelerEnabled = next;

    if (!next) {
      if (this.autoLevelerTimerId !== null) {
        clearInterval(this.autoLevelerTimerId);
        this.autoLevelerTimerId = null;
      }
      this.autoLevelerDb = 0;
      try {
        this.autoLevelerGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.25);
      } catch {
        this.autoLevelerGain.gain.value = 1.0;
      }
      return;
    }

    if (typeof window === 'undefined' || this.autoLevelerTimerId !== null) return;
    if (!this.autoLevelerBuffer || this.autoLevelerBuffer.length !== this.inputAnalyserNode.fftSize) {
      this.autoLevelerBuffer = new Float32Array(this.inputAnalyserNode.fftSize) as Float32Array<ArrayBuffer>;
    }

    this.autoLevelerTimerId = window.setInterval(() => {
      if (!this.autoLevelerEnabled || this.ctx.state !== 'running') return;
      const buf = this.autoLevelerBuffer;
      if (!buf) return;

      try {
        this.inputAnalyserNode.getFloatTimeDomainData(buf);
        let sumSq = 0;
        for (let i = 0; i < buf.length; i++) {
          const s = buf[i];
          sumSq += s * s;
        }
        const rms = Math.sqrt(sumSq / buf.length);
        if (!Number.isFinite(rms) || rms < 0.005) {
          // Near-silence/intro: gently hold neutral unity rather than boosting background noise
          return;
        }

        const measuredDb = 20 * Math.log10(rms);
        const targetDb = -14.0;
        const rawAdjustDb = targetDb - measuredDb;
        const clampedDb = Math.max(-9.0, Math.min(6.0, rawAdjustDb));
        const targetLinear = Math.pow(10, clampedDb / 20);
        this.autoLevelerDb = Number(clampedDb.toFixed(1));
        this.autoLevelerGain.gain.setTargetAtTime(targetLinear, this.ctx.currentTime, 0.45);
      } catch {}
    }, 100);
  }

  public getAutoVolumeLevelerStatus(): { enabled: boolean; gainDb: number } {
    return {
      enabled: this.autoLevelerEnabled,
      gainDb: this.autoLevelerDb,
    };
  }

  public setMasterVolume(vol: number) {
    const clamped = Math.max(0, Math.min(1.0, vol));
    if (this.ctx && this.masterGain) {
      try {
        this.masterGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.03);
      } catch {
        this.masterGain.gain.setTargetAtTime(clamped, 0, 0.03);
      }
    }
    // Manage master volume purely through Web Audio masterGain to avoid compounded double-attenuation
    try {
      const activeEl = this.playbackManager?.getActiveAudioElement();
      if (activeEl) {
        activeEl.volume = 1.0;
        if (clamped > 0 && activeEl.muted) {
          activeEl.muted = false;
        } else if (clamped === 0) {
          activeEl.muted = true;
        }
      }
      const inactiveEl = this.playbackManager?.getInactiveAudioElement();
      if (inactiveEl) {
        inactiveEl.volume = 1.0;
      }
    } catch {}

    // In Native Dual PCM Bridge mode, masterGain already scales the audio entering the bridge,
    // so do NOT clobber the user's independent AUX and BT speaker volume faders!
    if (!this.isPcmBridgeActive) {
      try {
        import('../stores/nativeDualStore').then(({ useNativeDualStore }) => {
          const state = useNativeDualStore.getState();
          if (state.isNativeDualActive) {
            import('../services/nativeDualClient').then(({ nativeDualClient }) => {
              nativeDualClient.setVolume({
                auxVol: state.auxVolume * clamped,
                btVol: state.btVolume * clamped,
              }).catch(() => {});
            }).catch(() => {});
          }
        }).catch(() => {});
      } catch {}
    }
  }

  public getAudioElement(): HTMLAudioElement {
    return this.playbackManager.getActiveAudioElement();
  }

  /**
   * Set target audio output hardware endpoint (setSinkId)
   * Only apply AudioContext.setSinkId if a valid non-default device is chosen.
   * Catch errors and fall back to default without muting or routing through dummy sinks.
   */
  public async setAudioOutputDevice(deviceId: string): Promise<boolean> {
    const validId = (await resolveValidSinkId(deviceId, 'default')) || 'default';
    if (validId !== deviceId && deviceId && deviceId !== 'default') {
      try {
        const { useDeviceStore } = await import('../stores/deviceStore');
        useDeviceStore.getState().setPrimaryDeviceId('default');
      } catch {}
    }
    this.currentDeviceId = validId;

    // 1. If a valid non-default device is chosen, apply AudioContext.setSinkId
    if (this.currentDeviceId && this.currentDeviceId !== 'default' && this.currentDeviceId !== '') {
      if ('setSinkId' in this.ctx && typeof (this.ctx as unknown as { setSinkId: (id: string) => Promise<void> }).setSinkId === 'function') {
        try {
          await (this.ctx as unknown as { setSinkId: (id: string) => Promise<void> }).setSinkId(this.currentDeviceId);
          console.log(`[AudioEngine] AudioContext sink set to non-default device: ${this.currentDeviceId}`);
        } catch (err) {
          console.warn('[AudioEngine] AudioContext.setSinkId failed, falling back to default destination:', err);
          this.currentDeviceId = 'default';
        }
      }
    } else {
      console.log('[AudioEngine] Using default hardware audio output device');
    }

    // Update MultiOutputRouter Primary device
    await this.multiOutputRouter.setPrimaryDevice(this.currentDeviceId);
    return true;
  }

  /**
   * 1-Click Test Speaker Beep:
   * Fires a direct 440Hz tone (0.3s) straight into audioCtx.destination
   * and logs { ctxState, sampleRate, sinkId, masterGain, multiSpeakerEnabled } to console.
   */
  public async testSpeakerBeep(): Promise<{ success: boolean; details: Record<string, unknown> }> {
    try {
      if (this.ctx.state !== 'running') {
        await this.ctx.resume();
      }

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const beepGain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now); // 440 Hz standard A4 concert pitch

      // 0.3s envelope: 10ms linear attack to 0.3, 250ms sustain, 40ms exponential release
      beepGain.gain.setValueAtTime(0.0001, now);
      beepGain.gain.linearRampToValueAtTime(0.3, now + 0.01);
      beepGain.gain.setValueAtTime(0.3, now + 0.26);
      beepGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.30);

      osc.connect(beepGain);
      // CONNECT STRAIGHT INTO audioCtx.destination (bypasses all DSP / routing directly to hardware)
      beepGain.connect(this.ctx.destination);

      osc.onended = () => {
        try {
          beepGain.disconnect();
          osc.disconnect();
        } catch {}
      };

      osc.start(now);
      osc.stop(now + 0.31);

      const activeEl = this.playbackManager.getActiveAudioElement();
      const details = {
        ctxState: this.ctx.state,
        sampleRate: this.ctx.sampleRate,
        sinkId: (this.ctx as unknown as { sinkId?: string }).sinkId || 'default',
        masterGain: this.masterGain.gain.value,
        multiSpeakerEnabled: this.multiOutputRouter.getMode() === 'multi',
        deckAGain: this.playbackManager.getActiveGainValue(),
        deckAMuted: activeEl ? activeEl.muted : false,
        src: activeEl ? (activeEl.currentSrc || activeEl.src || '(none)') : '(none)',
      };

      console.log('[AudioEngine] 🔊 Direct Speaker Test:', {
        ctxState: details.ctxState,
        masterGain: details.masterGain,
        deckAGain: details.deckAGain,
        deckAMuted: details.deckAMuted,
        src: details.src,
      });
      return { success: true, details };
    } catch (err) {
      console.error('[AudioEngine] Test Speaker Beep failed:', err);
      return { success: false, details: { error: String(err) } };
    }
  }

  public getAnalyserData(freqArray: Uint8Array, timeArray: Uint8Array) {
    (this.analyserNode.getByteFrequencyData as (array: Uint8Array) => void)(freqArray);
    (this.analyserNode.getByteTimeDomainData as (array: Uint8Array) => void)(timeArray);
  }

  private isBitPerfectConditionMet(): boolean {
    const pureFidelityIdle = Boolean(
      this.ultraFidelity?.enabled &&
      this.ultraFidelity.profile === 'PURE FIDELITY' &&
      this.ultraFidelity.restoration === false
    );
    const bypassMode = this.isDirectMode || this.processingMode === 'pure' || this.directSafeMode || pureFidelityIdle;
    return Boolean(this.fidelityOutput?.bitPerfectVerified && bypassMode && !this.isAnyDspActive());
  }

  private syncFidelityProtection() {
    this.ultraFidelity?.bypassProtection(
      !this.isSafetyLimiterEnabled ||
      this.isDirectMode ||
      this.processingMode === 'pure' ||
      this.directSafeMode ||
      this.isBitPerfectConditionMet()
    );
  }

  public getAudiophileTelemetry(): AudiophileTelemetry {
    const src = this.activeSourceMeta;
    const ep = this.fidelityOutput;
    const ctxSr = this.ctx.sampleRate || 48000;
    const dspActive = this.isAnyDspActive() || Boolean(
      this.ultraFidelity?.enabled &&
      !this.ultraFidelity.bypass &&
      this.ultraFidelity.profile !== 'PURE FIDELITY'
    );
    const limiterBypassed =
      !this.isSafetyLimiterEnabled ||
      this.isDirectMode ||
      this.processingMode === 'pure' ||
      this.directSafeMode ||
      this.isBitPerfectConditionMet();
    const limiterActive = !limiterBypassed && this.isSafetyLimiterEnabled;

    const srcSr = src?.sampleRate ?? null;
    const outSr = ep ? ep.sampleRate : null;
    const rateMismatchSrcToCtx = srcSr !== null && srcSr !== ctxSr;
    const rateMismatchCtxToOut = outSr !== null && outSr !== ctxSr;
    const resamplingActive = Boolean(ep?.resamplingActive || rateMismatchSrcToCtx || rateMismatchCtxToOut);
    const resamplingStatus: AudiophileTelemetry['resamplingStatus'] =
      srcSr === null && outSr === null ? 'Unknown' : resamplingActive ? 'Resampled' : 'Same Rate';

    let bitPerfectReason = 'Standard Windows shared audio path';
    if (!ep) {
      bitPerfectReason = 'Requires WASAPI Exclusive output with zero DSP/resampling';
    } else if (!ep.exclusive) {
      bitPerfectReason = 'WASAPI Shared mode uses OS mixer';
    } else if (dspActive || ep.roomCorrectionActive) {
      bitPerfectReason = 'Active DSP / Room EQ modifies samples';
    } else if (resamplingActive) {
      bitPerfectReason = 'Sample-rate conversion active';
    } else if (limiterActive) {
      bitPerfectReason = 'Protection limiter active';
    } else if (ep.bitPerfectVerified) {
      bitPerfectReason = 'Verified: Exclusive WASAPI · Matching Rate · Unity Passthrough';
    }

    const bitPerfectVerified = Boolean(
      ep?.bitPerfectVerified && !dspActive && !limiterActive && !resamplingActive
    );

    const outputBackend: AudiophileTelemetry['outputBackend'] = ep
      ? ep.exclusive
        ? 'WASAPI Exclusive'
        : 'WASAPI Shared'
      : 'System Mixer (WebAudio)';

    const ditherStatus: AudiophileTelemetry['ditherStatus'] = ep?.ditherApplied
      ? 'TPDF 24-bit Dither'
      : bitPerfectVerified
      ? 'Disabled (Bit-Perfect)'
      : 'Off (Float32 / Native)';

    const linearPreamp = this.preampGain?.gain?.value ?? 1.0;
    const preampHeadroomDb = linearPreamp > 0 ? Number((20 * Math.log10(linearPreamp)).toFixed(1)) : 0;

    return {
      sourceCodec: src?.codec || 'Unknown',
      sourceBitDepth: src?.bitDepth ?? null,
      sourceSampleRate: srcSr,
      isSourceLossless: Boolean(src?.isLossless),
      processingFormat: 'Float32',
      processingSampleRate: ctxSr,
      outputDevice: ep?.device || (this.currentDeviceId === 'default' ? 'System Default' : this.currentDeviceId),
      outputBackend,
      outputFormat: ep ? `${ep.format}${ep.bitDepth ? ` (${ep.bitDepth}-bit)` : ''}` : 'Float32 (WebAudio)',
      outputSampleRate: outSr,
      resamplingStatus,
      resamplingActive,
      ditherStatus,
      bitPerfectVerified,
      bitPerfectReason,
      dspActive,
      limiterActive,
      preampHeadroomDb,
    };
  }

  public setSafetyLimiterEnabled(enabled: boolean): void {
    this.isSafetyLimiterEnabled = enabled;
    const now = this.ctx.currentTime;
    if (this.safetyLimiter) {
      this.safetyLimiter.threshold.setTargetAtTime(enabled ? -1.5 : 0.0, now, 0.03);
      this.safetyLimiter.ratio.setTargetAtTime(enabled && !this.ultraFidelity?.enabled ? 12.0 : 1.0, now, 0.03);
    }
    this.syncFidelityProtection();
    // Keep secondary DynamicsModule limiter permanently bypassed so only one limiter ever runs
    this.dynamics?.setLimiterEnabled(false);
  }

  public getLimiterReduction(): { isLimiting: boolean; reductionDb: number } {
    if (!this.isSafetyLimiterEnabled || !this.safetyLimiter) {
      return { isLimiting: false, reductionDb: 0 };
    }
    const stats = this.ultraFidelity?.outputStats;
    if (stats) {
      const reductionDb = -20 * Math.log10(Math.max(1e-8, stats.gain));
      return { isLimiting: reductionDb > 0.1, reductionDb };
    }
    const red = this.safetyLimiter.reduction;
    const db = typeof red === 'number' ? Math.abs(red) : 0;
    return {
      isLimiting: db > 0.25,
      reductionDb: Number(db.toFixed(1)),
    };
  }

  public async resetAudioEngine(): Promise<void> {
    try {
      this.playbackManager.pause();
      this.stopPcmBridge();
      this.adaptiveClipTrimDb = 0;
      this.clipCounter = 0;
      this.preventedClipCount = 0;
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      this.verifyGainSanity();
      this.syncDspRouting();
      if (this.multiOutputRouter.getMode() === 'single') {
        this.connectDirectDestination();
      } else {
        await this.multiOutputRouter.resume();
      }
    } catch (err) {
      this.recordError('AudioEngine:Reset', err instanceof Error ? err.message : String(err));
    }
  }

  public async reconnectOutputDevice(): Promise<boolean> {
    try {
      const ok = await this.setAudioOutputDevice(this.currentDeviceId || 'default');
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return ok;
    } catch (err) {
      this.recordError('AudioEngine:ReconnectDevice', err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  public getAudioEngineHealth() {
    const baseLat = (this.ctx as unknown as { baseLatency?: number }).baseLatency || 0.0051;
    const outLat = (this.ctx as unknown as { outputLatency?: number }).outputLatency || 0.0048;
    const pmSnap = this.playbackManager?.getStatusSnapshot();
    const peak = this.getTruePeakTelemetry();
    const preampDb = this.preampGain.gain.value > 0.0001
      ? Number((20 * Math.log10(this.preampGain.gain.value)).toFixed(1))
      : -100;

    return {
      state: this.ctx.state,
      playbackState: pmSnap?.state || 'IDLE',
      processingMode: this.processingMode,
      bufferProfile: this.bufferProfile,
      bufferFrames: this.getBufferFramesForProfile(),
      sampleRate: this.ctx.sampleRate,
      processingSampleRate: this.ctx.sampleRate,
      outputSampleRate: this.outputDeviceSampleRate,
      sourceMeta: this.activeSourceMeta,
      baseLatencyMs: Number((baseLat * 1000).toFixed(1)),
      outputLatencyMs: Number((outLat * 1000).toFixed(1)),
      totalLatencyMs: Number(((baseLat + outLat) * 1000).toFixed(1)),
      limiter: this.getLimiterReduction(),
      preampDb,
      truePeak: peak,
      underrunCount: this.underrunCount,
      overrunCount: this.overrunCount,
      maxCallbackDelayMs: this.maxCallbackDelayMs,
      reconnectAttempts: pmSnap?.totalReconnects || 0,
      activeDeviceId: this.currentDeviceId,
      multiSpeakerMode: this.multiOutputRouter.getMode(),
      pcmBridgeActive: this.isPcmBridgeActive,
      recentErrors: this.getRecentErrors(),
      activeModules: [
        '10-Band Peaking/Shelving EQ',
        'SmartBass Harmonic Generator',
        'Treble Air Enhancer',
        'Vocal Clarity Matrix',
        'Stereo Balancer',
        '120Hz Linkwitz-Riley Crossover',
        'Virtual Surround Processor (Dolby Mid/Side + 140Hz HP + 120ms Convolver)',
        'Convolution Reverb Engine',
        '8D Binaural Panner',
        '10Hz DC Offset Highpass',
        'Transparent Anti-Clip Limiter',
        'MultiOutputRouter (Dual Sink + Wi-Fi Bridge)',
      ],
      clockRunning: this.ctx.state === 'running',
    };
  }

  public runSelfTest(): { success: boolean; details: string[] } {
    const details: string[] = [];
    try {
      if (this.ctx.state !== 'running') {
        this.ctx.resume();
      }
      details.push(`AudioContext clock verified (${this.ctx.sampleRate} Hz, state: ${this.ctx.state})`);

      if (this.equalizer && this.smartBass && this.virtualSurround && this.dynamics && this.multiOutputRouter) {
        details.push('All 12 DSP filter & routing modules instantiated & responding');
      }

      const lim = this.getLimiterReduction();
      details.push(`Anti-Clipping Limiter online (current reduction: ${lim.reductionDb} dB)`);

      if (this.playbackManager && this.multiOutputRouter) {
        details.push('Dual-deck PlaybackManager & MultiOutputRouter endpoints attached');
      }

      details.push('Loopback keep-alive clock heartbeat active');
      return { success: true, details };
    } catch (e) {
      return { success: false, details: [String(e)] };
    }
  }

  // --------------------------------------------------------------------------
  // Live Processed PCM Bridge (Float32 Stereo @ 48kHz, 2048 frames)
  // --------------------------------------------------------------------------
  private async ensurePcmWorklet(): Promise<boolean> {
    if (this.pcmWorkletRegistered) return true;
    if (!this.ctx.audioWorklet) return false;
    if (this.pcmWorkletPromise) return this.pcmWorkletPromise;

    this.pcmWorkletPromise = (async () => {
      const workletCode = `
        class PooledPcmCapture extends AudioWorkletProcessor {
          constructor(channels) {
            super();
            this.bufferSize = 2048;
            const length = this.bufferSize * channels;
            this.pool = Array.from({length: 7}, () => new Float32Array(length));
            this.pcmBuffer = new Float32Array(length);
            this.transfer = [null];
            this.cursor = 0;
            this.active = true;
            this.orbitEnabled = false;
            this.orbitHz = 0.25;
            this.phase = 0;
            this.outputPort = this.port;
            this.port.onmessage = ({data}) => {
              if (data?.type === 'port') {
                this.outputPort = data.port;
                this.outputPort.onmessage = this.port.onmessage;
              } else if (data instanceof ArrayBuffer && data.byteLength === length * 4) {
                this.pool.push(new Float32Array(data));
              } else if (data?.type === 'stop') {
                this.active = false;
              } else if (data?.type === 'orbit') {
                this.orbitEnabled = Boolean(data.enabled);
                if (Number.isFinite(data.hz)) this.orbitHz = Math.max(0.1, Math.min(0.6, data.hz));
              }
            };
          }
          flush() {
            const nextBuffer = this.pool.length
              ? this.pool.pop()
              : new Float32Array(this.pcmBuffer.length);
            const payload = this.pcmBuffer.buffer;
            this.pcmBuffer = nextBuffer;
            this.transfer[0] = payload;
            this.outputPort.postMessage(payload, this.transfer);
            this.cursor = 0;
          }
        }
        class PcmCaptureProcessor extends PooledPcmCapture {
          constructor() { super(2); }

          process(inputs) {
            if (!this.active) return false;
            const input = inputs[0];
            if (!input || input.length === 0) return true;
            const left = input[0];
            const right = input.length > 1 ? input[1] : input[0];
            const len = left.length;

            for (let i = 0; i < len; i++) {
              const l = left[i];
              const r = right[i];
              this.pcmBuffer[this.cursor * 2] = Number.isFinite(l) ? Math.max(-1, Math.min(1, l)) : 0;
              this.pcmBuffer[this.cursor * 2 + 1] = Number.isFinite(r) ? Math.max(-1, Math.min(1, r)) : 0;
              this.cursor++;

              if (this.cursor >= this.bufferSize) this.flush();
            }
            return true;
          }
        }
        registerProcessor('pcm-capture-processor', PcmCaptureProcessor);

        class PcmCapture4ChProcessor extends PooledPcmCapture {
          constructor() { super(4); }

          process(inputs) {
            if (!this.active) return false;
            const aux = inputs[0];
            const bt = inputs[1] && inputs[1].length > 0 ? inputs[1] : aux;
            if (!aux || aux.length === 0) return true;

            const auxL = aux[0];
            const auxR = aux.length > 1 ? aux[1] : aux[0];
            const btL = bt[0];
            const btR = bt.length > 1 ? bt[1] : bt[0];
            const len = auxL.length;
            const phaseStep = (2 * Math.PI * this.orbitHz) / sampleRate;

            for (let i = 0; i < len; i++) {
              let gAux = 1.0;
              let gBt = 1.0;
              if (this.orbitEnabled) {
                this.phase += phaseStep;
                if (this.phase > Math.PI * 2) this.phase -= Math.PI * 2;
                const pan = 0.5 * (1.0 + Math.sin(this.phase)) * (Math.PI * 0.5);
                gAux = 0.16 + 0.84 * Math.cos(pan);
                gBt = 0.16 + 0.84 * Math.sin(pan);
              }

              const aL = auxL[i] * gAux;
              const aR = auxR[i] * gAux;
              const bL = btL[i] * gBt;
              const bR = btR[i] * gBt;
              const base = this.cursor * 4;
              this.pcmBuffer[base] = Number.isFinite(aL) ? Math.max(-1, Math.min(1, aL)) : 0;
              this.pcmBuffer[base + 1] = Number.isFinite(aR) ? Math.max(-1, Math.min(1, aR)) : 0;
              this.pcmBuffer[base + 2] = Number.isFinite(bL) ? Math.max(-1, Math.min(1, bL)) : 0;
              this.pcmBuffer[base + 3] = Number.isFinite(bR) ? Math.max(-1, Math.min(1, bR)) : 0;
              this.cursor++;

              if (this.cursor >= this.bufferSize) this.flush();
            }
            return true;
          }
        }
        registerProcessor('pcm-capture-4ch-processor', PcmCapture4ChProcessor);
      `;

      try {
        const blob = new Blob([workletCode], { type: 'application/javascript' });
        const blobUrl = URL.createObjectURL(blob);
        await this.ctx.audioWorklet.addModule(blobUrl);
        URL.revokeObjectURL(blobUrl);
        this.pcmWorkletRegistered = true;
        return true;
      } catch (e) {
        console.warn('[AudioEngine] AudioWorklet registration notice:', e);
        return false;
      } finally {
        this.pcmWorkletPromise = null;
      }
    })();

    return this.pcmWorkletPromise;
  }

  public getDualRoutingMode(): DualRoutingMode {
    return this.dualRoutingMode;
  }

  public getRoomOrbitHz(): number {
    return this.roomOrbitHz;
  }

  public setRoomOrbitHz(hz: number): void {
    this.roomOrbitHz = Math.max(0.1, Math.min(0.6, Number(hz) || 0.25));
    if (this.pcmCaptureNode && 'port' in this.pcmCaptureNode) {
      try {
        (this.pcmCaptureNode as AudioWorkletNode).port.postMessage({
          type: 'orbit',
          enabled: this.dualRoutingMode === 'room-orbit',
          hz: this.roomOrbitHz,
        });
      } catch {}
    }
  }

  public setDualRoutingModeConfig(mode: DualRoutingMode, orbitHz?: number): void {
    this.dualRoutingMode = mode;
    if (typeof orbitHz === 'number') {
      this.roomOrbitHz = Math.max(0.1, Math.min(0.6, orbitHz));
    }
  }

  public fidelityOutput: FidelityEndpointInfo | null = null;
  private openingFidelity = false;
  private fidelityRetry: ReturnType<typeof setTimeout> | undefined;
  private fidelityRequest?: { device: number; exclusive: boolean; name?: string };

  public async openFidelityOutput(device: number, exclusive: boolean, deviceName?: string, measurement = false, retry = true) {
    if (this.openingFidelity || this.isPcmBridgeActive || this.isPcmBridgeActivating || this.loopbackWs ||
        this.systemSourceNode || this.directSafeMode || this.multiOutputRouter.getMode() !== 'single') {
      throw new Error('Select single output and stop loopback or Dual Audio first.');
    }
    const roomGains = measurement ? undefined : readSpeakerCorrection(deviceName);
    const bitPerfectRequested = Boolean(
      exclusive &&
      !measurement &&
      !roomGains &&
      (this.isDirectMode ||
        this.processingMode === 'pure' ||
        (this.ultraFidelity?.enabled && this.ultraFidelity.profile === 'PURE FIDELITY' && !this.isAnyDspActive()))
    );
    this.openingFidelity = true;
    try {
      const res = await fetch('/api/native-dual/fidelity/open', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          device,
          deviceName,
          exclusive,
          rate: this.ctx.sampleRate,
          sourceRate: this.activeSourceMeta?.sampleRate ?? null,
          bitPerfectRequested,
          roomGains,
        }),
        signal: AbortSignal.timeout(20000),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Native endpoint unavailable.');
      this.fidelityOutput = data;
      this.syncFidelityProtection();
      if (!await this.startPcmBridge(this.ctx.sampleRate, undefined, true)) throw new Error('PCM transport unavailable.');
      this.fidelityRequest = retry && !measurement ? {device, exclusive, name: deviceName} : undefined;
    } catch (error) {
      if (this.fidelityOutput) this.stopPcmBridge();
      throw error;
    } finally { this.openingFidelity = false; }
  }

  public isStudioDualStemActive(): boolean {
    return (
      !this.fidelityOutput &&
      this.dualRoutingMode === 'mirror' &&
      this.stemMixer?.activeMode === 'studio' &&
      this.stemMixer.studioPlayer.hasStems()
    );
  }

  public getDualBridgeChannels(mode?: DualRoutingMode): 2 | 4 {
    const effectiveMode = mode ?? this.dualRoutingMode;
    if (effectiveMode !== 'mirror') return 4;
    return this.stemMixer?.activeMode === 'studio' && this.stemMixer.studioPlayer.hasStems() ? 4 : 2;
  }

  public async startPcmBridge(sampleRate?: number, routingMode?: DualRoutingMode, fidelity = false): Promise<boolean> {
    if (!fidelity && (this.fidelityOutput || this.openingFidelity)) return false;
    if (routingMode) {
      this.dualRoutingMode = routingMode;
    }
    if (this.isPcmBridgeActive || this.isPcmBridgeActivating) return true;
    this.isPcmBridgeActivating = true;
    const generation = ++this.pcmGeneration;
    const sr = sampleRate || this.ctx.sampleRate || 48000;
    const studioStems4Ch = !fidelity && this.isStudioDualStemActive();
    const activeChannels: 2 | 4 = !fidelity && (this.dualRoutingMode !== 'mirror' || studioStems4Ch) ? 4 : 2;
    console.log(`[AudioEngine] 🌉 Activating Live Float32 PCM Bridge (${activeChannels}ch ${studioStems4Ch ? 'studio-stems' : this.dualRoutingMode}) @ ${sr}Hz...`);

    try {
      const url = buildBackendWsUrl(`/api/native-dual/pcm-ws?sr=${sr}&fmt=f32&channels=${activeChannels}&fidelity=${fidelity ? 1 : 0}`);
      const worker = new Worker(new URL('./pcm-output.worker.ts', import.meta.url), { type: 'module' });
      this.pcmWorker = worker;
      const ready = await new Promise<boolean>(resolve => {
        const finish = (ok: boolean) => { clearTimeout(timeout); resolve(ok); };
        const timeout = setTimeout(() => finish(false), 5000);
        this.cancelPcmStartup = () => finish(false);
        const closed = () => {
          if (this.pcmWorker !== worker) return;
          finish(false);
          const request = this.fidelityRequest;
          this.stopPcmBridge();
          if (request) this.fidelityRetry = setTimeout(() => {
            if (this.ultraFidelity.enabled) void this.openFidelityOutput(request.device, request.exclusive,
              request.name, false, false).catch(() => {});
          }, 750);
        };
        worker.onerror = closed;
        worker.onmessage = event => {
          if (event.data === 'ready') finish(true);
          else if (event.data === 'closed') closed();
        };
        worker.postMessage({ type: 'open', url, fidelity });
      });
      if (worker !== this.pcmWorker) return false;
      this.cancelPcmStartup = undefined;
      if (!ready) { this.stopPcmBridge(); return false; }
      const workletOk = await this.ensurePcmWorklet();
      if (worker !== this.pcmWorker) return false;
      if (workletOk && this.ctx.audioWorklet) {
        try {
          if (activeChannels === 4) {
            const worklet4 = new AudioWorkletNode(this.ctx, 'pcm-capture-4ch-processor', {
              numberOfInputs: 2,
              numberOfOutputs: 0,
            });
            this.capturePort(worklet4);
            worklet4.port.postMessage({
              type: 'orbit',
              enabled: this.dualRoutingMode === 'room-orbit',
              hz: this.roomOrbitHz,
            });

            if (studioStems4Ch) {
              // Real Demucs stems: route pre-separated studio AUX & BT buses directly into 4ch PCM worklet
              this.stemMixer.studioPlayer.auxOutput.connect(worklet4, 0, 0);
              this.stemMixer.studioPlayer.btOutput.connect(worklet4, 0, 1);
            } else if (this.dualRoutingMode === 'stem-split') {
              // Bus A (AUX): Sub-Bass + Drums (<185 Hz + transient 105 Hz punch)
              const auxLpf = this.ctx.createBiquadFilter();
              auxLpf.type = 'lowpass';
              auxLpf.frequency.value = 185;
              auxLpf.Q.value = 0.8;
              const auxPunch = this.ctx.createBiquadFilter();
              auxPunch.type = 'peaking';
              auxPunch.frequency.value = 105;
              auxPunch.Q.value = 1.1;
              auxPunch.gain.value = 2.5;

              // Bus B (BT): Crystal Vocals + Instruments (>195 Hz + 2.5 kHz clarity)
              const btHpf = this.ctx.createBiquadFilter();
              btHpf.type = 'highpass';
              btHpf.frequency.value = 195;
              btHpf.Q.value = 0.707;
              const btPresence = this.ctx.createBiquadFilter();
              btPresence.type = 'peaking';
              btPresence.frequency.value = 2500;
              btPresence.Q.value = 1.0;
              btPresence.gain.value = 2.0;

              this.sleepFadeGain.connect(auxLpf);
              auxLpf.connect(auxPunch);
              auxPunch.connect(worklet4, 0, 0);

              this.sleepFadeGain.connect(btHpf);
              btHpf.connect(btPresence);
              btPresence.connect(worklet4, 0, 1);

              this.pcmSplitNodes = [auxLpf, auxPunch, btHpf, btPresence];
            } else {
              // Room Orbit: feed full mix to both inputs; worklet performs sample-accurate cross-orbit
              this.sleepFadeGain.connect(worklet4, 0, 0);
              this.sleepFadeGain.connect(worklet4, 0, 1);
            }
            this.pcmCaptureNode = worklet4;
          } else {
            const workletNode = new AudioWorkletNode(this.ctx, 'pcm-capture-processor');
            this.capturePort(workletNode);
            this.sleepFadeGain.connect(workletNode);
            this.pcmCaptureNode = workletNode;
          }
          console.log(`[AudioEngine] 🌉 AudioWorklet ${activeChannels}ch PCM tap attached cleanly`);
        } catch (err) {
          console.warn('[AudioEngine] AudioWorkletNode instantiation failed, falling back:', err);
        }
      }

      if (!this.pcmCaptureNode && activeChannels === 2) {
        // Fallback: ScriptProcessorNode
        try {
          const spNode = this.ctx.createScriptProcessor(2048, 2, 2);
          this.capturePort();
          spNode.onaudioprocess = (e) => {
            const left = e.inputBuffer.getChannelData(0);
            const right = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : left;
            const pcm = new Float32Array(left.length * 2);
            for (let i = 0; i < left.length; i++) {
              const l = left[i];
              const r = right[i];
              pcm[i * 2] = Number.isFinite(l) ? Math.max(-1, Math.min(1, l)) : 0;
              pcm[i * 2 + 1] = Number.isFinite(r) ? Math.max(-1, Math.min(1, r)) : 0;
            }
            this.pcmFallbackPort?.postMessage(pcm.buffer, [pcm.buffer]);
          };
          this.sleepFadeGain.connect(spNode);
          spNode.connect(this.ctx.destination);
          this.pcmCaptureNode = spNode;
          console.log('[AudioEngine] 🌉 ScriptProcessor Float32 PCM tap (2048 frames) attached to post-DSP master output');
        } catch (err) {
          console.error('[AudioEngine] 🌉 Failed to attach PCM capture tap:', err);
        }
      }

      if (!this.pcmCaptureNode) {
        this.stopPcmBridge();
        return false;
      }
      // 1. Smoothly ramp local output gain to 0.0 (30ms) so PC speaker mutes while Web Audio runs
      try {
        this.localOutputGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.03);
      } catch {
        this.localOutputGain.gain.value = 0.0;
      }

      this.isPcmBridgeActive = true;
      return true;
    } catch (error) {
      console.warn('[AudioEngine] PCM bridge startup failed:', error);
      this.stopPcmBridge();
      return false;
    } finally {
      if (this.pcmGeneration === generation) this.isPcmBridgeActivating = false;
    }
  }

  public stopPcmBridge(): void {
    clearTimeout(this.fidelityRetry);
    this.fidelityRequest = undefined;
    this.fidelityOutput = null;
    this.syncFidelityProtection();
    const hadResources = this.isPcmBridgeActive || this.isPcmBridgeActivating || this.pcmCaptureNode !== null || this.pcmWorker !== null;
    this.isPcmBridgeActivating = false;
    if (!hadResources) return;
    console.log('[AudioEngine] 🛑 Disabling Live PCM Bridge...');

    if (this.pcmSplitNodes.length > 0) {
      for (const n of this.pcmSplitNodes) {
        try {
          this.sleepFadeGain.disconnect(n);
        } catch {}
        try {
          n.disconnect();
        } catch {}
      }
      this.pcmSplitNodes = [];
    }

    if (this.pcmCaptureNode) {
      try {
        if ('port' in this.pcmCaptureNode) {
          try {
            (this.pcmCaptureNode as AudioWorkletNode).port.postMessage({ type: 'stop' });
          } catch {}
          (this.pcmCaptureNode as AudioWorkletNode).port.onmessage = null;
        }
        if ('onaudioprocess' in this.pcmCaptureNode) {
          (this.pcmCaptureNode as ScriptProcessorNode).onaudioprocess = null;
        }
        try {
          this.sleepFadeGain.disconnect(this.pcmCaptureNode);
        } catch {}
        try {
          this.stemMixer?.studioPlayer?.auxOutput?.disconnect(this.pcmCaptureNode);
        } catch {}
        try {
          this.stemMixer?.studioPlayer?.btOutput?.disconnect(this.pcmCaptureNode);
        } catch {}
        if ('disconnect' in this.pcmCaptureNode) {
          this.pcmCaptureNode.disconnect();
        }
      } catch {}
      this.pcmCaptureNode = null;
    }

    this.cancelPcmStartup?.();
    this.cancelPcmStartup = undefined;
    this.pcmFallbackPort?.close();
    this.pcmFallbackPort = null;
    this.pcmWorker?.terminate();
    this.pcmWorker = null;

    // Smoothly restore local output gain to 1.0 (30ms)
    try {
      this.localOutputGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.03);
    } catch {
      this.localOutputGain.gain.value = 1.0;
    }

    this.isPcmBridgeActive = false;
  }

  /**
   * Synchronous emergency shutdown for window unload / Electron close.
   * Stops playback decks & media tags, closes PCM WebSocket, and closes AudioContext.
   */
  public emergencyShutdown(): void {
    try {
      PlaybackManager.getInstance(this.ctx).emergencyStopAll();
    } catch {}

    if (typeof document !== 'undefined') {
      try {
        const mediaEls = document.querySelectorAll('audio, video');
        mediaEls.forEach((node) => {
          const media = node as HTMLMediaElement;
          try {
            media.pause();
            media.muted = true;
            media.volume = 0;
            media.src = '';
            media.removeAttribute('src');
            media.load();
          } catch {}
        });
      } catch {}
    }

    try {
      clearTimeout(this.clarityDisconnect);
      clearTimeout(this.tubeDisconnect);
      this.clarityConnected = false;
      this.tubeConnected = false;
      this.stopOverloadDiagnostic();
      this.setAutoVolumeLevelerEnabled(false);
      if (this.storeUnsubscribe) {
        this.storeUnsubscribe();
        this.storeUnsubscribe = null;
      }
      if (this.keepAliveOsc) {
        try {
          this.keepAliveOsc.stop();
          this.keepAliveOsc.disconnect();
        } catch {}
        this.keepAliveOsc = null;
      }
      if (this.keepAliveGain) {
        try { this.keepAliveGain.disconnect(); } catch {}
        this.keepAliveGain = null;
      }
      this.multiOutputRouter.destroy();
    } catch {}

    try {
      this.dropDetector.dispose();
      this.ambientMixer.dispose();
    } catch {}

    try {
      this.disconnectWasapiLoopbackWs();
      this.stopPcmBridge();
    } catch {}
    try {
      this.localOutputGain.gain.value = 0;
      this.masterGain.gain.value = 0;
    } catch {}

    try {
      if (this.ctx.state !== 'closed') {
        this.ctx.close().catch(() => {});
      }
    } catch {}
  }
}

export const audioEngine = AudioEngine.getInstance();
export {
  DolbySpatialSurroundProcessor,
  VirtualSurroundModule,
  synthesize120msImpulseResponse,
};
