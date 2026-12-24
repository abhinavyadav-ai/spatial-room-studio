import React from 'react';
import {
  CloudRain,
  Flame,
  Disc,
  Compass,
  Volume2,
  VolumeX,
  X,
  Sparkles,
  RotateCcw,
} from 'lucide-react';
import { useSoundscapeStore } from '../stores/soundscapeStore';
import type { SoundscapeType } from '../audio/modules/SoundscapeModule';

const SOUNDSCAPES: {
  type: SoundscapeType;
  label: string;
  icon: React.ReactNode;
  color: string;
  desc: string;
}[] = [
  {
    type: 'rain',
    label: 'Soft Rain',
    icon: <CloudRain className="w-4 h-4 text-sky-400" />,
    color: 'accent-sky-500',
    desc: 'Stereo pink noise & gentle raindrops',
  },
  {
    type: 'fireplace',
    label: 'Cozy Fireplace',
    icon: <Flame className="w-4 h-4 text-amber-400" />,
    color: 'accent-amber-500',
    desc: 'Sub-bass rumble & wood crackle',
  },
  {
    type: 'vinyl',
    label: 'Lo-Fi Vinyl Crackle',
    icon: <Disc className="w-4 h-4 text-purple-400" />,
    color: 'accent-purple-500',
    desc: 'Warm analog hiss & dust pops',
  },
  {
    type: 'deepSpace',
    label: 'Deep Space',
    icon: <Compass className="w-4 h-4 text-indigo-400" />,
    color: 'accent-indigo-500',
    desc: 'Resonant cosmic brown noise drone',
  },
];

export const SoundscapeDrawer: React.FC = () => {
  const {
    isOpen,
    setOpen,
    volumes,
    isMuted,
    setVolume,
    toggleMute,
    resetAll,
  } = useSoundscapeStore();

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 animate-in fade-in duration-150">
      <div className="relative w-full max-w-md bg-gray-900/98 border border-gray-800 rounded-2xl p-6 shadow-2xl text-gray-100 space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-gray-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 rounded-xl">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-base text-white">Ambient Soundscapes</h2>
              <p className="text-xs text-gray-400">Zero-dependency procedural Web Audio layers</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={toggleMute}
              className={`p-2 rounded-xl border transition ${
                isMuted
                  ? 'bg-rose-500/20 border-rose-500/40 text-rose-400'
                  : 'bg-gray-800 border-gray-700 text-gray-300 hover:text-white'
              }`}
              title={isMuted ? 'Unmute All Soundscapes' : 'Mute Soundscapes'}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              onClick={() => setOpen(false)}
              className="p-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white border border-gray-700 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sliders */}
        <div className="space-y-4">
          {SOUNDSCAPES.map((s) => {
            const vol = volumes[s.type];
            const percent = Math.round(vol * 100);

            return (
              <div key={s.type} className="p-3.5 bg-gray-950/60 rounded-xl border border-gray-800/80 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 font-semibold text-gray-200">
                    {s.icon}
                    <span>{s.label}</span>
                  </div>
                  <span className="font-mono text-gray-400">{percent}%</span>
                </div>

                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={vol}
                  disabled={isMuted}
                  onChange={(e) => setVolume(s.type, parseFloat(e.target.value))}
                  className={`w-full cursor-pointer ${s.color} disabled:opacity-40`}
                />
                <div className="text-[11px] text-gray-500">{s.desc}</div>
              </div>
            );
          })}
        </div>

        {/* Footer controls */}
        <div className="flex items-center justify-between pt-2 border-t border-gray-800/80">
          <button
            onClick={resetAll}
            className="px-3 py-1.5 text-xs text-gray-400 hover:text-white bg-gray-800 hover:bg-gray-700 rounded-lg transition flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset All to 0%
          </button>

          <button
            onClick={() => setOpen(false)}
            className="px-4 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg shadow-md shadow-indigo-600/30 transition"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
