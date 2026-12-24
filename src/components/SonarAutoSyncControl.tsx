import React, { useState } from 'react';
import { Mic, Sliders, Check } from 'lucide-react';
import { useNativeDualStore } from '../stores/nativeDualStore';
import { useAudioStore } from '../stores/audioStore';
import { NeoDottedLoader } from './common/NeoTactileControls';

interface SonarAutoSyncControlProps {
  compact?: boolean;
}

export const SonarAutoSyncControl: React.FC<SonarAutoSyncControlProps> = React.memo(({ compact = false }) => {
  const isCalibrating = useNativeDualStore((s) => s.isAutoCalibrating);
  const sonarResult = useNativeDualStore((s) => s.sonarResult);
  const runSonarAutoSync = useNativeDualStore((s) => s.runSonarAutoSync);
  const [eqApplied, setEqApplied] = useState(false);

  const handleSonar = async () => {
    setEqApplied(false);
    await runSonarAutoSync();
  };

  const handleApplyRoomEq = () => {
    if (!sonarResult?.suggestedEqBands?.length) return;
    const audio = useAudioStore.getState();
    audio.setEqEnabled(true);
    sonarResult.suggestedEqBands.slice(0, 10).forEach((gain, idx) => {
      audio.setBandGain(idx, gain);
    });
    setEqApplied(true);
    setTimeout(() => setEqApplied(false), 2500);
  };

  return (
    <div className={compact ? 'space-y-2' : 'p-3.5 nt-recessed space-y-2.5'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleSonar}
          disabled={isCalibrating}
          className="px-4 py-2 rounded-full nt-pill-active nt-cyan-ring text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
        >
          {isCalibrating ? <NeoDottedLoader size={16} /> : <Mic className="w-3.5 h-3.5 text-[#2ee6ff]" />}
          <span>{isCalibrating ? 'Scanning Room (2.2s)...' : '2-Second Sonar Auto-Sync'}</span>
        </button>

        {sonarResult && sonarResult.suggestedEqBands?.length >= 10 && (
          <button
            type="button"
            onClick={handleApplyRoomEq}
            className="px-3.5 py-2 rounded-full nt-pill-emerald text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            {eqApplied ? <Check className="w-3.5 h-3.5" /> : <Sliders className="w-3.5 h-3.5" />}
            <span>{eqApplied ? 'Room EQ Applied!' : 'Apply Room-Corrected EQ'}</span>
          </button>
        )}
      </div>

      {sonarResult && (
        <div className="text-[11px] text-slate-200 flex flex-wrap items-center gap-2">
          <span className="font-bold text-[#2ee6ff] tabular-nums">
            {sonarResult.measuredDelayMs} ms
          </span>
          <span className="px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase bg-cyan-500/20 text-cyan-200 border border-cyan-400/35">
            {sonarResult.confidence}
          </span>
          <span className="text-slate-300 truncate">{sonarResult.message}</span>
        </div>
      )}
    </div>
  );
});

SonarAutoSyncControl.displayName = 'SonarAutoSyncControl';
