import React, { useEffect, useRef, useState } from 'react';
import { Activity, ShieldCheck, X } from 'lucide-react';
import { audioEngine } from '../../audio/AudioEngine';
import { useSettingsStore } from '../../stores/settingsStore';

/**
 * Collapsible "Audio Health" Debug Pill (zero idle overhead when collapsed).
 * Updates all 4 live diagnostics every 500 ms via direct DOM refs (0 React re-renders).
 */
export const AudioHealthPill: React.FC = React.memo(() => {
  const [isOpen, setIsOpen] = useState(false);
  const directSafeMode = useSettingsStore((s) => s.directSafeMode);
  const setDirectSafeMode = useSettingsStore((s) => s.setDirectSafeMode);

  const bufferRef = useRef<HTMLSpanElement | null>(null);
  const ctxRef = useRef<HTMLSpanElement | null>(null);
  const lagRef = useRef<HTMLSpanElement | null>(null);
  const modeRef = useRef<HTMLSpanElement | null>(null);
  const qualityRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    let maxStallMs = 0;
    let expectedMs = performance.now() + 500;

    const updateDom = (stallMs: number) => {
      const bufSec = audioEngine.playbackManager.getBufferedAheadSeconds();
      const ctxState = audioEngine.ctx?.state || 'unknown';
      const sr = audioEngine.getSampleRate() || 48000;
      const modeLabel = audioEngine.getDiagnosticModeLabel();

      if (bufferRef.current) {
        bufferRef.current.textContent = `${bufSec.toFixed(1)} s`;
        const el = audioEngine.playbackManager.getActiveAudioElement();
        const lowBuf = Boolean(el && !el.paused && bufSec < 0.5);
        bufferRef.current.style.color = lowBuf ? '#fbbf24' : '#34d399';
      }
      if (ctxRef.current) {
        ctxRef.current.textContent = `${ctxState} · ${sr} Hz`;
      }
      if (lagRef.current) {
        lagRef.current.textContent = `${stallMs} ms`;
        lagRef.current.style.color = stallMs > 50 ? '#ff4f6d' : '#2ee6ff';
      }
      if (modeRef.current) {
        modeRef.current.textContent = modeLabel;
      }
      if (qualityRef.current) {
        qualityRef.current.textContent = audioEngine.getSourceQualityBadgeLabel();
      }
    };

    updateDom(0);

    const timer = window.setInterval(() => {
      const now = performance.now();
      const stall = Math.max(0, Math.round(now - expectedMs));
      expectedMs = now + 500;
      if (stall > maxStallMs) {
        maxStallMs = stall;
      }
      updateDom(stall);
    }, 500);

    return () => {
      window.clearInterval(timer);
    };
  }, [isOpen, directSafeMode]);

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        data-testid="audio-health-pill-toggle"
        className={`fixed bottom-3 right-3 z-[70] px-2.5 py-1.5 rounded-full border text-[10.5px] font-mono font-bold flex items-center gap-1.5 shadow-lg cursor-pointer transition hover:scale-[1.03] ${
          directSafeMode
            ? 'bg-emerald-950/90 border-emerald-400/50 text-emerald-200'
            : 'bg-[#120a26]/90 border-white/15 text-[#cbd5e1] hover:text-white'
        }`}
        title="Open Live Audio Health Diagnostics"
      >
        <Activity className="w-3 h-3 text-[#2ee6ff]" />
        <span>Audio Health</span>
      </button>
    );
  }

  return (
    <div
      data-testid="audio-health-pill-panel"
      className="fixed bottom-3 right-3 z-[70] w-64 rounded-2xl bg-[#120a26]/96 border border-white/15 shadow-[0_14px_40px_rgba(0,0,0,0.6)] p-3 text-[11px] font-mono text-slate-200 space-y-2"
    >
      <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
        <div className="flex items-center gap-1.5 font-bold text-white">
          <Activity className="w-3.5 h-3.5 text-[#2ee6ff]" />
          <span>Audio Health (500ms)</span>
        </div>
        <button
          type="button"
          onClick={() => setIsOpen(false)}
          className="p-0.5 rounded-md text-slate-400 hover:text-white cursor-pointer"
          aria-label="Collapse Audio Health"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="space-y-1 tabular-nums">
        <div className="flex items-center justify-between">
          <span className="text-slate-400">Buffer Ahead:</span>
          <span ref={bufferRef} className="font-bold text-emerald-400">0.0 s</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-400">AudioContext:</span>
          <span ref={ctxRef} className="font-bold text-slate-100">running · 48000 Hz</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-400">Main Thread Lag:</span>
          <span ref={lagRef} className="font-bold text-[#2ee6ff]">0 ms</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-400">Mode:</span>
          <span ref={modeRef} className="font-bold text-violet-300">Single DSP</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-400 shrink-0">Source:</span>
          <span ref={qualityRef} className="font-bold text-emerald-300 truncate text-right">Idle / Auto</span>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setDirectSafeMode(!directSafeMode)}
        data-testid="audio-health-direct-safe-btn"
        className={`w-full py-1.5 px-2.5 rounded-xl border text-[10.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
          directSafeMode
            ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
            : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
        }`}
      >
        <ShieldCheck className="w-3.5 h-3.5" />
        <span>{directSafeMode ? 'Direct Safe: ON (Bypass DSP)' : 'Enable Direct Safe Mode'}</span>
      </button>
    </div>
  );
});
AudioHealthPill.displayName = 'AudioHealthPill';
