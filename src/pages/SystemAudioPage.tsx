import { useShallow } from 'zustand/react/shallow';
import React, { useEffect } from 'react';
import {
  Radio,
  Cable,
  Laptop,
  CheckCircle2,
  AlertTriangle,
  Download,
  RefreshCw,
  ExternalLink,
  Sliders,
  Volume2,
  ShieldAlert,
  Play,
  Square,
  Sparkles,
} from 'lucide-react';
import { useSystemAudioStore } from '../stores/systemAudioStore';
import { useDeviceStore } from '../stores/deviceStore';
import { useAudioStore } from '../stores/audioStore';
import { isAppFocused } from '../utils/windowFocus';

interface SystemAudioPageProps {
  onNavigate?: (page: string) => void;
}

export const SystemAudioPage: React.FC<SystemAudioPageProps> = ({ onNavigate }) => {
  const {
    mode,
    isCapturing,
    nativeLoopbackActive,
    loopbackBackend,
    activeInputDeviceId,
    selectedLoopbackDeviceId,
    loopbackSources,
    inputGain,
    droppedFrames,
    bufferOccupancyPct,
    blockedByFeedback,
    environment,
    isScanningEnv,
    availableInputDevices,
    inputLevels,
    latencyMs,
    sampleRate,
    errorMessage,
    feedbackRisk,
    scanEnvironment,
    loadInputDevices,
    setMode,
    setInputDeviceId,
    setSelectedLoopbackDeviceId,
    setInputGain,
    startCapture,
    stopCapture,
    emergencyStopCapture,
    updateTelemetry,
    openSoundSettings,
    openAppMixer,
    openVirtualCableDownload,
  } = useSystemAudioStore(
    useShallow((s) => ({
      mode: s.mode,
      isCapturing: s.isCapturing,
      nativeLoopbackActive: s.nativeLoopbackActive,
      loopbackBackend: s.loopbackBackend,
      activeInputDeviceId: s.activeInputDeviceId,
      selectedLoopbackDeviceId: s.selectedLoopbackDeviceId,
      loopbackSources: s.loopbackSources,
      inputGain: s.inputGain,
      droppedFrames: s.droppedFrames,
      bufferOccupancyPct: s.bufferOccupancyPct,
      blockedByFeedback: s.blockedByFeedback,
      environment: s.environment,
      isScanningEnv: s.isScanningEnv,
      availableInputDevices: s.availableInputDevices,
      inputLevels: s.inputLevels,
      latencyMs: s.latencyMs,
      sampleRate: s.sampleRate,
      errorMessage: s.errorMessage,
      feedbackRisk: s.feedbackRisk,
      scanEnvironment: s.scanEnvironment,
      loadInputDevices: s.loadInputDevices,
      setMode: s.setMode,
      setInputDeviceId: s.setInputDeviceId,
      setSelectedLoopbackDeviceId: s.setSelectedLoopbackDeviceId,
      setInputGain: s.setInputGain,
      startCapture: s.startCapture,
      stopCapture: s.stopCapture,
      emergencyStopCapture: s.emergencyStopCapture,
      updateTelemetry: s.updateTelemetry,
      openSoundSettings: s.openSoundSettings,
      openAppMixer: s.openAppMixer,
      openVirtualCableDownload: s.openVirtualCableDownload,
    }))
  );

  const { outputs, primaryDeviceId } = useDeviceStore(
    useShallow((s) => ({ outputs: s.outputs, primaryDeviceId: s.primaryDeviceId }))
  );
  const {
    spatialMode,
    masterPreset
  } = useAudioStore(useShallow(s => ({
    spatialMode: s.spatialMode,
    masterPreset: s.masterPreset
  })));

  const primaryDevice = outputs.find((o) => o.deviceId === primaryDeviceId) || outputs[0];
  const primaryOutputLabel = primaryDevice?.label || 'Default Output Speakers';

  // Initial scan and device load
  useEffect(() => {
    scanEnvironment();
    loadInputDevices();
  }, [scanEnvironment, loadInputDevices]);

  // Polling for VU meter telemetry only when actively capturing system audio and app visible
  useEffect(() => {
    if (!isCapturing) return;
    const timer = setInterval(() => {
      if (!isAppFocused() || document.hidden) return;
      updateTelemetry();
    }, 250);
    return () => clearInterval(timer);
  }, [isCapturing, updateTelemetry]);

  const handleToggleCapture = async () => {
    if (isCapturing) {
      stopCapture();
    } else {
      await startCapture(primaryOutputLabel);
    }
  };

  // VU meter percentage calculation (0 to 100%)
  const leftPct = Math.min(100, Math.round(inputLevels.leftRms * 100));
  const rightPct = Math.min(100, Math.round(inputLevels.rightRms * 100));
  const peakDb = inputLevels.peak > 0.0001 ? (20 * Math.log10(inputLevels.peak)).toFixed(1) : '-inf';

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto overflow-y-auto h-full select-none pb-24">
      {/* Top Header */}
      <div
        className="p-6 rounded-2xl border relative overflow-hidden shadow-xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          backdropFilter: 'blur(var(--glass-blur))',
        }}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xl sm:text-2xl font-black font-mono tracking-tight" style={{ color: 'var(--text-main)' }}>
                SYSTEM AUDIO INTEGRATION
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                PHASE 4 ACTIVE
              </span>
              {isCapturing && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center gap-1.5 animate-pulse">
                  <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                  LIVE CAPTURE ENGAGED
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm" style={{ color: 'var(--text-muted)' }}>
              Route Windows apps (Spotify, Chrome, Games) through the 120Hz crossover & 8D HRTF spatial engine with zero latency
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => openSoundSettings()}
              className="px-3 py-2 rounded-xl text-xs font-mono font-bold border flex items-center gap-1.5 transition-all hover:border-cyan-400 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-main)',
              }}
              title="Open Windows Sound Settings"
            >
              <ExternalLink className="w-3.5 h-3.5 text-cyan-400" />
              <span>Sound Settings</span>
            </button>

            <button
              onClick={() => openAppMixer()}
              className="px-3 py-2 rounded-xl text-xs font-mono font-bold border flex items-center gap-1.5 transition-all hover:border-indigo-400 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-main)',
              }}
              title="Open Windows App Volume & Device Preferences"
            >
              <Sliders className="w-3.5 h-3.5 text-indigo-400" />
              <span>App Volume Mixer</span>
            </button>
          </div>
        </div>
      </div>

      {/* Windows Environment Detection Banner */}
      <div
        className="p-5 rounded-2xl border shadow-lg"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center border ${
                environment?.hasVirtualCable
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-400'
              }`}
            >
              {environment?.hasVirtualCable ? <CheckCircle2 className="w-6 h-6" /> : <AlertTriangle className="w-6 h-6" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold font-mono uppercase tracking-tight text-white">
                  Windows Audio Driver Status:
                </h3>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                    environment?.hasVirtualCable
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  }`}
                >
                  {isScanningEnv
                    ? 'Scanning WMI...'
                    : environment?.hasVirtualCable
                    ? `${environment.detectedDrivers.join(', ')} Ready`
                    : 'No Virtual Driver Found'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {environment?.hasVirtualCable
                  ? 'Virtual audio cable detected on Windows. Isolated per-app routing is fully enabled.'
                  : 'Direct Windows WASAPI Loopback mode is available right now. For per-app isolation (e.g. Spotify only), download VB-Cable.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                scanEnvironment();
                loadInputDevices();
              }}
              disabled={isScanningEnv}
              className="px-3 py-1.5 rounded-xl text-xs font-mono font-bold border border-white/10 bg-black/30 hover:border-cyan-400 text-slate-300 hover:text-white flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isScanningEnv ? 'animate-spin' : ''}`} />
              <span>Rescan Drivers</span>
            </button>

            {!environment?.hasVirtualCable && (
              <button
                onClick={() => openVirtualCableDownload()}
                className="px-3 py-1.5 rounded-xl text-xs font-mono font-bold border border-amber-500/40 bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 flex items-center gap-1.5 transition-all cursor-pointer shadow-md"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Get VB-Cable (Free)</span>
              </button>
            )}
          </div>
        </div>

        {/* Mode Selector Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          {/* Card 1: Virtual Cable Studio Mode */}
          <div
            onClick={() => setMode('virtual-cable')}
            className={`p-4 rounded-xl border cursor-pointer transition-all ${
              mode === 'virtual-cable'
                ? 'border-cyan-500/60 bg-cyan-950/20 shadow-[0_0_20px_rgba(6,182,212,0.15)]'
                : 'border-white/10 bg-black/20 hover:border-white/20'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Cable className={`w-4 h-4 ${mode === 'virtual-cable' ? 'text-cyan-400' : 'text-slate-400'}`} />
                <span className="text-xs font-mono font-bold text-white uppercase tracking-wider">
                  Method 1: Virtual Cable Studio Mode
                </span>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 font-bold">
                RECOMMENDED
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed mb-3">
              Route specific media apps (Spotify, Chrome, YouTube, VLC, Games) to <strong className="text-cyan-300">CABLE Input</strong> in Windows App Volume Mixer.
              Keeps Windows notifications from blasting your speakers.
            </p>
            <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
              <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              <span>48 kHz 24-bit • Direct WASAPI Endpoint • Zero Resampling</span>
            </div>
          </div>

          {/* Card 2: Windows WASAPI Loopback Mode */}
          <div
            onClick={() => setMode('wasapi-loopback')}
            className={`p-4 rounded-xl border cursor-pointer transition-all ${
              mode === 'wasapi-loopback'
                ? 'border-indigo-500/60 bg-indigo-950/20 shadow-[0_0_20px_rgba(99,102,241,0.15)]'
                : 'border-white/10 bg-black/20 hover:border-white/20'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Laptop className={`w-4 h-4 ${mode === 'wasapi-loopback' ? 'text-indigo-400' : 'text-slate-400'}`} />
                <span className="text-xs font-mono font-bold text-white uppercase tracking-wider">
                  Method 2: Direct WASAPI Loopback
                </span>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-bold">
                NO DRIVER REQUIRED
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed mb-3">
              Captures Windows system master playback directly via native PyAudioWPatch WASAPI Loopback (zero screen/video capture).
              Dormant (0% CPU) when disabled.
            </p>
            <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
              <span className="w-2 h-2 rounded-full bg-cyan-400"></span>
              <span>Native PyAudioWPatch WASAPI • Zero Driver Setup</span>
            </div>
          </div>
        </div>
      </div>

      {/* Feedback Hazard Warning Banner */}
      {feedbackRisk.hasRisk && (
        <div className="p-4 rounded-xl border border-red-500/40 bg-red-950/30 flex items-start gap-3 text-red-200">
          <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div className="flex-1 text-xs">
            <span className="font-bold font-mono uppercase tracking-wider block text-red-300 mb-1">
              Feedback Loop Safety Interlock Engaged
            </span>
            <p>{feedbackRisk.reason}</p>
          </div>
        </div>
      )}

      {/* Error Message */}
      {errorMessage && (
        <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-950/30 flex items-start gap-3 text-amber-200">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="flex-1 text-xs">
            <span className="font-bold font-mono uppercase tracking-wider block text-amber-300 mb-1">
              Routing Diagnostic Notice
            </span>
            <p>{errorMessage}</p>
          </div>
        </div>
      )}

      {/* Live Routing Patchbay & Stereo VU Level Meter */}
      <div
        className="p-6 rounded-2xl border shadow-xl relative"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center justify-between pb-4 border-b border-white/10 mb-6">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-bold font-mono uppercase tracking-wider text-white">
              Live Audio Routing Patchbay & Signal Telemetry
            </h3>
          </div>

          <div className="flex items-center flex-wrap gap-2 font-mono text-xs">
            <span className="px-2 py-0.5 rounded bg-black/40 border border-white/10 text-slate-300">
              Backend: <strong className="text-white">{isCapturing ? loopbackBackend : 'Dormant'}</strong>
            </span>
            <span className="px-2 py-0.5 rounded bg-black/40 border border-white/10 text-slate-300">
              Latency: <strong className="text-cyan-300">{isCapturing ? `${latencyMs} ms` : '0 ms'}</strong>
            </span>
            <span className="px-2 py-0.5 rounded bg-black/40 border border-white/10 text-slate-300">
              Rate: <strong className="text-emerald-300">{sampleRate} Hz</strong>
            </span>
            {nativeLoopbackActive && (
              <>
                <span className="px-2 py-0.5 rounded bg-black/40 border border-white/10 text-slate-300">
                  Buffer: <strong className="text-cyan-300">{bufferOccupancyPct.toFixed(0)}%</strong>
                </span>
                <span className="px-2 py-0.5 rounded bg-black/40 border border-white/10 text-slate-300">
                  Drops: <strong className={droppedFrames > 0 ? 'text-amber-300' : 'text-emerald-300'}>{droppedFrames}</strong>
                </span>
              </>
            )}
          </div>
        </div>

        {/* 3-Stage Patchbay Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-center">
          {/* Node 1: Input Source Selection */}
          <div className="p-4 rounded-xl bg-black/30 border border-white/10 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono font-bold text-cyan-400 uppercase tracking-wider">
                1. Input Source
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-300">
                {mode === 'virtual-cable' ? 'Virtual Device' : 'WASAPI Loopback'}
              </span>
            </div>

            {mode === 'virtual-cable' ? (
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono text-slate-400 uppercase">
                  Select Audio Input Endpoint:
                </label>
                <select
                  value={activeInputDeviceId}
                  onChange={(e) => setInputDeviceId(e.target.value)}
                  className="w-full text-xs font-mono p-2 rounded-lg bg-black/60 border border-white/20 text-white focus:border-cyan-400 focus:outline-none cursor-pointer"
                >
                  <option value="default">Default Audio Input Device</option>
                  {availableInputDevices.map((dev) => (
                    <option key={dev.deviceId} value={dev.deviceId}>
                      {dev.label || `Device ${dev.deviceId.slice(0, 8)}`}
                    </option>
                  ))}
                </select>
                <div className="text-[10px] text-slate-400 mt-1">
                  Choose <span className="text-cyan-300 font-bold">CABLE Output (VB-Audio)</span> as input.
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <label className="text-[10px] font-mono text-slate-400 uppercase block">
                  Select WASAPI Loopback Endpoint ({loopbackSources.length} found):
                </label>
                <select
                  value={selectedLoopbackDeviceId ?? ''}
                  onChange={(e) => setSelectedLoopbackDeviceId(e.target.value ? Number(e.target.value) : null)}
                  className="w-full text-xs font-mono p-2 rounded-lg bg-black/60 border border-white/20 text-white focus:border-cyan-400 focus:outline-none cursor-pointer"
                >
                  {loopbackSources.length === 0 ? (
                    <option value="">Scanning Windows WASAPI Loopback devices...</option>
                  ) : (
                    loopbackSources.map((dev) => (
                      <option key={dev.id} value={dev.id}>
                        {dev.name} ({Math.round(dev.sampleRate / 1000)} kHz){dev.isDefaultOutput ? ' ★ Default' : ''}
                      </option>
                    ))
                  )}
                </select>
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-300 pt-1">
                  <span>Input Gain:</span>
                  <input
                    type="range"
                    min="0"
                    max="2"
                    step="0.05"
                    value={inputGain}
                    onChange={(e) => setInputGain(parseFloat(e.target.value))}
                    className="flex-1 accent-cyan-400 cursor-pointer"
                  />
                  <span className="text-cyan-300 font-bold w-10 text-right">{Math.round(inputGain * 100)}%</span>
                </div>
                {blockedByFeedback && (
                  <div className="text-[10px] text-rose-300 font-mono">
                    Feedback guard active: select a different speaker output than this loopback source.
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Node 2: Live Signal Processing & VU Meter */}
          <div className="p-4 rounded-xl bg-black/30 border border-cyan-500/30 flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>2. Spatial DSP Engine</span>
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                Preset: <strong className="text-cyan-300">{masterPreset}</strong>
              </span>
            </div>

            {/* Stereo VU Meter */}
            <div className="space-y-2 p-3 rounded-lg bg-black/60 border border-white/10">
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>STEREO INPUT VU</span>
                <span>Peak: <strong className={inputLevels.peak > 0.9 ? 'text-red-400' : 'text-emerald-400'}>{peakDb} dB</strong></span>
              </div>

              {/* Left Channel */}
              <div className="space-y-0.5">
                <div className="flex items-center justify-between text-[9px] font-mono text-slate-500">
                  <span>L</span>
                  <span>{leftPct}%</span>
                </div>
                <div className="h-2 rounded bg-slate-800 overflow-hidden relative">
                  <div
                    className="h-full transition-all duration-75 rounded"
                    style={{
                      width: `${leftPct}%`,
                      background: leftPct > 85 ? 'linear-gradient(90deg, #10b981 60%, #f59e0b 80%, #ef4444 100%)' : '#10b981',
                    }}
                  />
                </div>
              </div>

              {/* Right Channel */}
              <div className="space-y-0.5">
                <div className="flex items-center justify-between text-[9px] font-mono text-slate-500">
                  <span>R</span>
                  <span>{rightPct}%</span>
                </div>
                <div className="h-2 rounded bg-slate-800 overflow-hidden relative">
                  <div
                    className="h-full transition-all duration-75 rounded"
                    style={{
                      width: `${rightPct}%`,
                      background: rightPct > 85 ? 'linear-gradient(90deg, #10b981 60%, #f59e0b 80%, #ef4444 100%)' : '#10b981',
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="text-[10px] font-mono text-slate-400 flex items-center justify-between">
              <span>Spatial Mode: <strong className="text-cyan-300">{spatialMode}</strong></span>
              <span>120Hz Sony Crossover Active</span>
            </div>
          </div>

          {/* Node 3: Output Destination Hardware */}
          <div className="p-4 rounded-xl bg-black/30 border border-white/10 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono font-bold text-indigo-400 uppercase tracking-wider">
                3. Physical Output
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-300">
                setSinkId Locked
              </span>
            </div>

            <div className="p-3 rounded-lg bg-black/60 border border-white/10">
              <div className="flex items-center gap-2 mb-1">
                <Volume2 className="w-4 h-4 text-cyan-400" />
                <span className="text-xs font-mono font-bold text-white truncate">
                  {primaryOutputLabel}
                </span>
              </div>
              <div className="text-[10px] font-mono text-slate-400 mt-1">
                Sony SA-D40 5.1 Hybrid / Mivi Soundbar
              </div>
            </div>

            {onNavigate && (
              <button
                onClick={() => onNavigate('devices')}
                className="w-full text-center text-xs font-mono text-cyan-400 hover:text-cyan-300 hover:underline cursor-pointer block"
              >
                Switch Output in Device Manager &rarr;
              </button>
            )}
          </div>
        </div>

        {/* Big Start / Stop Capture Button */}
        <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-4">
          <button
            onClick={handleToggleCapture}
            className={`w-full sm:w-auto px-8 py-3.5 rounded-2xl font-mono font-extrabold text-sm flex items-center justify-center gap-2.5 transition-all shadow-xl cursor-pointer ${
              isCapturing
                ? 'bg-red-500/20 text-red-300 border border-red-500/40 hover:bg-red-500/30 shadow-[0_0_25px_rgba(239,68,68,0.25)]'
                : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400 hover:scale-[1.02] active:scale-95 shadow-[0_0_25px_rgba(6,182,212,0.35)]'
            }`}
          >
            {isCapturing ? (
              <>
                <Square className="w-4 h-4 fill-current" />
                <span>STOP LIVE CAPTURE</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current ml-0.5" />
                <span>START LIVE SYSTEM AUDIO</span>
              </>
            )}
          </button>

          {isCapturing && (
            <button
              onClick={emergencyStopCapture}
              className="px-5 py-3.5 rounded-2xl font-mono font-bold text-xs bg-rose-600/30 text-rose-200 border border-rose-500/50 hover:bg-rose-600/50 transition-all cursor-pointer"
              title="Immediately tear down loopback audio capture and mute input bus"
            >
              EMERGENCY STOP
            </button>
          )}
        </div>
      </div>

      {/* 3-Step Illustrated Setup Walkthrough */}
      <div
        className="p-6 rounded-2xl border shadow-lg"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <h4 className="text-xs font-mono font-bold text-slate-400 uppercase tracking-wider mb-4">
          3-Step Windows Audio Routing Guide
        </h4>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-black/25 border border-white/10 space-y-2">
            <div className="w-6 h-6 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-mono font-black text-xs flex items-center justify-center">
              1
            </div>
            <div className="text-xs font-mono font-bold text-white">Route Media to Cable</div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Open <strong className="text-slate-200">App Volume & Device Preferences</strong> and set your browser or Spotify output to <strong className="text-cyan-300">CABLE Input (VB-Audio)</strong>. Or select WASAPI Loopback to capture all PC audio.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-black/25 border border-white/10 space-y-2">
            <div className="w-6 h-6 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 font-mono font-black text-xs flex items-center justify-center">
              2
            </div>
            <div className="text-xs font-mono font-bold text-white">Engage Live Audio Engine</div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Click <strong className="text-emerald-300">Start Live System Audio</strong> above. The 60 FPS VU meter will immediately respond to incoming music or game sound.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-black/25 border border-white/10 space-y-2">
            <div className="w-6 h-6 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/40 font-mono font-black text-xs flex items-center justify-center">
              3
            </div>
            <div className="text-xs font-mono font-bold text-white">Enjoy 3D Virtual Spatial Sound</div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Your audio now flows through the 120Hz sub-bass crossover, Haas rear soundstage, and 8D orbital positioning before reaching your physical speakers.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
