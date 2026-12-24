import { useShallow } from 'zustand/react/shallow';
import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Volume2,
  VolumeX,
  AlertTriangle,
  Play,
  Square,
  Mic,
  CheckCircle2,
  RefreshCw,
  Sparkles,
  Layers,
  ArrowRight,
  Sliders,
  Wifi,
  Smartphone,
  Copy,
  Check,
  QrCode,
  ExternalLink,
  Cpu,
  Activity,
} from 'lucide-react';
import { useMultiSpeakerStore } from '../stores/multiSpeakerStore';
import { useNativeSyncStore } from '../stores/nativeSyncStore';
import { useNativeDualStore } from '../stores/nativeDualStore';
import { useDeviceStore } from '../stores/deviceStore';
import { pingSynthesizer } from '../audio/pingSynthesizer';
import type { MultiSpeakerRole } from '../audio/MultiOutputRouter';
import { DualRoutingAndSonarPanel } from '../components/DualRoutingAndSonarPanel';
import { phoneSwarmClient } from '../services/phoneSwarmClient';
import { DebouncedRangeInput } from '../utils/uiAudioIsolation';

interface MultiSpeakerPageProps {
  onNavigate?: (page: string) => void;
}

export const MultiSpeakerPage: React.FC<MultiSpeakerPageProps> = ({ onNavigate }) => {
  const {
    isEnabled,
    primaryDeviceId,
    secondaryDeviceId,
    primaryDelayMs,
    secondaryDelayMs,
    primaryVolume,
    secondaryVolume,
    primaryMuted,
    secondaryMuted,
    secondaryRole,
    isSecondaryConnected,
    disconnectedBannerVisible,
    isWifiBridgeEnabled,
    wifiBridgeRole,
    wifiBridgeVolume,
    wifiBridgeMuted,
    wifiBridgeStatus,
    isClickTestActive,
    isEstimatingMicLatency,
    micEstimateResult,
    primaryLevels,
    secondaryLevels,
    setIsEnabled,
    setPrimaryDevice,
    setSecondaryDevice,
    setPrimaryDelayMs,
    setSecondaryDelayMs,
    setPrimaryVolume,
    setSecondaryVolume,
    togglePrimaryMute,
    toggleSecondaryMute,
    setSecondaryRole,
    toggleWifiBridge,
    setWifiBridgeRole,
    setWifiBridgeVolume,
    toggleWifiBridgeMute,
    setWifiBridgeIp,
    refreshWifiBridgeStatus,
    toggleClickTest,
    fireSyncClickTest,
    runMicLatencyEstimation,
    applyEstimatedOffset,
    reconnectSecondary,
    dismissDisconnectBanner,
    pollTelemetry,
  } = useMultiSpeakerStore(
    useShallow((s) => ({
      isEnabled: s.isEnabled,
      primaryDeviceId: s.primaryDeviceId,
      secondaryDeviceId: s.secondaryDeviceId,
      primaryDelayMs: s.primaryDelayMs,
      secondaryDelayMs: s.secondaryDelayMs,
      primaryVolume: s.primaryVolume,
      secondaryVolume: s.secondaryVolume,
      primaryMuted: s.primaryMuted,
      secondaryMuted: s.secondaryMuted,
      secondaryRole: s.secondaryRole,
      isSecondaryConnected: s.isSecondaryConnected,
      disconnectedBannerVisible: s.disconnectedBannerVisible,
      isWifiBridgeEnabled: s.isWifiBridgeEnabled,
      wifiBridgeRole: s.wifiBridgeRole,
      wifiBridgeVolume: s.wifiBridgeVolume,
      wifiBridgeMuted: s.wifiBridgeMuted,
      wifiBridgeStatus: s.wifiBridgeStatus,
      isClickTestActive: s.isClickTestActive,
      isEstimatingMicLatency: s.isEstimatingMicLatency,
      micEstimateResult: s.micEstimateResult,
      primaryLevels: s.primaryLevels,
      secondaryLevels: s.secondaryLevels,
      setIsEnabled: s.setIsEnabled,
      setPrimaryDevice: s.setPrimaryDevice,
      setSecondaryDevice: s.setSecondaryDevice,
      setPrimaryDelayMs: s.setPrimaryDelayMs,
      setSecondaryDelayMs: s.setSecondaryDelayMs,
      setPrimaryVolume: s.setPrimaryVolume,
      setSecondaryVolume: s.setSecondaryVolume,
      togglePrimaryMute: s.togglePrimaryMute,
      toggleSecondaryMute: s.toggleSecondaryMute,
      setSecondaryRole: s.setSecondaryRole,
      toggleWifiBridge: s.toggleWifiBridge,
      setWifiBridgeRole: s.setWifiBridgeRole,
      setWifiBridgeVolume: s.setWifiBridgeVolume,
      toggleWifiBridgeMute: s.toggleWifiBridgeMute,
      setWifiBridgeIp: s.setWifiBridgeIp,
      refreshWifiBridgeStatus: s.refreshWifiBridgeStatus,
      toggleClickTest: s.toggleClickTest,
      fireSyncClickTest: s.fireSyncClickTest,
      runMicLatencyEstimation: s.runMicLatencyEstimation,
      applyEstimatedOffset: s.applyEstimatedOffset,
      reconnectSecondary: s.reconnectSecondary,
      dismissDisconnectBanner: s.dismissDisconnectBanner,
      pollTelemetry: s.pollTelemetry,
    }))
  );

  const { outputs, refreshDevices, unlockDeviceNames, isUnlocked } = useDeviceStore(
    useShallow((s) => ({
      outputs: s.outputs,
      refreshDevices: s.refreshDevices,
      unlockDeviceNames: s.unlockDeviceNames,
      isUnlocked: s.isUnlocked,
    }))
  );
  const nativeSyncStore = useNativeSyncStore();
  const nativeSyncAvailable = nativeSyncStore.isAvailable;
  const nativeSyncConnecting = nativeSyncStore.isConnecting;
  const nativeSyncRunning = nativeSyncStore.running;
  const nativeSyncStatusMsg = nativeSyncStore.statusMsg;
  const nativeSyncOutputs = nativeSyncStore.outputs;
  const nativeSyncLoopbacks = nativeSyncStore.loopbacks;
  const nativeSyncLoopbackIndex = nativeSyncStore.selectedLoopbackIndex;
  const nativeSyncAuxIndex = nativeSyncStore.selectedAuxIndex;
  const nativeSyncDelayMs = nativeSyncStore.delayMs;
  const nativeSyncGain = nativeSyncStore.gain;
  const nativeSyncMuted = nativeSyncStore.muted;
  const nativeSyncInRate = nativeSyncStore.inRate;
  const nativeSyncOutRate = nativeSyncStore.outRate;
  const nativeSyncBassGain = nativeSyncStore.bassGain;
  const nativeSyncClarityGain = nativeSyncStore.clarityGain;
  const nativeSyncEqEnabled = nativeSyncStore.eqEnabled;
  const nativeSyncChunkFrames = nativeSyncStore.chunkFrames || 256;

  // Native Dual (WASAPI Ring-Buffer) Store
  const isNativeDualActive = useNativeDualStore((s) => s.isNativeDualActive);
  const nativeDualDevices = useNativeDualStore((s) => s.devices);
  const nativeDualAuxId = useNativeDualStore((s) => s.auxDeviceId);
  const nativeDualBtId = useNativeDualStore((s) => s.btDeviceId);
  const nativeDualDelayMs = useNativeDualStore((s) => s.auxDelayMs);
  const nativeDualAuxVol = useNativeDualStore((s) => s.auxVolume);
  const nativeDualBtVol = useNativeDualStore((s) => s.btVolume);
  const nativeDualStatus = useNativeDualStore((s) => s.status);
  const nativeDualLoading = useNativeDualStore((s) => s.isLoadingDevices);
  const nativeDualSyncTesting = useNativeDualStore((s) => s.isSyncTesting);
  const toggleNativeDual = useNativeDualStore((s) => s.toggleNativeDual);
  const refreshNativeDualDevices = useNativeDualStore((s) => s.refreshDevices);
  const setNativeDualAuxId = useNativeDualStore((s) => s.setAuxDeviceId);
  const setNativeDualBtId = useNativeDualStore((s) => s.setBtDeviceId);
  const setNativeDualDelayMs = useNativeDualStore((s) => s.setAuxDelayMs);
  const adjustNativeDualDelayMs = useNativeDualStore((s) => s.adjustAuxDelayMs);
  const setNativeDualAuxVol = useNativeDualStore((s) => s.setAuxVolume);
  const setNativeDualBtVol = useNativeDualStore((s) => s.setBtVolume);
  const runNativeDualSyncClickTest = useNativeDualStore((s) => s.runSyncClickTest);

  useEffect(() => {
    if (isNativeDualActive) {
      refreshNativeDualDevices();
      const timer = setInterval(() => {
        useNativeDualStore.getState().pollStatus();
      }, 500);
      return () => clearInterval(timer);
    }
  }, [isNativeDualActive, refreshNativeDualDevices]);

  const [copiedUrl, setCopiedUrl] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);

  const handleRefreshBridge = async (force: boolean = false) => {
    if (!isWifiBridgeEnabled && !force) return;
    setIsRetrying(true);
    setBridgeError(null);
    try {
      await refreshWifiBridgeStatus();
      const status = useMultiSpeakerStore.getState().wifiBridgeStatus;
      if (!status?.running && (isWifiBridgeEnabled || force)) {
        setBridgeError('Bridge server offline. Click "Start Wi-Fi Bridge" to begin streaming.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (isWifiBridgeEnabled || force) {
        setBridgeError(`Failed to connect to bridge: ${msg}`);
      }
    } finally {
      setIsRetrying(false);
    }
  };

  // Only poll Wi-Fi Bridge status if enabled by user
  useEffect(() => {
    if (isWifiBridgeEnabled) {
      handleRefreshBridge();
    } else {
      setBridgeError(null);
    }
  }, [isWifiBridgeEnabled]);

  // Generate QR code directly in React using qrcode
  useEffect(() => {
    if (wifiBridgeStatus.running && wifiBridgeStatus.lanUrl) {
      QRCode.toDataURL(wifiBridgeStatus.lanUrl, {
        width: 220,
        margin: 2,
        color: {
          dark: '#000000',
          light: '#FFFFFF',
        },
      })
        .then((url) => {
          setQrDataUrl(url);
          setBridgeError(null);
        })
        .catch((err) => {
          console.error('Failed to generate QR code:', err);
          setQrDataUrl('');
        });
    } else if (!wifiBridgeStatus.running) {
      setQrDataUrl('');
    }
  }, [wifiBridgeStatus.running, wifiBridgeStatus.lanUrl]);

  const handleCopyUrl = (url: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    }
  };

  // 4 FPS output VU level meter polling only when active
  useEffect(() => {
    if (!isEnabled && !isWifiBridgeEnabled) return;
    const timer = setInterval(() => {
      pollTelemetry();
    }, 250);
    return () => clearInterval(timer);
  }, [isEnabled, isWifiBridgeEnabled, pollTelemetry]);

  const delayPresets = [0, 10, 20, 50, 100, 200, 500, 750];

  const primaryRmsPct = Math.min(100, Math.round(primaryLevels.rms * 100));
  const secondaryRmsPct = Math.min(100, Math.round(secondaryLevels.rms * 100));

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto overflow-y-auto h-full select-none pb-24">
      {/* 🚀 PRO NATIVE SAMPLE-LOCKED DUAL AUDIO ENGINE (PYTHON WASAPI RING-BUFFER) */}
      <div
        className="p-6 rounded-2xl border relative overflow-hidden shadow-2xl transition-all"
        style={{
          backgroundColor: isNativeDualActive ? 'rgba(6, 182, 212, 0.08)' : 'rgba(15, 23, 42, 0.65)',
          borderColor: isNativeDualActive ? 'rgba(6, 182, 212, 0.45)' : 'rgba(255, 255, 255, 0.12)',
          backdropFilter: 'blur(var(--glass-blur))',
        }}
      >
        {/* Ambient Top Glow */}
        {isNativeDualActive && (
          <div className="absolute top-0 right-0 w-96 h-32 bg-cyan-500/15 blur-3xl pointer-events-none rounded-full" />
        )}

        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-white/10">
          <div>
            <div className="flex items-center gap-2.5 mb-1.5 flex-wrap">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center border ${
                  isNativeDualActive
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400/50 shadow-[0_0_20px_rgba(6,182,212,0.4)]'
                    : 'bg-slate-800 text-slate-400 border-white/10'
                }`}
              >
                <Sparkles className="w-5 h-5" />
              </div>
              <h2 className="text-xl font-black font-mono tracking-tight text-white uppercase">
                Native Sample-Locked Dual Mode (Zero Drift)
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-cyan-950/80 text-cyan-300 border border-cyan-500/40">
                PRO WASAPI RING-BUFFER
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                  isNativeDualActive
                    ? 'bg-emerald-950/90 text-emerald-300 border-emerald-500/50 animate-pulse'
                    : 'bg-white/5 text-slate-400 border-white/10'
                }`}
              >
                {isNativeDualActive
                  ? `● LOCKED • Drift: ${Math.abs(nativeDualStatus?.driftMs ?? 0) < 1 ? '< 1ms' : `${nativeDualStatus?.driftMs}ms`}`
                  : '○ STANDBY'}
              </span>
            </div>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              True single-decoder hardware playback across <strong>1 Wired AUX + 1 Bluetooth speaker</strong> simultaneously via Python <code className="text-cyan-300">sounddevice</code> & Windows WASAPI. Completely eliminates browser audio latency and hardware clock drift forever.
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Sync Click Test (10s) */}
            <button
              onClick={() => runNativeDualSyncClickTest()}
              disabled={!isNativeDualActive}
              className={`px-3.5 py-2 rounded-xl text-xs font-mono font-bold border flex items-center gap-2 transition shadow-sm active:scale-95 ${
                nativeDualSyncTesting
                  ? 'bg-amber-500/30 text-amber-200 border-amber-400 animate-pulse'
                  : 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-500/35 text-cyan-300 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer'
              }`}
              title="Fires a synthesized 1000 Hz, 12ms metronome click every 750ms for 10 seconds to align AUX and Bluetooth delay by ear"
            >
              <Activity className="w-4 h-4 text-cyan-400" />
              <span>{nativeDualSyncTesting ? 'Click Test Running (10s)...' : 'Run Sync Click Test (10s)'}</span>
            </button>

            {/* Refresh WASAPI Devices */}
            <button
              onClick={() => refreshNativeDualDevices()}
              className="px-3 py-2 rounded-xl text-xs font-mono font-bold bg-white/5 hover:bg-white/10 border border-white/15 text-slate-300 flex items-center gap-1.5 cursor-pointer transition active:scale-95"
              title="Re-scan Windows WASAPI stereo endpoints"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${nativeDualLoading ? 'animate-spin' : ''}`} />
              <span>Refresh Devices</span>
            </button>

            {/* Phone Swarm (QR) Button */}
            <button
              type="button"
              onClick={() => phoneSwarmClient.setModalOpen(true)}
              className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 flex items-center gap-1.5 cursor-pointer transition active:scale-95"
              title="Open Phone Swarm QR Code, LAN Remote & 3rd Wireless Speaker"
            >
              <QrCode className="w-3.5 h-3.5 text-[#2ee6ff]" />
              <span>Phone Swarm (QR)</span>
            </button>

            {/* Main Native Dual Toggle */}
            <button
              onClick={() => toggleNativeDual()}
              className={`px-5 py-2.5 rounded-xl text-xs font-mono font-black tracking-wider uppercase border transition-all flex items-center gap-2 cursor-pointer shadow-lg active:scale-95 ${
                isNativeDualActive
                  ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950 border-cyan-300 shadow-[0_0_25px_rgba(6,182,212,0.4)]'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-white/20 shadow-md'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>{isNativeDualActive ? 'Native Dual: Active' : 'Enable Native Dual Mode'}</span>
            </button>
          </div>
        </div>

        {/* Physical Room Routing Mode Selector + 2-Second Sonar Auto-Sync */}
        <div className="pt-5 mt-5 border-t border-white/10">
          <DualRoutingAndSonarPanel />
        </div>

        {/* 2-Column Hardware Endpoint Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-5">
          {/* Column 1: Wired AUX Speaker (Delayed) */}
          <div className="p-4 rounded-xl bg-black/40 border border-cyan-500/20 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-md bg-cyan-500/20 text-cyan-300 font-mono font-bold text-xs flex items-center justify-center border border-cyan-500/40">
                  A
                </span>
                <div>
                  <h3 className="text-xs font-bold font-mono uppercase text-white tracking-wide">
                    Wired AUX Speaker (Windows WASAPI)
                  </h3>
                  <span className="text-[10px] text-cyan-400/90 font-mono">Realtek / 3.5mm Jack / Sony Subwoofer</span>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-cyan-950/80 text-cyan-300 border border-cyan-500/30">
                DELAY COMPENSATED
              </span>
            </div>

            {/* Device Dropdown */}
            <div>
              <label className="text-[11px] font-mono text-slate-400 block mb-1">WASAPI Output Endpoint:</label>
              <select
                value={nativeDualAuxId ?? ''}
                onChange={(e) => setNativeDualAuxId(e.target.value === '' ? null : Number(e.target.value))}
                className="w-full bg-slate-900 border border-white/15 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-cyan-400 transition"
              >
                <option value="">Select Wired AUX Speaker...</option>
                {nativeDualDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} {d.type === 'wired' ? '★ (Wired)' : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Volume Slider */}
            <div>
              <div className="flex items-center justify-between text-xs font-mono mb-1">
                <span className="text-slate-400">AUX Output Volume:</span>
                <span className="text-cyan-300 font-bold">{Math.round(nativeDualAuxVol * 100)}%</span>
              </div>
              <DebouncedRangeInput
                min={0}
                max={1.5}
                step={0.01}
                value={nativeDualAuxVol}
                onChange={setNativeDualAuxVol}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>

            {/* Sync Delay Slider (0 to 400ms, step 1ms) */}
            <div className="pt-2 border-t border-white/5 space-y-2">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-300 font-bold">Wired AUX Sync Delay:</span>
                <span className="text-cyan-300 font-bold text-sm bg-cyan-950/80 px-2 py-0.5 rounded border border-cyan-500/40">
                  {nativeDualDelayMs} ms
                </span>
              </div>
              <DebouncedRangeInput
                min={0}
                max={400}
                step={1}
                value={nativeDualDelayMs}
                onChange={(v) => setNativeDualDelayMs(Math.round(v))}
                className="w-full accent-cyan-400 cursor-pointer"
              />
              {/* Quick Preset Buttons */}
              <div className="flex items-center justify-between gap-1 pt-1">
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => adjustNativeDualDelayMs(-10)}
                    className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-[10px] font-mono text-slate-300 border border-white/10 cursor-pointer active:scale-95"
                  >
                    -10ms
                  </button>
                  <button
                    onClick={() => adjustNativeDualDelayMs(-2)}
                    className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-[10px] font-mono text-slate-300 border border-white/10 cursor-pointer active:scale-95"
                  >
                    -2ms
                  </button>
                  <button
                    onClick={() => adjustNativeDualDelayMs(2)}
                    className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-[10px] font-mono text-slate-300 border border-white/10 cursor-pointer active:scale-95"
                  >
                    +2ms
                  </button>
                  <button
                    onClick={() => adjustNativeDualDelayMs(10)}
                    className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-[10px] font-mono text-slate-300 border border-white/10 cursor-pointer active:scale-95"
                  >
                    +10ms
                  </button>
                </div>
                <button
                  onClick={() => setNativeDualDelayMs(195)}
                  className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold border cursor-pointer active:scale-95 ${
                    nativeDualDelayMs === 195
                      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400/50'
                      : 'bg-white/5 text-slate-400 border-white/10 hover:bg-white/10'
                  }`}
                  title="Reset to calibrated default 195ms"
                >
                  Default: 195ms
                </button>
              </div>
              <p className="text-[10px] text-slate-400 leading-normal pt-1">
                Delays the wired AUX output inside the shared RAM ring-buffer to precisely match Bluetooth packet latency.
              </p>
            </div>
          </div>

          {/* Column 2: Bluetooth Speaker (Reference at 0ms) */}
          <div className="p-4 rounded-xl bg-black/40 border border-purple-500/20 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-md bg-purple-500/20 text-purple-300 font-mono font-bold text-xs flex items-center justify-center border border-purple-500/40">
                  B
                </span>
                <div>
                  <h3 className="text-xs font-bold font-mono uppercase text-white tracking-wide">
                    Bluetooth Speaker (WASAPI Stereo)
                  </h3>
                  <span className="text-[10px] text-purple-400/90 font-mono">Mivi Fort S60 / A2DP Wireless Soundbar</span>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-purple-950/80 text-purple-300 border border-purple-500/30">
                0ms MASTER CLOCK
              </span>
            </div>

            {/* Device Dropdown */}
            <div>
              <label className="text-[11px] font-mono text-slate-400 block mb-1">WASAPI Output Endpoint:</label>
              <select
                value={nativeDualBtId ?? ''}
                onChange={(e) => setNativeDualBtId(e.target.value === '' ? null : Number(e.target.value))}
                className="w-full bg-slate-900 border border-white/15 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-purple-400 transition"
              >
                <option value="">Select Bluetooth Speaker...</option>
                {nativeDualDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} {d.type === 'bluetooth' ? '★ (Bluetooth)' : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Volume Slider */}
            <div>
              <div className="flex items-center justify-between text-xs font-mono mb-1">
                <span className="text-slate-400">Bluetooth Output Volume:</span>
                <span className="text-purple-300 font-bold">{Math.round(nativeDualBtVol * 100)}%</span>
              </div>
              <DebouncedRangeInput
                min={0}
                max={1.5}
                step={0.01}
                value={nativeDualBtVol}
                onChange={setNativeDualBtVol}
                className="w-full accent-purple-400 cursor-pointer"
              />
            </div>

            {/* Bluetooth Delay Status */}
            <div className="pt-2 border-t border-white/5 space-y-2">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-300 font-bold">Bluetooth Reference Delay:</span>
                <span className="text-purple-300 font-bold text-sm bg-purple-950/80 px-2 py-0.5 rounded border border-purple-500/40">
                  0 ms (Locked)
                </span>
              </div>
              <div className="p-3 rounded-lg bg-white/5 border border-white/10 text-[11px] text-slate-300 font-mono leading-relaxed">
                Stream B operates as the unbuffered 0ms reference stream. Python <code className="text-purple-300">sounddevice</code> continuously reads frames directly, and Stream A (AUX) locks onto this reference clock using real-time <code className="text-cyan-300">np.interp</code> micro-resampling.
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 🌟 DUAL SPEAKERS (AUX + BT) HERO CARD */}
      <div
        className="p-6 rounded-2xl border relative overflow-hidden shadow-2xl transition-all"
        style={{
          backgroundColor: isEnabled ? 'rgba(16, 185, 129, 0.05)' : 'rgba(255, 70, 85, 0.05)',
          borderColor: isEnabled ? 'rgba(16, 185, 129, 0.35)' : 'rgba(255, 70, 85, 0.35)',
          backdropFilter: 'blur(var(--glass-blur))',
        }}
      >
        {/* Header with Title and Main Action Buttons */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-white/10">
          <div>
            <div className="flex items-center gap-2.5 mb-1.5">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center border ${
                  isEnabled
                    ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 shadow-[0_0_15px_rgba(16,185,129,0.3)]'
                    : 'bg-[#ff4655]/20 text-[#ff4655] border-[#ff4655]/40 shadow-[0_0_15px_rgba(255,70,85,0.3)]'
                }`}
              >
                <Layers className="w-5 h-5" />
              </div>
              <h2 className="text-xl font-black font-mono tracking-tight text-white uppercase">
                Dual Speakers (AUX + BT)
              </h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                  isEnabled
                    ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                    : 'bg-white/5 text-slate-400 border-white/10'
                }`}
              >
                {isEnabled ? '● DUAL SINK ACTIVE' : '○ SINGLE SPEAKER'}
              </span>
            </div>
            <p className="text-xs text-slate-300 max-w-2xl">
              Simultaneous playback on 1 Wired AUX speaker (Sony SA-D40) + 1 Bluetooth speaker (Mivi Fort S60) with zero metallic echo.
            </p>
          </div>

          {/* Action Buttons: Toggle, Refresh, Sync Click Test */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Sync Click Test Button */}
            <button
              onClick={() => {
                fireSyncClickTest();
              }}
              className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 flex items-center gap-2 cursor-pointer transition shadow-sm active:scale-95"
              title="Fires a crisp 1-second metronome tick to both speakers so you can adjust delay until they snap into 1 sharp click"
            >
              <Activity className="w-4 h-4 text-cyan-400 animate-pulse" />
              <span>Sync Click Test</span>
            </button>

            {/* Refresh Speakers Button */}
            <button
              onClick={async () => {
                if (!isUnlocked) {
                  await unlockDeviceNames();
                } else {
                  await refreshDevices();
                }
              }}
              className="px-3 py-2 rounded-xl text-xs font-mono font-bold bg-white/5 hover:bg-white/10 border border-white/15 text-slate-300 flex items-center gap-1.5 cursor-pointer transition active:scale-95"
              title="Scan and refresh hardware audio endpoints"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh Speakers</span>
            </button>

            {/* Prominent Coral/Green Toggle Button */}
            <button
              onClick={() => setIsEnabled(!isEnabled)}
              className={`px-5 py-2.5 rounded-xl text-xs font-mono font-black tracking-wider uppercase border transition-all flex items-center gap-2 cursor-pointer shadow-lg active:scale-95 ${
                isEnabled
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 border-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.35)]'
                  : 'bg-[#ff4655] hover:bg-[#ff5a68] text-white border-[#ff6675] shadow-[0_0_20px_rgba(255,70,85,0.35)]'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>{isEnabled ? 'Disable Dual Speakers' : 'Enable Simultaneous AUX + Bluetooth'}</span>
            </button>
          </div>
        </div>

        {/* 2 Side-by-Side Integrated Speaker Controllers */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-5">
          {/* SPEAKER A: Wired AUX (Sony SA-D40) */}
          <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-md bg-cyan-500/20 text-cyan-400 font-mono font-bold text-xs flex items-center justify-center border border-cyan-500/30">
                  A
                </span>
                <div>
                  <h3 className="text-xs font-bold font-mono uppercase text-white tracking-wide">
                    Wired AUX Speaker (Sony SA-D40)
                  </h3>
                  <span className="text-[10px] text-cyan-400/80 font-mono">[AUX / WIRED] Reference Endpoint</span>
                </div>
              </div>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-cyan-950/60 text-cyan-300 border border-cyan-500/30">
                MASTER
              </span>
            </div>

            {/* Dropdown 1: Wired AUX */}
            <div className="space-y-1">
              <label className="text-[10px] font-mono text-slate-400 uppercase">Device Output:</label>
              <select
                value={primaryDeviceId}
                onChange={(e) => setPrimaryDevice(e.target.value)}
                className="w-full text-xs font-mono p-2.5 rounded-xl bg-black/60 border border-white/20 text-white focus:border-cyan-400 focus:outline-none cursor-pointer"
              >
                <option value="default">Default Audio Device (Sony SA-D40 / Realtek AUX)</option>
                {outputs.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label || `Device ${dev.deviceId.slice(0, 8)}`}
                  </option>
                ))}
              </select>
            </div>

            {/* Volume Slider */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-400">Volume Level:</span>
                <span className="font-bold text-cyan-300">{Math.round(primaryVolume * 100)}%</span>
              </div>
              <DebouncedRangeInput
                min={0}
                max={1.5}
                step={0.01}
                value={primaryVolume}
                onChange={setPrimaryVolume}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
              />
            </div>

            {/* Sync Delay Slider (0 to 400 ms, 1ms step) */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-400">Sync Delay Offset:</span>
                <span className="font-bold text-cyan-300 font-mono">{primaryDelayMs} ms</span>
              </div>
              <DebouncedRangeInput
                min={0}
                max={400}
                step={1}
                value={Math.min(400, primaryDelayMs)}
                onChange={(v) => setPrimaryDelayMs(Math.round(v))}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
              />
              {/* Quick delay buttons: 0ms, 130ms, 160ms, 180ms, 210ms, 240ms, -5ms, +5ms */}
              <div className="flex flex-wrap gap-1 pt-1">
                {[0, 130, 160, 180, 210, 240].map((ms) => (
                  <button
                    key={ms}
                    onClick={() => setPrimaryDelayMs(ms)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition ${
                      primaryDelayMs === ms
                        ? 'bg-cyan-500/30 border-cyan-400 text-cyan-200 font-bold'
                        : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {ms}ms
                  </button>
                ))}
                <button
                  onClick={() => setPrimaryDelayMs(Math.max(0, primaryDelayMs - 5))}
                  className="px-2 py-0.5 rounded text-[10px] font-mono bg-white/5 border border-white/10 text-slate-400 hover:text-white cursor-pointer"
                  title="Fine tune -5ms"
                >
                  -5ms
                </button>
                <button
                  onClick={() => setPrimaryDelayMs(Math.min(400, primaryDelayMs + 5))}
                  className="px-2 py-0.5 rounded text-[10px] font-mono bg-white/5 border border-white/10 text-slate-400 hover:text-white cursor-pointer"
                  title="Fine tune +5ms"
                >
                  +5ms
                </button>
              </div>
            </div>
          </div>

          {/* SPEAKER B: Bluetooth (Mivi Fort S60) */}
          <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-md bg-purple-500/20 text-purple-400 font-mono font-bold text-xs flex items-center justify-center border border-purple-500/30">
                  B
                </span>
                <div>
                  <h3 className="text-xs font-bold font-mono uppercase text-white tracking-wide">
                    Bluetooth Speaker (Mivi Fort S60)
                  </h3>
                  <span className="text-[10px] text-purple-400/80 font-mono">[BLUETOOTH] Wireless Soundbar</span>
                </div>
              </div>
              <span
                className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                  isSecondaryConnected
                    ? 'bg-purple-950/60 text-purple-300 border-purple-500/30'
                    : 'bg-white/5 text-slate-400 border-white/10'
                }`}
              >
                {isSecondaryConnected ? 'CONNECTED' : 'DISCONNECTED'}
              </span>
            </div>

            {/* Dropdown 2: Bluetooth Speaker */}
            <div className="space-y-1">
              <label className="text-[10px] font-mono text-slate-400 uppercase">Device Output:</label>
              <select
                value={secondaryDeviceId || ''}
                onChange={(e) => setSecondaryDevice(e.target.value ? e.target.value : null)}
                className="w-full text-xs font-mono p-2.5 rounded-xl bg-black/60 border border-white/20 text-white focus:border-purple-400 focus:outline-none cursor-pointer"
              >
                <option value="">Select Bluetooth Speaker (Mivi Fort S60 / Headphones)</option>
                {outputs.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label || `Device ${dev.deviceId.slice(0, 8)}`}
                  </option>
                ))}
              </select>
            </div>

            {/* Volume Slider */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-400">Volume Level:</span>
                <span className="font-bold text-purple-300">{Math.round(secondaryVolume * 100)}%</span>
              </div>
              <DebouncedRangeInput
                min={0}
                max={1.5}
                step={0.01}
                value={secondaryVolume}
                onChange={setSecondaryVolume}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-purple-400"
              />
            </div>

            {/* Sync Delay Slider (0 to 400 ms, default 0ms) */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-400">Sync Delay Offset:</span>
                <span className="font-bold text-purple-300 font-mono">{secondaryDelayMs} ms</span>
              </div>
              <DebouncedRangeInput
                min={0}
                max={400}
                step={1}
                value={Math.min(400, secondaryDelayMs)}
                onChange={(v) => setSecondaryDelayMs(Math.round(v))}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-purple-400"
              />
              {/* Quick delay buttons: 0ms, 10ms, 20ms, 50ms, -5ms, +5ms */}
              <div className="flex flex-wrap gap-1 pt-1">
                {[0, 10, 20, 50].map((ms) => (
                  <button
                    key={ms}
                    onClick={() => setSecondaryDelayMs(ms)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition ${
                      secondaryDelayMs === ms
                        ? 'bg-purple-500/30 border-purple-400 text-purple-200 font-bold'
                        : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {ms}ms
                  </button>
                ))}
                <button
                  onClick={() => setSecondaryDelayMs(Math.max(0, secondaryDelayMs - 5))}
                  className="px-2 py-0.5 rounded text-[10px] font-mono bg-white/5 border border-white/10 text-slate-400 hover:text-white cursor-pointer"
                  title="Fine tune -5ms"
                >
                  -5ms
                </button>
                <button
                  onClick={() => setSecondaryDelayMs(Math.min(400, secondaryDelayMs + 5))}
                  className="px-2 py-0.5 rounded text-[10px] font-mono bg-white/5 border border-white/10 text-slate-400 hover:text-white cursor-pointer"
                  title="Fine tune +5ms"
                >
                  +5ms
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Clear Guidance Note */}
        <div className="mt-4 p-3 rounded-xl bg-purple-950/30 border border-purple-500/20 flex items-center gap-2 text-xs text-purple-200 font-mono">
          <Activity className="w-4 h-4 text-purple-400 shrink-0" />
          <span>
            💡 <strong>Acoustic Alignment Tip:</strong> Keep Bluetooth Delay at 0ms. Adjust AUX Delay (~140–220ms) until the click test sounds like a single sharp beat.
          </span>
        </div>
      </div>

      {/* Experimental Notice Banner */}
      <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-950/20 flex items-start gap-3 text-amber-200">
        <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        <div className="flex-1 text-xs leading-relaxed">
          <span className="font-bold font-mono uppercase tracking-wider block text-amber-300 mb-0.5">
            Experimental Multi-Speaker Synchronization Advisory
          </span>
          Wireless Bluetooth audio latency varies across hardware, Windows Bluetooth adapters, and SBC/AAC codecs (typically 120ms to 240ms).
          Unlike wired speakers which have near-zero latency, Bluetooth and Wi-Fi speakers always lag. Use our <strong className="text-amber-100 font-bold">Sync Click Test</strong> below to match delays by ear, or run the <strong className="text-amber-100 font-bold">Auto-Estimate Delay (Mic)</strong> tool.
        </div>
      </div>

      {/* Disconnect Alert Banner */}
      {disconnectedBannerVisible && (
        <div className="p-4 rounded-xl border border-red-500/40 bg-red-950/30 flex items-center justify-between gap-3 text-red-200 animate-in fade-in">
          <div className="flex items-center gap-2 text-xs">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>
              Secondary Bluetooth Speaker (Mivi Fort S60) disconnected. Primary output (Sony SA-D40) remains playing uninterrupted.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={reconnectSecondary}
              className="px-3 py-1 rounded-lg text-xs font-mono font-bold bg-red-500/20 text-red-300 border border-red-500/40 hover:bg-red-500/30 cursor-pointer flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Reconnect Now</span>
            </button>
            <button
              onClick={dismissDisconnectBanner}
              className="text-xs text-slate-400 hover:text-white px-2 py-1 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Dual Side-by-Side Hardware Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* CARD 1: PRIMARY OUTPUT (Sony SA-D40) */}
        <div
          className="p-5 rounded-2xl border shadow-xl flex flex-col justify-between space-y-5"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 flex items-center justify-center font-mono font-black text-xs">
                  1
                </div>
                <div>
                  <h3 className="text-sm font-bold font-mono uppercase tracking-wider text-white">
                    Primary Output (Sony SA-D40)
                  </h3>
                  <span className="text-[10px] text-slate-400 font-mono">
                    Master Wired 5.1 Hybrid & Subwoofer Reference
                  </span>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                ACTIVE MASTER
              </span>
            </div>

            {/* Device Selector */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono text-slate-400 uppercase">
                Hardware Output Device:
              </label>
              <select
                value={primaryDeviceId}
                onChange={(e) => setPrimaryDevice(e.target.value)}
                className="w-full text-xs font-mono p-2.5 rounded-xl bg-black/50 border border-white/20 text-white focus:border-cyan-400 focus:outline-none cursor-pointer"
              >
                <option value="default">Default System Audio Endpoint (Sony SA-D40 / Speakers)</option>
                {outputs.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label || `Device ${dev.deviceId.slice(0, 8)}`}
                  </option>
                ))}
              </select>

              {/* Instant Test Tone Buttons */}
              <div className="flex items-center gap-2 pt-1">
                <button
                  onClick={() => pingSynthesizer.playPing(primaryDeviceId, 'high')}
                  className="flex-1 py-1.5 px-2.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-[11px] font-mono font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95"
                  title="Play 440Hz test chime directly to Sony speakers"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>Test Sony Chime</span>
                </button>
                <button
                  onClick={() => pingSynthesizer.playPing(primaryDeviceId, 'sub')}
                  className="flex-1 py-1.5 px-2.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-[11px] font-mono font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95"
                  title="Play 100Hz subwoofer bass thump directly to Sony subwoofer"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>Test Sony Bass</span>
                </button>
              </div>
            </div>

            {/* Volume Match & Mute */}
            <div className="space-y-2 p-3 rounded-xl bg-black/30 border border-white/10">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-400">Volume Match:</span>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-cyan-300">{Math.round(primaryVolume * 100)}%</span>
                  <button
                    onClick={togglePrimaryMute}
                    className={`p-1.5 rounded-lg border cursor-pointer ${
                      primaryMuted
                        ? 'bg-red-500/20 text-red-400 border-red-500/40'
                        : 'bg-black/40 text-slate-400 border-white/10 hover:text-white'
                    }`}
                    title={primaryMuted ? 'Unmute' : 'Mute'}
                  >
                    {primaryMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <DebouncedRangeInput
                min={0}
                max={1.5}
                step={0.01}
                value={primaryVolume}
                onChange={setPrimaryVolume}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
              />
            </div>

            {/* Delay Compensation */}
            <div className="space-y-2 p-3 rounded-xl bg-black/30 border border-white/10">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-400">Delay Offset:</span>
                <span className="font-black text-cyan-300 text-sm">{primaryDelayMs} ms</span>
              </div>

              {/* Slider */}
              <DebouncedRangeInput
                min={0}
                max={1500}
                step={1}
                value={primaryDelayMs}
                onChange={(v) => setPrimaryDelayMs(Math.round(v))}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
              />

              {/* Presets */}
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                {delayPresets.map((ms) => (
                  <button
                    key={ms}
                    onClick={() => setPrimaryDelayMs(ms)}
                    className={`px-2 py-1 rounded text-[10px] font-mono font-bold border transition-all cursor-pointer ${
                      primaryDelayMs === ms
                        ? 'bg-cyan-500 text-black border-cyan-400 font-black'
                        : 'bg-black/40 text-slate-400 border-white/10 hover:text-white'
                    }`}
                  >
                    {ms}ms
                  </button>
                ))}
              </div>

              {/* Fine Nudge Buttons */}
              <div className="flex items-center gap-1 pt-1 justify-end">
                <button
                  onClick={() => setPrimaryDelayMs(primaryDelayMs - 5)}
                  className="px-1.5 py-0.5 rounded text-[9.5px] font-mono bg-black/40 border border-white/10 text-slate-300 hover:text-white"
                >
                  -5ms
                </button>
                <button
                  onClick={() => setPrimaryDelayMs(primaryDelayMs - 1)}
                  className="px-1.5 py-0.5 rounded text-[9.5px] font-mono bg-black/40 border border-white/10 text-slate-300 hover:text-white"
                >
                  -1ms
                </button>
                <button
                  onClick={() => setPrimaryDelayMs(primaryDelayMs + 1)}
                  className="px-1.5 py-0.5 rounded text-[9.5px] font-mono bg-black/40 border border-white/10 text-slate-300 hover:text-white"
                >
                  +1ms
                </button>
                <button
                  onClick={() => setPrimaryDelayMs(primaryDelayMs + 5)}
                  className="px-1.5 py-0.5 rounded text-[9.5px] font-mono bg-black/40 border border-white/10 text-slate-300 hover:text-white"
                >
                  +5ms
                </button>
              </div>
            </div>

            {/* Output VU Meter */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>PRIMARY OUTPUT VU</span>
                <span>{primaryRmsPct}%</span>
              </div>
              <div className="h-2 rounded bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-cyan-400 transition-all duration-75 rounded"
                  style={{ width: `${primaryRmsPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* CARD 2: SECONDARY OUTPUT (Mivi Fort S60) */}
        <div
          className="p-5 rounded-2xl border shadow-xl flex flex-col justify-between space-y-5"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 flex items-center justify-center font-mono font-black text-xs">
                  2
                </div>
                <div>
                  <h3 className="text-sm font-bold font-mono uppercase tracking-wider text-white">
                    Secondary Output (Mivi Fort S60)
                  </h3>
                  <span className="text-[10px] text-slate-400 font-mono">
                    Auxiliary Bluetooth Soundbar / Center Fill
                  </span>
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                  isSecondaryConnected
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-slate-800 text-slate-500 border-slate-700'
                }`}
              >
                {isSecondaryConnected ? 'CONNECTED' : 'DISCONNECTED'}
              </span>
            </div>

            {/* Device Selector */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono text-slate-400 uppercase">
                Hardware Output Device:
              </label>
              <select
                value={secondaryDeviceId || ''}
                onChange={(e) => setSecondaryDevice(e.target.value || null)}
                className="w-full text-xs font-mono p-2.5 rounded-xl bg-black/50 border border-white/20 text-white focus:border-indigo-400 focus:outline-none cursor-pointer"
              >
                <option value="">-- None / Disabled --</option>
                {outputs
                  .filter((d) => d.deviceId !== primaryDeviceId)
                  .map((dev) => (
                    <option key={dev.deviceId} value={dev.deviceId}>
                      {dev.label || `Device ${dev.deviceId.slice(0, 8)}`}
                    </option>
                  ))}
              </select>

              {/* Instant Test Tone Button */}
              {secondaryDeviceId && (
                <div className="pt-1">
                  <button
                    onClick={() => pingSynthesizer.playPing(secondaryDeviceId, 'high')}
                    className="w-full py-1.5 px-2.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-300 text-[11px] font-mono font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95"
                    title="Play 440Hz test chime directly to Mivi soundbar"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span>Test Mivi Soundbar Chime (440Hz)</span>
                  </button>
                </div>
              )}
            </div>

            {/* Role Filter Selector */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono text-slate-400 uppercase">
                Acoustic Role Filter:
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { id: 'full-stereo', label: 'Full Stereo', desc: 'Direct Pass' },
                    { id: 'center-dialogue', label: 'Center Dialogue', desc: '250Hz HPF' },
                    { id: 'front-fill', label: 'Front Fill', desc: '4kHz Presence' },
                    { id: 'rear-surround', label: 'Rear Surround', desc: '18ms Haas + Damping' },
                  ] as const
                ).map((role) => (
                  <button
                    key={role.id}
                    onClick={() => setSecondaryRole(role.id as MultiSpeakerRole)}
                    className={`p-2 rounded-xl border text-left cursor-pointer transition-all ${
                      secondaryRole === role.id
                        ? 'border-indigo-500 bg-indigo-950/30 text-indigo-300 font-bold'
                        : 'border-white/10 bg-black/30 text-slate-400 hover:text-white'
                    }`}
                  >
                    <div className="text-[11px] font-mono">{role.label}</div>
                    <div className="text-[9px] text-slate-500 mt-0.5">{role.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Volume Match & Mute */}
            <div className="space-y-2 p-3 rounded-xl bg-black/30 border border-white/10">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-400">Volume Match:</span>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-indigo-300">{Math.round(secondaryVolume * 100)}%</span>
                  <button
                    onClick={toggleSecondaryMute}
                    className={`p-1.5 rounded-lg border cursor-pointer ${
                      secondaryMuted
                        ? 'bg-red-500/20 text-red-400 border-red-500/40'
                        : 'bg-black/40 text-slate-400 border-white/10 hover:text-white'
                    }`}
                    title={secondaryMuted ? 'Unmute' : 'Mute'}
                  >
                    {secondaryMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <DebouncedRangeInput
                min={0}
                max={1.5}
                step={0.01}
                value={secondaryVolume}
                onChange={setSecondaryVolume}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-400"
              />
            </div>

            {/* Delay Compensation */}
            <div className="space-y-2 p-3 rounded-xl bg-black/30 border border-white/10">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-400">Delay Offset:</span>
                <span className="font-black text-indigo-300 text-sm">{secondaryDelayMs} ms</span>
              </div>

              {/* Slider */}
              <DebouncedRangeInput
                min={0}
                max={1500}
                step={1}
                value={secondaryDelayMs}
                onChange={(v) => setSecondaryDelayMs(Math.round(v))}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-400"
              />

              {/* Presets */}
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                {delayPresets.map((ms) => (
                  <button
                    key={ms}
                    onClick={() => setSecondaryDelayMs(ms)}
                    className={`px-2 py-1 rounded text-[10px] font-mono font-bold border transition-all cursor-pointer ${
                      secondaryDelayMs === ms
                        ? 'bg-indigo-500 text-white border-indigo-400 font-black'
                        : 'bg-black/40 text-slate-400 border-white/10 hover:text-white'
                    }`}
                  >
                    {ms}ms
                  </button>
                ))}
              </div>

              {/* Fine Nudge Buttons */}
              <div className="flex items-center gap-1 pt-1 justify-end">
                <button
                  onClick={() => setSecondaryDelayMs(secondaryDelayMs - 5)}
                  className="px-1.5 py-0.5 rounded text-[9.5px] font-mono bg-black/40 border border-white/10 text-slate-300 hover:text-white"
                >
                  -5ms
                </button>
                <button
                  onClick={() => setSecondaryDelayMs(secondaryDelayMs - 1)}
                  className="px-1.5 py-0.5 rounded text-[9.5px] font-mono bg-black/40 border border-white/10 text-slate-300 hover:text-white"
                >
                  -1ms
                </button>
                <button
                  onClick={() => setSecondaryDelayMs(secondaryDelayMs + 1)}
                  className="px-1.5 py-0.5 rounded text-[9.5px] font-mono bg-black/40 border border-white/10 text-slate-300 hover:text-white"
                >
                  +1ms
                </button>
                <button
                  onClick={() => setSecondaryDelayMs(secondaryDelayMs + 5)}
                  className="px-1.5 py-0.5 rounded text-[9.5px] font-mono bg-black/40 border border-white/10 text-slate-300 hover:text-white"
                >
                  +5ms
                </button>
              </div>
            </div>

            {/* Output VU Meter */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>SECONDARY OUTPUT VU</span>
                <span>{secondaryRmsPct}%</span>
              </div>
              <div className="h-2 rounded bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-indigo-400 transition-all duration-75 rounded"
                  style={{ width: `${secondaryRmsPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* CARD 3: NATIVE WINDOWS SYNC ENGINE (BLUETOOTH + AUX — NO DRIVER NEEDED) */}
      <div
        className="p-6 rounded-2xl border shadow-xl space-y-5 transition-all"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: nativeSyncRunning
            ? '#10B981'
            : nativeSyncAvailable
            ? 'rgba(6, 182, 212, 0.4)'
            : 'var(--border-subtle)',
          boxShadow: nativeSyncRunning ? '0 0 30px rgba(16, 185, 129, 0.15)' : undefined,
        }}
      >
        {/* Header Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center border font-mono ${
                nativeSyncRunning
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 shadow-[0_0_15px_rgba(16,185,129,0.3)] animate-pulse'
                  : nativeSyncAvailable
                  ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40'
                  : 'bg-black/40 text-slate-400 border-white/10'
              }`}
            >
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold font-mono uppercase tracking-wider text-white">
                  Native Windows Sync Engine (Bluetooth + AUX — No Driver Needed)
                </h3>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                  PYAUDIOWPATCH
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  ZERO DRIVER
                </span>
              </div>
              <p className="text-xs text-slate-400 font-mono mt-0.5">
                Built-in VoiceMeeter-style dual audio engine • Kernel-level WASAPI loopback with zero third-party drivers or virtual cables
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Live Status Pill */}
            {nativeSyncRunning ? (
              <div className="px-3 py-1.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-emerald-300 text-xs font-mono font-bold flex items-center gap-2 shadow-sm">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                <span>Mirroring Mivi → Sony AUX ({nativeSyncInRate}Hz → {nativeSyncOutRate}Hz)</span>
              </div>
            ) : nativeSyncAvailable ? (
              <div className="px-2.5 py-1 rounded-xl bg-cyan-950/30 border border-cyan-500/30 text-cyan-300 text-xs font-mono flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-cyan-400" />
                <span>Engine Ready (ws://127.0.0.1:3012)</span>
              </div>
            ) : (
              <button
                onClick={nativeSyncStore.launchPythonHelper}
                disabled={nativeSyncConnecting}
                className="px-3 py-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 text-xs font-mono font-bold cursor-pointer flex items-center gap-1.5 transition-all"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${nativeSyncConnecting ? 'animate-spin' : ''}`} />
                <span>{nativeSyncConnecting ? 'Connecting...' : 'Launch Python Engine'}</span>
              </button>
            )}

            {nativeSyncAvailable && (
              <button
                onClick={nativeSyncStore.refreshDevices}
                className="p-2 rounded-xl border border-white/10 bg-black/40 text-slate-400 hover:text-white hover:border-white/20 cursor-pointer"
                title="Refresh Native Audio Devices"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            )}

            <button
              onClick={() => {
                if (nativeSyncRunning) {
                  nativeSyncStore.stopSync();
                } else {
                  nativeSyncStore.startSync();
                }
              }}
              disabled={!nativeSyncAvailable}
              className={`px-4 py-2 rounded-xl text-xs font-mono font-bold border transition-all cursor-pointer flex items-center gap-2 shadow-md active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed ${
                nativeSyncRunning
                  ? 'bg-red-500/20 text-red-300 border-red-500/40 shadow-[0_0_15px_rgba(239,68,68,0.25)] hover:bg-red-500/30'
                  : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shadow-[0_0_15px_rgba(16,185,129,0.25)] hover:bg-emerald-500/30'
              }`}
            >
              {nativeSyncRunning ? <Square className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              <span>{nativeSyncRunning ? 'Stop Native Sync' : 'Start Native Sync'}</span>
            </button>
          </div>
        </div>

        {/* 2-Step Setup Hint Banner */}
        <div className="p-3.5 rounded-xl bg-cyan-950/25 border border-cyan-500/30 flex items-start gap-3 text-cyan-200">
          <div className="w-6 h-6 rounded-lg bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 flex items-center justify-center font-mono font-bold text-xs shrink-0 mt-0.5">
            i
          </div>
          <div className="text-xs font-mono space-y-1">
            <div className="font-bold text-cyan-300 uppercase tracking-wider text-[11.5px]">
              Quick 2-Step Echo-Free Setup:
            </div>
            <div className="text-slate-300 flex flex-col md:flex-row gap-2 md:gap-5 text-[11px] leading-relaxed">
              <span className="flex items-center gap-1.5">
                <span className="px-1.5 py-0.2 rounded bg-cyan-500/30 text-cyan-300 font-bold">1</span>
                <span>Set <strong className="text-white">Mivi Fort S60 (Bluetooth)</strong> as your Windows Default Playback Output.</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="px-1.5 py-0.2 rounded bg-emerald-500/30 text-emerald-300 font-bold">2</span>
                <span>Select <strong className="text-white">Sony SA-D40 (Realtek / 3.5mm AUX)</strong> below and click <strong className="text-emerald-300">Start Native Sync</strong>.</span>
              </span>
            </div>
          </div>
        </div>

        {/* Device Selection Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Target AUX Device Selector */}
          <div className="p-4 rounded-xl bg-black/30 border border-emerald-500/20 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-mono font-bold text-emerald-300 uppercase tracking-wider flex items-center gap-1.5">
                <span>Wired AUX Output (Sony SA-D40):</span>
              </label>
              <span className="text-[10px] font-mono text-emerald-400">Realtek / 3.5mm</span>
            </div>
            <select
              value={nativeSyncAuxIndex ?? ''}
              onChange={(e) => nativeSyncStore.setSelectedAuxIndex(e.target.value ? parseInt(e.target.value, 10) : null)}
              disabled={nativeSyncRunning || !nativeSyncAvailable}
              className="w-full bg-slate-900 border border-emerald-500/30 text-slate-100 text-xs rounded-xl p-2.5 font-mono cursor-pointer focus:outline-none focus:border-emerald-400 disabled:opacity-60"
            >
              {nativeSyncOutputs.map((dev) => (
                <option key={dev.index} value={dev.index}>
                  {dev.name} {dev.isDefault ? '★ [Default]' : ''} ({dev.sampleRate} Hz)
                </option>
              ))}
            </select>
            <p className="text-[10px] text-slate-400">
              Outputs delayed audio directly to 3.5mm AUX cable plugged into your Sony SA-D40 subwoofer.
            </p>
          </div>

          {/* Source Loopback Device Selector */}
          <div className="p-4 rounded-xl bg-black/30 border border-white/10 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-mono font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <span>Capture Source (WASAPI Loopback):</span>
              </label>
              <span className="text-[10px] font-mono text-cyan-400">Bluetooth / Default</span>
            </div>
            <select
              value={nativeSyncLoopbackIndex ?? ''}
              onChange={(e) => nativeSyncStore.setSelectedLoopbackIndex(e.target.value ? parseInt(e.target.value, 10) : null)}
              disabled={nativeSyncRunning || !nativeSyncAvailable}
              className="w-full bg-slate-900 border border-white/15 text-slate-200 text-xs rounded-xl p-2.5 font-mono cursor-pointer focus:outline-none focus:border-cyan-400 disabled:opacity-60"
            >
              {nativeSyncLoopbacks.map((dev) => (
                <option key={dev.index} value={dev.index}>
                  {dev.name} {dev.isDefault ? '★ [Default Output]' : ''} ({dev.sampleRate} Hz)
                </option>
              ))}
            </select>
            <p className="text-[10px] text-slate-400">
              Defaults to current Windows default speaker (Mivi Fort S60) capturing all YouTube, Spotify, and games.
            </p>
          </div>
        </div>

        {/* Real-Time Controls: AUX Delay Sync Slider (0–600ms) & Sony Volume Match */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 p-4 rounded-xl bg-black/40 border border-white/10">
          {/* Hardware Delay Slider with Quick Presets & Fine-Tune */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-slate-300 font-bold uppercase tracking-wider">
                AUX Delay Sync Offset:
              </span>
              <div className="flex items-center gap-2">
                <span className="text-sm font-black text-cyan-300">{Math.round(nativeSyncDelayMs)} ms</span>
                <span className="text-[10px] text-slate-400 font-mono">(0–600 ms)</span>
              </div>
            </div>

            <DebouncedRangeInput
              min={0}
              max={600}
              step={1}
              value={nativeSyncDelayMs}
              onChange={(v) => nativeSyncStore.setDelayMs(Math.round(v))}
              disabled={!nativeSyncAvailable}
              className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400 disabled:opacity-50"
            />

            {/* Quick Presets (0, 100, 150, 180, 200, 220, 250, 300 ms) */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-mono text-slate-400 uppercase tracking-wider block">
                Quick Presets:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {[0, 100, 150, 180, 200, 220, 250, 300].map((preset) => (
                  <button
                    key={preset}
                    onClick={() => nativeSyncStore.setDelayMs(preset)}
                    disabled={!nativeSyncAvailable}
                    className={`px-2 py-0.5 rounded text-[10.5px] font-mono border cursor-pointer transition-all ${
                      Math.round(nativeSyncDelayMs) === preset
                        ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400 font-bold shadow-[0_0_10px_rgba(6,182,212,0.25)]'
                        : 'bg-black/40 text-slate-400 border-white/10 hover:border-white/20 hover:text-white'
                    }`}
                  >
                    {preset}ms {preset === 180 ? '★ (Mivi Fort S60)' : ''}
                  </button>
                ))}
              </div>
            </div>

            {/* Fine-Tune Buttons (-5ms, -1ms, +1ms, +5ms) */}
            <div className="flex items-center gap-2 pt-1 border-t border-white/10">
              <span className="text-[10px] font-mono text-slate-400 uppercase">Fine-Tune:</span>
              <div className="flex items-center gap-1.5">
                {[-5, -1, 1, 5].map((delta) => (
                  <button
                    key={delta}
                    onClick={() => nativeSyncStore.adjustDelayMs(delta)}
                    disabled={!nativeSyncAvailable}
                    className="px-2 py-0.5 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-200 hover:text-white border border-white/10 text-[10.5px] font-mono cursor-pointer transition-all active:scale-95 disabled:opacity-50"
                  >
                    {delta > 0 ? `+${delta}ms` : `${delta}ms`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Sony AUX Volume Match Slider (0%–150%) + Mute */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-slate-300 font-bold uppercase tracking-wider">
                Sony AUX Volume Match:
              </span>
              <div className="flex items-center gap-2">
                <span className="text-sm font-black text-emerald-300">{Math.round(nativeSyncGain * 100)}%</span>
                <span className="text-[10px] text-slate-400 font-mono">(0%–150%)</span>
                <button
                  onClick={nativeSyncStore.toggleMute}
                  disabled={!nativeSyncAvailable}
                  className={`p-1.5 rounded-lg border cursor-pointer ${
                    nativeSyncMuted
                      ? 'bg-red-500/20 text-red-400 border-red-500/40'
                      : 'bg-black/40 text-slate-400 border-white/10 hover:text-white'
                  }`}
                  title={nativeSyncMuted ? 'Unmute AUX' : 'Mute AUX'}
                >
                  {nativeSyncMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <DebouncedRangeInput
              min={0}
              max={1.5}
              step={0.01}
              value={nativeSyncGain}
              onChange={(v) => nativeSyncStore.setGain(v)}
              disabled={!nativeSyncAvailable}
              className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-emerald-400 disabled:opacity-50"
            />

            <div className="p-3 rounded-lg bg-black/30 border border-white/10 space-y-1">
              <div className="text-[11px] font-mono text-slate-300 flex items-center justify-between">
                <span>Limiter Protection:</span>
                <span className="text-emerald-400 font-bold">Soft-Clip Tanh Active</span>
              </div>
              <p className="text-[10px] text-slate-400 font-mono leading-relaxed">
                Prevents harsh digital clipping on the Sony SA-D40 subwoofer when boosting gain above 100%. Calibrated delay and device settings automatically persist across sessions.
              </p>
            </div>
          </div>
        </div>

        {/* Real-Time Low-Latency Biquad EQ & Pulse Calibration Bar */}
        <div className="p-4 rounded-xl bg-black/40 border border-emerald-500/20 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-white/10">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-400" />
              <div>
                <h4 className="text-xs font-bold font-mono uppercase tracking-wider text-white">
                  Python Kernel Biquad EQ & Pulse Alignment
                </h4>
                <p className="text-[10px] font-mono text-emerald-400">
                  Zero-latency Direct Form II Transposed Filters on Sony AUX stream
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => nativeSyncStore.triggerPulse('aux')}
                disabled={!nativeSyncRunning}
                className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 text-[10.5px] font-mono font-bold cursor-pointer disabled:opacity-40"
                title="Send test alignment pulse to Sony AUX"
              >
                Pulse AUX
              </button>
              <button
                onClick={() => nativeSyncStore.setEq({ eqEnabled: !nativeSyncEqEnabled })}
                disabled={!nativeSyncAvailable}
                className={`px-2.5 py-1 rounded-lg text-[10.5px] font-mono font-bold border cursor-pointer ${
                  nativeSyncEqEnabled
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shadow-sm'
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}
              >
                {nativeSyncEqEnabled ? 'KERNEL EQ ACTIVE' : 'EQ BYPASS'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 font-mono text-xs">
            {/* Bass Low-Shelf */}
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-300">Sony Subwoofer Bass (100Hz Low-Shelf):</span>
                <span className="text-emerald-400 font-bold">+{nativeSyncBassGain.toFixed(1)} dB</span>
              </div>
              <DebouncedRangeInput
                min={0}
                max={8}
                step={0.5}
                disabled={!nativeSyncEqEnabled || !nativeSyncAvailable}
                value={nativeSyncBassGain}
                onChange={(bassGain) => nativeSyncStore.setEq({ bassGain })}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-emerald-400 disabled:opacity-50"
              />
            </div>

            {/* Clarity High-Shelf */}
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-300">Dialogue Clarity (4.5kHz High-Shelf):</span>
                <span className="text-cyan-300 font-bold">+{nativeSyncClarityGain.toFixed(1)} dB</span>
              </div>
              <DebouncedRangeInput
                min={0}
                max={6}
                step={0.5}
                disabled={!nativeSyncEqEnabled || !nativeSyncAvailable}
                value={nativeSyncClarityGain}
                onChange={(clarityGain) => nativeSyncStore.setEq({ clarityGain })}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400 disabled:opacity-50"
              />
            </div>
          </div>
        </div>

        {/* Live Diagnostics & Status Bar */}
        <div className="p-3.5 rounded-xl bg-black/40 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-mono">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                nativeSyncRunning
                  ? 'bg-emerald-400 animate-ping'
                  : nativeSyncAvailable
                  ? 'bg-cyan-400'
                  : 'bg-amber-400'
              }`}
            />
            <div>
              <span className="text-slate-400 text-[10.5px] uppercase block">Hardware Routing Status:</span>
              <span className="text-xs font-bold text-white">{nativeSyncStatusMsg}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <span className="px-2 py-0.5 rounded bg-black/40 border border-white/10">
              In: <strong className="text-cyan-300">{nativeSyncInRate} Hz</strong>
            </span>
            <span className="px-2 py-0.5 rounded bg-black/40 border border-white/10">
              Out: <strong className="text-emerald-300">{nativeSyncOutRate} Hz</strong>
            </span>
            <span className="px-2 py-0.5 rounded bg-black/40 border border-white/10">
              Buffer: <strong className="text-purple-300">{nativeSyncChunkFrames} frames (~5.3ms)</strong>
            </span>
            <span className="px-2 py-0.5 rounded bg-black/40 border border-white/10">
              Drift: <strong className="text-emerald-300">Auto-Locked</strong>
            </span>
          </div>
        </div>
      </div>

      {/* CARD 4: LOSSLESS STEREO WI-FI PHONE BRIDGE (PHASE 5.5) */}
      <div
        className="p-6 rounded-2xl border shadow-xl space-y-6"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: isWifiBridgeEnabled ? 'rgba(6, 182, 212, 0.4)' : 'var(--border-subtle)',
          boxShadow: isWifiBridgeEnabled ? '0 0 25px rgba(6, 182, 212, 0.1)' : undefined,
        }}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center border font-mono ${
                isWifiBridgeEnabled
                  ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40 shadow-[0_0_15px_rgba(6,182,212,0.3)]'
                  : 'bg-black/40 text-slate-400 border-white/10'
              }`}
            >
              <Wifi className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold font-mono uppercase tracking-wider text-white">
                  Lossless Stereo Wi-Fi Phone Bridge
                </h3>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  EXPERIMENTAL
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                  PHASE 5.5
                </span>
              </div>
              <p className="text-xs text-slate-400 font-mono mt-0.5">
                Stream low-latency Int16 PCM over local Wi-Fi to any iPhone / Android phone with background lock-screen playback
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => handleRefreshBridge(true)}
              disabled={isRetrying}
              className="p-2 rounded-xl border border-white/10 bg-black/40 text-slate-400 hover:text-white hover:border-white/20 cursor-pointer disabled:opacity-50"
              title="Refresh Network Status"
            >
              <RefreshCw className={`w-4 h-4 ${isRetrying ? 'animate-spin text-cyan-400' : ''}`} />
            </button>
            <button
              onClick={toggleWifiBridge}
              className={`px-4 py-2 rounded-xl text-xs font-mono font-bold border transition-all cursor-pointer flex items-center gap-2 shadow-md active:scale-95 ${
                isWifiBridgeEnabled
                  ? 'bg-cyan-500 text-black border-cyan-400 font-black shadow-[0_0_20px_rgba(6,182,212,0.4)]'
                  : 'bg-black/50 text-slate-300 border-white/15 hover:border-white/30'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              <span>Wi-Fi Bridge: {isWifiBridgeEnabled ? 'STREAMING ACTIVE' : 'DISABLED'}</span>
            </button>
          </div>
        </div>

        {/* Status & QR Code Row */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* QR Code Preview Box (4 cols) */}
          <div className="lg:col-span-4 flex flex-col items-center justify-center p-4 rounded-xl bg-black/40 border border-white/10 text-center space-y-3">
            {qrDataUrl || wifiBridgeStatus.qrDataUrl ? (
              <div className="relative p-2.5 bg-white rounded-xl border border-cyan-500/40 shadow-[0_0_25px_rgba(6,182,212,0.25)] group">
                <img
                  src={qrDataUrl || wifiBridgeStatus.qrDataUrl}
                  alt="Scan Wi-Fi Phone Bridge QR Code"
                  className="w-36 h-36 rounded-lg object-contain mx-auto block"
                />
              </div>
            ) : bridgeError ? (
              <div className="w-36 h-36 rounded-xl bg-red-950/30 border border-red-500/40 flex flex-col items-center justify-center text-red-400 text-xs font-mono p-3">
                <AlertTriangle className="w-8 h-8 mb-1 text-red-400" />
                <span className="font-bold text-[11px]">Bridge Offline</span>
                <span className="text-[9px] text-red-300/70 mt-1">Bridge offline</span>
              </div>
            ) : (
              <div className="w-36 h-36 rounded-lg bg-black/60 border border-dashed border-white/20 flex flex-col items-center justify-center text-slate-500 text-xs font-mono p-2">
                <QrCode className="w-8 h-8 mb-1 opacity-50" />
                <span>QR Code Offline</span>
              </div>
            )}

            {bridgeError && (
              <div className="w-full p-2.5 rounded-lg bg-red-950/40 border border-red-500/40 text-red-300 text-[11px] font-mono space-y-2">
                <p className="leading-tight text-[10px] text-red-200">{bridgeError}</p>
                <button
                  onClick={() => handleRefreshBridge(true)}
                  disabled={isRetrying}
                  className="w-full py-1.5 px-2 rounded-md bg-red-600/30 hover:bg-red-600/50 border border-red-500/50 text-red-200 text-[10.5px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-all disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${isRetrying ? 'animate-spin' : ''}`} />
                  <span>{isRetrying ? 'Connecting...' : 'Retry Connection'}</span>
                </button>
              </div>
            )}

            <div className="space-y-1">
              <span className="text-[11px] font-mono font-bold text-cyan-300 block">
                SCAN WITH PHONE CAMERA
              </span>
              <p className="text-[10px] text-slate-400 max-w-[220px]">
                Open browser on your iPhone or Android to connect as a wireless speaker or remote control.
              </p>
            </div>
          </div>

          {/* Configuration & Controls (8 cols) */}
          <div className="lg:col-span-8 space-y-4">
            {/* Network Adapter Selection Bar */}
            {wifiBridgeStatus.availableIps && wifiBridgeStatus.availableIps.length > 0 && (
              <div className="p-3 rounded-xl bg-black/30 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono">
                <span className="text-slate-400 text-[10.5px] uppercase">
                  Network Interface (Wi-Fi Adapter):
                </span>
                <select
                  value={wifiBridgeStatus.ip}
                  onChange={(e) => setWifiBridgeIp(e.target.value)}
                  className="bg-slate-900 border border-cyan-500/30 text-cyan-200 text-xs rounded-lg px-2.5 py-1.5 font-mono cursor-pointer focus:outline-none focus:border-cyan-400"
                >
                  {wifiBridgeStatus.availableIps.map((adapter) => (
                    <option key={adapter.address} value={adapter.address}>
                      {adapter.name} ({adapter.address}) {adapter.isWifi ? '★ (Wi-Fi Recommended)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Live Endpoint & Connected Phones Bar */}
            <div className="p-3.5 rounded-xl bg-black/40 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-mono">
              <div className="space-y-1">
                <span className="text-[10px] text-slate-400 uppercase tracking-wider block">
                  LAN Streaming URL (Port {wifiBridgeStatus.port || 3005}):
                </span>
                <span className="text-sm font-black text-cyan-300 selection:bg-cyan-500 selection:text-black">
                  {wifiBridgeStatus.lanUrl || `http://localhost:3005/phone`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => handleCopyUrl(wifiBridgeStatus.lanUrl || 'http://localhost:3005/phone')}
                  className="px-3 py-1.5 rounded-lg border border-white/15 bg-black/40 text-slate-200 hover:text-white hover:border-cyan-400 transition-all cursor-pointer flex items-center gap-1.5 text-xs font-mono"
                >
                  {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-cyan-400" />}
                  <span>{copiedUrl ? 'Copied!' : 'Copy URL'}</span>
                </button>

                <a
                  href={wifiBridgeStatus.lanUrl || 'http://localhost:3005/phone'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg border border-cyan-500/30 bg-cyan-950/20 text-cyan-300 hover:bg-cyan-900/30 transition-all cursor-pointer flex items-center gap-1.5 text-xs font-mono"
                  title="Open phone receiver in a new browser tab for testing"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Test in Browser</span>
                </a>

                <div className="px-3 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-950/20 text-emerald-300 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                  <span className="font-bold">{wifiBridgeStatus.connectedClients} Connected</span>
                </div>
              </div>
            </div>

            {/* Acoustic Role Filter for Phone */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-mono text-slate-400 uppercase flex items-center justify-between">
                <span>Phone Acoustic Role Filter:</span>
                <span className="text-cyan-400 lowercase">{wifiBridgeRole}</span>
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { id: 'full-stereo', label: 'Full Stereo', desc: 'Direct Pass' },
                    { id: 'center-dialogue', label: 'Center Dialogue', desc: '250Hz HPF' },
                    { id: 'front-fill', label: 'Front Fill', desc: '4kHz Presence' },
                    { id: 'rear-surround', label: 'Rear Surround', desc: '18ms Haas + Damping' },
                  ] as const
                ).map((role) => (
                  <button
                    key={role.id}
                    onClick={() => setWifiBridgeRole(role.id as MultiSpeakerRole)}
                    className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                      wifiBridgeRole === role.id
                        ? 'border-cyan-400 bg-cyan-950/40 text-cyan-200 font-bold shadow-[0_0_12px_rgba(6,182,212,0.2)]'
                        : 'border-white/10 bg-black/30 text-slate-400 hover:text-white hover:border-white/20'
                    }`}
                  >
                    <div className="text-[11px] font-mono">{role.label}</div>
                    <div className="text-[9.5px] text-slate-500 mt-0.5">{role.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Volume Match & Mute */}
            <div className="space-y-2 p-3.5 rounded-xl bg-black/30 border border-white/10">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-400">Phone Volume Level:</span>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-cyan-300">{Math.round(wifiBridgeVolume * 100)}%</span>
                  <button
                    onClick={toggleWifiBridgeMute}
                    className={`p-1.5 rounded-lg border cursor-pointer ${
                      wifiBridgeMuted
                        ? 'bg-red-500/20 text-red-400 border-red-500/40'
                        : 'bg-black/40 text-slate-400 border-white/10 hover:text-white'
                    }`}
                    title={wifiBridgeMuted ? 'Unmute' : 'Mute'}
                  >
                    {wifiBridgeMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <DebouncedRangeInput
                min={0}
                max={1.5}
                step={0.01}
                value={wifiBridgeVolume}
                onChange={setWifiBridgeVolume}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
              />
            </div>

            {/* Network & Latency Sync Advisory */}
            <div className="p-3.5 rounded-xl bg-black/30 border border-white/10 space-y-2 text-[11px] font-mono text-slate-300">
              <div className="flex items-center gap-2 text-amber-300 font-bold">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Wi-Fi Phone Latency & Firewall Guidance</span>
              </div>
              <p className="text-slate-400 leading-relaxed text-[10.5px]">
                Both PC and phone must be on the same local Wi-Fi router. If the page fails to load, ensure Windows Defender Firewall allows Private network access for Node/Electron on port 3005.
              </p>
              <div className="p-2.5 rounded-lg bg-cyan-950/30 border border-cyan-500/30 text-cyan-200 text-[10.5px]">
                <strong className="text-cyan-300 font-bold">Zero-Echo Synchronization: </strong>
                Delaying the wired Primary speaker (Sony SA-D40) via the Sync Click Test aligns both speakers to 0ms relative gap (zero echo).
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sync & Calibration Action Bar */}
      <div
        className="p-6 rounded-2xl border shadow-xl space-y-4"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-white/10">
          <div>
            <h4 className="text-sm font-bold font-mono uppercase tracking-wider text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <span>Acoustic Sync Alignment Tools</span>
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              Align wireless Bluetooth buffer delay with wired speakers with sample-level accuracy
            </p>
          </div>

          <div className="flex items-center gap-3">
            {/* Sync Click Button */}
            <button
              onClick={toggleClickTest}
              className={`px-4 py-2 rounded-xl text-xs font-mono font-bold border transition-all cursor-pointer flex items-center gap-2 shadow-md ${
                isClickTestActive
                  ? 'bg-red-500/20 text-red-300 border-red-500/40 animate-pulse'
                  : 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/30'
              }`}
            >
              {isClickTestActive ? <Square className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              <span>{isClickTestActive ? 'Stop Sync Clicks' : 'Sync Click Test'}</span>
            </button>

            {/* Mic Auto Estimate Button */}
            <button
              onClick={runMicLatencyEstimation}
              disabled={isEstimatingMicLatency}
              className={`px-4 py-2 rounded-xl text-xs font-mono font-bold border transition-all cursor-pointer flex items-center gap-2 shadow-md ${
                isEstimatingMicLatency
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 animate-pulse'
                  : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30 hover:bg-indigo-500/30'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              <span>{isEstimatingMicLatency ? 'Measuring Chirp...' : 'Auto-Estimate Delay (Mic)'}</span>
            </button>

            {onNavigate && (
              <button
                onClick={() => onNavigate('calibration')}
                className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold border border-white/10 bg-black/40 text-slate-300 hover:text-white hover:border-cyan-400 cursor-pointer flex items-center gap-1.5"
              >
                <Sliders className="w-3.5 h-3.5 text-cyan-400" />
                <span>9-Step Wizard</span>
                <ArrowRight className="w-3 h-3 ml-0.5" />
              </button>
            )}
          </div>
        </div>

        {/* Mic Estimation Result Display */}
        {micEstimateResult && (
          <div className="p-3.5 rounded-xl bg-black/40 border border-indigo-500/30 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="text-xs font-mono">
                <span className="text-white font-bold">Estimated Bluetooth Lag: </span>
                <span className="text-indigo-300 font-black">{micEstimateResult.offsetMs} ms</span>
                <span className="text-slate-400 text-[11px] ml-2">
                  (Confidence: <strong className="text-emerald-400">{micEstimateResult.confidence.toUpperCase()}</strong>)
                </span>
                <div className="text-[10.5px] text-slate-400 mt-0.5">{micEstimateResult.details}</div>
              </div>
            </div>

            <button
              onClick={applyEstimatedOffset}
              className="px-3 py-1.5 rounded-lg text-xs font-mono font-bold bg-indigo-500 text-white hover:bg-indigo-400 cursor-pointer shadow-md shrink-0"
            >
              Apply {micEstimateResult.offsetMs}ms Delay to Sony
            </button>
          </div>
        )}

        {/* Pro-Tip Box */}
        <div className="p-3.5 rounded-xl bg-black/30 border border-white/10 text-xs font-mono text-slate-300 leading-relaxed">
          <span className="font-bold text-cyan-300">💡 Wireless Sync Rule of Thumb: </span>
          Leave the wireless Bluetooth soundbar (Mivi Fort S60) delay at <strong className="text-white">0 ms</strong>. Add <strong className="text-cyan-300">120 ms – 200 ms</strong> delay to the wired Sony SA-D40 primary speaker until the woodblock click test hits in perfect unison. For Wi-Fi phones, add <strong className="text-cyan-300">250 ms – 700 ms</strong> to Primary Delay Offset. Delaying the wired Primary speaker (Sony SA-D40) via the Sync Click Test aligns both speakers to 0ms relative gap (zero echo).
        </div>
      </div>
    </div>
  );
};
