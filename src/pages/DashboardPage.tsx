import { useShallow } from 'zustand/react/shallow';
import React, { useState, useEffect } from 'react';
import {
  Volume2,
  Box,
  Speaker,
  Activity,
  ArrowRight,
  ShieldCheck,
  Sparkles,
  Play,
  Pause,
  CheckCircle2,
  Sliders,
  Disc,
  Check,
  Waves,
  Radio,
  Layers,
} from 'lucide-react';
import { useRoomStore } from '../stores/roomStore';
import { useDeviceStore } from '../stores/deviceStore';
import { useAudioStore } from '../stores/audioStore';
import { useSystemAudioStore } from '../stores/systemAudioStore';
import { useMultiSpeakerStore } from '../stores/multiSpeakerStore';
import { useCalibrationStore } from '../stores/calibrationStore';
import { calculateRoomModes } from '../types/room';
import { audioEngine } from '../audio/AudioEngine';
import { isAppFocused } from '../utils/windowFocus';

interface DashboardPageProps {
  onNavigate: (page: string) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ onNavigate }) => {
  const { dimensions, entities, preset } = useRoomStore(
    useShallow((s) => ({ dimensions: s.dimensions, entities: s.entities, preset: s.preset }))
  );
  const { outputs, primaryDeviceId, secondaryDeviceId, playPingTest, testingDeviceId } = useDeviceStore(
    useShallow((s) => ({
      outputs: s.outputs,
      primaryDeviceId: s.primaryDeviceId,
      secondaryDeviceId: s.secondaryDeviceId,
      playPingTest: s.playPingTest,
      testingDeviceId: s.testingDeviceId,
    }))
  );
  const { isCapturing, mode, latencyMs } = useSystemAudioStore(
    useShallow((s) => ({ isCapturing: s.isCapturing, mode: s.mode, latencyMs: s.latencyMs }))
  );
  const { isEnabled: isMultiSpeakerEnabled, primaryDelayMs, secondaryRole } = useMultiSpeakerStore(
    useShallow((s) => ({
      isEnabled: s.isEnabled,
      primaryDelayMs: s.primaryDelayMs,
      secondaryRole: s.secondaryRole,
    }))
  );
  const { profiles } = useCalibrationStore(useShallow((s) => ({ profiles: s.profiles })));
  const {
    masterPreset,
    playlist,
    currentTrackIndex,
    isPlaying,
    togglePlay,
    isEqEnabled,
    smartBassEnabled,
    trebleEnabled,
    vocalEnabled,
    stereoEnabled,
    compressorEnabled,
    limiterEnabled,
    loadRoomDefaults,
    spatialMode,
    surroundEnabled,
    reverbEnabled,
    eightDParams,
    resetSurroundRoomDefaults
  } = useAudioStore(useShallow(s => ({
    masterPreset: s.masterPreset,
    playlist: s.playlist,
    currentTrackIndex: s.currentTrackIndex,
    isPlaying: s.isPlaying,
    togglePlay: s.togglePlay,
    isEqEnabled: s.isEqEnabled,
    smartBassEnabled: s.smartBassEnabled,
    trebleEnabled: s.trebleEnabled,
    vocalEnabled: s.vocalEnabled,
    stereoEnabled: s.stereoEnabled,
    compressorEnabled: s.compressorEnabled,
    limiterEnabled: s.limiterEnabled,
    loadRoomDefaults: s.loadRoomDefaults,
    spatialMode: s.spatialMode,
    surroundEnabled: s.surroundEnabled,
    reverbEnabled: s.reverbEnabled,
    eightDParams: s.eightDParams,
    resetSurroundRoomDefaults: s.resetSurroundRoomDefaults
  })));

  const [limiterStatus, setLimiterStatus] = useState({ isLimiting: false, reductionDb: 0 });
  const [appliedDefaultsFeedback, setAppliedDefaultsFeedback] = useState(false);

  // Poll limiter telemetry only when active
  useEffect(() => {
    if (!limiterEnabled) {
      setLimiterStatus({ isLimiting: false, reductionDb: 0 });
      return;
    }
    const timer = setInterval(() => {
      if (!isAppFocused() || document.hidden) return;
      const status = audioEngine.getLimiterReduction();
      setLimiterStatus((prev) => {
        if (prev.isLimiting === status.isLimiting && Math.abs(prev.reductionDb - status.reductionDb) < 0.2) {
          return prev;
        }
        return status;
      });
    }, 250);
    return () => clearInterval(timer);
  }, [limiterEnabled]);

  const modes = calculateRoomModes(dimensions.length, dimensions.width);
  const primaryDevice = outputs.find((o) => o.deviceId === primaryDeviceId) || outputs[0];
  const secondaryDevice = outputs.find((o) => o.deviceId === secondaryDeviceId);

  const roomArea = Number((dimensions.length * dimensions.width).toFixed(2));
  const roomVolume = Number((dimensions.length * dimensions.width * dimensions.height).toFixed(2));

  const currentTrack = playlist[currentTrackIndex];

  const activeDspNodesCount = [
    isEqEnabled,
    smartBassEnabled,
    trebleEnabled,
    vocalEnabled,
    stereoEnabled,
    surroundEnabled,
    reverbEnabled,
    eightDParams.enabled,
    compressorEnabled,
    limiterEnabled,
  ].filter(Boolean).length;

  const handleApplyDefaults = () => {
    loadRoomDefaults();
    resetSurroundRoomDefaults();
    setAppliedDefaultsFeedback(true);
    setTimeout(() => setAppliedDefaultsFeedback(false), 2000);
  };

  // Recommended room audio defaults for 3.8m x 2.97m room acoustics
  const recommendedAudioDefaults = [
    { label: 'Bass EQ', value: '15%', note: 'Prevents 45Hz/58Hz room mode boom' },
    { label: 'Sub-Bass', value: '10%', note: 'Clean low-end without wall rattle' },
    { label: 'Mid-Bass', value: '15%', note: 'Warm chest punch around 120-250Hz' },
    { label: 'Bass Punch', value: '20%', note: 'Tight transient kick response' },
    { label: 'Stereo Width', value: '110%', note: 'Gentle side-channel enhancement' },
    { label: 'Virtual Spatial', value: '15%', note: 'Acoustically matched room dimension expansion' },
    { label: 'Room Reverb', value: '5%', note: 'Subtle early reflections without muddying lyrics' },
    { label: 'Center Focus', value: '70%', note: 'Locks vocal presence directly to soundbar center' },
  ];

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto overflow-y-auto h-full select-none pb-24">
      {/* Top Banner / System Welcome */}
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
                ACOUSTIC SYSTEM OVERVIEW
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                PHASES 1–5 ACTIVE
              </span>
            </div>
            <p className="text-xs sm:text-sm" style={{ color: 'var(--text-muted)' }}>
              Virtual Spatial Audio & Multi-Speaker Acoustic Matrix • System Audio Loopback • 9-Step Calibration
            </p>
          </div>

          {/* Quick Jump Buttons */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => onNavigate('multi-speaker')}
              className={`px-3.5 py-2 rounded-xl text-xs font-mono font-bold border flex items-center gap-1.5 transition-all cursor-pointer shadow-md hover:scale-[1.02] active:scale-95 ${
                isMultiSpeakerEnabled
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 shadow-[0_0_12px_rgba(245,158,11,0.25)]'
                  : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-main)] hover:border-amber-400'
              }`}
            >
              <Layers className="w-4 h-4 text-amber-400" />
              <span>Multi-Speaker</span>
            </button>

            <button
              onClick={() => onNavigate('calibration')}
              className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold border flex items-center gap-1.5 transition-all hover:border-cyan-400 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-main)',
              }}
            >
              <Activity className="w-4 h-4 text-cyan-400" />
              <span>{profiles.length > 0 ? `Calibration (${profiles.length})` : 'Calibration Wizard'}</span>
            </button>

            <button
              onClick={() => onNavigate('system-audio')}
              className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold border flex items-center gap-1.5 transition-all cursor-pointer shadow-md hover:scale-[1.02] active:scale-95"
              style={{
                backgroundColor: isCapturing ? 'rgba(16, 185, 129, 0.2)' : 'var(--accent-primary)',
                borderColor: isCapturing ? 'rgba(16, 185, 129, 0.4)' : 'var(--accent-primary)',
                color: isCapturing ? '#34d399' : 'var(--bg-base)',
              }}
            >
              <Radio className="w-4 h-4" />
              <span>{isCapturing ? 'System Audio: LIVE' : 'System Audio'}</span>
              <ArrowRight className="w-3.5 h-3.5 ml-0.5" />
            </button>

            <button
              onClick={() => onNavigate('spatial')}
              className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold border flex items-center gap-1.5 transition-all hover:border-cyan-400 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-main)',
              }}
            >
              <Waves className="w-4 h-4 text-cyan-400" />
              <span>Spatial Audio</span>
            </button>

            <button
              onClick={() => onNavigate('studio')}
              className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold border flex items-center gap-1.5 transition-all hover:border-cyan-400 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-main)',
              }}
            >
              <Sliders className="w-4 h-4 text-cyan-400" />
              <span>Studio EQ</span>
            </button>

            <button
              onClick={() => onNavigate('player')}
              className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold border flex items-center gap-1.5 transition-all hover:border-cyan-400 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-main)',
              }}
            >
              <Disc className="w-4 h-4 text-cyan-400" />
              <span>Music Player</span>
            </button>

            <button
              onClick={() => onNavigate('room')}
              className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold border flex items-center gap-1.5 transition-all hover:border-indigo-400 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-main)',
              }}
            >
              <Box className="w-4 h-4 text-indigo-400" />
              <span>3D Room</span>
            </button>

            <button
              onClick={() => onNavigate('devices')}
              className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold border flex items-center gap-1.5 transition-all hover:border-cyan-400 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-main)',
              }}
            >
              <Speaker className="w-4 h-4 text-cyan-400" />
              <span>Devices</span>
            </button>
          </div>
        </div>
      </div>

      {/* Real-time DSP & Media Status Cards (Phases 2 & 4) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Live Card 1: Master Audio Preset */}
        <div
          className="p-5 rounded-2xl border flex flex-col justify-between shadow-lg"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-cyan-400" />
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-cyan-400">
                  Active Master Preset
                </span>
              </div>
              <button
                onClick={() => onNavigate('studio')}
                className="text-[11px] font-mono text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
              >
                <span>Customize</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-black/30 border border-cyan-500/20 mb-2.5 flex items-center justify-between">
              <div>
                <div className="text-[10px] font-mono text-cyan-400 font-bold uppercase tracking-wider">
                  Profile Mode
                </div>
                <div className="text-lg font-black font-mono text-white mt-0.5 tracking-tight">
                  {masterPreset}
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                DSP LOCKED
              </span>
            </div>

            <div className="p-3 rounded-xl bg-black/20 border border-white/10 space-y-1.5 text-xs font-mono">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Spatial Profile:</span>
                <span className="font-bold text-cyan-300">{spatialMode}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">8D HRTF Orbit:</span>
                <span className={`font-bold ${eightDParams.enabled ? 'text-purple-300' : 'text-slate-500'}`}>
                  {eightDParams.enabled ? `Active (${eightDParams.pattern})` : 'Standby'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">10-Band EQ State:</span>
                <span className={`font-bold ${isEqEnabled ? 'text-emerald-400' : 'text-slate-500'}`}>
                  {isEqEnabled ? 'Active (Filtered)' : 'Bypassed'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Active DSP Modules:</span>
                <span className="font-bold text-white">{activeDspNodesCount} of 10 Engaged</span>
              </div>
            </div>
          </div>
        </div>

        {/* Live Card 2: Current Track & Music Player */}
        <div
          className="p-5 rounded-2xl border flex flex-col justify-between shadow-lg"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Disc className="w-4 h-4 text-purple-400" />
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-purple-400">
                  Audio Playback
                </span>
              </div>
              <button
                onClick={() => onNavigate('player')}
                className="text-[11px] font-mono text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
              >
                <span>Visualizer</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-black/30 border border-purple-500/20 mb-2.5 flex items-center gap-3">
              <div className="w-11 h-11 rounded-lg bg-purple-950/40 border border-purple-500/30 flex items-center justify-center shrink-0 overflow-hidden">
                {currentTrack?.coverArtUrl ? (
                  <img src={currentTrack.coverArtUrl} alt="Cover" className="w-full h-full object-cover" />
                ) : (
                  <Disc className={`w-6 h-6 text-purple-400 ${isPlaying ? 'animate-spin' : ''}`} style={{ animationDuration: '3s' }} />
                )}
              </div>
              <div className="truncate flex-1">
                <div className="text-xs font-mono font-bold text-white truncate">
                  {currentTrack ? currentTrack.title : 'No Track Loaded'}
                </div>
                <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                  {currentTrack ? `${currentTrack.artist} • ${currentTrack.album}` : 'Drop files in Music Player'}
                </div>
              </div>
              {currentTrack && (
                <button
                  onClick={togglePlay}
                  className="p-2 rounded-full bg-purple-500/20 border border-purple-500/40 text-purple-300 hover:scale-105 cursor-pointer shrink-0"
                  title={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                </button>
              )}
            </div>

            <div className="p-3 rounded-xl bg-black/20 border border-white/10 space-y-1.5 text-xs font-mono">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Playlist Queue:</span>
                <span className="font-bold text-white">{playlist.length} {playlist.length === 1 ? 'Track' : 'Tracks'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Stream Transport:</span>
                <span className={`font-bold ${isPlaying ? 'text-emerald-400' : 'text-slate-500'}`}>
                  {isPlaying ? 'Streaming at 48kHz' : 'Idle'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Engine Source:</span>
                <span className="font-bold text-cyan-300">Local Zero-Loss Buffer</span>
              </div>
            </div>
          </div>
        </div>

        {/* Live Card 3: Limiter & Clip-Protection Status */}
        <div
          className="p-5 rounded-2xl border flex flex-col justify-between shadow-lg"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-emerald-400">
                  Master Limiter & Headroom
                </span>
              </div>
              <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                !limiterEnabled
                  ? 'bg-slate-800 text-slate-500 border-slate-700'
                  : limiterStatus.isLimiting
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                  : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
              }`}>
                {!limiterEnabled ? 'DISABLED' : limiterStatus.isLimiting ? 'ATTENUATING' : 'TRANSPARENT'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-center font-mono my-2">
              <div className="p-3 rounded-xl bg-black/30 border border-white/10">
                <div className="text-[9px] text-slate-400 font-bold uppercase">True-Peak Ceiling</div>
                <div className="text-lg font-black text-cyan-400 mt-0.5">-1.0 dBFS</div>
                <div className="text-[8.5px] text-slate-400 mt-1">Inter-Sample Safe</div>
              </div>
              <div className="p-3 rounded-xl bg-black/30 border border-white/10">
                <div className="text-[9px] text-slate-400 font-bold uppercase">Limiter Reduction</div>
                <div className={`text-lg font-black mt-0.5 ${limiterStatus.reductionDb > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {limiterStatus.reductionDb > 0 ? `-${limiterStatus.reductionDb} dB` : '0.0 dB'}
                </div>
                <div className="text-[8.5px] text-slate-400 mt-1">Zero Digital Distortion</div>
              </div>
            </div>

            <p className="text-[11px] leading-relaxed p-3 rounded-xl bg-black/20 border border-white/10 text-slate-300">
              <span className="font-bold text-emerald-300">Safety Guard: </span>
              A 20:1 brickwall limiter with 1ms attack guarantees your Sony SA-D40 satellites and Mivi soundbar never clip even at extreme volume levels.
            </p>
          </div>
        </div>

        {/* Live Card 4: System Audio & Windows Capture (Phase 4) */}
        <div
          className="p-5 rounded-2xl border flex flex-col justify-between shadow-lg"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-cyan-400" />
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-cyan-400">
                  System Audio Stream
                </span>
              </div>
              <button
                onClick={() => onNavigate('system-audio')}
                className="text-[11px] font-mono text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
              >
                <span>Patchbay</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-black/30 border border-cyan-500/20 mb-2.5 flex items-center justify-between">
              <div>
                <div className="text-[10px] font-mono text-cyan-400 font-bold uppercase tracking-wider">
                  Routing State
                </div>
                <div className={`text-base font-black font-mono mt-0.5 tracking-tight ${isCapturing ? 'text-emerald-400' : 'text-slate-400'}`}>
                  {isCapturing ? 'LIVE CAPTURE' : 'STANDBY'}
                </div>
              </div>
              <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                isCapturing
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30 animate-pulse'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}>
                {isCapturing ? 'STREAMING' : 'IDLE'}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-black/20 border border-white/10 space-y-1.5 text-xs font-mono">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Capture Mode:</span>
                <span className="font-bold text-cyan-300">
                  {mode === 'virtual-cable' ? 'VB-Cable (Per-App)' : 'WASAPI Loopback'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Buffer Latency:</span>
                <span className="font-bold text-white">~{latencyMs} ms (48 kHz)</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">DSP Routing:</span>
                <span className="font-bold text-emerald-400">120Hz Crossover Active</span>
              </div>
            </div>
          </div>

          <button
            onClick={() => onNavigate('system-audio')}
            className="mt-3 w-full py-2 rounded-xl text-xs font-mono font-bold border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 transition-all cursor-pointer flex items-center justify-center gap-1.5"
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Open System Audio Studio</span>
          </button>
        </div>
      </div>

      {/* Grid: 3 Foundation Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Card 1: Active Output Hardware Devices */}
        <div
          className="p-5 rounded-2xl border flex flex-col justify-between shadow-lg"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-cyan-400" />
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-cyan-400">
                  Audio Hardware
                </span>
              </div>
              <button
                onClick={() => onNavigate('devices')}
                className="text-[11px] font-mono text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
              >
                <span>Manage</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            {/* Primary Device Summary */}
            <div className="p-3 rounded-xl bg-black/30 border border-white/10 mb-2.5">
              <div className="flex items-center justify-between text-[10px] font-mono mb-1">
                <span className="text-emerald-400 font-bold uppercase">Primary Master</span>
                <span className="text-slate-400 font-bold">48.0 kHz 24-bit</span>
              </div>
              <div className="text-xs font-mono font-bold truncate text-white">
                {primaryDevice?.label || 'Default System Output'}
              </div>
              <div className="flex items-center justify-between mt-2 pt-2 border-t border-white/10">
                <span className="text-[10px] text-slate-400">Sony SA-D40 5.1 Hybrid</span>
                <button
                  onClick={() => primaryDevice && playPingTest(primaryDevice.deviceId, 'high')}
                  className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/30 cursor-pointer flex items-center gap-1"
                >
                  <Play className="w-2.5 h-2.5" />
                  <span>{testingDeviceId === primaryDevice?.deviceId ? 'Testing...' : 'Ping Test'}</span>
                </button>
              </div>
            </div>

            {/* Secondary Device Summary */}
            <div className="p-3 rounded-xl bg-black/30 border border-white/10">
              <div className="flex items-center justify-between text-[10px] font-mono mb-1">
                <span className="text-indigo-400 font-bold uppercase">
                  {isMultiSpeakerEnabled ? 'Multi-Speaker Branch 2' : 'Secondary Auxiliary'}
                </span>
                <span className="text-slate-400 font-bold">
                  {isMultiSpeakerEnabled ? `${primaryDelayMs}ms Sync Delay` : 'Experimental'}
                </span>
              </div>
              <div className="text-xs font-mono font-bold truncate text-white">
                {secondaryDevice ? secondaryDevice.label : 'Mivi Fort S60 Soundbar'}
              </div>
              <div className="flex items-center justify-between mt-2 pt-2 border-t border-white/10">
                <span className="text-[10px] text-slate-400">
                  Role: <strong className="text-cyan-300 capitalize">{secondaryRole.replace('-', ' ')}</strong>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => onNavigate('multi-speaker')}
                    className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 hover:bg-amber-500/30 cursor-pointer"
                  >
                    Sync Setup
                  </button>
                  {secondaryDevice && (
                    <button
                      onClick={() => playPingTest(secondaryDevice.deviceId, 'high')}
                      className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 hover:bg-indigo-500/30 cursor-pointer flex items-center gap-1"
                    >
                      <Play className="w-2.5 h-2.5" />
                      <span>Ping</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: Active Room Profile & Geometry */}
        <div
          className="p-5 rounded-2xl border flex flex-col justify-between shadow-lg"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Box className="w-4 h-4 text-indigo-400" />
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-indigo-400">
                  Room Dimensions
                </span>
              </div>
              <button
                onClick={() => onNavigate('room')}
                className="text-[11px] font-mono text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
              >
                <span>Edit 3D</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center font-mono my-2">
              <div className="p-2.5 rounded-xl bg-black/30 border border-white/10">
                <div className="text-[9px] text-slate-400 font-bold uppercase">Length</div>
                <div className="text-sm font-black text-cyan-400 mt-0.5">{dimensions.length} m</div>
              </div>
              <div className="p-2.5 rounded-xl bg-black/30 border border-white/10">
                <div className="text-[9px] text-slate-400 font-bold uppercase">Width</div>
                <div className="text-sm font-black text-indigo-400 mt-0.5">{dimensions.width} m</div>
              </div>
              <div className="p-2.5 rounded-xl bg-black/30 border border-white/10">
                <div className="text-[9px] text-slate-400 font-bold uppercase">Height</div>
                <div className="text-sm font-black text-purple-400 mt-0.5">{dimensions.height} m</div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-black/20 border border-white/10 space-y-1.5 text-xs font-mono">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Floor Area:</span>
                <span className="font-bold text-white">{roomArea} m²</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Air Volume:</span>
                <span className="font-bold text-white">{roomVolume} m³</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Active Layout Preset:</span>
                <span className="font-bold capitalize text-cyan-300">{preset}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Active Entities:</span>
                <span className="font-bold text-emerald-400">{entities.length} nodes (6 speakers + 1 listener)</span>
              </div>
            </div>
          </div>
        </div>

        {/* Card 3: Computed Room Modes & Resonance */}
        <div
          className="p-5 rounded-2xl border flex flex-col justify-between shadow-lg"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-emerald-400">
                  Room Resonance Modes
                </span>
              </div>
              <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20 font-bold">
                Computed
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-center font-mono my-2">
              <div className="p-3 rounded-xl bg-black/30 border border-emerald-500/20">
                <div className="text-[9px] text-slate-400 font-bold uppercase">Axial Length Mode</div>
                <div className="text-lg font-black text-emerald-400 mt-0.5">{modes.lengthModeHz} Hz</div>
                <div className="text-[8.5px] text-slate-400 mt-1">First Standing Wave</div>
              </div>
              <div className="p-3 rounded-xl bg-black/30 border border-emerald-500/20">
                <div className="text-[9px] text-slate-400 font-bold uppercase">Axial Width Mode</div>
                <div className="text-lg font-black text-emerald-400 mt-0.5">{modes.widthModeHz} Hz</div>
                <div className="text-[8.5px] text-slate-400 mt-1">Cross-Wall Standing Wave</div>
              </div>
            </div>

            <p className="text-[11px] leading-relaxed p-3 rounded-xl bg-black/20 border border-white/10 text-slate-300">
              <span className="font-bold text-emerald-300">Acoustic Insight: </span>
              In your 3.8m × 2.97m space, subwoofers will naturally peak near {modes.lengthModeHz} Hz and {modes.widthModeHz} Hz.
              Our Virtual Spatial DSP engine automatically guards against boomy buildup by keeping sub-bass under +15%.
            </p>
          </div>
        </div>
      </div>

      {/* Recommended Room Audio Defaults (3.8m x 2.97m Acoustics) */}
      <div
        className="p-5 rounded-2xl border shadow-lg"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-white/10 mb-4 gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-bold font-mono uppercase tracking-wider" style={{ color: 'var(--text-main)' }}>
                Recommended Room Audio Defaults (3.8m × 2.97m)
              </h3>
            </div>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Acoustically calibrated parameter baseline for stereo enhancement & virtual surround in this room size
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={handleApplyDefaults}
              className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold border transition-all cursor-pointer flex items-center gap-1.5 shadow-md active:scale-95 ${
                appliedDefaultsFeedback
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 hover:bg-cyan-500/30'
              }`}
            >
              {appliedDefaultsFeedback ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Defaults Loaded into DSP!</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Apply Defaults to DSP</span>
                </>
              )}
            </button>

            <div className="flex items-center gap-1.5 text-[11px] font-mono text-cyan-300 bg-cyan-950/40 px-2.5 py-1 rounded-lg border border-cyan-500/30 hidden sm:flex">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Zero Clipping Guard</span>
            </div>
          </div>
        </div>

        {/* 8 Parameter Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {recommendedAudioDefaults.map((param) => (
            <div
              key={param.label}
              className="p-3 rounded-xl bg-black/25 border border-white/10 flex flex-col justify-between"
            >
              <div>
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                  {param.label}
                </div>
                <div className="text-base font-black font-mono text-cyan-300 mt-0.5">
                  {param.value}
                </div>
              </div>
              <div className="text-[9.5px] text-slate-400 mt-2 border-t border-white/5 pt-1.5 leading-snug">
                {param.note}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Terminology & Regulatory Compliance Card */}
      <div
        className="p-4 rounded-xl border flex items-center justify-between gap-4 text-xs font-mono"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-muted)',
        }}
      >
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>
            Compliant Acoustic Processing Terminology: <strong className="text-slate-200">Virtual Spatial Audio</strong>,{' '}
            <strong className="text-slate-200">Virtual Surround</strong>,{' '}
            <strong className="text-slate-200">Stereo Enhancement</strong>, and{' '}
            <strong className="text-slate-200">Headphone Spatial Processing</strong>.
          </span>
        </div>
        <span className="text-[10px] text-slate-500 hidden sm:inline">
          Proprietary Web Audio DSP
        </span>
      </div>
    </div>
  );
};
