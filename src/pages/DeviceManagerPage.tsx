import React, { useState } from 'react';
import {
  Speaker,
  Mic,
  Unlock,
  RefreshCw,
  Play,
  CheckCircle2,
  Radio,
  Volume2,
  Waves,
  Zap,
} from 'lucide-react';
import { useDeviceStore } from '../stores/deviceStore';

export const DeviceManagerPage: React.FC = () => {
  const {
    outputs,
    inputs,
    primaryDeviceId,
    secondaryDeviceId,
    setPrimaryDeviceId,
    setSecondaryDeviceId,
    isUnlocked,
    unlockDeviceNames,
    refreshDevices,
    playPingTest,
    testingDeviceId,
    isLoading,
  } = useDeviceStore();

  const [unlockStatus, setUnlockStatus] = useState<string | null>(null);

  const handleUnlock = async () => {
    setUnlockStatus('Requesting device name access...');
    const ok = await unlockDeviceNames();
    if (ok) {
      setUnlockStatus('Hardware device names unlocked successfully!');
    } else {
      setUnlockStatus('Permission dismissed. Standard system device IDs remain active.');
    }
    setTimeout(() => setUnlockStatus(null), 3000);
  };

  return (
    <div className="p-6 space-y-6 max-w-6xl mx-auto overflow-y-auto h-full select-none">
      {/* Header Banner */}
      <div
        className="p-6 rounded-2xl border flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          backdropFilter: 'blur(var(--glass-blur))',
        }}
      >
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h2 className="text-xl sm:text-2xl font-black font-mono tracking-tight" style={{ color: 'var(--text-main)' }}>
              AUDIO HARDWARE DEVICE MANAGER
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              Live System Discovery
            </span>
          </div>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--text-muted)' }}>
            Real-time audio output enumeration, Web Audio setSinkId() routing, and hardware ping verification
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {!isUnlocked ? (
            <button
              onClick={handleUnlock}
              className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold border flex items-center gap-1.5 transition-all cursor-pointer shadow-md bg-amber-500/20 text-amber-300 border-amber-500/40 hover:bg-amber-500/30"
              title="Prompt temporary audio permission to reveal specific manufacturer and hardware model names"
            >
              <Unlock className="w-4 h-4" />
              <span>Unlock Device Names</span>
            </button>
          ) : (
            <div className="px-3 py-1.5 rounded-xl text-xs font-mono font-bold border flex items-center gap-1.5 bg-emerald-500/15 text-emerald-300 border-emerald-500/30">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Hardware Names Unlocked</span>
            </div>
          )}

          <button
            onClick={() => refreshDevices()}
            disabled={isLoading}
            className="px-3 py-2 rounded-xl text-xs font-mono font-bold border border-white/10 bg-black/30 text-slate-300 hover:text-white hover:border-cyan-400 cursor-pointer flex items-center gap-1.5 transition-all"
            title="Scan for plugged/unplugged hardware"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Scan Devices</span>
          </button>
        </div>
      </div>

      {unlockStatus && (
        <div className="p-3 rounded-xl bg-cyan-950/60 border border-cyan-500/40 text-cyan-200 text-xs font-mono flex items-center gap-2 animate-in fade-in">
          <Zap className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>{unlockStatus}</span>
        </div>
      )}

      {/* Role Assignment Card: Primary vs Secondary */}
      <div
        className="p-5 rounded-2xl border shadow-lg"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-bold font-mono uppercase tracking-wider" style={{ color: 'var(--text-main)' }}>
              Speaker Roles Assignment (Hybrid Surround Matrix)
            </h3>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            Assigned for Phase 1 Testing & Phase 4 Bridge
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Primary Master Selector */}
          <div className="p-4 rounded-xl bg-black/30 border border-emerald-500/30">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-emerald-400">
                Primary Master Device
              </span>
              <span className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-emerald-500/20 text-emerald-300">
                Sony SA-D40 5.1
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mb-3">
              Main multi-channel speaker system handling FL, FR, Subwoofer, and Rear Surround channels.
            </p>

            <select
              value={primaryDeviceId || ''}
              onChange={(e) => setPrimaryDeviceId(e.target.value)}
              className="w-full bg-black/60 text-white font-mono text-xs rounded-xl p-2.5 border border-white/20 focus:outline-none focus:border-emerald-400"
            >
              {outputs.map((dev) => (
                <option key={dev.deviceId} value={dev.deviceId}>
                  {dev.label || `Device ${dev.deviceId.substring(0, 10)}...`}
                </option>
              ))}
            </select>
          </div>

          {/* Secondary Auxiliary Selector */}
          <div className="p-4 rounded-xl bg-black/30 border border-indigo-500/30">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-indigo-400">
                Secondary Auxiliary Device
              </span>
              <span className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-indigo-500/20 text-indigo-300">
                Mivi Fort S60 Soundbar
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mb-3">
              Secondary device assigned for front center voice isolation, dialog clarity, or spatial bridge.
            </p>

            <select
              value={secondaryDeviceId || ''}
              onChange={(e) => setSecondaryDeviceId(e.target.value || null)}
              className="w-full bg-black/60 text-white font-mono text-xs rounded-xl p-2.5 border border-white/20 focus:outline-none focus:border-indigo-400"
            >
              <option value="">-- None (Single Master Mode) --</option>
              {outputs.map((dev) => (
                <option key={dev.deviceId} value={dev.deviceId}>
                  {dev.label || `Device ${dev.deviceId.substring(0, 10)}...`}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Live Discovered Audio Outputs List */}
      <div
        className="p-5 rounded-2xl border shadow-lg"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-bold font-mono uppercase tracking-wider" style={{ color: 'var(--text-main)' }}>
              Discovered Audio Output Endpoints ({outputs.length})
            </h3>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            Auto-refreshes on hardware connect/disconnect
          </span>
        </div>

        {outputs.length === 0 ? (
          <div className="p-8 text-center text-xs font-mono text-slate-400">
            No audio output hardware detected. Check your system audio drivers.
          </div>
        ) : (
          <div className="space-y-2.5">
            {outputs.map((dev) => {
              const isPrimary = dev.deviceId === primaryDeviceId;
              const isSecondary = dev.deviceId === secondaryDeviceId;
              const isTesting = testingDeviceId === dev.deviceId;

              return (
                <div
                  key={dev.deviceId}
                  className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all ${
                    isPrimary
                      ? 'border-emerald-500/40 bg-emerald-950/20'
                      : isSecondary
                      ? 'border-indigo-500/40 bg-indigo-950/20'
                      : 'border-white/10 bg-black/25'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                        isPrimary
                          ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                          : isSecondary
                          ? 'border-indigo-500/40 text-indigo-400 bg-indigo-500/10'
                          : 'border-white/10 text-slate-400 bg-black/40'
                      }`}
                    >
                      <Speaker className="w-5 h-5" />
                    </div>

                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold font-mono text-white">
                          {dev.label || `Audio Endpoint (${dev.deviceId.substring(0, 8)})`}
                        </span>
                        {isPrimary && (
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                            PRIMARY
                          </span>
                        )}
                        {isSecondary && (
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                            SECONDARY
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 truncate max-w-md">
                        ID: {dev.deviceId === 'default' ? 'Default OS Output' : dev.deviceId}
                      </div>
                    </div>
                  </div>

                  {/* Actions & Verification Ping Buttons */}
                  <div className="flex items-center gap-2">
                    {/* Ping Test 440Hz */}
                    <button
                      onClick={() => playPingTest(dev.deviceId, 'high')}
                      disabled={isTesting}
                      className="px-2.5 py-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 text-xs font-mono font-bold cursor-pointer flex items-center gap-1 transition-all"
                      title="Play clean 440Hz A4 test chime routed via setSinkId"
                    >
                      <Play className="w-3 h-3" />
                      <span>{isTesting ? 'Playing...' : 'Ping 440Hz'}</span>
                    </button>

                    {/* Subwoofer Thump Ping 100Hz */}
                    <button
                      onClick={() => playPingTest(dev.deviceId, 'sub')}
                      disabled={isTesting}
                      className="px-2.5 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-mono font-bold cursor-pointer flex items-center gap-1 transition-all"
                      title="Play resonant 100Hz sub bass pulse for subwoofer check"
                    >
                      <Waves className="w-3 h-3" />
                      <span>Sub 100Hz</span>
                    </button>

                    {/* Set Primary Button */}
                    {!isPrimary && (
                      <button
                        onClick={() => setPrimaryDeviceId(dev.deviceId)}
                        className="px-2 py-1.5 rounded-lg border border-white/10 hover:border-emerald-400 text-slate-300 hover:text-white text-xs font-mono cursor-pointer transition-all"
                      >
                        Make Primary
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Discovered Microphones */}
      <div
        className="p-5 rounded-2xl border shadow-lg"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-3">
          <div className="flex items-center gap-2">
            <Mic className="w-4 h-4 text-purple-400" />
            <h3 className="text-sm font-bold font-mono uppercase tracking-wider" style={{ color: 'var(--text-main)' }}>
              Input Audio Microphones ({inputs.length})
            </h3>
          </div>
          <span className="text-[11px] font-mono text-purple-300">
            For Phase 2 Acoustic Chirp Sweep Calibration
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {inputs.map((inp) => (
            <div key={inp.deviceId} className="p-3 rounded-xl bg-black/25 border border-white/10 flex items-center gap-3">
              <Mic className="w-4 h-4 text-purple-400 shrink-0" />
              <div className="truncate">
                <div className="text-xs font-mono font-bold text-white truncate">
                  {inp.label || `Microphone (${inp.deviceId.substring(0, 8)})`}
                </div>
                <div className="text-[9.5px] font-mono text-slate-400 truncate">
                  Ready for Acoustic Calibration
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
