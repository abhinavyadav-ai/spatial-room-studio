/**
 * Shared 28 FPS GPU-friendly Liquid Neon Ribbon Wave Renderer.
 * Uses smooth cubic/quadratic Bezier sine waves driven by low/mid/high FFT bins
 * with layered alpha strokes (no expensive per-frame shadowBlur).
 */
export function drawLiquidNeonWaves(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  freqData: Uint8Array,
  timeSec: number,
  trackAccent1: string = '#ff4f6d',
  clearColor: string = 'rgba(10, 6, 26, 0.28)'
): void {
  if (width <= 0 || height <= 0 || freqData.length === 0) return;

  // Soft trail clear
  ctx.fillStyle = clearColor;
  ctx.fillRect(0, 0, width, height);

  // Average low, mid, and high frequency energy
  const n = freqData.length;
  let lowSum = 0;
  let midSum = 0;
  let highSum = 0;
  const lowEnd = Math.max(2, Math.floor(n * 0.08));
  const midEnd = Math.max(lowEnd + 2, Math.floor(n * 0.35));
  const highEnd = Math.max(midEnd + 2, Math.floor(n * 0.72));

  for (let i = 0; i < lowEnd; i++) lowSum += freqData[i];
  for (let i = lowEnd; i < midEnd; i++) midSum += freqData[i];
  for (let i = midEnd; i < highEnd; i++) highSum += freqData[i];

  const lowAmp = lowSum / (Math.max(1, lowEnd) * 255);
  const midAmp = midSum / (Math.max(1, midEnd - lowEnd) * 255);
  const highAmp = highSum / (Math.max(1, highEnd - midEnd) * 255);

  const ribbons = [
    {
      color: trackAccent1,
      amp: (0.12 + lowAmp * 0.32) * (height * 0.45),
      freq: 0.012,
      speed: 1.9,
      phase: 0,
      yOffset: height * 0.52,
    },
    {
      color: '#2ee6ff',
      amp: (0.09 + midAmp * 0.28) * (height * 0.45),
      freq: 0.017,
      speed: -2.4,
      phase: 1.8,
      yOffset: height * 0.5,
    },
    {
      color: '#8b5cf6',
      amp: (0.07 + highAmp * 0.25) * (height * 0.45),
      freq: 0.023,
      speed: 3.1,
      phase: 3.4,
      yOffset: height * 0.48,
    },
  ];

  const segments = 24;
  const stepX = width / segments;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let r = 0; r < ribbons.length; r++) {
    const wave = ribbons[r];
    ctx.beginPath();
    let prevX = 0;
    let prevY =
      wave.yOffset +
      Math.sin(timeSec * wave.speed + wave.phase) * wave.amp * 0.35;
    ctx.moveTo(prevX, prevY);

    for (let s = 1; s <= segments; s++) {
      const x = s * stepX;
      const tNorm = s / segments;
      // Taper wave ends cleanly at left/right edges
      const envelope = Math.sin(tNorm * Math.PI);
      const binIdx = Math.min(freqData.length - 1, Math.floor(tNorm * highEnd));
      const localLift = (freqData[binIdx] / 255) * 0.35 + 0.65;
      const y =
        wave.yOffset +
        Math.sin(x * wave.freq + timeSec * wave.speed + wave.phase) *
          wave.amp *
          envelope *
          localLift;

      const midX = (prevX + x) * 0.5;
      const midY = (prevY + y) * 0.5;
      ctx.quadraticCurveTo(prevX, prevY, midX, midY);
      prevX = x;
      prevY = y;
    }
    ctx.lineTo(width, prevY);

    // Lightweight outer glow pass using low-alpha thick stroke (zero shadowBlur overhead)
    ctx.strokeStyle = wave.color;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 7;
    ctx.stroke();

    // Crisp neon core pass
    ctx.globalAlpha = 0.88;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  ctx.restore();
}
