import React, { useEffect, useState } from 'react';
import { Disc3, Flame, Headphones, Loader2, Moon, Sparkles, Waves } from 'lucide-react';
import {
  AUTO_DJ_MOODS,
  vibeAutoDjService,
  type AutoDjMoodId,
} from '../services/vibeAutoDjService';

interface VibeAutoDjStripProps {
  variant?: 'neo' | 'home';
}

const MOOD_ICONS: Record<AutoDjMoodId, React.ReactNode> = {
  'gym-hard-bass': <Flame className="w-3.5 h-3.5 text-[#ff4f6d]" />,
  'late-night-drive': <Moon className="w-3.5 h-3.5 text-[#2ee6ff]" />,
  'deep-study-focus': <Headphones className="w-3.5 h-3.5 text-emerald-300" />,
  'party-dual-bass': <Disc3 className="w-3.5 h-3.5 text-amber-300" />,
  'cinema-8d-chill': <Waves className="w-3.5 h-3.5 text-cyan-200" />,
};

export const VibeAutoDjStrip: React.FC<VibeAutoDjStripProps> = React.memo(({ variant = 'neo' }) => {
  const [djState, setDjState] = useState(() => vibeAutoDjService.getState());

  useEffect(() => vibeAutoDjService.subscribe(setDjState), []);

  const isHome = variant === 'home';

  return (
    <div
      className={
        isHome
          ? 'rounded-[20px] bg-[#1e123c]/85 border border-white/[0.08] p-3.5 space-y-2.5'
          : 'p-4 nt-shell space-y-3'
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className={`w-4 h-4 ${isHome ? 'text-[#ff4f6d]' : 'text-[#2ee6ff]'}`} />
          <span className="text-xs font-bold uppercase tracking-wider text-white">
            Vibe Auto DJ
          </span>
          <span className="text-[10px] text-slate-300 hidden sm:inline">
            1-Click Acoustic Snapshot + Live Queue
          </span>
        </div>

        {djState.activeMoodId && (
          <span
            className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
              isHome
                ? 'bg-[#ff4f6d]/20 text-[#ff9bb0] border-[#ff4f6d]/40'
                : 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40'
            }`}
          >
            {djState.loadingMoodId ? 'Cueing...' : 'Active Mood'}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
        {AUTO_DJ_MOODS.map((mood) => {
          const isSelected = djState.activeMoodId === mood.id;
          const isLoading = djState.loadingMoodId === mood.id;

          return (
            <button
              key={mood.id}
              type="button"
              onClick={() => vibeAutoDjService.activateMood(mood.id)}
              className={
                isHome
                  ? `px-3 py-2 rounded-2xl text-left transition cursor-pointer border ${
                      isSelected
                        ? 'bg-[#ff4f6d]/25 border-[#ff4f6d]/60 text-white'
                        : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/10 text-slate-200'
                    }`
                  : `px-3 py-2 rounded-2xl text-left cursor-pointer ${
                      isSelected ? 'nt-pill-active nt-cyan-ring' : 'nt-pill'
                    }`
              }
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  {isLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2ee6ff] shrink-0" />
                  ) : (
                    <span className="shrink-0">{MOOD_ICONS[mood.id]}</span>
                  )}
                  <span
                    className={`text-[11px] font-bold truncate ${
                      isHome || isSelected ? 'text-white' : 'text-[#121a26]'
                    }`}
                  >
                    {mood.label}
                  </span>
                </div>
              </div>
              <div
                className={`text-[9.5px] truncate mt-0.5 ${
                  isHome ? 'text-[#a89ac8]' : isSelected ? 'text-blue-100' : 'text-[#46556b]'
                }`}
              >
                {mood.subtitle}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
});

VibeAutoDjStrip.displayName = 'VibeAutoDjStrip';
