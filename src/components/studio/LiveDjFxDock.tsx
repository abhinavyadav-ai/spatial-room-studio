import React, { useEffect, useRef, useState } from 'react';
import { Disc3, Lock, Unlock, RotateCcw, Waves, Zap, Repeat } from 'lucide-react';
import { audioEngine, type DjFxPadId, type BeatStutterDivision } from '../../audio/AudioEngine';
import { useSettingsStore } from '../../stores/settingsStore';
import { NeoToggle } from '../common/NeoTactileControls';

interface DjPadConfig {
  id: DjFxPadId;
  label: string;
  subtitle: string;
  badge: string;
  activeBorder: string;
  activeGlow: string;
}

const DJ_FX_PADS: DjPadConfig[] = [
  {
    id: 'echo-out',
    label: 'Echo Out',
    subtitle: '280ms filtered dub delay · 45% tail',
    badge: 'DELAY',
    activeBorder: 'border-cyan-400/70 bg-cyan-500/20 text-white',
    activeGlow: 'text-cyan-300',
  },
  {
    id: 'underwater',
    label: 'Underwater Sweep',
    subtitle: 'Smooth 420 Hz low-pass dive',
    badge: 'LPF 420Hz',
    activeBorder: 'border-sky-400/70 bg-sky-500/20 text-white',
    activeGlow: 'text-sky-300',
  },
  {
    id: 'hp-build',
    label: 'High-Pass Build',
    subtitle: '950 Hz tension buildup filter',
    badge: 'HPF 950Hz',
    activeBorder: 'border-rose-400/70 bg-rose-500/20 text-white',
    activeGlow: 'text-rose-300',
  },
  {
    id: 'space-wash',
    label: 'Space Wash',
    subtitle: 'Lush stereo convolver wet swell',
    badge: 'REVERB',
    activeBorder: 'border-violet-400/70 bg-violet-500/20 text-white',
    activeGlow: 'text-violet-300',
  },
];

export const LiveDjFxDock: React.FC = React.memo(() => {
  const [padStates, setPadStates] = useState<Record<DjFxPadId, boolean>>(() =>
    audioEngine.getDjFxStates()
  );
  const [lockedPads, setLockedPads] = useState<Record<DjFxPadId, boolean>>({
    'echo-out': false,
    'underwater': false,
    'hp-build': false,
    'space-wash': false,
  });
  const [activeStutter, setActiveStutter] = useState<BeatStutterDivision | null>(null);
  const [stutterBpm, setStutterBpm] = useState<number>(120);
  const [boomFlashing, setBoomFlashing] = useState<boolean>(false);
  const lockedRef = useRef(lockedPads);
  lockedRef.current = lockedPads;

  const vinylBrakeEnabled = useSettingsStore((s) => s.vinylBrakeEnabled);
  const setVinylBrakeEnabled = useSettingsStore((s) => s.setVinylBrakeEnabled);

  useEffect(() => {
    const unsub = audioEngine.subscribeDjFx(setPadStates);
    const releaseMomentaryOnBlur = () => {
      (Object.keys(lockedRef.current) as DjFxPadId[]).forEach((pad) => {
        if (!lockedRef.current[pad]) {
          audioEngine.setDjFxPad(pad, false);
        }
      });
      audioEngine.setBeatStutter(null);
      setActiveStutter(null);
    };
    window.addEventListener('blur', releaseMomentaryOnBlur);
    return () => {
      unsub();
      window.removeEventListener('blur', releaseMomentaryOnBlur);
      releaseMomentaryOnBlur();
    };
  }, []);

  const handlePadPointerDown = (pad: DjFxPadId) => {
    if (lockedRef.current[pad]) {
      const next = !padStates[pad];
      if (!next) {
        setLockedPads((prev) => ({ ...prev, [pad]: false }));
      }
      audioEngine.setDjFxPad(pad, next);
      return;
    }
    audioEngine.setDjFxPad(pad, true);
  };

  const handlePadPointerRelease = (pad: DjFxPadId) => {
    if (lockedRef.current[pad]) return;
    if (audioEngine.getDjFxStates()[pad]) {
      audioEngine.setDjFxPad(pad, false);
    }
  };

  const handleToggleLock = (e: React.MouseEvent, pad: DjFxPadId) => {
    e.stopPropagation();
    const nextLocked = !lockedPads[pad];
    setLockedPads((prev) => ({ ...prev, [pad]: nextLocked }));
    audioEngine.setDjFxPad(pad, nextLocked);
  };

  const handleResetAll = () => {
    setLockedPads({
      'echo-out': false,
      'underwater': false,
      'hp-build': false,
      'space-wash': false,
    });
    setActiveStutter(null);
    audioEngine.setBeatStutter(null);
    audioEngine.clearAllDjFxPads();
  };

  const anyPadActive = Object.values(padStates).some(Boolean);

  return (
    <div className={`p-5 nt-shell space-y-4 ${anyPadActive ? 'nt-cyan-ring' : ''}`}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/10">
        <div>
          <div className="flex items-center gap-2">
            <Waves className="w-4 h-4 text-[#2ee6ff]" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-white">
              Live DJ Performance FX Dock
            </h2>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-slate-200 border border-white/10">
              Hold or Lock
            </span>
          </div>
          <p className="text-[11px] text-slate-300 mt-0.5">
            Click-free pre-master effects routed through Single Speaker &amp; Dual Audio PCM Bridge. Bypassed cleanly at rest.
          </p>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {/* Turntable Vinyl Brake Quick Switch */}
          <div className="px-3 py-1.5 nt-recessed flex items-center gap-2.5">
            <Disc3 className={`w-3.5 h-3.5 ${vinylBrakeEnabled ? 'text-[#2ee6ff]' : 'text-slate-400'}`} />
            <span className="text-[11px] font-bold text-slate-200">Vinyl Brake</span>
            <NeoToggle
              checked={vinylBrakeEnabled}
              onChange={() => setVinylBrakeEnabled(!vinylBrakeEnabled)}
              label="Toggle Turntable Vinyl Brake"
            />
          </div>

          {anyPadActive && (
            <button
              type="button"
              onClick={handleResetAll}
              className="px-3 py-1.5 rounded-full nt-chip-dark text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              title="Release all active DJ FX pads"
            >
              <RotateCcw className="w-3 h-3" />
              Reset FX
            </button>
          )}
        </div>
      </div>

      {/* 4 Neo-Tactile Momentary / Lockable FX Pads */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {DJ_FX_PADS.map((pad) => {
          const isActive = padStates[pad.id];
          const isLocked = lockedPads[pad.id];

          return (
            <div
              key={pad.id}
              role="button"
              tabIndex={0}
              data-testid={`dj-fx-pad-${pad.id}`}
              data-active={isActive ? 'true' : 'false'}
              onPointerDown={() => handlePadPointerDown(pad.id)}
              onPointerUp={() => handlePadPointerRelease(pad.id)}
              onPointerCancel={() => handlePadPointerRelease(pad.id)}
              onPointerLeave={() => handlePadPointerRelease(pad.id)}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  if (!e.repeat) handlePadPointerDown(pad.id);
                }
              }}
              onKeyUp={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  handlePadPointerRelease(pad.id);
                }
              }}
              className={`nt-fx-pad nt-recessed p-3.5 rounded-2xl border cursor-pointer select-none flex flex-col justify-between gap-2.5 text-left ${
                isActive
                  ? pad.activeBorder
                  : 'border-white/10 hover:border-white/25 text-slate-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[9.5px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                    isActive
                      ? `${pad.activeGlow} border-current bg-black/25`
                      : 'text-slate-400 border-white/10 bg-black/20'
                  }`}
                >
                  {pad.badge}
                </span>

                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => handleToggleLock(e, pad.id)}
                  className={`p-1.5 rounded-lg border transition-transform duration-100 active:scale-[0.96] cursor-pointer ${
                    isLocked
                      ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
                      : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
                  }`}
                  title={isLocked ? `Unlock ${pad.label}` : `Lock ${pad.label} ON`}
                  aria-label={`${isLocked ? 'Unlock' : 'Lock'} ${pad.label}`}
                >
                  {isLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                </button>
              </div>

              <div>
                <div className="text-xs font-bold tracking-wide text-white flex items-center justify-between">
                  <span>{pad.label}</span>
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isActive ? 'bg-cyan-300' : 'bg-white/15'
                    }`}
                  />
                </div>
                <div className="text-[10.5px] text-slate-300/85 mt-0.5 leading-snug">
                  {pad.subtitle}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Beat-Stutter Momentary Pads (1/4, 1/8, 1/16) & One-Tap Bass Impact Boom */}
      <div className="pt-2 border-t border-white/10 grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        <div className="lg:col-span-8 nt-recessed p-3 rounded-2xl border border-white/10 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <Repeat className="w-3.5 h-3.5 text-[#2ee6ff]" />
            <span className="text-xs font-bold text-white">Beat-Stutter Loop</span>
            <select
              aria-label="Beat Stutter Tempo BPM"
              value={stutterBpm}
              onChange={(e) => setStutterBpm(Number(e.target.value))}
              className="px-2 py-1 rounded-lg bg-black/30 border border-white/10 text-[10.5px] font-mono text-cyan-200 cursor-pointer focus:outline-none"
            >
              {[100, 120, 128, 140].map((bpm) => (
                <option key={bpm} value={bpm} className="bg-[#120a26]">
                  {bpm} BPM
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            {(['1/4', '1/8', '1/16'] as BeatStutterDivision[]).map((div) => {
              const held = activeStutter === div;
              return (
                <button
                  key={div}
                  type="button"
                  data-testid={`stutter-pad-${div.replace('/', '-')}`}
                  onPointerDown={() => {
                    setActiveStutter(div);
                    audioEngine.setBeatStutter(div, stutterBpm);
                  }}
                  onPointerUp={() => {
                    if (activeStutter) {
                      setActiveStutter(null);
                      audioEngine.setBeatStutter(null);
                    }
                  }}
                  onPointerCancel={() => {
                    setActiveStutter(null);
                    audioEngine.setBeatStutter(null);
                  }}
                  onPointerLeave={() => {
                    if (activeStutter) {
                      setActiveStutter(null);
                      audioEngine.setBeatStutter(null);
                    }
                  }}
                  className={`nt-fx-pad px-3.5 py-2 rounded-xl text-xs font-mono font-bold border cursor-pointer select-none ${
                    held
                      ? 'border-cyan-400 bg-cyan-500/25 text-white'
                      : 'border-white/15 bg-white/5 text-slate-200 hover:border-cyan-400/50'
                  }`}
                >
                  {div} HOLD
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          data-testid="bass-impact-boom-pad"
          onClick={() => {
            audioEngine.triggerBassBoom();
            setBoomFlashing(true);
            window.setTimeout(() => setBoomFlashing(false), 320);
          }}
          className={`lg:col-span-4 nt-fx-pad p-3 rounded-2xl border flex items-center justify-between gap-2 cursor-pointer text-left ${
            boomFlashing
              ? 'border-[#ff4f6d] bg-[#ff4f6d]/25 text-white'
              : 'nt-recessed border-white/15 hover:border-[#ff4f6d]/60 text-white'
          }`}
          title="Fire 110 Hz -> 34 Hz sub-sine Bass Impact Boom (pre-limiter)"
        >
          <div>
            <div className="text-xs font-bold flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-[#ff4f6d]" />
              Bass Impact Boom
            </div>
            <div className="text-[10px] text-slate-300 mt-0.5">
              110 → 34 Hz sub-sine drop (0.9s)
            </div>
          </div>
          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#ff4f6d]/20 text-[#ff8fa3] border border-[#ff4f6d]/40">
            DROP
          </span>
        </button>
      </div>
    </div>
  );
});
LiveDjFxDock.displayName = 'LiveDjFxDock';
