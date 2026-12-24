import React from 'react';
import {
  Bluetooth,
  Cable,
  Mic,
  Music,
  RotateCcw,
  SlidersHorizontal,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  DUAL_STEM_PRESETS,
  useNativeDualStore,
  type DualSpeakerKey,
  type StemKey,
} from '../stores/nativeDualStore';
import { useStemMixerStore } from '../stores/stemMixerStore';
import type { StemMixGains } from '../services/nativeDualClient';
import { NeoSlider, NeoToggle } from './common/NeoTactileControls';
import { runTransitionSafe } from '../utils/uiAudioIsolation';

interface StemRowMeta {
  key: StemKey;
  label: string;
  hint: string;
  icon: LucideIcon;
  accentText: string;
  badgeClass: string;
}

const STEM_ROWS: ReadonlyArray<StemRowMeta> = [
  {
    key: 'vocal',
    label: 'Vocals',
    hint: '220 Hz – 4.2 kHz Center Formants',
    icon: Mic,
    accentText: 'text-[#2ee6ff]',
    badgeClass: 'text-[#2ee6ff] border-[#2ee6ff]/30 bg-[#2ee6ff]/10',
  },
  {
    key: 'instrument',
    label: 'Instruments',
    hint: 'Stereo Accompaniment & Harmonics',
    icon: Music,
    accentText: 'text-violet-300',
    badgeClass: 'text-violet-200 border-violet-400/30 bg-violet-500/15',
  },
  {
    key: 'bass',
    label: 'Bass',
    hint: '20 – 180 Hz Sub-Bass Crossover',
    icon: Waves,
    accentText: 'text-emerald-300',
    badgeClass: 'text-emerald-200 border-emerald-400/30 bg-emerald-500/15',
  },
];

interface SpeakerStemCardProps {
  speaker: DualSpeakerKey;
  title: string;
  badge: string;
  accentClass: string;
  icon: LucideIcon;
  mix: StemMixGains;
  onGainChange: (speaker: DualSpeakerKey, stem: StemKey, gain: number) => void;
  onToggleEnabled: (speaker: DualSpeakerKey, stem: StemKey) => void;
}

const SpeakerStemCard: React.FC<SpeakerStemCardProps> = React.memo(
  ({
    speaker,
    title,
    badge,
    accentClass,
    icon: Icon,
    mix,
    onGainChange,
    onToggleEnabled,
  }) => {
    return (
      <div className="p-4 nt-recessed flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`p-2 rounded-xl bg-white/5 border border-white/10 shrink-0 ${accentClass}`}>
              <Icon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">{title}</div>
              <div className="text-[10px] text-slate-400 truncate">
                Independent 0% – 150% Stem Level
              </div>
            </div>
          </div>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border border-white/10 bg-white/5 shrink-0 ${accentClass}`}
          >
            {badge}
          </span>
        </div>

        <div className="flex flex-col gap-3">
          {STEM_ROWS.map((row) => {
            const RowIcon = row.icon;
            const enabled = mix.enabled[row.key];
            const gain = mix[row.key];
            const pct = Math.round((enabled ? gain : 0) * 100);

            return (
              <div
                key={row.key}
                className="p-2.5 rounded-xl bg-[#110c24]/70 border border-white/[0.06] flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <RowIcon className={`w-3.5 h-3.5 shrink-0 ${enabled ? row.accentText : 'text-slate-500'}`} />
                    <div className="min-w-0">
                      <div className={`text-xs font-semibold truncate ${enabled ? 'text-white' : 'text-slate-400'}`}>
                        {row.label}
                      </div>
                      <div className="text-[10px] text-slate-400/90 truncate">{row.hint}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums border ${
                        enabled
                          ? row.badgeClass
                          : 'text-slate-400 border-white/10 bg-white/5'
                      }`}
                    >
                      {enabled ? `${pct}%` : 'MUTED'}
                    </span>
                    <NeoToggle
                      checked={enabled}
                      onChange={() => onToggleEnabled(speaker, row.key)}
                      label={`${title} ${row.label} toggle`}
                    />
                  </div>
                </div>

                <NeoSlider
                  min={0}
                  max={1.5}
                  step={0.01}
                  value={gain}
                  debounceMs={50}
                  disabled={!enabled}
                  showTicks
                  ariaLabel={`${title} ${row.label} mix level`}
                  onChange={(val) => onGainChange(speaker, row.key, val)}
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  },
);

SpeakerStemCard.displayName = 'SpeakerStemCard';

export const DualStemRouterPanel: React.FC = React.memo(() => {
  const {
    stemRouter,
    stemRouterPreset,
    routingMode,
    isNativeDualActive,
    applyStemRouterPreset,
    setSpeakerStemGain,
    toggleSpeakerStemEnabled,
    resetStemRouter,
  } = useNativeDualStore(
    useShallow((s) => ({
      stemRouter: s.stemRouter,
      stemRouterPreset: s.stemRouterPreset,
      routingMode: s.routingMode,
      isNativeDualActive: s.isNativeDualActive,
      applyStemRouterPreset: s.applyStemRouterPreset,
      setSpeakerStemGain: s.setSpeakerStemGain,
      toggleSpeakerStemEnabled: s.toggleSpeakerStemEnabled,
      resetStemRouter: s.resetStemRouter,
    })),
  );

  const isStudioDemucsActive = useStemMixerStore(
    (s) => s.activeMode === 'demucs' && s.status === 'completed',
  );

  return (
    <div className="nt-shell p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-xl nt-recessed text-[#2ee6ff] shrink-0">
            <SlidersHorizontal className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-sm text-white">
                Dual Speaker Stem Matrix (Vocals / Instruments / Bass)
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#2ee6ff]/10 text-[#2ee6ff] border border-[#2ee6ff]/25">
                {isStudioDemucsActive ? '4-Stem Demucs Matrix' : '48 kHz Real-Time DSP'}
              </span>
              {!isNativeDualActive && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/5 text-slate-300 border border-white/10">
                  Pre-armed for Dual Audio
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Route or sculpt independent Vocals, Instruments, and Bass levels to your Wired AUX and Wireless Bluetooth speakers with soft-knee clip protection.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => runTransitionSafe(() => resetStemRouter())}
          disabled={stemRouterPreset === 'balanced'}
          className="px-3 py-1.5 rounded-xl text-xs font-semibold nt-btn-secondary flex items-center gap-1.5 text-slate-200 disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset 100%</span>
        </button>
      </div>

      {routingMode !== 'mirror' && (
        <div className="px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-400/25 text-[11px] text-amber-200">
          Selecting any stem preset or slider automatically switches routing mode cleanly to <strong>Mirror / Stem Matrix</strong> so double-filtering is avoided.
        </div>
      )}

      {/* 1-Click Stem Matrix Presets */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {DUAL_STEM_PRESETS.map((preset) => {
          const active = stemRouterPreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() =>
                runTransitionSafe(() => {
                  void applyStemRouterPreset(preset.id);
                })
              }
              className={`px-3 py-2.5 rounded-xl text-left transition-all ${
                active
                  ? 'nt-pill-active text-white border border-[#2ee6ff]/45 shadow-[0_0_14px_rgba(46,230,255,0.16)]'
                  : 'nt-recessed text-slate-300 hover:text-white border border-white/10'
              }`}
            >
              <div className="text-xs font-bold truncate">{preset.label}</div>
              <div className="text-[10px] text-slate-300/80 truncate mt-0.5">{preset.subtitle}</div>
            </button>
          );
        })}
      </div>

      {/* Side-by-Side Independent Speaker Stem Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SpeakerStemCard
          speaker="aux"
          title="Wired AUX Output"
          badge="Primary Wired"
          accentClass="text-[#2ee6ff]"
          icon={Cable}
          mix={stemRouter.aux}
          onGainChange={setSpeakerStemGain}
          onToggleEnabled={toggleSpeakerStemEnabled}
        />
        <SpeakerStemCard
          speaker="bluetooth"
          title="Wireless Bluetooth Output"
          badge="BT Stage"
          accentClass="text-emerald-300"
          icon={Bluetooth}
          mix={stemRouter.bluetooth}
          onGainChange={setSpeakerStemGain}
          onToggleEnabled={toggleSpeakerStemEnabled}
        />
      </div>
    </div>
  );
});

DualStemRouterPanel.displayName = 'DualStemRouterPanel';
