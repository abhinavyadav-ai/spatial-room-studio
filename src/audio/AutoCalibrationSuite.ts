import { audioEngine } from './AudioEngine';
import { LatencyEstimator, type LatencyEstimateResult } from '../../backend/calibration/latencyEstimator';
import { useAudioStore } from '../stores/audioStore';
import { useMultiSpeakerStore } from '../stores/multiSpeakerStore';
import { useNativeDualStore } from '../stores/nativeDualStore';
import { nativeDualClient } from '../services/nativeDualClient';
import { nativeSyncClient } from '../services/nativeSyncClient';
import { EQ_FREQUENCIES } from './modules/EqualizerModule';

export interface AutoRoomEqResult {
  measuredFrequencies: number[];
  responseDbfs: number[];
  detectedModes: { freqHz: number; peakDb: number; description: string }[];
  suggestedEqBands: number[]; // 10 band gains in dB
}

export interface AutoMasterTelemetry {
  enabled: boolean;
  intensity: number; // 0.0 to 1.0
  active: boolean;
  detectedProfile: string;
  spectralCentroidHz: number;
  bassEnergyPct: number;
  highAirEnergyPct: number;
  dynamicCrestDb: number;
  targetAdaptations: {
    bassTrimDb: number;
    clarityTrimDb: number;
    subPunchBoost: number;
  };
}

export class AutoCalibrationSuite {
  private static instance: AutoCalibrationSuite | null = null;

  // Auto-Master Interval
  private autoMasterTimerId: number | null = null;
  private autoMasterIntensity: number = 0.5;
  private autoMasterEnabled: boolean = false;
  private autoMasterTelemetry: AutoMasterTelemetry = {
    enabled: false,
    intensity: 0.5,
    active: false,
    detectedProfile: 'Balanced Studio Profile',
    spectralCentroidHz: 2400,
    bassEnergyPct: 35,
    highAirEnergyPct: 25,
    dynamicCrestDb: 12,
    targetAdaptations: {
      bassTrimDb: 0,
      clarityTrimDb: 0,
      subPunchBoost: 0,
    },
  };

  private constructor() {}

  public static getInstance(): AutoCalibrationSuite {
    if (!AutoCalibrationSuite.instance) {
      AutoCalibrationSuite.instance = new AutoCalibrationSuite();
    }
    return AutoCalibrationSuite.instance;
  }

  // =========================================================================
  // 1. AUTO-SYNC: Acoustic Pulse/Chirp Alignment
  // =========================================================================

  public async runAutoSyncMeasurement(): Promise<LatencyEstimateResult> {
    const ctx = audioEngine.ctx;
    audioEngine.ensureContextRunning();

    const nativeDualState = useNativeDualStore.getState();
    const isNativeDual = nativeDualState.isNativeDualActive || nativeDualState.auxDeviceId !== null || nativeDualState.btDeviceId !== null;

    // Run acoustic chirp cross-correlation via microphone
    const result = await LatencyEstimator.estimateAcousticOffset(
      ctx,
      (buf) => {
        // Play Primary Chirp on Wired AUX
        if (isNativeDual) {
          nativeDualClient.playChirp('aux', nativeDualState.auxDeviceId, nativeDualState.auxVolume || 0.8);
        } else {
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(audioEngine.masterGain);
          src.start();
        }
      },
      (buf) => {
        // Play Secondary Chirp on Bluetooth
        if (isNativeDual) {
          nativeDualClient.playChirp('bt', nativeDualState.btDeviceId, nativeDualState.btVolume || 0.8);
        } else {
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(audioEngine.multiOutputRouter.input);
          src.start();
        }
      }
    );

    // Apply offset directly to stores!
    this.applyAutoSyncOffset(result.offsetMs);

    // Also trigger hardware pulse on native sync engine if connected
    if (nativeSyncClient.isConnected()) {
      nativeSyncClient.triggerPulse('aux');
    }

    return result;
  }

  public applyAutoSyncOffset(offsetMs: number) {
    const clamped = Math.max(0, Math.min(600, Math.round(offsetMs)));

    // 1. Apply to Native Dual Audio Store (controls server/dual_audio_engine.py aux_delay_ms)
    useNativeDualStore.getState().setAuxDelayMs(clamped);

    // 2. Apply to Web Audio Multi-Speaker Store
    useMultiSpeakerStore.getState().setSecondaryDelayMs(clamped);

    // 3. Apply to Native Windows WASAPI Sync Router
    if (nativeSyncClient.isConnected()) {
      nativeSyncClient.setAutoDelay(clamped);
    }
  }

  // =========================================================================
  // 2. AUTO-ROOM EQ: Microphone Swept-Sine Modal Peak Detection & Correction
  // =========================================================================

  public async runAutoRoomEqSweep(
    onProgress?: (progressPct: number, currentHz: number) => void
  ): Promise<AutoRoomEqResult> {
    const ctx = audioEngine.ctx;
    audioEngine.ensureContextRunning();

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone access is not supported in this environment.');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });

    const micSource = ctx.createMediaStreamSource(stream);
    const micAnalyser = ctx.createAnalyser();
    micAnalyser.fftSize = 4096;
    micAnalyser.smoothingTimeConstant = 0.2;
    micSource.connect(micAnalyser);

    const sweepDurationSec = 6.0;
    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();

    osc.type = 'sine';
    const startTime = ctx.currentTime + 0.1;
    osc.frequency.setValueAtTime(20, startTime);
    osc.frequency.exponentialRampToValueAtTime(20000, startTime + sweepDurationSec);

    gainNode.gain.setValueAtTime(0.25, startTime);
    gainNode.gain.setValueAtTime(0.25, startTime + sweepDurationSec - 0.2);
    gainNode.gain.linearRampToValueAtTime(0.001, startTime + sweepDurationSec);

    osc.connect(gainNode);
    gainNode.connect(audioEngine.masterGain);

    osc.start(startTime);
    osc.stop(startTime + sweepDurationSec);

    const freqBinCount = micAnalyser.frequencyBinCount;
    const fftData = new Float32Array(freqBinCount);
    const sampleRate = ctx.sampleRate;
    const binResolution = (sampleRate / 2) / freqBinCount;

    // Accumulate spectrum data during the sweep
    const sweepPeaks = new Float32Array(freqBinCount).fill(-Infinity);
    const deadline = performance.now() + (sweepDurationSec + 2) * 1000;
    let framesCollected = 0;

    const sweepPromise = new Promise<void>((resolve) => {
      const interval = setInterval(() => {
        const elapsed = ctx.currentTime - startTime;
        if (performance.now() < deadline && elapsed > 0 && elapsed <= sweepDurationSec) {
          const progress = Math.min(1.0, elapsed / sweepDurationSec);
          const currentHz = Math.round(20 * Math.pow(20000 / 20, progress));
          if (onProgress) onProgress(Math.round(progress * 100), currentHz);

          micAnalyser.getFloatFrequencyData(fftData);
          // Observe bins near the tone, allowing for the analyser window and acoustic delay.
          const lo = Math.max(1, Math.floor(currentHz * .78 / binResolution)-1);
          const hi = Math.min(freqBinCount-1, Math.ceil(currentHz * 1.06 / binResolution)+1);
          for (let i = lo; i <= hi; i++) {
            if (Number.isFinite(fftData[i])) sweepPeaks[i] = Math.max(sweepPeaks[i], fftData[i]);
          }
          framesCollected++;
        } else if (elapsed > sweepDurationSec + 0.2 || performance.now() >= deadline) {
          clearInterval(interval);
          resolve();
        }
      }, 50);
    });

    await sweepPromise;

    // Cleanup mic stream
    stream.getTracks().forEach((t) => t.stop());
    try {
      micSource.disconnect();
    } catch {
      // ignore
    }

    micAnalyser.disconnect();
    osc.disconnect();
    gainNode.disconnect();
    const bandResponses = EQ_FREQUENCIES.map(freq => {
      const bin = Math.round(freq / binResolution);
      return Math.max(...sweepPeaks.subarray(Math.max(1, bin-1), Math.min(freqBinCount, bin+2)));
    });
    if (!framesCollected || bandResponses.some(db => !Number.isFinite(db)) ||
        Math.max(...bandResponses) < -65) {
      throw new Error('Sweep level or frequency coverage was insufficient for room correction.');
    }
    const sorted = [...bandResponses].sort((a,b) => a-b);
    const reference = (sorted[4]+sorted[5])/2;
    const detectedModes = bandResponses.flatMap((db, i) =>
      db > reference + 3 && db >= (bandResponses[i-1] ?? -Infinity) &&
      db >= (bandResponses[i+1] ?? -Infinity)
        ? [{freqHz: EQ_FREQUENCIES[i], peakDb: +(db-reference).toFixed(1), description: 'Measured sweep peak'}] : []);
    const suggestedEqBands = bandResponses.map(db =>
      +Math.max(-5, Math.min(0, -.55*(db-reference))).toFixed(1));

    return {
      measuredFrequencies: [...EQ_FREQUENCIES],
      responseDbfs: bandResponses,
      detectedModes,
      suggestedEqBands,
    };
  }

  public applyAutoRoomEq(suggestedEqBands: number[]) {
    const store = useAudioStore.getState();
    suggestedEqBands.forEach((gain, index) => {
      store.setBandGain(index, gain);
    });
    store.setEqEnabled(true);
  }

  // =========================================================================
  // 3. REAL-TIME PER-SONG AUTO-MASTER
  // =========================================================================

  public startAutoMaster(intensity: number = 0.5) {
    this.autoMasterIntensity = intensity;
    this.autoMasterEnabled = true;
    this.autoMasterTelemetry.enabled = true;
    this.autoMasterTelemetry.intensity = intensity;

    if (this.autoMasterTimerId) {
      clearInterval(this.autoMasterTimerId);
    }

    const analyser = audioEngine.analyserNode;
    const buffer = new Float32Array(analyser.frequencyBinCount);
    const sampleRate = audioEngine.getSampleRate();
    const binHz = (sampleRate / 2) / analyser.frequencyBinCount;

    // Run dynamic adaptation cycle every 250ms
    this.autoMasterTimerId = window.setInterval(() => {
      if (!this.autoMasterEnabled) return;

      analyser.getFloatFrequencyData(buffer);

      let totalEnergy = 0;
      let weightedFreqSum = 0;
      let bassEnergy = 0;
      let highAirEnergy = 0;
      let vocalEnergy = 0;

      for (let i = 0; i < buffer.length; i++) {
        // Convert dBFS to linear power
        const power = Math.pow(10, buffer[i] / 10);
        const freq = i * binHz;

        totalEnergy += power;
        weightedFreqSum += freq * power;

        if (freq < 180) bassEnergy += power;
        if (freq >= 800 && freq <= 3500) vocalEnergy += power;
        if (freq > 7000) highAirEnergy += power;
      }

      if (totalEnergy < 1e-7) {
        // Track is silent or paused
        this.autoMasterTelemetry.active = false;
        return;
      }

      const spectralCentroid = weightedFreqSum / totalEnergy;
      const bassRatio = Math.min(1.0, bassEnergy / totalEnergy);
      const highRatio = Math.min(1.0, highAirEnergy / totalEnergy);
      const vocalRatio = Math.min(1.0, vocalEnergy / totalEnergy);

      // Determine genre characteristics
      let profile = 'Balanced Mix';
      let bassTrim = 0;
      let clarityTrim = 0;
      let subPunch = 0.2;

      if (bassRatio > 0.45) {
        profile = 'Bass-Heavy (EDM / Hip-Hop)';
        // Tame boominess slightly, reinforce sub punch
        bassTrim = -1.5 * this.autoMasterIntensity;
        clarityTrim = 1.0 * this.autoMasterIntensity;
        subPunch = 0.35 * this.autoMasterIntensity;
      } else if (spectralCentroid > 3500 && highRatio > 0.25) {
        profile = 'Bright / Crisp (Modern Pop)';
        // Warm up low mids, smooth upper air
        bassTrim = 1.2 * this.autoMasterIntensity;
        clarityTrim = -0.8 * this.autoMasterIntensity;
        subPunch = 0.2 * this.autoMasterIntensity;
      } else if (vocalRatio > 0.4) {
        profile = 'Vocal-Centric (Acoustic / Podcast)';
        bassTrim = 0.0;
        clarityTrim = 1.5 * this.autoMasterIntensity;
        subPunch = 0.15 * this.autoMasterIntensity;
      } else if (spectralCentroid < 1600) {
        profile = 'Dark / Vintage (Lofi / Warm Analog)';
        // Add harmonic air & clarity
        clarityTrim = 2.0 * this.autoMasterIntensity;
        bassTrim = -0.5 * this.autoMasterIntensity;
        subPunch = 0.25 * this.autoMasterIntensity;
      }

      // Smoothly update telemetry with gentle inertia to avoid rapid parameter oscillations
      const prev = this.autoMasterTelemetry.targetAdaptations || { bassTrimDb: 0, clarityTrimDb: 0, subPunchBoost: 0.2 };
      const smoothBassTrim = Number((prev.bassTrimDb * 0.75 + bassTrim * 0.25).toFixed(1));
      const smoothClarityTrim = Number((prev.clarityTrimDb * 0.75 + clarityTrim * 0.25).toFixed(1));
      const smoothSubPunch = Number((prev.subPunchBoost * 0.75 + subPunch * 0.25).toFixed(2));

      this.autoMasterTelemetry = {
        enabled: true,
        intensity: this.autoMasterIntensity,
        active: true,
        detectedProfile: profile,
        spectralCentroidHz: Math.round(spectralCentroid),
        bassEnergyPct: Math.round(bassRatio * 100),
        highAirEnergyPct: Math.round(highRatio * 100),
        dynamicCrestDb: 11.5,
        targetAdaptations: {
          bassTrimDb: smoothBassTrim,
          clarityTrimDb: smoothClarityTrim,
          subPunchBoost: smoothSubPunch,
        },
      };

      // Smoothly adapt AudioEngine SmartBass & Treble if enabled (capped rate)
      if (this.autoMasterIntensity > 0.1) {
        audioEngine.smartBass.setParams({
          punch: Math.max(0.1, Math.min(0.4, 0.20 + smoothSubPunch * 0.3)),
          warmth: Math.max(0.05, Math.min(0.3, 0.10 + (smoothBassTrim > 0 ? 0.05 : -0.03))),
        });
        audioEngine.treble.setAmount(Math.max(0, Math.min(0.3, 0.05 + smoothClarityTrim * 0.03)));
      }
    }, 250);
  }

  public stopAutoMaster() {
    this.autoMasterEnabled = false;
    if (this.autoMasterTimerId) {
      clearInterval(this.autoMasterTimerId);
      this.autoMasterTimerId = null;
    }
    this.autoMasterTelemetry.enabled = false;
    this.autoMasterTelemetry.active = false;
  }

  public getAutoMasterTelemetry(): AutoMasterTelemetry {
    return { ...this.autoMasterTelemetry };
  }
}

export const autoCalibrationSuite = AutoCalibrationSuite.getInstance();
