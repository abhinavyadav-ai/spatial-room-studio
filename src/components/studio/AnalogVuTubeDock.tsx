import React, { useEffect, useRef } from 'react';
import { Flame, Gauge } from 'lucide-react';
import { audioEngine } from '../../audio/AudioEngine';
import { useAudioStore } from '../../stores/audioStore';
import { useYouTubeStore } from '../../stores/youtubeStore';
import { useUnifiedTrackStore } from '../../stores/unifiedTrackStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { isAppFocused, subscribeAppFocus } from '../../utils/windowFocus';
import { NeoToggle } from '../common/NeoTactileControls';

const FRAME_MS = 1000 / 30; // 30 FPS physics update cap

function drawVuDial(ctx: CanvasRenderingContext2D, w: number, h: number, needleNorm: number, channel: 'L' | 'R') {
  ctx.clearRect(0, 0, w, h);

  // Dark brushed metallic / glass backing
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0f1626');
  bg.addColorStop(1, '#1a1230');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * 1.05;
  const radius = Math.min(w * 0.44, h * 0.92);
  const startAng = Math.PI * 1.18;
  const endAng = Math.PI * 1.82;
  const span = endAng - startAng;

  // Dial scale arc (green/cyan safe range -> red +3dB zone)
  const redSplit = startAng + span * 0.74;
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(46, 230, 255, 0.55)';
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.84, startAng, redSplit);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 79, 109, 0.85)';
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.84, redSplit, endAng);
  ctx.stroke();

  // Scale ticks (-20, -10, -5, -3, 0, +3 dB)
  const marks = [0, 0.22, 0.45, 0.62, 0.76, 0.96];
  ctx.lineWidth = 1.5;
  for (let i = 0; i < marks.length; i++) {
    const a = startAng + span * marks[i];
    const x1 = cx + Math.cos(a) * (radius * 0.76);
    const y1 = cy + Math.sin(a) * (radius * 0.76);
    const x2 = cx + Math.cos(a) * (radius * 0.9);
    const y2 = cy + Math.sin(a) * (radius * 0.9);
    ctx.strokeStyle = marks[i] >= 0.74 ? '#ff4f6d' : '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Channel label
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 10px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`VU · ${channel}`, cx, h * 0.34);

  // Spring-physics needle
  const clamped = Math.max(0, Math.min(1.06, needleNorm));
  const needleAng = startAng + span * clamped;
  const nx = cx + Math.cos(needleAng) * (radius * 0.88);
  const ny = cy + Math.sin(needleAng) * (radius * 0.88);

  ctx.strokeStyle = clamped > 0.74 ? '#ff4f6d' : '#fde68a';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(nx, ny);
  ctx.stroke();

  // Pivot cap
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.arc(cx, cy - 2, 5, 0, Math.PI * 2);
  ctx.fill();
}

export const AnalogVuTubeDock: React.FC = React.memo(() => {
  const studioVuMetersEnabled = useSettingsStore((s) => s.studioVuMetersEnabled);
  const setStudioVuMetersEnabled = useSettingsStore((s) => s.setStudioVuMetersEnabled);
  const tubeWarmthEnabled = useSettingsStore((s) => s.tubeWarmthEnabled);
  const setTubeWarmthEnabled = useSettingsStore((s) => s.setTubeWarmthEnabled);
  const directSafeMode = useSettingsStore((s) => s.directSafeMode);

  const isLocalPlaying = useAudioStore((s) => s.isPlaying);
  const isYtPlaying = useYouTubeStore((s) => s.isPlaying);
  const isUnifiedPlaying = useUnifiedTrackStore((s) => s.isPlaying);
  const isPlaying = isUnifiedPlaying || isYtPlaying || isLocalPlaying;

  const canvasLRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRRef = useRef<HTMLCanvasElement | null>(null);
  const filamentLRef = useRef<HTMLDivElement | null>(null);
  const filamentRRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!studioVuMetersEnabled) return;
    const cL = canvasLRef.current;
    const cR = canvasRRef.current;
    if (!cL || !cR) return;
    const ctxL = cL.getContext('2d');
    const ctxR = cR.getContext('2d');
    if (!ctxL || !ctxR) return;

    drawVuDial(ctxL, cL.width, cL.height, 0, 'L');
    drawVuDial(ctxR, cR.width, cR.height, 0, 'R');

    if (!isPlaying || directSafeMode) {
      if (filamentLRef.current) filamentLRef.current.style.opacity = tubeWarmthEnabled ? '0.35' : '0.15';
      if (filamentRRef.current) filamentRRef.current.style.opacity = tubeWarmthEnabled ? '0.35' : '0.15';
      return;
    }

    let animId = 0;
    let disposed = false;
    let lastMs = performance.now();

    // Spring-damper physical state per needle
    let posL = 0;
    let velL = 0;
    let posR = 0;
    let velR = 0;
    const stiffness = 175;
    const damping = 17;

    const canRun = () => !disposed && isPlaying && studioVuMetersEnabled && !document.hidden && isAppFocused();

    const tick = (now: number) => {
      if (!canRun()) {
        animId = 0;
        return;
      }
      animId = requestAnimationFrame(tick);

      const elapsedMs = now - lastMs;
      if (elapsedMs < FRAME_MS) return;
      const dt = Math.min(0.05, Math.max(0.01, elapsedMs * 0.001));
      lastMs = now;

      const { left, right } = audioEngine.getStereoRmsLevels();

      const accL = stiffness * (left - posL) - damping * velL;
      velL += accL * dt;
      posL = Math.max(0, Math.min(1.06, posL + velL * dt));

      const accR = stiffness * (right - posR) - damping * velR;
      velR += accR * dt;
      posR = Math.max(0, Math.min(1.06, posR + velR * dt));

      drawVuDial(ctxL, cL.width, cL.height, posL, 'L');
      drawVuDial(ctxR, cR.width, cR.height, posR, 'R');

      const baseGlow = tubeWarmthEnabled ? 0.42 : 0.18;
      if (filamentLRef.current) {
        filamentLRef.current.style.opacity = Math.min(1, baseGlow + posL * 0.65).toFixed(2);
      }
      if (filamentRRef.current) {
        filamentRRef.current.style.opacity = Math.min(1, baseGlow + posR * 0.65).toFixed(2);
      }
    };

    const sync = () => {
      if (canRun() && animId === 0) {
        lastMs = performance.now();
        animId = requestAnimationFrame(tick);
      } else if (!canRun() && animId !== 0) {
        cancelAnimationFrame(animId);
        animId = 0;
        drawVuDial(ctxL, cL.width, cL.height, 0, 'L');
        drawVuDial(ctxR, cR.width, cR.height, 0, 'R');
      }
    };

    const unsubFocus = subscribeAppFocus(sync);
    document.addEventListener('visibilitychange', sync);
    sync();

    return () => {
      disposed = true;
      unsubFocus();
      document.removeEventListener('visibilitychange', sync);
      if (animId !== 0) cancelAnimationFrame(animId);
    };
  }, [studioVuMetersEnabled, isPlaying, tubeWarmthEnabled, directSafeMode]);

  return (
    <div
      className={`p-5 nt-shell space-y-4 ${tubeWarmthEnabled ? 'nt-cyan-ring' : ''}`}
      data-testid="analog-vu-tube-dock"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Gauge className="w-4 h-4 text-amber-300" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-white">
              Analog VU Meters &amp; Vacuum Tube Stage
            </h2>
          </div>
          <p className="text-[11px] text-slate-300 mt-0.5">
            Spring-damper L/R needles (30 FPS) paired with asymmetric soft-saturation Tube Warmth (+1.5 dB @ 180 Hz, bypassed cleanly when OFF).
          </p>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <div className="px-3 py-1.5 nt-recessed flex items-center gap-2.5">
            <Flame className={`w-3.5 h-3.5 ${tubeWarmthEnabled ? 'text-amber-300' : 'text-slate-400'}`} />
            <span className="text-[11px] font-bold text-slate-200">Tube Warmth DSP</span>
            <NeoToggle
              checked={tubeWarmthEnabled}
              onChange={() => setTubeWarmthEnabled(!tubeWarmthEnabled)}
              label="Toggle Tube Warmth DSP"
            />
          </div>

          <div className="px-3 py-1.5 nt-recessed flex items-center gap-2.5">
            <Gauge className={`w-3.5 h-3.5 ${studioVuMetersEnabled ? 'text-[#2ee6ff]' : 'text-slate-400'}`} />
            <span className="text-[11px] font-bold text-slate-200">Analog VU Meters</span>
            <NeoToggle
              checked={studioVuMetersEnabled}
              onChange={() => setStudioVuMetersEnabled(!studioVuMetersEnabled)}
              label="Toggle Analog VU Meters"
            />
          </div>
        </div>
      </div>

      {studioVuMetersEnabled && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          {[
            { label: 'Left Channel', canvasRef: canvasLRef, filRef: filamentLRef },
            { label: 'Right Channel', canvasRef: canvasRRef, filRef: filamentRRef },
          ].map((ch) => (
            <div
              key={ch.label}
              className="p-3 nt-recessed rounded-2xl border border-white/10 flex items-center gap-3"
            >
              {/* Vacuum Tube Filament Capsule (GPU opacity only) */}
              <div
                className="w-11 h-24 rounded-xl bg-black/55 border border-white/15 relative overflow-hidden flex flex-col items-center justify-center shrink-0"
                title={tubeWarmthEnabled ? 'Tube Warmth Filament Active' : 'Standby Heater Glow'}
              >
                <div
                  ref={ch.filRef}
                  className="w-4 h-14 rounded-full"
                  style={{
                    opacity: tubeWarmthEnabled ? 0.42 : 0.18,
                    background: tubeWarmthEnabled
                      ? 'radial-gradient(circle, #fde68a 0%, #f97316 55%, rgba(139,92,246,0.2) 100%)'
                      : 'radial-gradient(circle, #c4b5fd 0%, #8b5cf6 60%, transparent 100%)',
                    willChange: 'opacity',
                  }}
                />
                <span className="text-[8px] font-mono text-slate-400 mt-1">12AX7</span>
              </div>

              {/* Glass-Encased Spring-Damper VU Dial */}
              <div className="flex-1 h-24 rounded-xl overflow-hidden border border-white/15 bg-[#0f1626] relative">
                <canvas
                  ref={ch.canvasRef}
                  width={280}
                  height={96}
                  className="w-full h-full block"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(155deg, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.02) 45%, transparent 55%)',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});
AnalogVuTubeDock.displayName = 'AnalogVuTubeDock';
