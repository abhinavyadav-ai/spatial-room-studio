import React from 'react';
import { QrCode } from 'lucide-react';
import { useNativeDualStore } from '../stores/nativeDualStore';
import type { DualRoutingMode } from '../audio/AudioEngine';
import { NeoSlider } from './common/NeoTactileControls';
import { SonarAutoSyncControl } from './SonarAutoSyncControl';
import { phoneSwarmClient } from '../services/phoneSwarmClient';

export const DualRoutingAndSonarPanel: React.FC = React.memo(() => {
  const dualRoutingMode = useNativeDualStore((s) => s.routingMode);
  const roomOrbitHz = useNativeDualStore((s) => s.roomOrbitHz);
  const setDualRoutingMode = useNativeDualStore((s) => s.setRoutingMode);
  const setRoomOrbitHz = useNativeDualStore((s) => s.setRoomOrbitHz);

  return (
    <div className="nt-shell p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
      <div className="lg:col-span-7 p-3.5 nt-recessed space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-bold uppercase tracking-wider text-white">
            Physical Dual Speaker Routing Mode
          </span>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-cyan-200 px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/35">
              {dualRoutingMode === 'mirror' ? '2ch Mirror' : '4ch Bridge'}
            </span>
            <button
              type="button"
              onClick={() => phoneSwarmClient.setModalOpen(true)}
              className="px-3 py-1 rounded-full nt-pill-active text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              title="Open Phone Swarm QR Code, LAN Remote & 3rd Wireless Speaker"
            >
              <QrCode className="w-3 h-3 text-[#2ee6ff]" />
              <span>Phone Swarm (QR)</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(
            [
              { id: 'mirror', label: 'Mirror Sync', desc: 'Identical DSP stereo' },
              { id: 'stem-split', label: 'Physical Stem-Split', desc: 'Bass/Drums AUX • Vocals BT' },
              { id: 'room-orbit', label: 'True Room Orbit', desc: 'Physical 8D cross-pan' },
            ] as Array<{ id: DualRoutingMode; label: string; desc: string }>
          ).map((m) => {
            const selected = dualRoutingMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setDualRoutingMode(m.id)}
                className={`p-2.5 rounded-2xl text-left cursor-pointer ${
                  selected ? 'nt-pill-active nt-cyan-ring' : 'nt-pill'
                }`}
              >
                <div className={`text-[11px] font-bold ${selected ? 'text-white' : 'text-[#121a26]'}`}>
                  {m.label}
                </div>
                <div className={`text-[9.5px] truncate ${selected ? 'text-blue-100' : 'text-[#46556b]'}`}>
                  {m.desc}
                </div>
              </button>
            );
          })}
        </div>

        {dualRoutingMode === 'room-orbit' && (
          <div className="pt-1 space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-slate-200 font-semibold">Physical Orbit Speed</span>
              <span className="text-cyan-200 font-bold tabular-nums">{roomOrbitHz.toFixed(2)} Hz</span>
            </div>
            <NeoSlider
              min={0.1}
              max={0.6}
              step={0.02}
              value={roomOrbitHz}
              ariaLabel="Physical Room Orbit Speed"
              onChange={setRoomOrbitHz}
            />
          </div>
        )}
      </div>

      <div className="lg:col-span-5">
        <SonarAutoSyncControl />
      </div>
    </div>
  );
});

DualRoutingAndSonarPanel.displayName = 'DualRoutingAndSonarPanel';
