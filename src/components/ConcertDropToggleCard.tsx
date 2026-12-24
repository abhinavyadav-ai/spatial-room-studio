import React, { useEffect, useState } from 'react';
import { Flame } from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import type { DropDetectorStatus } from '../audio/DropDetector';
import { NeoToggle } from './common/NeoTactileControls';

/**
 * Isolated Neo-Tactile Concert Drop Mode card.
 * Subscribes only to discrete state transitions ('Idle' | 'Build-Up' | 'DROP HIT').
 */
export const ConcertDropToggleCard: React.FC = React.memo(() => {
  const [status, setStatus] = useState<DropDetectorStatus>(() => audioEngine.dropDetector.getStatus());

  useEffect(() => audioEngine.dropDetector.subscribe(setStatus), []);

  const badgeStyle = !status.enabled
    ? 'bg-white/5 text-slate-400 border-white/10'
    : status.state === 'DROP HIT'
    ? 'bg-cyan-400/25 text-[#2ee6ff] border-[#2ee6ff] shadow-[0_0_16px_rgba(46,230,255,0.45)]'
    : status.state === 'Build-Up'
    ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
    : 'bg-cyan-500/15 text-cyan-200 border-cyan-400/35';

  return (
    <div className="nt-recessed p-3.5 flex items-center justify-between gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <Flame className="w-3.5 h-3.5 text-[#2ee6ff] shrink-0" />
          <span className="text-xs font-bold text-white">Concert Drop Mode</span>
          <span
            data-testid="concert-drop-badge"
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border transition-colors ${badgeStyle}`}
          >
            {status.enabled ? status.state : 'Idle'}
          </span>
        </div>
        <div className="text-[10.5px] text-slate-300 mt-0.5 truncate">
          {status.enabled
            ? `Live Spectral Engineer (${status.subBassDbOffset >= 0 ? `+${status.subBassDbOffset.toFixed(1)}` : status.subBassDbOffset.toFixed(1)} dB Sub, ${status.stereoBoostPct >= 0 ? `+${status.stereoBoostPct}` : status.stereoBoostPct}% Width)`
            : 'Dormant (Off — 0 Hz CPU polling until enabled)'}
        </div>
      </div>

      <NeoToggle
        checked={status.enabled}
        onChange={() => audioEngine.dropDetector.setEnabled(!status.enabled)}
        label="Toggle Concert Drop Mode"
      />
    </div>
  );
});

ConcertDropToggleCard.displayName = 'ConcertDropToggleCard';
