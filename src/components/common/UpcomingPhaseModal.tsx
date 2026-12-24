import React from 'react';
import { X, Sparkles, Activity } from 'lucide-react';
import { PhaseBadge } from './PhaseBadge';

interface PhaseInfo {
  phase: number;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
  deliverables: string[];
}

const PHASE_ROADMAP: Record<number, PhaseInfo> = {
  5: {
    phase: 5,
    title: 'Production Engine Milestone Completed',
    icon: Activity,
    description: 'All 5 engineering phases are now fully operational: 3D Room Setup, Modular Web Audio DSP, Virtual Surround & 8D HRTF, System Audio Routing, and Multi-Speaker Calibration.',
    deliverables: [
      'Dual-Output Multi-Speaker Router with Bluetooth delay compensation (0–800ms)',
      '9-Step Acoustic Calibration Wizard with live room mode markers (45Hz / 58Hz)',
      'Acoustic cross-correlation microphone chirp latency estimator',
      'Procedural Left, Right, Center, Surround, and Subwoofer test signals',
      'Persistent calibration profile saving & 1-click restore',
    ],
  },
};

interface UpcomingPhaseModalProps {
  phase: number | null;
  onClose: () => void;
}

export const UpcomingPhaseModal: React.FC<UpcomingPhaseModalProps> = ({ phase, onClose }) => {
  if (!phase || !PHASE_ROADMAP[phase]) return null;

  const info = PHASE_ROADMAP[phase];
  const Icon = info.icon;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 animate-in fade-in duration-200">
      <div
        className="w-full max-w-lg rounded-2xl p-6 relative border shadow-2xl transition-all"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7), 0 0 30px var(--glow-accent)',
        }}
      >
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-lg opacity-70 hover:opacity-100 transition-opacity cursor-pointer text-slate-300 hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3 mb-4">
          <div
            className="w-12 h-12 rounded-xl flex items-center justify-center border shadow-inner"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--accent-primary)',
            }}
          >
            <Icon className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-bold font-mono tracking-tight" style={{ color: 'var(--text-main)' }}>
                {info.title}
              </h3>
              <PhaseBadge phase={info.phase} status="upcoming" />
            </div>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Scheduled for Next Release Milestone
            </p>
          </div>
        </div>

        {/* Description */}
        <p className="text-sm leading-relaxed mb-4" style={{ color: 'var(--text-main)' }}>
          {info.description}
        </p>

        {/* Deliverables List */}
        <div
          className="p-4 rounded-xl border mb-5"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="text-xs font-mono font-bold uppercase tracking-wider mb-2 flex items-center gap-1.5 text-amber-400">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Planned Engine Features</span>
          </div>
          <ul className="space-y-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            {info.deliverables.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 bg-amber-400" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Notice Footer */}
        <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <span className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
            Phases 1–5 Complete & Verified
          </span>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold font-mono cursor-pointer transition-all"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--bg-base)',
            }}
          >
            Return to Active Studio
          </button>
        </div>
      </div>
    </div>
  );
};
