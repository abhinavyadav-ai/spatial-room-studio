import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../../audio/AudioEngine';
import { useSettingsStore } from '../../stores/settingsStore';
import { isAppFocused, subscribeAppFocus } from '../../utils/windowFocus';

interface GreenSilkWaveCanvasProps {
  isOpen: boolean;
  isPlaying: boolean;
  className?: string;
}

interface SilkRibbonSpec {
  width: number;
  alpha: number;
  color: string;
  band: 'low' | 'mid' | 'high';
  freq: number;
  speed: number;
  phase: number;
  yFrac: number;
  ampScale: number;
}

const TARGET_FPS_INTERVAL_MS = 1000 / 30; // Strict 30 FPS ceiling
const MAX_CANVAS_WIDTH = 1280;
const EXP_SMOOTH = 0.15;

// 6 layered silk plasma ribbons in neon emerald, mint filament, and deep lime aura
// Rendered with ctx.globalCompositeOperation = 'lighter' (ZERO ctx.shadowBlur overhead)
const SILK_RIBBONS: ReadonlyArray<SilkRibbonSpec> = [
  {
    width: 9.5,
    alpha: 0.14,
    color: '#059669',
    band: 'low',
    freq: 0.0046,
    speed: 0.95,
    phase: 0.0,
    yFrac: 0.51,
    ampScale: 0.27,
  },
  {
    width: 7.0,
    alpha: 0.2,
    color: '#34d399',
    band: 'mid',
    freq: 0.0064,
    speed: -1.35,
    phase: 1.5,
    yFrac: 0.49,
    ampScale: 0.24,
  },
  {
    width: 3.4,
    alpha: 0.58,
    color: '#10b981',
    band: 'low',
    freq: 0.0053,
    speed: 1.18,
    phase: 2.35,
    yFrac: 0.52,
    ampScale: 0.25,
  },
  {
    width: 2.6,
    alpha: 0.78,
    color: '#00ff88',
    band: 'mid',
    freq: 0.0078,
    speed: -1.62,
    phase: 3.9,
    yFrac: 0.48,
    ampScale: 0.22,
  },
  {
    width: 2.2,
    alpha: 0.62,
    color: '#00ff88',
    band: 'high',
    freq: 0.0102,
    speed: 2.05,
    phase: 5.1,
    yFrac: 0.5,
    ampScale: 0.18,
  },
  {
    width: 1.5,
    alpha: 0.92,
    color: '#d1fae5',
    band: 'mid',
    freq: 0.0074,
    speed: -1.55,
    phase: 0.85,
    yFrac: 0.5,
    ampScale: 0.2,
  },
];

function drawSilkFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  bgGradient: CanvasGradient,
  phaseTime: number,
  lowAmp: number,
  midAmp: number,
  highAmp: number,
): void {
  // Deep obsidian-emerald base (#040b09 -> #071511)
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = bgGradient;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const segments = 28;
  const stepX = w / segments;

  for (let r = 0; r < SILK_RIBBONS.length; r++) {
    const rib = SILK_RIBBONS[r];
    const bandEnergy = rib.band === 'low' ? lowAmp : rib.band === 'mid' ? midAmp : highAmp;
    const baseAmp = (0.045 + bandEnergy * 0.28) * h * (rib.ampScale / 0.22);
    const centerY = h * rib.yFrac;

    ctx.beginPath();
    let prevX = 0;
    let prevY = centerY + Math.sin(phaseTime * rib.speed + rib.phase) * baseAmp * 0.25;
    ctx.moveTo(prevX, prevY);

    for (let s = 1; s <= segments; s++) {
      const x = s * stepX;
      const tNorm = s / segments;
      // Softly taper amplitude toward horizontal edges while keeping vivid energy across side margins
      const envelope = 0.28 + 0.72 * Math.sin(tNorm * Math.PI);
      const harmonic =
        Math.sin(x * rib.freq + phaseTime * rib.speed + rib.phase) * 0.72 +
        Math.sin(x * rib.freq * 1.85 - phaseTime * (rib.speed * 0.65) + rib.phase * 1.3) * 0.28;
      const turbulence = 1 + highAmp * 0.28 * Math.cos(tNorm * Math.PI * 5 + phaseTime * 2.2);
      const y = centerY + harmonic * baseAmp * envelope * turbulence;

      const midX = (prevX + x) * 0.5;
      const midY = (prevY + y) * 0.5;
      ctx.quadraticCurveTo(prevX, prevY, midX, midY);
      prevX = x;
      prevY = y;
    }
    ctx.lineTo(w, prevY);

    ctx.strokeStyle = rib.color;
    ctx.lineWidth = rib.width;
    ctx.globalAlpha = Math.min(1, rib.alpha + bandEnergy * 0.12);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Full-screen 30 FPS glowing green silk soundwave canvas backdrop.
 * Zero WebGL, zero ctx.shadowBlur, DPR capped to 1 (max width 1280px),
 * zero React setState inside animation loop, and automatically paused when idle/unfocused.
 */
export const GreenSilkWaveCanvas: React.FC<GreenSilkWaveCanvasProps> = React.memo(
  ({ isOpen, isPlaying, className = '' }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const directSafeMode = useSettingsStore((s) => s.directSafeMode);
    const visualFxMode = useSettingsStore((s) => s.visualFxMode);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      const analyser = audioEngine.analyserNode;
      const freqData = analyser ? new Uint8Array(analyser.frequencyBinCount) : new Uint8Array(64);
      const binCount = freqData.length;
      const lowEnd = Math.max(2, Math.floor(binCount * 0.08));
      const midEnd = Math.max(lowEnd + 2, Math.floor(binCount * 0.38));
      const highEnd = Math.max(midEnd + 2, Math.floor(binCount * 0.78));

      let width = 1280;
      let height = 720;
      let bgGradient = ctx.createLinearGradient(0, 0, 0, height);
      bgGradient.addColorStop(0, '#040b09');
      bgGradient.addColorStop(0.55, '#071511');
      bgGradient.addColorStop(1, '#040b09');
      let animId = 0;
      let disposed = false;
      let lastFrameMs = 0;
      let smoothLow = 0.06;
      let smoothMid = 0.05;
      let smoothHigh = 0.04;
      let phaseTime = 0;

      const syncCanvasSize = () => {
        const vw = Math.max(320, typeof window !== 'undefined' ? window.innerWidth : 1280);
        const vh = Math.max(240, typeof window !== 'undefined' ? window.innerHeight : 720);
        const cappedW = Math.min(MAX_CANVAS_WIDTH, Math.round(vw));
        const cappedH = Math.max(180, Math.round((vh / vw) * cappedW));
        if (canvas.width !== cappedW || canvas.height !== cappedH) {
          canvas.width = cappedW;
          canvas.height = cappedH;
          bgGradient = ctx.createLinearGradient(0, 0, 0, cappedH);
          bgGradient.addColorStop(0, '#040b09');
          bgGradient.addColorStop(0.55, '#071511');
          bgGradient.addColorStop(1, '#040b09');
        }
        width = cappedW;
        height = cappedH;
      };

      const shouldAnimate = () =>
        !disposed &&
        isOpen &&
        isPlaying &&
        !directSafeMode &&
        visualFxMode !== 'off' &&
        !document.hidden &&
        isAppFocused();

      const drawStaticIdle = () => {
        syncCanvasSize();
        drawSilkFrame(ctx, width, height, bgGradient, phaseTime, 0.05, 0.04, 0.03);
      };

      const tick = (nowMs: number) => {
        if (!shouldAnimate()) {
          animId = 0;
          return;
        }
        animId = requestAnimationFrame(tick);

        if (lastFrameMs !== 0 && nowMs - lastFrameMs < TARGET_FPS_INTERVAL_MS) {
          return;
        }
        const dtSec = lastFrameMs === 0 ? 0.033 : Math.min(0.1, (nowMs - lastFrameMs) / 1000);
        lastFrameMs = nowMs;

        if (analyser) {
          analyser.getByteFrequencyData(freqData);
        } else {
          freqData.fill(0);
        }

        let lowSum = 0;
        let midSum = 0;
        let highSum = 0;
        for (let i = 0; i < lowEnd; i++) lowSum += freqData[i];
        for (let i = lowEnd; i < midEnd; i++) midSum += freqData[i];
        for (let i = midEnd; i < highEnd; i++) highSum += freqData[i];

        const rawLow = lowSum / (Math.max(1, lowEnd) * 255);
        const rawMid = midSum / (Math.max(1, midEnd - lowEnd) * 255);
        const rawHigh = highSum / (Math.max(1, highEnd - midEnd) * 255);

        smoothLow += (rawLow - smoothLow) * EXP_SMOOTH;
        smoothMid += (rawMid - smoothMid) * EXP_SMOOTH;
        smoothHigh += (rawHigh - smoothHigh) * EXP_SMOOTH;

        phaseTime += dtSec * (0.95 + smoothLow * 0.9);
        drawSilkFrame(ctx, width, height, bgGradient, phaseTime, smoothLow, smoothMid, smoothHigh);
      };

      const startOrPause = () => {
        syncCanvasSize();
        if (shouldAnimate()) {
          if (!animId) {
            lastFrameMs = 0;
            animId = requestAnimationFrame(tick);
          }
        } else {
          if (animId) {
            cancelAnimationFrame(animId);
            animId = 0;
          }
          drawStaticIdle();
        }
      };

      const handleResize = () => {
        syncCanvasSize();
        if (!shouldAnimate()) {
          drawStaticIdle();
        }
      };

      const handleBlur = () => {
        if (animId) {
          cancelAnimationFrame(animId);
          animId = 0;
        }
      };

      syncCanvasSize();
      startOrPause();

      const unsubFocus = subscribeAppFocus(() => startOrPause());
      window.addEventListener('resize', handleResize, { passive: true });
      window.addEventListener('blur', handleBlur, { passive: true });
      window.addEventListener('focus', startOrPause, { passive: true });
      document.addEventListener('visibilitychange', startOrPause, { passive: true });

      return () => {
        disposed = true;
        if (animId) {
          cancelAnimationFrame(animId);
          animId = 0;
        }
        unsubFocus();
        window.removeEventListener('resize', handleResize);
        window.removeEventListener('blur', handleBlur);
        window.removeEventListener('focus', startOrPause);
        document.removeEventListener('visibilitychange', startOrPause);
        if (!isOpen && canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      };
    }, [isOpen, isPlaying, directSafeMode, visualFxMode]);

    // Release canvas backing buffer on component unmount
    useEffect(() => {
      const canvas = canvasRef.current;
      return () => {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      };
    }, []);

    return (
      <div
        className={`fixed inset-0 pointer-events-none overflow-hidden z-0 ${className}`}
        style={{
          background: 'linear-gradient(180deg, #040b09 0%, #071511 55%, #040b09 100%)',
        }}
        aria-hidden="true"
      >
        <canvas
          ref={canvasRef}
          className="w-full h-full block pointer-events-none"
          style={{ transform: 'translate3d(0, 0, 0)' }}
        />
      </div>
    );
  },
);

GreenSilkWaveCanvas.displayName = 'GreenSilkWaveCanvas';
