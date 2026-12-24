/**
 * Acoustic Latency Estimation via Normalized Cross-Correlation Chirp Matching
 *
 * Emits an 80ms linear chirp (800 Hz -> 3200 Hz) to Primary and Secondary outputs,
 * records transient response with microphone, and calculates millisecond delay offset.
 */

export interface LatencyEstimateResult {
  offsetMs: number;
  confidence: 'high' | 'medium' | 'low';
  details: string;
}

const workletRecorderCode = `
class LatencyRecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._alive = true;
    this.port.onmessage = (e) => {
      if (e.data === 'stop') {
        this._alive = false;
      }
    };
  }

  process(inputs) {
    if (!this._alive) {
      return false; // Tells audio render engine to terminate and GC this processor
    }
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      const channelData = input[0];
      const copy = new Float32Array(channelData);
      this.port.postMessage(copy.buffer, [copy.buffer]);
    }
    return true;
  }
}
registerProcessor('latency-recorder-processor', LatencyRecorderProcessor);
`;

const workletInitPromises = new WeakMap<AudioContext, Promise<boolean>>();

async function ensureWorkletLoaded(ctx: AudioContext): Promise<boolean> {
  if (!ctx.audioWorklet || typeof ctx.audioWorklet.addModule !== 'function' || typeof AudioWorkletNode === 'undefined') {
    return false;
  }
  if ((ctx as unknown as { __latencyWorkletLoaded?: boolean }).__latencyWorkletLoaded) {
    return true;
  }
  let p = workletInitPromises.get(ctx);
  if (!p) {
    p = (async () => {
      const blob = new Blob([workletRecorderCode], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      try {
        await ctx.audioWorklet.addModule(blobUrl);
        (ctx as unknown as { __latencyWorkletLoaded?: boolean }).__latencyWorkletLoaded = true;
        return true;
      } catch (err: unknown) {
        const errorObj = err as { name?: string; message?: string };
        if (
          errorObj?.name === 'NotSupportedError' ||
          (typeof errorObj?.message === 'string' && errorObj.message.includes('already registered'))
        ) {
          (ctx as unknown as { __latencyWorkletLoaded?: boolean }).__latencyWorkletLoaded = true;
          return true;
        }
        console.warn('[LatencyEstimator] AudioWorklet addModule failed, fallback to ScriptProcessor:', err);
        return false;
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    })();
    workletInitPromises.set(ctx, p);
  }
  return p;
}

export class LatencyEstimator {
  /**
   * Generates an 80ms linear chirp with Hann windowing
   */
  public static generateChirpBuffer(ctx: AudioContext): AudioBuffer {
    const duration = 0.08; // 80 ms
    const sampleRate = ctx.sampleRate;
    const numSamples = Math.floor(duration * sampleRate);
    const buffer = ctx.createBuffer(1, numSamples, sampleRate);
    const data = buffer.getChannelData(0);

    const f0 = 800; // Start freq 800 Hz
    const f1 = 3200; // End freq 3200 Hz
    const k = (f1 - f0) / duration;

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const phase = 2 * Math.PI * (f0 * t + 0.5 * k * t * t);
      // Hann window envelope to prevent onset/offset spectral splatter
      const window = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (numSamples - 1)));
      data[i] = window * Math.sin(phase) * 0.7;
    }

    return buffer;
  }

  /**
   * Performs normalized cross-correlation between mic recording and reference chirp
   */
  public static findChirpPeak(
    recordedData: Float32Array,
    chirpData: Float32Array,
    startSample: number,
    endSample: number
  ): { peakSample: number; peakCorrelation: number; meanCorrelation: number } {
    let maxCorr = -1;
    let peakIndex = startSample;
    let sumCorr = 0;
    let count = 0;

    const chirpLen = chirpData.length;
    const safeEnd = Math.min(recordedData.length - chirpLen, endSample);

    // Precompute constant reference chirp energy once to avoid redundant inner loop operations
    let energyChirp = 0;
    for (let j = 0; j < chirpLen; j += 4) {
      const c = chirpData[j];
      energyChirp += c * c;
    }
    const safeEnergyChirp = Math.max(1e-6, energyChirp);

    for (let i = startSample; i < safeEnd; i += 4) {
      let dot = 0;
      let energyRec = 0;

      for (let j = 0; j < chirpLen; j += 4) {
        const r = recordedData[i + j];
        const c = chirpData[j];
        dot += r * c;
        energyRec += r * r;
      }

      const norm = Math.sqrt(energyRec * safeEnergyChirp) || 1e-6;
      const corr = Math.max(0, dot / norm);

      sumCorr += corr;
      count++;

      if (corr > maxCorr) {
        maxCorr = corr;
        peakIndex = i;
      }
    }

    const meanCorr = count > 0 ? sumCorr / count : 0.001;

    return {
      peakSample: peakIndex,
      peakCorrelation: maxCorr,
      meanCorrelation: meanCorr,
    };
  }

  /**
   * Run full calibration chirp test using temporary microphone capture
   */
  public static async estimateAcousticOffset(
    ctx: AudioContext,
    playPrimaryChirp: (buf: AudioBuffer) => void,
    playSecondaryChirp: (buf: AudioBuffer) => void
  ): Promise<LatencyEstimateResult> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone access is not available on this platform.');
    }

    let micStream: MediaStream | null = null;
    let cleanupNodes: () => void = () => {};
    const timers: ReturnType<typeof setTimeout>[] = [];
    const clearAllTimers = () => {
      timers.forEach((t) => clearTimeout(t));
      timers.length = 0;
    };

    try {
      // 1. Request temporary microphone access with raw studio constraints
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
        video: false,
      });

      const sampleRate = ctx.sampleRate;
      const totalDurationSec = 1.7; // 1700 ms total recording time
      const totalSamples = Math.floor(totalDurationSec * sampleRate);
      const recordedBuffer = new Float32Array(totalSamples);
      let recordedCount = 0;

      const micSource = ctx.createMediaStreamSource(micStream);

      // Pre-load / verify modern AudioWorklet module (zero deprecation, zero main-thread jank)
      const isWorkletReady = await ensureWorkletLoaded(ctx);

      const captureCompletePromise = new Promise<void>((resolve) => {
        let isDone = false;
        const finish = () => {
          if (!isDone) {
            isDone = true;
            resolve();
          }
        };

        const onAudioChunk = (chunk: Float32Array) => {
          for (let i = 0; i < chunk.length && recordedCount < totalSamples; i++) {
            recordedBuffer[recordedCount++] = chunk[i];
          }
          if (recordedCount >= totalSamples) {
            finish();
          }
        };

        if (isWorkletReady) {
          try {
            const workletNode = new AudioWorkletNode(ctx, 'latency-recorder-processor', {
              numberOfInputs: 1,
              numberOfOutputs: 1,
            });

            workletNode.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
              if (e.data) {
                onAudioChunk(new Float32Array(e.data));
              }
            };

            // Connect through silent gain into destination so Web Audio graph pumps frames
            // while strictly muting microphone input from playing out of speakers (prevents feedback loop)
            const dummySink = ctx.createGain();
            dummySink.gain.setValueAtTime(0, ctx.currentTime);

            micSource.connect(workletNode);
            workletNode.connect(dummySink);
            dummySink.connect(ctx.destination);

            cleanupNodes = () => {
              try {
                workletNode.port.postMessage('stop');
                workletNode.port.onmessage = null;
                workletNode.port.close?.();
                workletNode.disconnect();
                dummySink.disconnect();
                micSource.disconnect();
              } catch {
                // ignore
              }
              clearAllTimers();
            };
          } catch (workletErr) {
            console.warn('[LatencyEstimator] AudioWorkletNode instantiation failed:', workletErr);
            setupScriptProcessorFallback();
          }
        } else {
          setupScriptProcessorFallback();
        }

        function setupScriptProcessorFallback() {
          if (typeof ctx.createScriptProcessor !== 'function') {
            finish();
            return;
          }
          const scriptNode = ctx.createScriptProcessor(2048, 1, 1);
          scriptNode.onaudioprocess = (e) => {
            const input = e.inputBuffer.getChannelData(0);
            onAudioChunk(input);
          };

          const dummySink = ctx.createGain();
          dummySink.gain.setValueAtTime(0, ctx.currentTime);

          micSource.connect(scriptNode);
          scriptNode.connect(dummySink);
          dummySink.connect(ctx.destination);

          cleanupNodes = () => {
            try {
              scriptNode.onaudioprocess = null;
              scriptNode.disconnect();
              dummySink.disconnect();
              micSource.disconnect();
            } catch {
              // ignore
            }
            clearAllTimers();
          };
        }

        // Safety watchdog: ensure measurement promise always resolves even if mic is muted
        timers.push(
          setTimeout(() => {
            finish();
          }, 2500)
        );
      });

      // 2. Synthesize test chirp
      const chirpBuf = this.generateChirpBuffer(ctx);
      const chirpData = chirpBuf.getChannelData(0);

      let tPrimaryPlay = 0;
      let tSecondaryPlay = 0;

      // 3. Play primary chirp at 100ms
      timers.push(
        setTimeout(() => {
          tPrimaryPlay = typeof performance !== 'undefined' ? performance.now() : Date.now();
          playPrimaryChirp(chirpBuf);
        }, 100)
      );

      // 4. Play secondary chirp at 800ms (exactly ~700ms after primary)
      timers.push(
        setTimeout(() => {
          tSecondaryPlay = typeof performance !== 'undefined' ? performance.now() : Date.now();
          playSecondaryChirp(chirpBuf);
        }, 800)
      );

      // Wait for recording to complete
      await captureCompletePromise;

      // Clean up capture nodes immediately to release memory & mic buffer
      cleanupNodes();

      // 5. Cross-correlation peak finding
      // Primary search window: 100ms - 600ms
      const p1Start = Math.floor(0.08 * sampleRate);
      const p1End = Math.floor(0.65 * sampleRate);
      const p1Res = this.findChirpPeak(recordedBuffer, chirpData, p1Start, p1End);

      // Secondary search window: 800ms - 1500ms
      const p2Start = Math.floor(0.78 * sampleRate);
      const p2End = Math.floor(1.60 * sampleRate);
      const p2Res = this.findChirpPeak(recordedBuffer, chirpData, p2Start, p2End);

      const t1Ms = (p1Res.peakSample / sampleRate) * 1000;
      const t2Ms = (p2Res.peakSample / sampleRate) * 1000;

      // Delta relative to actual measured playback interval (compensates for any event-loop scheduling jitter)
      const scheduledInterval = tSecondaryPlay > 0 && tPrimaryPlay > 0 ? (tSecondaryPlay - tPrimaryPlay) : 700;
      const rawOffsetMs = t2Ms - scheduledInterval - t1Ms;
      const clampedOffsetMs = Math.max(0, Math.min(600, Math.round(rawOffsetMs)));

      // Confidence assessment
      const ratio1 = p1Res.peakCorrelation / Math.max(0.001, p1Res.meanCorrelation);
      const ratio2 = p2Res.peakCorrelation / Math.max(0.001, p2Res.meanCorrelation);
      let confidence: 'high' | 'medium' | 'low' = 'low';

      if (ratio1 > 5 && ratio2 > 5) {
        confidence = 'high';
      } else if (ratio1 > 3 && ratio2 > 3) {
        confidence = 'medium';
      }

      return {
        offsetMs: clampedOffsetMs,
        confidence,
        details: `Primary arrival at ${t1Ms.toFixed(0)}ms (corr ${ratio1.toFixed(1)}x), Secondary arrival at ${t2Ms.toFixed(0)}ms (corr ${ratio2.toFixed(1)}x).`,
      };
    } finally {
      clearAllTimers();
      try {
        cleanupNodes();
      } catch {
        // ignore
      }
      // 6. IMMEDIATELY terminate microphone stream so privacy indicator turns off
      if (micStream) {
        micStream.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            // ignore
          }
        });
      }
    }
  }
}
