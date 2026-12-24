import React, { useState } from 'react';
import {
  Moon,
  Clock,
  VolumeX,
  X,
  Sparkles,
} from 'lucide-react';
import {
  useSleepTimerStore,
} from '../stores/sleepTimerStore';
import type { SleepPreset, FadeWindowMinutes } from '../services/sleepTimerService';

export const SleepTimerWidget: React.FC = () => {
  const {
    isOpen,
    setOpen,
    isActive,
    preset,
    formattedTime,
    fadeWindowMinutes,
    isFading,
    startTimer,
    cancelTimer,
    setFadeWindow,
  } = useSleepTimerStore();

  const [customInput, setCustomInput] = useState<string>('20');

  if (!isOpen) return null;

  const handleStartCustom = () => {
    const mins = parseFloat(customInput);
    if (!isNaN(mins) && mins > 0) {
      startTimer('custom', mins);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 animate-in fade-in duration-150">
      <div className="relative w-full max-w-sm bg-gray-900/98 border border-gray-800 rounded-2xl p-6 shadow-2xl text-gray-100 space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-gray-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 rounded-xl">
              <Moon className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-base text-white">Gradual Sleep Timer</h2>
              <p className="text-xs text-gray-400">Exponential fade-out to zero volume</p>
            </div>
          </div>

          <button
            onClick={() => setOpen(false)}
            className="p-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white border border-gray-700 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Active Countdown Card (if running) */}
        {isActive ? (
          <div className="p-4 rounded-xl bg-indigo-950/40 border border-indigo-500/30 text-center space-y-2">
            <div className="text-xs text-indigo-300 font-medium flex items-center justify-center gap-1.5">
              <Clock className="w-3.5 h-3.5 animate-pulse" />
              <span>Timer Active ({preset})</span>
            </div>
            <div className="text-3xl font-extrabold font-mono text-white tracking-widest">
              {formattedTime}
            </div>
            {isFading && (
              <div className="text-xs text-amber-400 font-semibold animate-pulse flex items-center justify-center gap-1 mt-1">
                <VolumeX className="w-3.5 h-3.5" />
                Gradual Fade-Out Active
              </div>
            )}
            <button
              onClick={cancelTimer}
              className="mt-3 px-4 py-1.5 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 rounded-xl text-xs font-semibold transition"
            >
              Cancel Sleep Timer
            </button>
          </div>
        ) : (
          /* Presets */
          <div className="space-y-3">
            <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
              Select Preset
            </span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: '15m', label: '15 Minutes' },
                  { id: '30m', label: '30 Minutes' },
                  { id: '45m', label: '45 Minutes' },
                  { id: '60m', label: '60 Minutes' },
                ] as { id: SleepPreset; label: string }[]
              ).map((p) => (
                <button
                  key={p.id}
                  onClick={() => startTimer(p.id)}
                  className="py-2.5 px-3 rounded-xl bg-gray-800/80 hover:bg-indigo-600/80 text-gray-200 hover:text-white border border-gray-700 hover:border-indigo-500/50 text-xs font-medium transition text-center shadow-sm"
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* End of Track option */}
            <button
              onClick={() => startTimer('end-of-track')}
              className="w-full py-2 px-3 rounded-xl bg-gray-800/80 hover:bg-indigo-600/80 text-gray-200 hover:text-white border border-gray-700 hover:border-indigo-500/50 text-xs font-medium transition text-center flex items-center justify-center gap-2"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              <span>Fade Out at End of Current Track</span>
            </button>

            {/* Custom Minutes Input */}
            <div className="pt-2 flex items-center gap-2">
              <input
                type="number"
                min="1"
                max="240"
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                className="w-24 px-3 py-1.5 bg-gray-950 border border-gray-800 rounded-xl text-xs text-center font-mono text-white focus:outline-none focus:border-indigo-500"
                placeholder="Mins"
              />
              <button
                onClick={handleStartCustom}
                className="flex-1 py-1.5 px-3 bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700 rounded-xl text-xs font-semibold transition"
              >
                Set Custom Minutes
              </button>
            </div>
          </div>
        )}

        {/* Fade-Out Window Configuration */}
        <div className="pt-3 border-t border-gray-800/80 space-y-2">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span>Fade-Out Window:</span>
            <span className="font-semibold text-gray-200">
              {fadeWindowMinutes === 0.5 ? '30 Seconds' : `${fadeWindowMinutes} Minute${fadeWindowMinutes > 1 ? 's' : ''}`}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {([0.5, 1, 2, 3] as FadeWindowMinutes[]).map((m) => (
              <button
                key={m}
                onClick={() => setFadeWindow(m)}
                className={`py-1 text-xs rounded-lg font-medium border transition ${
                  fadeWindowMinutes === m
                    ? 'bg-indigo-600 border-indigo-500 text-white shadow-sm'
                    : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-white'
                }`}
              >
                {m === 0.5 ? '30s' : `${m}m`}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-gray-500">
            Music volume will smoothly fade down to zero over the final {fadeWindowMinutes === 0.5 ? '30 seconds' : `${fadeWindowMinutes} minute${fadeWindowMinutes > 1 ? 's' : ''}`}.
          </p>
        </div>
      </div>
    </div>
  );
};
