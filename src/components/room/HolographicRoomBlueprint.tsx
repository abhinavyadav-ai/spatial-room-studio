import React, { useEffect, useRef, useState } from 'react';
import { Compass, RotateCcw, Pause, Play } from 'lucide-react';
import { useNativeDualStore } from '../../stores/nativeDualStore';
import { isAppFocused, subscribeAppFocus } from '../../utils/windowFocus';

interface Point2D {
  x: number; // normalized [0.08, 0.92]
  y: number; // normalized [0.12, 0.88]
}

const DEFAULT_AUX_POS: Point2D = { x: 0.22, y: 0.28 };
const DEFAULT_BT_POS: Point2D = { x: 0.78, y: 0.28 };
const DEFAULT_LISTENER_POS: Point2D = { x: 0.5, y: 0.68 };

const FRAME_MS = 1000 / 30;
const REF_BT_LATENCY_MS = 195;

/**
 * Interactive 2D Holographic Room Blueprint:
 * - Drag AUX Speaker (cyan), BT Speaker (violet), and Listener Seat icons.
 * - Concentric wavefront rings radiate from each speaker; auxDelayMs shifts AUX
 *   ring timing so both wavefronts visually converge at the Listener Seat when synced.
 * - Strictly 30 FPS throttled & dormant on blur, hidden tab, or pause.
 */
export const HolographicRoomBlueprint: React.FC = React.memo(() => {
  const auxDelayMs = useNativeDualStore((s) => s.auxDelayMs);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [animateWaves, setAnimateWaves] = useState<boolean>(true);
  const [positions, setPositions] = useState({
    aux: DEFAULT_AUX_POS,
    bt: DEFAULT_BT_POS,
    listener: DEFAULT_LISTENER_POS,
  });

  const posRef = useRef(positions);
  posRef.current = positions;
  const delayRef = useRef(auxDelayMs);
  delayRef.current = auxDelayMs;
  const draggingRef = useRef<'aux' | 'bt' | 'listener' | null>(null);

  const handleReset = () => {
    setPositions({
      aux: DEFAULT_AUX_POS,
      bt: DEFAULT_BT_POS,
      listener: DEFAULT_LISTENER_POS,
    });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const w = canvas.clientWidth || 560;
      const h = canvas.clientHeight || 220;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    resize();

    let animId = 0;
    let disposed = false;
    let lastMs = performance.now();

    const drawScene = (nowMs: number) => {
      const w = canvas.width;
      const h = canvas.height;
      const p = posRef.current;
      const auxX = p.aux.x * w;
      const auxY = p.aux.y * h;
      const btX = p.bt.x * w;
      const btY = p.bt.y * h;
      const lisX = p.listener.x * w;
      const lisY = p.listener.y * h;

      // Dark holographic background
      ctx.fillStyle = '#070b14';
      ctx.fillRect(0, 0, w, h);

      // Subtle architectural blueprint grid
      ctx.strokeStyle = 'rgba(46, 230, 255, 0.08)';
      ctx.lineWidth = 1;
      const step = 28;
      ctx.beginPath();
      for (let gx = step; gx < w; gx += step) {
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
      }
      for (let gy = step; gy < h; gy += step) {
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
      }
      ctx.stroke();

      // Measure relative speaker -> listener distances in conceptual room meters (~5m room)
      const distAuxPx = Math.hypot(lisX - auxX, lisY - auxY);
      const distBtPx = Math.hypot(lisX - btX, lisY - btY);
      const distDeltaMs = ((distAuxPx - distBtPx) / Math.max(1, w)) * 12; // acoustic delta ms
      const effectiveSyncErrorMs = delayRef.current - REF_BT_LATENCY_MS + distDeltaMs;
      const isSynced = Math.abs(effectiveSyncErrorMs) <= 14;

      // Guide dashed lines to listener
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = 'rgba(46, 230, 255, 0.35)';
      ctx.beginPath();
      ctx.moveTo(auxX, auxY);
      ctx.lineTo(lisX, lisY);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(139, 92, 246, 0.42)';
      ctx.beginPath();
      ctx.moveTo(btX, btY);
      ctx.lineTo(lisX, lisY);
      ctx.stroke();
      ctx.restore();

      // Concentric wavefront rings (AUX phase shifts cleanly by auxDelayMs vs 195ms BT latency)
      const maxRadius = Math.max(w, h) * 0.72;
      const tSec = nowMs * 0.001;
      const cycleSpeed = 0.42; // cycles/sec
      const auxPhaseOffset = (effectiveSyncErrorMs / 220) * 0.5;
      const ringCount = 4;

      for (let i = 0; i < ringCount; i++) {
        const btPhase = ((tSec * cycleSpeed + i / ringCount) % 1 + 1) % 1;
        const btR = btPhase * maxRadius;
        ctx.strokeStyle = `rgba(139, 92, 246, ${(1 - btPhase) * 0.48})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(btX, btY, btR, 0, Math.PI * 2);
        ctx.stroke();

        const auxPhase = ((tSec * cycleSpeed - auxPhaseOffset + i / ringCount) % 1 + 1) % 1;
        const auxR = auxPhase * maxRadius;
        ctx.strokeStyle = `rgba(46, 230, 255, ${(1 - auxPhase) * 0.52})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(auxX, auxY, auxR, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Listener convergence halo when AUX & BT waves arrive aligned
      if (isSynced) {
        ctx.strokeStyle = 'rgba(46, 229, 157, 0.65)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(lisX, lisY, 22 + Math.sin(tSec * 6) * 2.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Draw draggable node icons
      const drawNode = (
        x: number,
        y: number,
        fill: string,
        ring: string,
        label: string
      ) => {
        ctx.fillStyle = ring;
        ctx.beginPath();
        ctx.arc(x, y, 16, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(x, y, 10, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(label, x, y + 26);
      };

      drawNode(auxX, auxY, '#2ee6ff', 'rgba(46, 230, 255, 0.22)', 'AUX');
      drawNode(btX, btY, '#8b5cf6', 'rgba(139, 92, 246, 0.24)', 'BT');
      drawNode(
        lisX,
        lisY,
        isSynced ? '#2ee59d' : '#ffffff',
        isSynced ? 'rgba(46, 229, 157, 0.22)' : 'rgba(255, 255, 255, 0.14)',
        'LISTENER'
      );

      // Telemetry watermark inside canvas
      ctx.fillStyle = isSynced ? '#34d399' : '#94a3b8';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(
        isSynced
          ? `WAVEFRONTS ALIGNED (AUX ${Math.round(delayRef.current)}ms)`
          : `PHASE OFFSET ${effectiveSyncErrorMs > 0 ? '+' : ''}${Math.round(effectiveSyncErrorMs)}ms (AUX ${Math.round(delayRef.current)}ms)`,
        12,
        18
      );
    };

    const canRun = () => !disposed && animateWaves && !document.hidden && isAppFocused();

    const tick = (now: number) => {
      if (!canRun()) {
        animId = 0;
        return;
      }
      animId = requestAnimationFrame(tick);
      if (now - lastMs < FRAME_MS) return;
      lastMs = now;
      drawScene(now);
    };

    const sync = () => {
      if (canRun() && animId === 0) {
        lastMs = performance.now();
        animId = requestAnimationFrame(tick);
      } else if (!canRun() && animId !== 0) {
        cancelAnimationFrame(animId);
        animId = 0;
        drawScene(performance.now());
      }
    };

    drawScene(performance.now());
    const unsubFocus = subscribeAppFocus(sync);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('resize', resize);
    sync();

    return () => {
      disposed = true;
      unsubFocus();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('resize', resize);
      if (animId !== 0) cancelAnimationFrame(animId);
    };
  }, [animateWaves, positions, auxDelayMs]);

  const toNormPoint = (clientX: number, clientY: number): Point2D | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.max(0.08, Math.min(0.92, (clientX - rect.left) / rect.width)),
      y: Math.max(0.14, Math.min(0.86, (clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toNormPoint(e.clientX, e.clientY);
    if (!pt) return;
    const p = posRef.current;
    const candidates: Array<{ key: 'aux' | 'bt' | 'listener'; dist: number }> = (
      [
        { key: 'aux' as const, dist: Math.hypot(pt.x - p.aux.x, pt.y - p.aux.y) },
        { key: 'bt' as const, dist: Math.hypot(pt.x - p.bt.x, pt.y - p.bt.y) },
        { key: 'listener' as const, dist: Math.hypot(pt.x - p.listener.x, pt.y - p.listener.y) },
      ]
    ).sort((a, b) => a.dist - b.dist);

    if (candidates[0].dist < 0.14) {
      draggingRef.current = candidates[0].key;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const target = draggingRef.current;
    if (!target) return;
    const pt = toNormPoint(e.clientX, e.clientY);
    if (!pt) return;
    setPositions((prev) => ({
      ...prev,
      [target]: pt,
    }));
  };

  const handlePointerUp = () => {
    draggingRef.current = null;
  };

  return (
    <div className="p-5 nt-shell space-y-3" data-testid="holographic-room-blueprint">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-[#2ee6ff]" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">
              Holographic Interactive Room Blueprint
            </h3>
          </div>
          <p className="text-[11px] text-slate-300 mt-0.5">
            Drag <span className="text-[#2ee6ff] font-bold">AUX</span>, <span className="text-violet-300 font-bold">BT</span>, or <span className="text-white font-bold">LISTENER</span> to preview acoustic wavefront convergence at {Math.round(auxDelayMs)} ms delay.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAnimateWaves((v) => !v)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-bold flex items-center gap-1.5 cursor-pointer ${
              animateWaves ? 'nt-pill-active' : 'nt-chip-dark'
            }`}
          >
            {animateWaves ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{animateWaves ? 'Waves Live' : 'Paused'}</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="px-3 py-1.5 rounded-full nt-chip-dark text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>
      </div>

      <div className="w-full h-[220px] rounded-2xl overflow-hidden border border-white/10 nt-recessed">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full h-full cursor-grab active:cursor-grabbing block touch-none"
        />
      </div>
    </div>
  );
});
HolographicRoomBlueprint.displayName = 'HolographicRoomBlueprint';
