import React from 'react';
import {
  CloudRain,
  Flame,
  Disc,
  Wind,
  Brain,
  Volume2,
  VolumeX,
  RotateCcw,
} from 'lucide-react';
import { useAmbientMixerStore } from '../stores/ambientMixerStore';
import type { AmbientLayerId } from '../audio/AmbientMixer';
import { NeoSlider } from './common/NeoTactileControls';

interface AmbientLayerMeta {
  id: AmbientLayerId;
  label: string;
  sublabel: string;
  icon: React.ReactNode;
}

const AMBIENT_LAYERS: AmbientLayerMeta[] = [
  {
    id: 'rain',
    label: 'Rain on Window',
    sublabel: 'Pink noise + soft droplet impulses',
    icon: <CloudRain className="w-4 h-4 text-[#2ee6ff]" />,
  },
  {
    id: 'fireplace',
    label: 'Fireplace Crackle',
    sublabel: 'Warm low-pass ember rumble + pops',
    icon: <Flame className="w-4 h-4 text-amber-300" />,
  },
  {
    id: 'vinyl',
    label: 'Vinyl Crackle',
    sublabel: 'Vintage needle dust + high-shelf warmth',
    icon: <Disc className="w-4 h-4 text-cyan-200" />,
  },
  {
    id: 'nightWind',
    label: 'Deep Night Wind',
    sublabel: 'Modulated low-pass brown noise drift',
    icon: <Wind className="w-4 h-4 text-sky-300" />,
  },
  {
    id: 'binaural40',
    label: '40Hz Focus Binaural',
    sublabel: '200 Hz L / 240 Hz R pure sine gamma',
    icon: <Brain className="w-4 h-4 text-emerald-300" />,
  },
];

export const AmbientLayerMixerCard: React.FC = React.memo(() => {
  const volumes = useAmbientMixerStore((s) => s.volumes);
  const isMuted = useAmbientMixerStore((s) => s.isMuted);
  const setLayerVolume = useAmbientMixerStore((s) => s.setLayerVolume);
  const toggleMute = useAmbientMixerStore((s) => s.toggleMute);
  const resetAll = useAmbientMixerStore((s) => s.resetAll);

  const activeCount = Object.values(volumes).filter((v) => v > 0.001).length;

  return (
    <div className="p-5 nt-shell space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
        <div>
          <div className="flex items-center gap-2">
            <CloudRain className="w-4 h-4 text-[#2ee6ff]" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">
              Ambient Layer Mixer
            </h3>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                !isMuted && activeCount > 0
                  ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40'
                  : 'bg-white/5 text-slate-400 border-white/10'
              }`}
            >
              {isMuted ? 'Muted' : activeCount > 0 ? `${activeCount} Active` : 'Dormant (0% CPU)'}
            </span>
          </div>
          <p className="text-[11px] text-slate-300 mt-0.5">
            Procedural zero-asset atmosphere mixed post-EQ into Single & Dual Speakers — dormant at 0%
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted ? 'Unmute Ambient Mixer' : 'Mute Ambient Mixer'}
            className={`px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              isMuted ? 'nt-pill-active nt-cyan-ring' : 'nt-pill'
            }`}
          >
            {isMuted ? <VolumeX className="w-3.5 h-3.5 text-[#2ee6ff]" /> : <Volume2 className="w-3.5 h-3.5 text-[#315efb]" />}
            <span>{isMuted ? 'Muted' : 'Mute'}</span>
          </button>

          <button
            type="button"
            onClick={resetAll}
            aria-label="Reset Ambient Layers"
            className="px-3 py-1.5 rounded-full nt-pill text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#315efb]" />
            <span>0%</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
        {AMBIENT_LAYERS.map((layer) => {
          const val = volumes[layer.id] ?? 0;
          const pct = Math.round(val * 100);
          const isLayerActive = !isMuted && val > 0.001;

          return (
            <div
              key={layer.id}
              className={`nt-recessed p-3.5 flex flex-col justify-between gap-2.5 transition-colors ${
                isLayerActive ? 'nt-cyan-ring' : ''
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {layer.icon}
                    <span className="text-xs font-bold text-white truncate">{layer.label}</span>
                  </div>
                  <span
                    className={`text-xs font-bold tabular-nums shrink-0 ${
                      isLayerActive ? 'text-[#2ee6ff]' : 'text-slate-400'
                    }`}
                  >
                    {pct}%
                  </span>
                </div>
                <p className="text-[10px] text-slate-300 leading-snug">{layer.sublabel}</p>
              </div>

              <NeoSlider
                min={0}
                max={1}
                step={0.01}
                value={val}
                ariaLabel={layer.label}
                onChange={(nextVal) => setLayerVolume(layer.id, nextVal)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
});

AmbientLayerMixerCard.displayName = 'AmbientLayerMixerCard';
