import React, { useEffect, useState } from 'react';
import { QrCode, Smartphone, Wifi, Radio, Zap, X, Copy, Check } from 'lucide-react';
import {
  phoneSwarmClient,
  type PhoneSwarmStatus,
  type SwarmStemMode,
} from '../services/phoneSwarmClient';
import { NeoToggle } from './common/NeoTactileControls';

interface PhoneSwarmModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PhoneSwarmModal: React.FC<PhoneSwarmModalProps> = React.memo(({ isOpen, onClose }) => {
  const [status, setStatus] = useState<PhoneSwarmStatus>(() => phoneSwarmClient.getStatus());
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const unsub = phoneSwarmClient.subscribe(setStatus);
    if (isOpen) {
      phoneSwarmClient.ensureHostConnection();
      phoneSwarmClient.refreshServerInfo();
    }
    return unsub;
  }, [isOpen]);

  if (!isOpen) return null;

  const qrImgSrc = status.qrSvg
    ? `data:image/svg+xml;utf8,${encodeURIComponent(status.qrSvg)}`
    : '';

  const copyUrl = () => {
    navigator.clipboard?.writeText(`${status.remoteUrl}?pin=${status.pin}`).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/65">
      <div className="relative w-full max-w-lg neo-tactile-page nt-shell p-6 space-y-5 text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl nt-pill-active flex items-center justify-center">
              <QrCode className="w-5 h-5 text-[#2ee6ff]" />
            </div>
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-white">
                Wi-Fi Phone Swarm & 3rd Speaker
              </h2>
              <p className="text-[11px] text-slate-300">
                Scan QR on phone over same Wi-Fi LAN — offline SVG QR + 4-digit PIN
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Phone Swarm Modal"
            className="p-2 rounded-full nt-pill cursor-pointer"
          >
            <X className="w-4 h-4 text-[#121a26]" />
          </button>
        </div>

        {/* QR + Credentials Row */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
          <div className="sm:col-span-5 p-3 nt-recessed flex flex-col items-center justify-center aspect-square">
            {qrImgSrc ? (
              <img
                src={qrImgSrc}
                alt="Phone Swarm LAN QR Code"
                className="w-full h-full max-w-[175px] rounded-xl"
              />
            ) : (
              <div className="flex flex-col items-center text-slate-400 text-xs gap-2">
                <QrCode className="w-10 h-10 opacity-40" />
                <span>Generating QR...</span>
              </div>
            )}
          </div>

          <div className="sm:col-span-7 space-y-3">
            <div className="p-3.5 nt-recessed flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#2ee6ff]" />
                <span className="text-xs font-bold text-white">Connected Phones</span>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-bold border tabular-nums ${
                  status.connectedPhones > 0
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                    : 'bg-white/5 text-slate-300 border-white/10'
                }`}
              >
                {status.connectedPhones} Phones Connected
              </span>
            </div>

            <div className="p-3.5 nt-recessed space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">Session Security PIN</span>
                <span className="text-lg font-black tracking-[0.25em] text-[#2ee6ff] tabular-nums">
                  {status.pin}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
                <span className="text-[11px] font-mono text-cyan-200 truncate">
                  {status.remoteUrl}
                </span>
                <button
                  type="button"
                  onClick={copyUrl}
                  className="px-2.5 py-1 rounded-full nt-pill text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 text-[#315efb]" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Dormant Broadcast Toggles */}
        <div className="space-y-2.5">
          <div className="p-3.5 nt-recessed space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Radio className="w-4 h-4 text-[#2ee6ff] shrink-0" />
                <div>
                  <div className="text-xs font-bold text-white">3rd Wireless Speaker Stream (Beta)</div>
                  <div className="text-[10.5px] text-slate-300">
                    {status.streamingAudio
                      ? `Streaming 24 kHz LAN audio (${status.stemMode})`
                      : 'Dormant (Off — 0% capture/encode CPU until enabled)'}
                  </div>
                </div>
              </div>
              <NeoToggle
                checked={status.streamingAudio}
                onChange={() => phoneSwarmClient.setStreamingAudio(!status.streamingAudio)}
                label="Toggle Phone 3rd Speaker Audio Stream"
              />
            </div>

            <div className="flex items-center gap-1.5 pt-1">
              {(
                [
                  { id: 'full', label: 'Full Mix' },
                  { id: 'vocals', label: 'Vocals Only' },
                  { id: 'ambient', label: 'Ambient Only' },
                ] as Array<{ id: SwarmStemMode; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => phoneSwarmClient.setStemMode(m.id)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                    status.stemMode === m.id ? 'nt-pill-active nt-cyan-ring' : 'nt-pill'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="p-3.5 nt-recessed flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Zap className="w-4 h-4 text-[#2ee6ff] shrink-0" />
              <div>
                <div className="text-xs font-bold text-white">Beat Strobe Sync (20 Hz Pulses)</div>
                <div className="text-[10.5px] text-slate-300">
                  {status.streamingStrobe
                    ? 'Active (sending tiny 4-byte bass & drop frames)'
                    : 'Dormant (Off — zero interval traffic)'}
                </div>
              </div>
            </div>
            <NeoToggle
              checked={status.streamingStrobe}
              onChange={() => phoneSwarmClient.setStreamingStrobe(!status.streamingStrobe)}
              label="Toggle Beat Strobe Sync"
            />
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
          <span className="flex items-center gap-1.5">
            <Wifi className="w-3.5 h-3.5 text-[#2ee6ff]" />
            <span>Bound to {status.lanIp}:3005 (Loopback + Wi-Fi LAN)</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-full nt-pill-active text-xs font-bold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
});

PhoneSwarmModal.displayName = 'PhoneSwarmModal';
