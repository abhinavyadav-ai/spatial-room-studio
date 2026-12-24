/**
 * Safe AudioParam Automation for Web Audio API (especially BiquadFilterNode).
 * Protects against "BiquadFilterNode: state is bad, probably due to unstable filter caused by fast parameter automation"
 */

export function safeSetAudioParam(
  param: AudioParam,
  value: number,
  ctx: BaseAudioContext,
  min?: number,
  max?: number,
  timeConstant: number = 0.03
): void {
  if (!param || !ctx) return;
  const safeVal = Number.isFinite(value) ? value : (min !== undefined ? min : 1.0);

  let clamped = safeVal;
  if (min !== undefined && max !== undefined) {
    clamped = Math.max(min, Math.min(max, clamped));
  }

  // Enforce >= 30ms (0.03s) exponential smoothing to guarantee glitch-free parameter ramping
  const safeTimeConstant = Math.max(0.03, timeConstant);
  const now = ctx.currentTime;

  try {
    param.cancelScheduledValues(now);
    param.setTargetAtTime(clamped, now, safeTimeConstant);
  } catch {
    try {
      param.setTargetAtTime(clamped, 0, safeTimeConstant);
    } catch {
      // ignore
    }
  }
}

export function safeSetFilterFrequency(
  filter: BiquadFilterNode,
  frequency: number,
  ctx: BaseAudioContext,
  timeConstant: number = 0.03
): void {
  if (!filter || !ctx) return;
  const safeFreq = Number.isFinite(frequency) && frequency > 0 ? frequency : 1000;
  const maxFreq = Math.min(20000, (ctx.sampleRate || 48000) * 0.45);
  safeSetAudioParam(filter.frequency, safeFreq, ctx, 20, maxFreq, timeConstant);
}

export function safeSetFilterQ(
  filter: BiquadFilterNode,
  q: number,
  ctx: BaseAudioContext,
  timeConstant: number = 0.03
): void {
  if (!filter || !ctx) return;
  const safeQ = Number.isFinite(q) && q > 0 ? q : 0.707;
  safeSetAudioParam(filter.Q, safeQ, ctx, 0.1, 12.0, timeConstant);
}

export function safeSetFilterGain(
  filter: BiquadFilterNode,
  gainDb: number,
  ctx: BaseAudioContext,
  timeConstant: number = 0.03
): void {
  if (!filter || !ctx) return;
  const safeGain = Number.isFinite(gainDb) ? gainDb : 0.0;
  // Clamped strictly to [-12, +12] dB so extreme EQ never clips or poisons the bus
  safeSetAudioParam(filter.gain, safeGain, ctx, -12.0, 12.0, timeConstant);
}
