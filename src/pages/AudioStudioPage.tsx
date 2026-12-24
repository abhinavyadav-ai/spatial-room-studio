import { useShallow } from 'zustand/react/shallow';
import { UltraFidelityPanel } from '../components/studio/UltraFidelityPanel';
import { DebouncedRangeInput, runTransitionSafe } from '../utils/uiAudioIsolation';
import React, { useState, useEffect } from 'react';
import {
  Sliders,
  Zap,
  Sparkles,
  Volume2,
  ShieldCheck,
  RotateCcw,
  Compass,
  Radio,
  Check,
  Activity,
  Flame,
  Wand2,
} from 'lucide-react';
import {
  useAudioStore,
  EQ_PRESETS,
  MASTER_PRESETS,
} from '../stores/audioStore';
import type { VibePresetName } from '../stores/audioStore';
import { isAppFocused } from '../utils/windowFocus';
import type {
  EqPresetName,
  MasterPresetName,
} from '../stores/audioStore';
import { HI_RES_PRESETS, type HiResPreset } from '../audio/modules/HiResRestorerModule';
import { EQ_FREQUENCIES } from '../audio/modules/EqualizerModule';
import { audioEngine } from '../audio/AudioEngine';
import { useRoomStore } from '../stores/roomStore';
import { useSystemAudioStore } from '../stores/systemAudioStore';
import { useDeviceStore } from '../stores/deviceStore';
import { ParametricEQCanvas } from '../components/ParametricEQCanvas';
import type { ParametricFilterType } from '../audio/modules/ParametricEQModule';
import type { AmpMode } from '../audio/modules/AmpSignatureModule';
import { NeoToggle, NeoSlider } from '../components/common/NeoTactileControls';
import { SavedProfilesBar } from '../components/common/SavedProfilesBar';
import { VibeAutoDjStrip } from '../components/VibeAutoDjStrip';
import { AmbientLayerMixerCard } from '../components/AmbientLayerMixerCard';
import { ConcertDropToggleCard } from '../components/ConcertDropToggleCard';
import { LiveDjFxDock } from '../components/studio/LiveDjFxDock';
import { AnalogVuTubeDock } from '../components/studio/AnalogVuTubeDock';
import { useSettingsStore } from '../stores/settingsStore';
import { deviceAutoEqService, type DeviceAutoEqStatus } from '../services/deviceAutoEqService';

export const AudioStudioPage: React.FC = () => {
  const directSafeMode = useSettingsStore((s) => s.directSafeMode);
  const setDirectSafeMode = useSettingsStore((s) => s.setDirectSafeMode);
  const losslessClarityEnabled = useSettingsStore((s) => s.losslessClarityEnabled);
  const setLosslessClarityEnabled = useSettingsStore((s) => s.setLosslessClarityEnabled);
  const {
    isDirectMode,
    processingMode,
    setProcessingMode,
    toggleDirectMode,
    isEqEnabled,
    eqPreset,
    eqBands,
    setBandGain,
    applyEqPreset,
    resetEq,
    setEqEnabled,
    eqMode,
    setEqMode,
    isParametricEqEnabled,
    parametricBands,
    setParametricBand,
    setParametricEqEnabled,
    resetParametricEq,
    applyRoomResonanceNotches,
    ampMode,
    ampDrive,
    setAmpMode,
    setAmpDrive,
    smartBassEnabled,
    smartBass,
    setSmartBass,
    setSmartBassEnabled,
    loadRoomDefaults,
    trebleEnabled,
    trebleAmount,
    setTrebleAmount,
    setTrebleEnabled,
    vocalEnabled,
    vocalAmount,
    setVocalAmount,
    setVocalEnabled,
    stereoEnabled,
    stereoBalance,
    stereoWidth,
    setStereoBalance,
    setStereoWidth,
    setStereoEnabled,
    hiResRestorer,
    hiResPreset,
    setHiResRestorerEnabled,
    setHiResRestorerParams,
    applyHiResPreset,
    compressorEnabled,
    compressorSettings,
    setCompressorSettings,
    setCompressorEnabled,
    limiterEnabled,
    setLimiterEnabled,
    masterPreset,
    applyMasterPreset,
    playbackSpeed,
    preservePitch,
    vibePreset,
    reverbEnabled,
    reverbParams,
    setPlaybackSpeed,
    setPreservePitch,
    applyVibePreset,
    setReverbEnabled,
    setReverbParams,
    sweetFadesEnabled,
    sweetFadeDurationSec,
    setSweetFadesEnabled,
    autoLoudnessEnabled,
    setAutoLoudnessEnabled
  } = useAudioStore(useShallow(s => ({
    isDirectMode: s.isDirectMode,
    processingMode: s.processingMode,
    setProcessingMode: s.setProcessingMode,
    toggleDirectMode: s.toggleDirectMode,
    isEqEnabled: s.isEqEnabled,
    eqPreset: s.eqPreset,
    eqBands: s.eqBands,
    setBandGain: s.setBandGain,
    applyEqPreset: s.applyEqPreset,
    resetEq: s.resetEq,
    setEqEnabled: s.setEqEnabled,
    eqMode: s.eqMode,
    setEqMode: s.setEqMode,
    isParametricEqEnabled: s.isParametricEqEnabled,
    parametricBands: s.parametricBands,
    setParametricBand: s.setParametricBand,
    setParametricEqEnabled: s.setParametricEqEnabled,
    resetParametricEq: s.resetParametricEq,
    applyRoomResonanceNotches: s.applyRoomResonanceNotches,
    ampMode: s.ampMode,
    ampDrive: s.ampDrive,
    setAmpMode: s.setAmpMode,
    setAmpDrive: s.setAmpDrive,
    smartBassEnabled: s.smartBassEnabled,
    smartBass: s.smartBass,
    setSmartBass: s.setSmartBass,
    setSmartBassEnabled: s.setSmartBassEnabled,
    loadRoomDefaults: s.loadRoomDefaults,
    trebleEnabled: s.trebleEnabled,
    trebleAmount: s.trebleAmount,
    setTrebleAmount: s.setTrebleAmount,
    setTrebleEnabled: s.setTrebleEnabled,
    vocalEnabled: s.vocalEnabled,
    vocalAmount: s.vocalAmount,
    setVocalAmount: s.setVocalAmount,
    setVocalEnabled: s.setVocalEnabled,
    stereoEnabled: s.stereoEnabled,
    stereoBalance: s.stereoBalance,
    stereoWidth: s.stereoWidth,
    setStereoBalance: s.setStereoBalance,
    setStereoWidth: s.setStereoWidth,
    setStereoEnabled: s.setStereoEnabled,
    hiResRestorer: s.hiResRestorer,
    hiResPreset: s.hiResPreset,
    setHiResRestorerEnabled: s.setHiResRestorerEnabled,
    setHiResRestorerParams: s.setHiResRestorerParams,
    applyHiResPreset: s.applyHiResPreset,
    compressorEnabled: s.compressorEnabled,
    compressorSettings: s.compressorSettings,
    setCompressorSettings: s.setCompressorSettings,
    setCompressorEnabled: s.setCompressorEnabled,
    limiterEnabled: s.limiterEnabled,
    setLimiterEnabled: s.setLimiterEnabled,
    masterPreset: s.masterPreset,
    applyMasterPreset: s.applyMasterPreset,
    playbackSpeed: s.playbackSpeed,
    preservePitch: s.preservePitch,
    vibePreset: s.vibePreset,
    reverbEnabled: s.reverbEnabled,
    reverbParams: s.reverbParams,
    setPlaybackSpeed: s.setPlaybackSpeed,
    setPreservePitch: s.setPreservePitch,
    applyVibePreset: s.applyVibePreset,
    setReverbEnabled: s.setReverbEnabled,
    setReverbParams: s.setReverbParams,
    sweetFadesEnabled: s.sweetFadesEnabled,
    sweetFadeDurationSec: s.sweetFadeDurationSec,
    setSweetFadesEnabled: s.setSweetFadesEnabled,
    autoLoudnessEnabled: s.autoLoudnessEnabled,
    setAutoLoudnessEnabled: s.setAutoLoudnessEnabled
  })));

  const [deviceEqStatus, setDeviceEqStatus] = useState<DeviceAutoEqStatus>(() =>
    deviceAutoEqService.getStatus()
  );

  useEffect(() => {
    return deviceAutoEqService.subscribe(setDeviceEqStatus);
  }, []);

  const roomDimensions = useRoomStore((s) => s.dimensions);
  const isSystemCapturing = useSystemAudioStore((s) => s.isCapturing);
  const startSystemCapture = useSystemAudioStore((s) => s.startCapture);
  const stopSystemCapture = useSystemAudioStore((s) => s.stopCapture);
  const primaryDevLabel = useDeviceStore(
    (s) => s.outputs.find((o) => o.deviceId === s.primaryDeviceId)?.label || 'Default Output'
  );
  const roomLengthHz = Math.round(343 / (2 * Math.max(1, roomDimensions.length)));
  const roomWidthHz = Math.round(343 / (2 * Math.max(1, roomDimensions.width)));

  const [selectedParametricBand, setSelectedParametricBand] = useState<number>(0);
  const [limiterStatus, setLimiterStatus] = useState({ isLimiting: false, reductionDb: 0 });
  const [truePeak, setTruePeak] = useState({
    peakDb: -100,
    rmsDb: -100,
    peakLinear: 0,
    rmsLinear: 0,
    isClipping: false,
    clipCount: 0,
    preventedClips: 0,
    adaptiveTrimDb: 0,
  });

  // Poll live true-peak limiter reduction & studio dBFS peak telemetry (throttled with delta check + paused when unfocused)
  useEffect(() => {
    const timer = setInterval(() => {
      if (!isAppFocused() || useAudioStore.getState().isCinemaOpen) return;
      const nextLim = audioEngine.getLimiterReduction();
      setLimiterStatus((prev) => {
        if (prev.isLimiting === nextLim.isLimiting && Math.abs(prev.reductionDb - nextLim.reductionDb) < 0.2) {
          return prev;
        }
        return nextLim;
      });

      const nextPeak = audioEngine.getTruePeakTelemetry();
      setTruePeak((prev) => {
        if (
          prev.isClipping === nextPeak.isClipping &&
          prev.clipCount === nextPeak.clipCount &&
          prev.preventedClips === nextPeak.preventedClips &&
          Math.abs(prev.peakDb - nextPeak.peakDb) < 0.5 &&
          Math.abs(prev.rmsDb - nextPeak.rmsDb) < 0.5
        ) {
          return prev;
        }
        return nextPeak;
      });
    }, 250);
    return () => clearInterval(timer);
  }, []);

  const eqPresetKeys = Object.keys(EQ_PRESETS) as EqPresetName[];
  const masterPresetKeys: MasterPresetName[] = [
    'BALANCED',
    'DEEP BASS',
    'SPATIAL MUSIC',
    'CINEMA',
    'CONCERT',
    'VOCAL',
    '8D EXPERIENCE',
  ];

  const filterTypes: { value: ParametricFilterType; label: string }[] = [
    { value: 'peaking', label: 'Peaking (Bell)' },
    { value: 'lowshelf', label: 'Low Shelf' },
    { value: 'highshelf', label: 'High Shelf' },
    { value: 'notch', label: 'Notch (Cut)' },
    { value: 'lowpass', label: 'Low Pass' },
    { value: 'highpass', label: 'High Pass' },
  ];

  return (
    <div className="neo-tactile-page p-6 overflow-y-auto h-full select-none">
      <div className="space-y-6 max-w-7xl mx-auto pb-24">
      {/* 0. 1-Click "Pure Direct / Studio DSP" A-B Compare Bar */}
      <div
        className={`p-5 nt-shell-hero flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all ${
          !isDirectMode ? 'nt-cyan-ring' : ''
        }`}
      >
        <div className="flex items-center gap-3.5">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center transition-all ${
              isDirectMode
                ? 'nt-pill-emerald'
                : 'nt-pill-active'
            }`}
          >
            {isDirectMode ? <ShieldCheck className="w-5 h-5" /> : <Sparkles className="w-5 h-5" />}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-bold uppercase tracking-wider text-white">
                A/B Audiophile Compare
              </h2>
              <span
                className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border transition-all ${
                  isDirectMode
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                    : 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40 shadow-[0_0_10px_rgba(46,230,255,0.2)]'
                }`}
              >
                {isDirectMode ? 'PURE DIRECT (EQ Bypassed)' : 'LIVE DSP ACTIVE'}
              </span>
            </div>
            <p className="text-[11px] text-slate-300 mt-0.5">
              {isDirectMode
                ? 'Direct playback bypasses studio processing. Windows and the output device determine the final format.'
                : 'Calibrated Studio DSP chain active with automatic preamp headroom compensation & zero distortion.'}
            </p>
          </div>
        </div>

        {/* Studio True Peak Meter, 0% CLIP Badge, Processing Mode Selector & Instant A-B Toggle */}
        <div className="flex flex-wrap items-center gap-3 self-end sm:self-center">
          {/* 3-Mode Selector */}
          <div className="flex items-center gap-1 p-1 nt-recessed rounded-full" role="group" aria-label="Audio Processing Mode">
            {([
              { id: 'pure', label: 'Pure Audio' },
              { id: 'studio', label: 'Studio Audio' },
              { id: 'immersive', label: 'Immersive Audio' },
            ] as const).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => runTransitionSafe(() => setProcessingMode(m.id))}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold cursor-pointer transition-all ${
                  processingMode === m.id ? 'nt-pill-active nt-cyan-ring' : 'text-slate-300 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Studio Peak & RMS dBFS Meter & 0% CLIP */}
          <div className="flex items-center gap-3 nt-recessed px-3.5 py-2">
            <div className="flex flex-col">
              <div className="flex items-center justify-between text-[10px] text-slate-300 gap-2 tabular-nums">
                <span>PEAK:</span>
                <span className={`font-bold ${truePeak.peakDb > -0.5 ? 'text-amber-300' : 'text-cyan-300'}`}>
                  {truePeak.peakDb <= -90 ? '-∞' : `${truePeak.peakDb.toFixed(1)} dBFS`}
                </span>
                <span className="text-slate-400">
                  RMS: {truePeak.rmsDb <= -90 ? '-∞' : `${truePeak.rmsDb.toFixed(1)}`}
                </span>
              </div>
              <div className="w-28 h-1.5 bg-slate-900/90 rounded-full overflow-hidden mt-1 border border-white/10">
                <div
                  className={`h-full transition-all duration-75 ${
                    truePeak.isClipping ? 'bg-rose-500' : truePeak.peakDb > -3 ? 'bg-amber-400' : 'bg-gradient-to-r from-[#315efb] to-[#2ee6ff]'
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, (truePeak.peakDb + 40) * 2.5))}%` }}
                />
              </div>
            </div>

            <button
              onClick={() => truePeak.clipCount > 0 && audioEngine.resetClipCounter()}
              className={`px-2.5 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 transition-all ${
                truePeak.clipCount === 0
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
                  : 'nt-pill-danger cursor-pointer animate-pulse'
              }`}
              title={
                truePeak.clipCount > 0
                  ? 'Click to reset clip counter'
                  : `Zero digital clipping detected${truePeak.preventedClips > 0 ? ` (${truePeak.preventedClips} transient peaks prevented via ${truePeak.adaptiveTrimDb.toFixed(1)} dB auto-trim)` : ''}`
              }
            >
              {truePeak.clipCount === 0 ? (
                <>
                  <Check className="w-3 h-3 text-emerald-300" />
                  <span>0% CLIP{truePeak.preventedClips > 0 ? ` • -${Math.abs(truePeak.adaptiveTrimDb).toFixed(1)}dB` : ''}</span>
                </>
              ) : (
                <span>CLIP: {truePeak.clipCount}</span>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => runTransitionSafe(() => setLosslessClarityEnabled(!losslessClarityEnabled))}
            data-testid="lossless-clarity-studio-btn"
            className={`px-3.5 py-2.5 rounded-full text-xs font-bold tracking-wide uppercase flex items-center gap-2 cursor-pointer ${
              losslessClarityEnabled
                ? 'nt-pill-emerald nt-cyan-ring'
                : 'nt-pill'
            }`}
            title="Lossless Clarity Mastering: 24 Hz rumble HPF, 65 Hz sub +1.5 dB, 3.2 kHz detail +1.2 dB, 12.5 kHz air +1.8 dB, -2.5 dB soft limiter headroom"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{losslessClarityEnabled ? 'Lossless Clarity: ON' : 'Lossless Clarity'}</span>
          </button>

          <button
            type="button"
            onClick={() => runTransitionSafe(() => setDirectSafeMode(!directSafeMode))}
            data-testid="direct-safe-studio-btn"
            className={`px-3.5 py-2.5 rounded-full text-xs font-bold tracking-wide uppercase flex items-center gap-2 cursor-pointer ${
              directSafeMode
                ? 'nt-pill-emerald nt-cyan-ring'
                : 'nt-pill'
            }`}
            title="Bypass ALL EQ filters, Reverb, Stem-Split, Worklets, Dual Audio & Canvas Visualizers"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{directSafeMode ? 'Direct Safe: ON' : 'Direct Safe Mode'}</span>
          </button>

          <button
            onClick={() => runTransitionSafe(toggleDirectMode)}
            className={`px-4 py-2.5 rounded-full text-xs font-bold tracking-wide uppercase flex items-center gap-2 cursor-pointer ${
              isDirectMode
                ? 'nt-pill-emerald'
                : 'nt-pill-active'
            }`}
            title="Instant click-free A/B volume-matched comparison between Pure Direct and Studio DSP"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Switch to {isDirectMode ? 'Studio DSP (B)' : 'Pure Direct (A)'}</span>
          </button>

          {/* Quick Vibe Pill + Crossfade Pill */}
          <button
            type="button"
            onClick={() =>
              runTransitionSafe(() =>
                applyVibePreset(
                  vibePreset === 'Slowed + Reverb (0.85x)' ? 'Normal (1.0x)' : 'Slowed + Reverb (0.85x)'
                )
              )
            }
            className={`px-3.5 py-2.5 rounded-full text-xs font-bold cursor-pointer flex items-center gap-1.5 ${
              vibePreset === 'Slowed + Reverb (0.85x)' ? 'nt-pill-active nt-cyan-ring' : 'nt-pill'
            }`}
            title="1-click Slowed + Reverb (0.85x speed, warm hall reverb)"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#2ee6ff]" />
            <span>Slowed + Reverb</span>
          </button>

          <button
            type="button"
            onClick={() => setSweetFadesEnabled(!sweetFadesEnabled)}
            className={`px-3.5 py-2.5 rounded-full text-xs font-bold cursor-pointer ${
              sweetFadesEnabled ? 'nt-pill-active' : 'nt-pill'
            }`}
            title="Toggle smooth Auto-Crossfade between queued tracks"
          >
            Crossfade: {sweetFadesEnabled ? `${sweetFadeDurationSec}s` : 'Off'}
          </button>

          <button
            type="button"
            onClick={() => {
              if (isSystemCapturing) {
                stopSystemCapture();
              } else {
                startSystemCapture(primaryDevLabel);
              }
            }}
            className={`px-3.5 py-2.5 rounded-full text-xs font-bold cursor-pointer flex items-center gap-1.5 ${
              isSystemCapturing ? 'nt-pill-emerald nt-cyan-ring' : 'nt-pill'
            }`}
            title="Route Windows System Audio Input (WASAPI Loopback / VB-Cable) directly through Studio EQ & DSP"
          >
            <Radio className={`w-3.5 h-3.5 ${isSystemCapturing ? 'animate-pulse' : ''}`} />
            <span>{isSystemCapturing ? 'System Input: LIVE' : 'System Audio'}</span>
          </button>
        </div>
      </div>

      {/* 0.5 Saved Room & Vibe Profiles Bar */}
      <SavedProfilesBar />
      <UltraFidelityPanel />

      {/* 0.6 Vibe Auto DJ (5 Mood Presets) */}
      <VibeAutoDjStrip />

      {/* 0.75 Vibe Deck: Slowed + Reverb, Speed & Pitch */}
      <div className="p-5 nt-shell space-y-4">
        <div className="flex flex-wrap items-center justify-between pb-3 border-b border-white/10 gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#2ee6ff]" />
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                Vibe Deck • Speed, Pitch & Studio Reverb
              </h3>
              <p className="text-[11px] text-slate-300">
                Real-time playback tempo & vinyl pitch-drop paired with a zero-overhead cached stereo Convolver reverb
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              ['Normal (1.0x)', 'Slowed + Reverb (0.85x)', 'Deep Lo-Fi (0.78x)', 'Nightcore (1.15x)'] as Array<
                Exclude<VibePresetName, 'Custom'>
              >
            ).map((presetName) => (
              <button
                key={presetName}
                type="button"
                onClick={() => runTransitionSafe(() => applyVibePreset(presetName))}
                className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                  vibePreset === presetName ? 'nt-pill-active nt-cyan-ring' : 'nt-pill'
                }`}
              >
                {presetName}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
          {/* Speed Slider */}
          <div className="nt-recessed p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">Playback Speed</span>
              <span className="font-bold text-cyan-200 tabular-nums">{playbackSpeed.toFixed(2)}x</span>
            </div>
            <NeoSlider
              min={0.65}
              max={1.35}
              step={0.01}
              value={playbackSpeed}
              ariaLabel="Playback Speed"
              onChange={(val) => setPlaybackSpeed(val)}
            />
          </div>

          {/* Reverb Wet Mix Slider (0% - 70%) */}
          <div className="nt-recessed p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">Reverb Wet Mix</span>
              <span className="font-bold text-cyan-200 tabular-nums">
                {reverbEnabled ? Math.round((reverbParams.wetLevel || 0) * 100) : 0}%
              </span>
            </div>
            <NeoSlider
              min={0}
              max={0.7}
              step={0.01}
              value={reverbEnabled ? reverbParams.wetLevel : 0}
              ariaLabel="Reverb Wet Mix"
              onChange={(val) => {
                if (val <= 0.005) {
                  setReverbParams({ wetLevel: 0 });
                  setReverbEnabled(false);
                } else {
                  setReverbParams({ wetLevel: val, roomType: reverbParams.roomType || 'hall' });
                  if (!reverbEnabled) setReverbEnabled(true);
                }
              }}
            />
          </div>

          {/* Preserve Pitch Toggle */}
          <div className="nt-recessed p-3.5 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-white">Preserve Pitch</div>
              <div className="text-[10.5px] text-slate-300">
                {preservePitch
                  ? 'Time-stretch keeps original vocal key'
                  : 'Off: classic slowed vinyl pitch drop'}
              </div>
            </div>
            <NeoToggle
              checked={preservePitch}
              onChange={() => setPreservePitch(!preservePitch)}
              label="Preserve Pitch"
            />
          </div>
        </div>

        {/* Auto-Volume Leveler + Auto Device-Detect EQ + Concert Drop Mode */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2 border-t border-white/10">
          <div className="nt-recessed p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-bold text-white flex items-center gap-2">
                <span>Auto-Volume Leveler (-14 dBFS RMS)</span>
              </div>
              <div className="text-[10.5px] text-slate-300 truncate">
                {autoLoudnessEnabled
                  ? 'Active (-9 dB to +6 dB pre-limiter RMS loudness match)'
                  : 'Dormant (0% CPU until enabled)'}
              </div>
            </div>
            <NeoToggle
              checked={autoLoudnessEnabled}
              onChange={() => setAutoLoudnessEnabled(!autoLoudnessEnabled)}
              label="Toggle Auto-Volume Leveler"
            />
          </div>

          <div className="nt-recessed p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-bold text-white">Auto Device-Detect EQ</div>
              <div className="text-[10.5px] text-slate-300 truncate">
                {deviceEqStatus.enabled
                  ? `${deviceEqStatus.detectedDeviceLabel} → ${deviceEqStatus.matchedEqPreset}`
                  : 'Dormant (Off — auto-switches EQ on AUX/BT/DAC change)'}
              </div>
            </div>
            <NeoToggle
              checked={deviceEqStatus.enabled}
              onChange={() => deviceAutoEqService.setEnabled(!deviceEqStatus.enabled)}
              label="Toggle Auto Device-Detect EQ"
            />
          </div>

          <ConcertDropToggleCard />
        </div>
      </div>

      {/* 0.9 Zero-Asset Ambient Layer Mixer, Analog VU Tubes & Live DJ FX Dock */}
      <AmbientLayerMixerCard />
      <AnalogVuTubeDock />
      <LiveDjFxDock />

      {/* 1. Master Audio Presets Bar (All 7 Presets) */}
      <div className="p-5 nt-shell">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-white/10 mb-4 gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-[#2ee6ff]" />
              <h2 className="text-sm font-bold uppercase tracking-wider text-white">
                Master Audio Acoustic Presets
              </h2>
            </div>
            <p className="text-[11px] text-slate-300 mt-0.5">
              One-click multi-module studio calibration for room acoustics & virtual surround
            </p>
          </div>
          <span className="text-xs font-bold text-cyan-200 nt-recessed px-3 py-1 rounded-full">
            Active: {masterPreset}
          </span>
        </div>

        {/* 7 Preset Buttons Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {masterPresetKeys.map((pName) => {
            const isCurrent = masterPreset === pName;
            const cfg = MASTER_PRESETS[pName];

            return (
              <button
                key={pName}
                onClick={() => runTransitionSafe(() => applyMasterPreset(pName))}
                className={`p-3 rounded-2xl text-left cursor-pointer flex flex-col justify-between ${
                  isCurrent
                    ? 'nt-pill-active nt-cyan-ring'
                    : 'nt-pill'
                }`}
                title={cfg.description}
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className={`text-[11px] font-bold tracking-tight ${isCurrent ? 'text-white' : 'text-[#121a26]'}`}>
                      {pName}
                    </span>
                    {isCurrent && <Check className="w-3.5 h-3.5 text-[#2ee6ff]" />}
                  </div>
                  <div className={`text-[9.5px] line-clamp-2 leading-tight ${isCurrent ? 'text-blue-100' : 'text-[#46556b]'}`}>
                    {cfg.description}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Studio Dual-Mode Equalizer Section */}
      <div className="p-5 nt-shell">
        {/* EQ Header & Mode Tabs */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-white/10 gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Sliders className="w-5 h-5 text-[#2ee6ff]" />
              <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                Studio Equalizer
              </h3>
              <span
                className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border transition-all ${
                  isDirectMode
                    ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                    : 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40'
                }`}
              >
                {isDirectMode ? 'PURE DIRECT (Bypassed)' : 'LIVE DSP ACTIVE'}
              </span>
            </div>

            {/* EQ Mode Switcher Tabs */}
            <div className="flex items-center nt-recessed p-1 rounded-full gap-1">
              <button
                onClick={() => runTransitionSafe(() => setEqMode('graphic'))}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer flex items-center gap-1.5 ${
                  eqMode === 'graphic'
                    ? 'nt-pill-active'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>10-Band Graphic</span>
              </button>
              <button
                onClick={() => runTransitionSafe(() => setEqMode('parametric'))}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer flex items-center gap-1.5 ${
                  eqMode === 'parametric'
                    ? 'nt-pill-active'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>8-Band Parametric</span>
              </button>
            </div>
          </div>

          {/* Mode Controls */}
          {eqMode === 'graphic' ? (
            <div className="flex items-center gap-2.5 flex-wrap">
              {/* EQ On / Off Switch */}
              <div className="flex items-center gap-2 nt-recessed px-3 py-1 rounded-full">
                <span className="text-[10px] font-bold text-slate-200 uppercase">
                  {isEqEnabled ? 'Graphic Active' : 'Bypass'}
                </span>
                <NeoToggle
                  checked={isEqEnabled}
                  onChange={() => setEqEnabled(!isEqEnabled)}
                  label="Toggle 10-Band Graphic EQ"
                />
              </div>

              {/* EQ Presets Selector (13 Presets) */}
              <select
                value={eqPreset}
                onChange={(e) => runTransitionSafe(() => applyEqPreset(e.target.value as EqPresetName))}
                className="nt-select-pearl text-xs font-bold px-3.5 py-2 cursor-pointer"
                aria-label="Equalizer Preset"
              >
                {eqPresetKeys.map((k) => (
                  <option key={k} value={k}>
                    Preset: {k}
                  </option>
                ))}
              </select>

              {/* Reset Button */}
              <button
                onClick={() => runTransitionSafe(resetEq)}
                className="nt-pill px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                title="Reset all 10 bands to 0 dB flat"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#315efb]" />
                <span>Flat</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 flex-wrap">
              {/* Parametric EQ On / Off Switch */}
              <div className="flex items-center gap-2 nt-recessed px-3 py-1 rounded-full">
                <span className="text-[10px] font-bold text-slate-200 uppercase">
                  {isParametricEqEnabled ? 'Parametric Active' : 'Bypass'}
                </span>
                <NeoToggle
                  checked={isParametricEqEnabled}
                  onChange={() => setParametricEqEnabled(!isParametricEqEnabled)}
                  label="Toggle 8-Band Parametric EQ"
                />
              </div>

              {/* 1-Click Room Resonance Notch Button */}
              <button
                onClick={() => runTransitionSafe(() => applyRoomResonanceNotches(roomLengthHz, roomWidthHz))}
                className="nt-pill-active px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                title={`Eliminates wall boom at room axial modes (${roomLengthHz} Hz & ${roomWidthHz} Hz) with Q=5.5, -3.5 dB`}
              >
                <Wand2 className="w-3.5 h-3.5 text-[#2ee6ff]" />
                <span>Apply Room Notch ({roomLengthHz}Hz & {roomWidthHz}Hz)</span>
              </button>

              {/* Reset Parametric */}
              <button
                onClick={() => runTransitionSafe(resetParametricEq)}
                className="nt-pill px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                title="Reset all 8 parametric bands to flat response"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#315efb]" />
                <span>Reset Flat</span>
              </button>
            </div>
          )}
        </div>

        {/* EQ Content View */}
        {eqMode === 'graphic' ? (
          /* 10 Vertical Sliders Grid */
          <div className="nt-recessed mt-4 px-3 sm:px-6 py-6 grid grid-cols-10 gap-1.5 sm:gap-3 items-end">
            {EQ_FREQUENCIES.map((freq, idx) => {
              const gain = eqBands[idx];
              const label = freq >= 1000 ? `${freq / 1000}k` : `${freq}`;

              return (
                <div key={freq} className="flex flex-col items-center gap-2 h-56 justify-between">
                  {/* Value Readout */}
                  <span className="text-[10px] font-bold text-cyan-200 tabular-nums">
                    {gain > 0 ? `+${gain.toFixed(1)}` : gain.toFixed(1)}
                  </span>

                  {/* Vertical Slider Track */}
                  <div className="h-36 flex items-center justify-center relative">
                    <DebouncedRangeInput
                      min={-12}
                      max={12}
                      step={0.5}
                      debounceMs={50}
                      disabled={!isEqEnabled}
                      value={gain}
                      onChange={(val) => setBandGain(idx, val)}
                      aria-label={`${label} Hz Gain`}
                      className="cursor-pointer disabled:opacity-40"
                      style={{
                        writingMode: 'vertical-lr',
                        direction: 'rtl',
                        width: '24px',
                        height: '140px',
                      }}
                    />
                  </div>

                  {/* Frequency Label */}
                  <span className="text-[10px] font-bold text-slate-300 tabular-nums">
                    {label}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          /* 8-Band Parametric EQ Studio View */
          <div className="space-y-4 pt-4">
            {/* Live 60 FPS Frequency Response Canvas */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-300 px-1">
                <span>Combined Acoustic Response (20 Hz – 20,000 Hz)</span>
                <span className="text-[#2ee6ff] font-medium">Click any band node or control strip below to adjust</span>
              </div>
              <div className="nt-recessed p-2 overflow-hidden">
                <ParametricEQCanvas
                  bands={parametricBands}
                  isEnabled={isParametricEqEnabled}
                  selectedBandIndex={selectedParametricBand}
                  onSelectBand={(idx) => setSelectedParametricBand(idx)}
                />
              </div>
            </div>

            {/* 8-Band Interactive Controls Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
              {parametricBands.map((band, idx) => {
                const isSelected = selectedParametricBand === idx;
                const hasGain = band.type === 'peaking' || band.type === 'lowshelf' || band.type === 'highshelf';

                return (
                  <div
                    key={band.id}
                    onClick={() => setSelectedParametricBand(idx)}
                    className={`p-3.5 nt-card-dark transition-all cursor-pointer ${
                      isSelected ? 'nt-cyan-ring' : ''
                    }`}
                  >
                    {/* Band Header: Label & On/Off Toggle */}
                    <div className="flex items-center justify-between pb-2.5 border-b border-white/10 mb-2.5">
                      <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full ${band.enabled ? 'bg-[#2ee6ff] shadow-[0_0_8px_rgba(46,230,255,0.7)]' : 'bg-slate-600'}`} />
                        <span className="text-xs font-bold text-white">
                          Band {band.id}
                        </span>
                      </div>
                      <NeoToggle
                        checked={band.enabled}
                        onChange={() => setParametricBand(idx, { enabled: !band.enabled })}
                        label={`Toggle Band ${band.id}`}
                      />
                    </div>

                    <div className="space-y-2.5 text-[11px]">
                      {/* Filter Type Dropdown */}
                      <div>
                        <div className="text-slate-300 text-[10px] mb-1">Filter Type</div>
                        <select
                          value={band.type}
                          onChange={(e) =>
                            setParametricBand(idx, {
                              type: e.target.value as ParametricFilterType,
                            })
                          }
                          onClick={(e) => e.stopPropagation()}
                          className="w-full nt-select-pearl text-xs font-semibold px-2.5 py-1.5 cursor-pointer"
                        >
                          {filterTypes.map((ft) => (
                            <option key={ft.value} value={ft.value}>
                              {ft.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Frequency Slider */}
                      <div>
                        <div className="flex justify-between text-[10px] mb-1">
                          <span className="text-slate-300">Freq</span>
                          <span className="text-cyan-200 font-bold tabular-nums">
                            {band.frequency >= 1000
                              ? `${(band.frequency / 1000).toFixed(2)} kHz`
                              : `${Math.round(band.frequency)} Hz`}
                          </span>
                        </div>
                        <NeoSlider
                          min={20}
                          max={20000}
                          step={1}
                          disabled={!band.enabled || !isParametricEqEnabled}
                          value={band.frequency}
                          ariaLabel={`Band ${band.id} Frequency`}
                          onChange={(val) => setParametricBand(idx, { frequency: val })}
                        />
                      </div>

                      {/* Gain Slider */}
                      <div>
                        <div className="flex justify-between text-[10px] mb-1">
                          <span className="text-slate-300">Gain</span>
                          <span className="text-cyan-200 font-bold tabular-nums">
                            {hasGain
                              ? `${band.gain > 0 ? '+' : ''}${band.gain.toFixed(1)} dB`
                              : '0.0 dB (Fixed)'}
                          </span>
                        </div>
                        <NeoSlider
                          min={-12}
                          max={12}
                          step={0.5}
                          disabled={!band.enabled || !isParametricEqEnabled || !hasGain}
                          value={band.gain}
                          ariaLabel={`Band ${band.id} Gain`}
                          onChange={(val) => setParametricBand(idx, { gain: val })}
                        />
                      </div>

                      {/* Q Factor Slider */}
                      <div>
                        <div className="flex justify-between text-[10px] mb-1">
                          <span className="text-slate-300">Q-Factor</span>
                          <span className="text-cyan-200 font-bold tabular-nums">{band.Q.toFixed(2)}</span>
                        </div>
                        <NeoSlider
                          min={0.3}
                          max={12.0}
                          step={0.1}
                          disabled={!band.enabled || !isParametricEqEnabled}
                          value={band.Q}
                          ariaLabel={`Band ${band.id} Q Factor`}
                          onChange={(val) => setParametricBand(idx, { Q: val })}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 3. Modular Acoustic Processors Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {/* Module A: Smart Bass Engine */}
        <div className="p-5 nt-shell flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-[#2ee6ff]" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                  Smart Bass Processor
                </h3>
              </div>
              <NeoToggle
                checked={smartBassEnabled}
                onChange={() => setSmartBassEnabled(!smartBassEnabled)}
                label="Toggle Smart Bass Processor"
              />
            </div>

            <div className="space-y-3.5 text-xs">
              {/* Overall Intensity */}
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-200">Bass Intensity</span>
                  <span className="text-cyan-200 font-bold tabular-nums">{Math.round(smartBass.intensity * 100)}%</span>
                </div>
                <NeoSlider
                  min={0}
                  max={1}
                  step={0.01}
                  disabled={!smartBassEnabled}
                  value={smartBass.intensity}
                  showTicks
                  ariaLabel="Bass Intensity"
                  onChange={(val) => setSmartBass({ intensity: val })}
                />
              </div>

              {/* 50Hz Sub-Bass */}
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-200">50Hz Sub-Bass</span>
                  <span className="text-cyan-200 font-bold tabular-nums">{Math.round(smartBass.subBass * 100)}%</span>
                </div>
                <NeoSlider
                  min={0}
                  max={1}
                  step={0.01}
                  disabled={!smartBassEnabled}
                  value={smartBass.subBass}
                  ariaLabel="50Hz Sub-Bass"
                  onChange={(val) => setSmartBass({ subBass: val })}
                />
              </div>

              {/* 70Hz Punch */}
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-200">70Hz Punch (Q=1.4)</span>
                  <span className="text-cyan-200 font-bold tabular-nums">{Math.round(smartBass.punch * 100)}%</span>
                </div>
                <NeoSlider
                  min={0}
                  max={1}
                  step={0.01}
                  disabled={!smartBassEnabled}
                  value={smartBass.punch}
                  ariaLabel="70Hz Punch"
                  onChange={(val) => setSmartBass({ punch: val })}
                />
              </div>

              {/* 105Hz Mid-Bass */}
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-200">105Hz Mid-Bass</span>
                  <span className="text-cyan-200 font-bold tabular-nums">{Math.round(smartBass.midBass * 100)}%</span>
                </div>
                <NeoSlider
                  min={0}
                  max={1}
                  step={0.01}
                  disabled={!smartBassEnabled}
                  value={smartBass.midBass}
                  ariaLabel="105Hz Mid-Bass"
                  onChange={(val) => setSmartBass({ midBass: val })}
                />
              </div>

              {/* Warmth Waveshaper */}
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-200">Harmonic Warmth (&lt;180Hz)</span>
                  <span className="text-cyan-200 font-bold tabular-nums">{Math.round(smartBass.warmth * 100)}%</span>
                </div>
                <NeoSlider
                  min={0}
                  max={1}
                  step={0.01}
                  disabled={!smartBassEnabled}
                  value={smartBass.warmth}
                  ariaLabel="Harmonic Warmth"
                  onChange={(val) => setSmartBass({ warmth: val })}
                />
              </div>
            </div>
          </div>

          {/* Load Room Defaults Button */}
          <div className="mt-4 pt-3 border-t border-white/10">
            <button
              onClick={() => runTransitionSafe(loadRoomDefaults)}
              className="w-full py-2.5 rounded-full text-xs font-bold nt-pill cursor-pointer"
            >
              Load Room Defaults (15/10/15/20%)
            </button>
          </div>
        </div>

        {/* Module B: Treble & Vocal Enhancement */}
        <div className="p-5 nt-shell flex flex-col justify-between">
          <div className="space-y-4">
            {/* Treble Section */}
            <div>
              <div className="flex items-center justify-between pb-2.5 border-b border-white/10 mb-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#2ee6ff]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                    Treble & Air Shimmer
                  </h3>
                </div>
                <NeoToggle
                  checked={trebleEnabled}
                  onChange={() => setTrebleEnabled(!trebleEnabled)}
                  label="Toggle Treble Enhancement"
                />
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-200">10kHz Shelf + 14kHz Air</span>
                  <span className="text-cyan-200 font-bold tabular-nums">{Math.round(trebleAmount * 100)}%</span>
                </div>
                <NeoSlider
                  min={0}
                  max={1}
                  step={0.01}
                  disabled={!trebleEnabled}
                  value={trebleAmount}
                  showTicks
                  ariaLabel="Treble Shimmer"
                  onChange={(val) => setTrebleAmount(val)}
                />
              </div>
            </div>

            {/* Vocal Enhancement Section */}
            <div className="pt-3 border-t border-white/10">
              <div className="flex items-center justify-between pb-2.5 border-b border-white/10 mb-3">
                <div className="flex items-center gap-2">
                  <Volume2 className="w-4 h-4 text-[#4f80ff]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                    Vocal Clarity & Presence
                  </h3>
                </div>
                <NeoToggle
                  checked={vocalEnabled}
                  onChange={() => setVocalEnabled(!vocalEnabled)}
                  label="Toggle Vocal Enhancement"
                />
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-200">3.0kHz Presence + 260Hz De-Mud</span>
                  <span className="text-cyan-200 font-bold tabular-nums">{Math.round(vocalAmount * 100)}%</span>
                </div>
                <NeoSlider
                  min={0}
                  max={1}
                  step={0.01}
                  disabled={!vocalEnabled}
                  value={vocalAmount}
                  showTicks
                  ariaLabel="Vocal Presence"
                  onChange={(val) => setVocalAmount(val)}
                />
              </div>
            </div>
          </div>

          <div className="p-3.5 nt-recessed text-[10.5px] text-slate-300 mt-4 leading-relaxed">
            Boosts lead singer intelligibility while taming boxy low-mid room resonances.
          </div>
        </div>

        {/* Module C: Triple Amp Sound Signature */}
        <div className="p-5 nt-shell flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-[#2ee6ff]" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                  Triple Amp Signature
                </h3>
              </div>
              <span className={`px-2.5 py-0.5 rounded-full text-[9px] font-bold border ${
                ampMode !== 'bypass'
                  ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40'
                  : 'bg-slate-800 text-slate-300 border-slate-600'
              }`}>
                {ampMode.toUpperCase()}
              </span>
            </div>

            {/* 3-Way Mode Selector */}
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    { id: 'op-amp', label: 'OP-Amp', desc: 'Studio Clean' },
                    { id: 'tube', label: 'Vacuum Tube', desc: 'Warm 2nd Harmonic' },
                    { id: 'hybrid', label: 'Hybrid Blend', desc: '50/50 Dual Stage' },
                    { id: 'bypass', label: 'Bypass', desc: 'Direct Passthrough' },
                  ] as { id: AmpMode; label: string; desc: string }[]
                ).map((modeItem) => {
                  const isCurrent = ampMode === modeItem.id;
                  return (
                    <button
                      key={modeItem.id}
                      onClick={() => runTransitionSafe(() => setAmpMode(modeItem.id))}
                      className={`p-2.5 rounded-2xl text-left cursor-pointer ${
                        isCurrent
                          ? 'nt-pill-active nt-cyan-ring'
                          : 'nt-pill'
                      }`}
                    >
                      <div className={`font-bold text-[11px] flex items-center justify-between ${isCurrent ? 'text-white' : 'text-[#121a26]'}`}>
                        <span>{modeItem.label}</span>
                        {isCurrent && <Check className="w-3 h-3 text-[#2ee6ff]" />}
                      </div>
                      <div className={`text-[9.5px] truncate mt-0.5 ${isCurrent ? 'text-blue-100' : 'text-[#46556b]'}`}>
                        {modeItem.desc}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Drive / Analog Warmth Slider */}
              <div className="pt-2">
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-200">Analog Drive & Saturation</span>
                  <span className="text-cyan-200 font-bold tabular-nums">{Math.round(ampDrive * 100)}%</span>
                </div>
                <NeoSlider
                  min={0}
                  max={1}
                  step={0.02}
                  disabled={ampMode === 'bypass'}
                  value={ampDrive}
                  showTicks
                  ariaLabel="Analog Drive"
                  onChange={(val) => setAmpDrive(val)}
                />
              </div>
            </div>
          </div>

          {/* Mode Description & Harmonic Badge */}
          <div className="mt-4 pt-3 border-t border-white/10">
            <div className="p-3 nt-recessed text-[10.5px] text-slate-300 space-y-1">
              <div className="text-cyan-200 font-medium">
                {ampMode === 'op-amp' && 'OP-Amp: Ultra-clean micro-transient snap (+0.8dB 8kHz shelf, 0% THD)'}
                {ampMode === 'tube' && 'Vacuum Tube: Triode asymmetric soft-saturation (+1.2dB 140Hz bloom, -1.0dB 16kHz roll-off)'}
                {ampMode === 'hybrid' && 'Hybrid: Parallel 50/50 precision & triode warmth with automatic level matching'}
                {ampMode === 'bypass' && 'Bypass: Linear passthrough'}
              </div>
            </div>
          </div>
        </div>

        {/* Module D: Stereo Width, Balance & Dynamics */}
        <div className="p-5 nt-shell flex flex-col justify-between md:col-span-2 lg:col-span-3">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Stereo Width & Balance */}
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-2.5 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4 text-[#2ee6ff]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                    Stereo Width & Balance
                  </h3>
                </div>
                <NeoToggle
                  checked={stereoEnabled}
                  onChange={() => setStereoEnabled(!stereoEnabled)}
                  label="Toggle Stereo Width and Balance"
                />
              </div>

              <div className="space-y-3.5 text-xs">
                {/* Width */}
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-200">Mid/Side Width</span>
                    <span className="text-cyan-200 font-bold tabular-nums">{Math.round(stereoWidth * 100)}%</span>
                  </div>
                  <NeoSlider
                    min={0}
                    max={2.0}
                    step={0.05}
                    disabled={!stereoEnabled}
                    value={stereoWidth}
                    showTicks
                    ariaLabel="Mid Side Width"
                    onChange={(val) => setStereoWidth(val)}
                  />
                </div>

                {/* Balance */}
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-200">L / R Balance</span>
                    <span className="text-cyan-200 font-bold tabular-nums">
                      {stereoBalance === 0 ? 'Center' : stereoBalance < 0 ? `L ${Math.round(Math.abs(stereoBalance) * 100)}%` : `R ${Math.round(stereoBalance * 100)}%`}
                    </span>
                  </div>
                  <NeoSlider
                    min={-1}
                    max={1}
                    step={0.05}
                    disabled={!stereoEnabled}
                    value={stereoBalance}
                    showTicks
                    ariaLabel="Left Right Balance"
                    onChange={(val) => setStereoBalance(val)}
                  />
                </div>
              </div>
            </div>

            {/* Hi-Res Audio Restorer / Lossless-Style Enhancer */}
            <div className="space-y-3 lg:border-l lg:border-white/10 lg:pl-6">
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#2ee6ff]" />
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                      Hi-Res Audio Restorer
                    </h3>
                    <p className="text-[10px] text-cyan-300">
                      Lossless-Style Psychoacoustic Enhancer
                    </p>
                  </div>
                </div>
                <NeoToggle
                  checked={hiResRestorer.enabled}
                  onChange={() => setHiResRestorerEnabled(!hiResRestorer.enabled)}
                  label="Toggle Hi-Res Audio Restorer"
                />
              </div>

              {/* Quick Presets */}
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(HI_RES_PRESETS) as HiResPreset[]).map((pName) => (
                  <button
                    key={pName}
                    onClick={() => applyHiResPreset(pName)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer ${
                      hiResPreset === pName && hiResRestorer.enabled
                        ? 'nt-pill-active'
                        : 'nt-pill'
                    }`}
                  >
                    {pName}
                  </button>
                ))}
              </div>

              {/* Sliders Grid */}
              <div className="space-y-2.5 text-xs">
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-200">5k–12kHz Harmonic Exciter</span>
                    <span className="text-cyan-200 font-bold tabular-nums">
                      {Math.round(hiResRestorer.harmonicIntensity * 100)}%
                    </span>
                  </div>
                  <NeoSlider
                    min={0}
                    max={1}
                    step={0.02}
                    disabled={!hiResRestorer.enabled}
                    value={hiResRestorer.harmonicIntensity}
                    ariaLabel="Harmonic Exciter"
                    onChange={(val) => setHiResRestorerParams({ harmonicIntensity: val })}
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-200">Transient Attack Snap</span>
                    <span className="text-cyan-200 font-bold tabular-nums">
                      {Math.round(hiResRestorer.transientCrispness * 100)}%
                    </span>
                  </div>
                  <NeoSlider
                    min={0}
                    max={1}
                    step={0.02}
                    disabled={!hiResRestorer.enabled}
                    value={hiResRestorer.transientCrispness}
                    ariaLabel="Transient Attack Snap"
                    onChange={(val) => setHiResRestorerParams({ transientCrispness: val })}
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-200">High Air & Micro-Detail</span>
                    <span className="text-cyan-200 font-bold tabular-nums">
                      {Math.round(hiResRestorer.stereoAir * 100)}%
                    </span>
                  </div>
                  <NeoSlider
                    min={0}
                    max={1}
                    step={0.02}
                    disabled={!hiResRestorer.enabled}
                    value={hiResRestorer.stereoAir}
                    ariaLabel="High Air"
                    onChange={(val) => setHiResRestorerParams({ stereoAir: val })}
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-200">Sub-80Hz Subharmonic Bass</span>
                    <span className="text-cyan-200 font-bold tabular-nums">
                      {Math.round(hiResRestorer.subharmonicWeight * 100)}%
                    </span>
                  </div>
                  <NeoSlider
                    min={0}
                    max={1}
                    step={0.02}
                    disabled={!hiResRestorer.enabled}
                    value={hiResRestorer.subharmonicWeight}
                    ariaLabel="Subharmonic Weight"
                    onChange={(val) => setHiResRestorerParams({ subharmonicWeight: val })}
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-200">Wet Enhancement Mix</span>
                    <span className="text-cyan-200 font-bold tabular-nums">
                      {Math.round(hiResRestorer.wetDryMix * 100)}%
                    </span>
                  </div>
                  <NeoSlider
                    min={0}
                    max={1}
                    step={0.02}
                    disabled={!hiResRestorer.enabled}
                    value={hiResRestorer.wetDryMix}
                    ariaLabel="Wet Enhancement Mix"
                    onChange={(val) => setHiResRestorerParams({ wetDryMix: val })}
                  />
                </div>
              </div>
            </div>

            {/* Dynamic Compression & Transparent Limiter */}
            <div className="space-y-4 lg:border-l lg:border-white/10 lg:pl-6 flex flex-col justify-between">
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between pb-2 border-b border-white/10 mb-3">
                    <div className="flex items-center gap-2">
                      <Activity className="w-4 h-4 text-[#2ee6ff]" />
                      <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                        Dynamic Compression
                      </h3>
                    </div>
                    <NeoToggle
                      checked={compressorEnabled}
                      onChange={() => setCompressorEnabled(!compressorEnabled)}
                      label="Toggle Dynamic Compression"
                    />
                  </div>

                  <div className="space-y-3 text-xs">
                    <div>
                      <div className="flex justify-between text-[11px] mb-1">
                        <span className="text-slate-200">Threshold</span>
                        <span className="text-cyan-200 font-bold tabular-nums">{compressorSettings.threshold} dB</span>
                      </div>
                      <NeoSlider
                        min={-40}
                        max={0}
                        step={1}
                        disabled={!compressorEnabled}
                        value={compressorSettings.threshold}
                        ariaLabel="Compressor Threshold"
                        onChange={(val) => setCompressorSettings({ threshold: val })}
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] mb-1">
                        <span className="text-slate-200">Ratio</span>
                        <span className="text-cyan-200 font-bold tabular-nums">{compressorSettings.ratio}:1</span>
                      </div>
                      <NeoSlider
                        min={1}
                        max={10}
                        step={0.5}
                        disabled={!compressorEnabled}
                        value={compressorSettings.ratio}
                        ariaLabel="Compressor Ratio"
                        onChange={(val) => setCompressorSettings({ ratio: val })}
                      />
                    </div>
                  </div>
                </div>

                {/* Safety Limiter & Anti-Clipping */}
                <div className="pt-3 border-t border-white/10">
                  <div className="flex items-center justify-between pb-2 border-b border-white/10 mb-2.5">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-300" />
                      <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                        Transparent Limiter
                      </h3>
                    </div>
                    <NeoToggle
                      checked={limiterEnabled}
                      onChange={() => setLimiterEnabled(!limiterEnabled)}
                      label="Toggle Transparent Limiter"
                    />
                  </div>

                  {/* Limiter Real-Time Meter */}
                  <div className="p-3 nt-recessed flex items-center justify-between">
                    <span className="text-[11px] text-slate-300">Peak Reduction:</span>
                    <div className="flex items-center gap-2 tabular-nums">
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          !limiterEnabled
                            ? 'bg-slate-600'
                            : limiterStatus.isLimiting
                            ? 'bg-amber-400 animate-pulse'
                            : 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)]'
                        }`}
                      />
                      <span
                        className={`text-xs font-bold ${
                          limiterStatus.isLimiting ? 'text-amber-300' : 'text-emerald-300'
                        }`}
                      >
                        -{limiterStatus.reductionDb.toFixed(1)} dB
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-3 nt-recessed text-[10.5px] text-slate-300">
                Phase 3 passthrough hook verified: spatial matrix insert active.
              </div>
            </div>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
};
