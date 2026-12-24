import React, { useState, useRef, useEffect } from 'react';
import { Moon, X } from 'lucide-react';
import { useSleepTimerStore } from '../../stores/sleepTimerStore';
import type { SleepPreset } from '../../services/sleepTimerService';

/**
 * Isolated top-bar Sleep Timer pill & popover.
 * Holds the 1-second remaining-time subscription internally so App never re-renders.
 */
export const HeaderSleepTimerPill: React.FC = React.memo(() => {
  const isActive = useSleepTimerStore((s) => s.isActive);
  const isFading = useSleepTimerStore((s) => s.isFading);
  const formattedTime = useSleepTimerStore((s) => s.formattedTime);
  const startTimer = useSleepTimerStore((s) => s.startTimer);
  const cancelTimer = useSleepTimerStore((s) => s.cancelTimer);

  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  const presets: Array<{ id: SleepPreset | 'off'; label: string }> = [
    { id: 'off', label: 'Off' },
    { id: '15m', label: '15m' },
    { id: '30m', label: '30m' },
    { id: '45m', label: '45m' },
    { id: '60m', label: '60m' },
    { id: 'end-of-track', label: 'End of Current Track' },
  ];

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        className={`px-2.5 py-1.5 rounded-full border flex items-center gap-1.5 transition text-xs font-mono font-bold cursor-pointer ${
          isActive
            ? isFading
              ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
              : 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
            : 'border-white/10 bg-white/5 text-[#a89ac8] hover:text-white'
        }`}
        title={isActive ? `Sleep Timer: ${formattedTime} (30s smooth fade-out)` : 'Set Sleep Timer'}
        aria-label="Sleep Timer"
      >
        <Moon className="w-3.5 h-3.5" />
        <span className="text-[10px] tabular-nums">
          {isActive ? formattedTime : 'Sleep'}
        </span>
      </button>

      {menuOpen && (
        <div className="absolute right-0 top-full mt-2 w-56 rounded-2xl bg-[#161e2e] border border-white/15 shadow-xl p-3 z-50 space-y-2 text-xs">
          <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
            <span className="font-bold text-white flex items-center gap-1.5">
              <Moon className="w-3.5 h-3.5 text-[#2ee6ff]" />
              Sleep Timer (30s Fade)
            </span>
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
              aria-label="Close sleep menu"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {presets.slice(0, 5).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  if (p.id === 'off') cancelTimer();
                  else startTimer(p.id);
                  setMenuOpen(false);
                }}
                className={`py-1.5 rounded-full text-[11px] font-bold cursor-pointer ${
                  (p.id === 'off' && !isActive)
                    ? 'bg-[#315efb] text-white'
                    : 'bg-white/10 hover:bg-white/20 text-slate-100'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              startTimer('end-of-track');
              setMenuOpen(false);
            }}
            className="w-full py-1.5 px-3 rounded-full bg-white/10 hover:bg-[#315efb] text-slate-100 text-[11px] font-bold cursor-pointer transition-colors"
          >
            End of Current Track
          </button>

          {isActive && (
            <div className="pt-1 border-t border-white/10 flex items-center justify-between text-[11px] text-cyan-200 tabular-nums">
              <span>{isFading ? 'Fading out cleanly...' : 'Time left:'}</span>
              <span className="font-mono font-bold">{formattedTime}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
});
HeaderSleepTimerPill.displayName = 'HeaderSleepTimerPill';
