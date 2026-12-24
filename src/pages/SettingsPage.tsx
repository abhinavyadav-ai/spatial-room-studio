import React, { useState, useEffect } from 'react';
import {
  Palette,
  Sliders,
  Cpu,
  Monitor,
  Zap,
  Globe,
  RotateCcw,
  Check,
  Minimize2,
  Activity,
  Download,
  Upload,
  ShieldCheck,
  PlayCircle,
  Layers,
  CheckCircle2,
  XCircle,
  Clock,
  Volume2,
  Sparkles,
} from 'lucide-react';
import { useSettingsStore } from '../stores/settingsStore';
import { useAudioStore } from '../stores/audioStore';
import { THEME_OPTIONS } from '../utils/theme';
import { audioEngine } from '../audio/AudioEngine';
import { performanceGovernor, type GovernorSnapshot } from '../audio/PerformanceGovernor';
import { selfTestEngine, type FullAuditReport } from '../audio/SelfTestEngine';
import { NeoToggle, NeoDottedLoader } from '../components/common/NeoTactileControls';
import { runTransitionSafe } from '../utils/uiAudioIsolation';
import { deviceAutoEqService, type DeviceAutoEqStatus } from '../services/deviceAutoEqService';
import { useSleepTimerStore } from '../stores/sleepTimerStore';
import { useSystemAudioStore } from '../stores/systemAudioStore';
import { isAppFocused } from '../utils/windowFocus';
import {
  buildBackendUrl,
  getCompanionServerUrl,
  isMobileViewportOrNative,
  setCompanionServerUrl,
} from '../utils/backendUrl';
import type { SampleRate, BufferSize, BufferProfile, AudioQuality, ProcessingQuality, Language, VisualFxMode } from '../types/settings';

function sanitizeDiagnosticPayload(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (typeof val === 'string') {
    if (/^https?:\/\//i.test(val)) {
      return '[redacted-url]';
    }
    return val;
  }
  if (Array.isArray(val)) {
    return val.map(sanitizeDiagnosticPayload);
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (/token|cookie|auth|secret|password|apikey|api_key|headers|query|url|href/i.test(k)) {
        continue;
      }
      out[k] = sanitizeDiagnosticPayload(v);
    }
    return out;
  }
  return val;
}

export const SettingsPage: React.FC = () => {
  const {
    theme,
    setTheme,
    sampleRate,
    setSampleRate,
    bufferSize,
    setBufferSize,
    bufferProfile,
    setBufferProfile,
    audioQuality,
    setAudioQuality,
    losslessClarityEnabled,
    setLosslessClarityEnabled,
    processingQuality,
    setProcessingQuality,
    cpuSaverMode,
    setCpuSaverMode,
    gpuVisualEffects,
    setGpuVisualEffects,
    visualFxMode,
    setVisualFxMode,
    vinylBrakeEnabled,
    setVinylBrakeEnabled,
    radioTuningTransitionEnabled,
    setRadioTuningTransitionEnabled,
    launchOnStartup,
    setLaunchOnStartup,
    minimizeToTray,
    setMinimizeToTray,
    language,
    setLanguage,
    exportBackupJson,
    importBackupJson,
    resetDefaults,
  } = useSettingsStore();

  // Diagnostics & Crossfade State
  const isDirectMode = useAudioStore((s) => s.isDirectMode);
  const toggleDirectMode = useAudioStore((s) => s.toggleDirectMode);
  const sweetFadesEnabled = useAudioStore((s) => s.sweetFadesEnabled);
  const sweetFadeDurationSec = useAudioStore((s) => s.sweetFadeDurationSec);
  const setSweetFadesEnabled = useAudioStore((s) => s.setSweetFadesEnabled);
  const setSweetFadeDurationSec = useAudioStore((s) => s.setSweetFadeDurationSec);
  const autoLoudnessEnabled = useAudioStore((s) => s.autoLoudnessEnabled);
  const setAutoLoudnessEnabled = useAudioStore((s) => s.setAutoLoudnessEnabled);
  const [deviceEqStatus, setDeviceEqStatus] = useState<DeviceAutoEqStatus>(() =>
    deviceAutoEqService.getStatus()
  );
  const sleepIsActive = useSleepTimerStore((s) => s.isActive);
  const sleepPreset = useSleepTimerStore((s) => s.preset);
  const startSleepTimer = useSleepTimerStore((s) => s.startTimer);
  const cancelSleepTimer = useSleepTimerStore((s) => s.cancelTimer);

  useEffect(() => {
    return deviceAutoEqService.subscribe(setDeviceEqStatus);
  }, []);
  const [engineHealth, setEngineHealth] = useState(() => audioEngine.getAudioEngineHealth());
  const [governorSnap, setGovernorSnap] = useState<GovernorSnapshot>(() => performanceGovernor.getSnapshot());
  const [diagNotice, setDiagNotice] = useState<string | null>(null);
  const [auditReport, setAuditReport] = useState<FullAuditReport | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [testProgress, setTestProgress] = useState<{ current: number; total: number; name: string } | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [companionUrlInput, setCompanionUrlInput] = useState<string>(() => getCompanionServerUrl());
  const [companionStatus, setCompanionStatus] = useState<string | null>(null);

  // Poll diagnostics every 1.5 seconds (paused when unfocused/hidden)
  useEffect(() => {
    const unsubGov = performanceGovernor.subscribe(setGovernorSnap);
    const timer = setInterval(() => {
      if (!isAppFocused() || document.hidden) return;
      setEngineHealth(audioEngine.getAudioEngineHealth());
    }, 1500);
    return () => {
      unsubGov();
      clearInterval(timer);
    };
  }, []);

  const handleResetAudioEngine = async () => {
    await audioEngine.resetAudioEngine();
    setEngineHealth(audioEngine.getAudioEngineHealth());
    setDiagNotice('Audio Engine context reset & DSP nodes stabilized.');
    setTimeout(() => setDiagNotice(null), 3500);
  };

  const handleReconnectOutputDevice = async () => {
    const ok = await audioEngine.reconnectOutputDevice();
    setEngineHealth(audioEngine.getAudioEngineHealth());
    setDiagNotice(ok ? 'Active audio output device reconnected cleanly.' : 'Failed to reconnect output device.');
    setTimeout(() => setDiagNotice(null), 3500);
  };

  const handleClearTempAudioCache = async () => {
    try {
      const res = await fetch(buildBackendUrl('/api/audio/cache/clear'), { method: 'POST' });
      const data = await res.json();
      const mb = data.freedBytes ? (data.freedBytes / (1024 * 1024)).toFixed(1) : '0.0';
      setDiagNotice(`Cleared ${data.removedFiles ?? 0} temporary stream cache files (${mb} MB freed). Offline vault preserved.`);
    } catch (err) {
      setDiagNotice(`Cache clear failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    setTimeout(() => setDiagNotice(null), 4500);
  };

  const handleExportDiagnosticReport = () => {
    const sysState = useSystemAudioStore.getState();
    const rawReport = {
      generatedAt: new Date().toISOString(),
      audioEngine: engineHealth,
      performanceGovernor: governorSnap,
      wasapiLoopback: {
        active: sysState.nativeLoopbackActive || sysState.isCapturing,
        mode: sysState.mode,
        sampleRate: sysState.sampleRate,
        latencyMs: sysState.latencyMs,
        droppedFrames: sysState.droppedFrames,
        bufferOccupancyPct: sysState.bufferOccupancyPct,
      },
      settings: {
        sampleRate,
        bufferSize,
        bufferProfile,
        audioQuality,
        processingQuality,
        cpuSaverMode,
        gpuVisualEffects,
        visualFxMode,
        vinylBrakeEnabled,
      },
    };
    const sanitized = sanitizeDiagnosticPayload(rawReport);
    const blob = new Blob([JSON.stringify(sanitized, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spatial-studio-diagnostics-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setDiagNotice('Sanitized diagnostic report exported (tokens/cookies/upstream URLs stripped).');
    setTimeout(() => setDiagNotice(null), 4000);
  };

  const handleRunSelfTest = async () => {
    setIsTesting(true);
    setAuditReport(null);
    try {
      const report = await selfTestEngine.runFullAudit((current, total, result) => {
        setTestProgress({ current, total, name: result.name });
      });
      setAuditReport(report);
    } catch (err) {
      console.error('Audit run failed:', err);
    } finally {
      setIsTesting(false);
      setTestProgress(null);
    }
  };

  const handleExportBackup = () => {
    const jsonString = exportBackupJson();
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spatial-studio-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        const success = importBackupJson(content);
        if (success) {
          setImportNotice('Studio settings & room configuration restored successfully!');
          setTimeout(() => setImportNotice(null), 4000);
        } else {
          setImportNotice('Error: Invalid backup file format or version mismatch.');
          setTimeout(() => setImportNotice(null), 4000);
        }
      }
    };
    reader.readAsText(file);
    // Reset input
    e.target.value = '';
  };

  const sampleRates: SampleRate[] = [44100, 48000, 96000];
  const bufferSizes: BufferSize[] = [256, 512, 1024, 2048];
  const bufferProfiles: { id: BufferProfile; title: string; desc: string }[] = [
    { id: 'low-latency', title: 'Low Latency (1024f)', desc: 'Tight response for local monitoring' },
    { id: 'balanced', title: 'Balanced (2048f)', desc: 'Moderate safety margin for multitasking' },
    { id: 'maximum-stability', title: 'Max Stability (4096f)', desc: 'Default: drop-free playback & Bluetooth safety' },
  ];

  const qualityOptions: { id: AudioQuality; title: string; desc: string }[] = [
    { id: 'standard', title: 'Standard Quality', desc: '16-bit 44.1kHz • Low CPU usage for older systems' },
    { id: 'studio', title: 'Studio Master (Recommended)', desc: '24-bit 48.0kHz • Reference audio fidelity' },
    { id: 'audiophile', title: 'Audiophile Pro', desc: '24-bit 96.0kHz • Ultra-high frequency resolution' },
  ];

  const processingOptions: { id: ProcessingQuality; title: string; desc: string }[] = [
    { id: 'ultra-low', title: 'Ultra-Low Latency', desc: 'Optimized for real-time gaming & live monitoring (<5ms)' },
    { id: 'balanced', title: 'Balanced Studio', desc: 'Smooth buffer headroom with zero clicks or dropouts' },
    { id: 'high-precision', title: '64-Bit Float Precision', desc: 'Maximum mathematical accuracy for spatial filters' },
  ];

  const languages: { id: Language; label: string }[] = [
    { id: 'en-US', label: 'English (United States)' },
    { id: 'en-GB', label: 'English (United Kingdom)' },
    { id: 'hi-IN', label: 'Hindi (हिन्दी)' },
  ];

  return (
    <div className="neo-tactile-page p-6 overflow-y-auto h-full select-none">
      <div className="space-y-6 max-w-5xl mx-auto pb-24">
      {/* Header */}
      <div className="p-6 nt-shell-hero flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 mb-1 flex-wrap">
            <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
              STUDIO PREFERENCES & DSP SETTINGS
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/20 text-cyan-200 border border-cyan-400/40">
              Persisted in Storage
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-300">
            Configure Web Audio DSP engine parameters, visual themes, hardware performance, and startup behavior
          </p>
        </div>

        <button
          onClick={resetDefaults}
          className="px-4 py-2 rounded-full text-xs font-bold nt-pill cursor-pointer flex items-center gap-1.5 self-start sm:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[#315efb]" />
          <span>Reset Defaults</span>
        </button>
      </div>

      {/* 1. Theme Selector (All 5 Switchable Themes) */}
      <div className="p-5 nt-shell">
        <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#2ee6ff]" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">
              Desktop Visual Themes (5 Live Styles)
            </h3>
          </div>
          <span className="text-[10.5px] text-cyan-200 font-bold uppercase">
            Active: {theme}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {THEME_OPTIONS.map((t) => {
            const isActive = theme === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTheme(t.id)}
                className={`p-3.5 rounded-2xl text-left cursor-pointer flex flex-col justify-between ${
                  isActive
                    ? 'nt-pill-active nt-cyan-ring'
                    : 'nt-pill'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/40 shadow-inner"
                        style={{ backgroundColor: t.previewColor }}
                      />
                      <span
                        className="w-2.5 h-2.5 rounded-full shadow"
                        style={{ backgroundColor: t.accentColor }}
                      />
                    </div>
                    {isActive && <Check className="w-4 h-4 text-[#2ee6ff]" />}
                  </div>
                  <div className={`text-xs font-bold mb-1 ${isActive ? 'text-white' : 'text-[#121a26]'}`}>
                    {t.name}
                  </div>
                  <p className={`text-[10.5px] leading-snug ${isActive ? 'text-blue-100' : 'text-[#46556b]'}`}>
                    {t.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Audio Engine & Sampling Rates */}
      <div className="p-5 nt-shell space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#2ee6ff]" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">
              Acoustic DSP Engine Parameters
            </h3>
          </div>
          <span className="text-[11px] text-cyan-200 font-semibold">
            Real-Time Low-Latency Audio Bus
          </span>
        </div>

        {/* Audio Quality Tiers */}
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-slate-300 block mb-2.5">
            Audio Fidelity Profile
          </span>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {qualityOptions.map((opt) => {
              const isSelected = audioQuality === opt.id;
              return (
                <button
                  key={opt.id}
                  onClick={() => runTransitionSafe(() => setAudioQuality(opt.id))}
                  className={`p-3.5 rounded-2xl text-left cursor-pointer ${
                    isSelected
                      ? 'nt-pill-active nt-cyan-ring'
                      : 'nt-pill'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className={`text-xs font-bold ${isSelected ? 'text-white' : 'text-[#121a26]'}`}>{opt.title}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#2ee6ff]" />}
                  </div>
                  <div className={`text-[10.5px] leading-snug ${isSelected ? 'text-blue-100' : 'text-[#46556b]'}`}>{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sample Rate & Buffer Size Grids */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Sample Rate */}
          <div className="p-4 nt-recessed">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-200 block mb-2.5">
              Sample Rate (Hz)
            </span>
            <div className="grid grid-cols-3 gap-2">
              {sampleRates.map((rate) => (
                <button
                  key={rate}
                  onClick={() => setSampleRate(rate)}
                  className={`py-2 px-2 rounded-full text-center text-xs font-bold cursor-pointer tabular-nums ${
                    sampleRate === rate
                      ? 'nt-pill-active nt-cyan-ring'
                      : 'nt-pill'
                  }`}
                >
                  {(rate / 1000).toFixed(1)} kHz
                </button>
              ))}
            </div>
            <span className="text-[10.5px] text-slate-300 block mt-2.5">
              Matches your hardware audio interface native clock.
            </span>
          </div>

          {/* Buffer Size */}
          <div className="p-4 nt-recessed">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-200 block mb-2.5">
              Audio Worklet Buffer Size
            </span>
            <div className="grid grid-cols-4 gap-2">
              {bufferSizes.map((size) => (
                <button
                  key={size}
                  onClick={() => setBufferSize(size)}
                  className={`py-2 px-1 rounded-full text-center text-xs font-bold cursor-pointer tabular-nums ${
                    bufferSize === size
                      ? 'nt-pill-active nt-cyan-ring'
                      : 'nt-pill'
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>
            <span className="text-[10.5px] text-slate-300 block mt-2.5">
              Browser AudioWorklet renders in fixed 128-frame quanta; this setting controls adaptive buffer headroom (auto-escalates on repeated underruns).
            </span>

            {/* Adaptive Buffer Stability Profiles */}
            <div className="mt-4 pt-3 border-t border-white/10">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-200 block mb-2">
                Buffer Stability Profile
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {bufferProfiles.map((prof) => {
                  const active = bufferProfile === prof.id;
                  return (
                    <button
                      key={prof.id}
                      onClick={() => setBufferProfile(prof.id)}
                      className={`p-2.5 rounded-xl text-left cursor-pointer ${
                        active ? 'nt-pill-active nt-cyan-ring' : 'nt-pill'
                      }`}
                    >
                      <div className={`text-[11px] font-bold ${active ? 'text-white' : 'text-[#121a26]'}`}>
                        {prof.title}
                      </div>
                      <div className={`text-[10px] leading-snug mt-0.5 ${active ? 'text-blue-100' : 'text-[#46556b]'}`}>
                        {prof.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Processing Quality Mode */}
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-slate-300 block mb-2.5">
            Processing Optimization Algorithm
          </span>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {processingOptions.map((opt) => {
              const isSelected = processingQuality === opt.id;
              return (
                <button
                  key={opt.id}
                  onClick={() => setProcessingQuality(opt.id)}
                  className={`p-3.5 rounded-2xl text-left cursor-pointer ${
                    isSelected
                      ? 'nt-pill-active nt-cyan-ring'
                      : 'nt-pill'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className={`text-xs font-bold ${isSelected ? 'text-white' : 'text-[#121a26]'}`}>{opt.title}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#2ee6ff]" />}
                  </div>
                  <div className={`text-[10.5px] leading-snug ${isSelected ? 'text-blue-100' : 'text-[#46556b]'}`}>{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Lossless Clarity Mastering Switch */}
        <div className="p-4 nt-recessed flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs font-bold text-white flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-[#2ee6ff]" />
              <span>Lossless Clarity Mastering Chain</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  losslessClarityEnabled
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35'
                    : 'bg-white/5 text-slate-300 border-white/10'
                }`}
              >
                {losslessClarityEnabled ? 'ACTIVE' : 'BYPASSED'}
              </span>
            </div>
            <div className="text-[11px] text-slate-300 mt-0.5">
              24 Hz sub-rumble high-pass, 65 Hz tight low-shelf (+1.5 dB), 3.2 kHz micro-detail (+1.2 dB), 12.5 kHz air (+1.8 dB), and -2.5 dB headroom into soft limiter.
            </div>
          </div>
          <NeoToggle
            checked={losslessClarityEnabled}
            onChange={() => setLosslessClarityEnabled(!losslessClarityEnabled)}
            label="Toggle Lossless Clarity Mastering"
          />
        </div>

        {/* Auto-Crossfade (Sweet Fades) */}
        <div className="pt-4 mt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-white flex items-center gap-2">
              <span>Auto-Crossfade (Smooth Queue Transitions)</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-200 border border-cyan-400/30">
                {sweetFadesEnabled ? `${sweetFadeDurationSec}s Equal-Power` : 'Off'}
              </span>
            </div>
            <div className="text-[11px] text-slate-300 mt-0.5">
              Ramps down outgoing track gain while fading in the next prefetched track smoothly
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {([
              { label: 'Off', enabled: false, sec: sweetFadeDurationSec },
              { label: '3s', enabled: true, sec: 3 },
              { label: '5s', enabled: true, sec: 5 },
              { label: '8s', enabled: true, sec: 8 },
            ] as const).map((opt) => {
              const isSelected = opt.enabled
                ? sweetFadesEnabled && Math.round(sweetFadeDurationSec) === opt.sec
                : !sweetFadesEnabled;
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    if (!opt.enabled) {
                      setSweetFadesEnabled(false);
                    } else {
                      setSweetFadeDurationSec(opt.sec);
                      setSweetFadesEnabled(true);
                    }
                  }}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                    isSelected ? 'nt-pill-active nt-cyan-ring' : 'nt-pill'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Auto-Volume Leveler (-14 dBFS RMS) */}
        <div className="pt-4 mt-4 border-t border-white/10 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-white">Auto-Volume Leveler (Smart Loudness Match)</div>
            <div className="text-[11px] text-slate-300 mt-0.5">
              {autoLoudnessEnabled
                ? 'Active (-14 dBFS RMS target, clamped -9 dB to +6 dB pre-limiter)'
                : 'Off (zero RMS interval or gain math running)'}
            </div>
          </div>
          <NeoToggle
            checked={autoLoudnessEnabled}
            onChange={() => setAutoLoudnessEnabled(!autoLoudnessEnabled)}
            label="Toggle Auto-Volume Leveler"
          />
        </div>

        {/* Auto Device-Detect EQ Profiles */}
        <div className="pt-4 mt-4 border-t border-white/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-bold text-white">Auto Device-Detect EQ Profiles</div>
            <div className="text-[11px] text-slate-300 mt-0.5 truncate">
              {deviceEqStatus.enabled
                ? `Detected: ${deviceEqStatus.detectedDeviceLabel} → ${deviceEqStatus.matchedEqPreset}`
                : 'Off (switches EQ profile automatically when Bluetooth, AUX, or DAC changes)'}
            </div>
          </div>
          <NeoToggle
            checked={deviceEqStatus.enabled}
            onChange={() => deviceAutoEqService.setEnabled(!deviceEqStatus.enabled)}
            label="Toggle Auto Device-Detect EQ"
          />
        </div>

        {/* Smart Sleep Timer (30s Smooth Linear Fade-Out) */}
        <div className="pt-4 mt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-white">Smart Sleep Timer (30s Linear Fade-Out)</div>
            <div className="text-[11px] text-slate-300 mt-0.5">
              Fades smoothly over the final 30s, stops Dual Audio & playback, and restores volume
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
            {(
              [
                { id: 'off', label: 'Off' },
                { id: '15m', label: '15m' },
                { id: '30m', label: '30m' },
                { id: '45m', label: '45m' },
                { id: '60m', label: '60m' },
                { id: 'end-of-track', label: 'End of Track' },
              ] as const
            ).map((opt) => {
              const selected =
                opt.id === 'off' ? !sleepIsActive : sleepIsActive && sleepPreset === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    if (opt.id === 'off') cancelSleepTimer();
                    else startSleepTimer(opt.id);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                    selected ? 'nt-pill-active nt-cyan-ring' : 'nt-pill'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 3. Performance & System Behavior (Frosted Light-Pearl Ceramic Settings Group) */}
      <div className="p-5 nt-card-pearl">
        <div className="flex items-center justify-between pb-3 border-b border-slate-900/10 mb-4">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[#315efb]" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-[#121a26]">
              Hardware Acceleration & Startup
            </h3>
          </div>
          <span className="text-[11px] font-bold text-[#315efb]">
            System Level Switches
          </span>
        </div>

        <div className="space-y-3">
          {/* Global Visual FX Quality Mode */}
          <div className="p-3.5 nt-pearl-sub flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Sparkles className="w-5 h-5 text-[#315efb] shrink-0" />
              <div>
                <div className="text-xs font-bold text-[#121a26]">Visual FX Quality Mode</div>
                <div className="text-[10.5px] text-[#46556b]">
                  Off: static artwork &amp; zero animations. Lite/Studio: minimalist Zero-Gravity levitation &amp; soft Aurora ring (auto-paused in background).
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-900/10 border border-slate-900/10 shrink-0">
              {(
                [
                  { id: 'off', label: 'Off' },
                  { id: 'lite', label: 'Lite' },
                  { id: 'studio', label: 'Studio' },
                ] as { id: VisualFxMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setVisualFxMode(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-transform duration-100 active:scale-[0.96] cursor-pointer ${
                    visualFxMode === opt.id
                      ? 'bg-[#315efb] text-white shadow-sm'
                      : 'text-[#46556b] hover:text-[#121a26]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Vinyl Brake Pause/Play Transition Toggle */}
          <div className="p-3.5 nt-pearl-sub flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <PlayCircle className="w-5 h-5 text-[#315efb] shrink-0" />
              <div>
                <div className="text-xs font-bold text-[#121a26]">Turntable Vinyl Brake Pause / Play</div>
                <div className="text-[10.5px] text-[#46556b]">
                  Smoothly pitches down and fades like an analog turntable when pausing instead of hard-stopping.
                </div>
              </div>
            </div>
            <NeoToggle
              checked={vinylBrakeEnabled}
              onChange={() => setVinylBrakeEnabled(!vinylBrakeEnabled)}
              label="Toggle Turntable Vinyl Brake"
            />
          </div>

          {/* Radio-Tuning Track Switch Transition Toggle */}
          <div className="p-3.5 nt-pearl-sub flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Volume2 className="w-5 h-5 text-[#315efb] shrink-0" />
              <div>
                <div className="text-xs font-bold text-[#121a26]">Radio-Tuning Track Switch</div>
                <div className="text-[10.5px] text-[#46556b]">
                  Plays a crisp 220ms synthesized analog band-pass dial static sweep when switching songs (Default OFF).
                </div>
              </div>
            </div>
            <NeoToggle
              checked={radioTuningTransitionEnabled}
              onChange={() => setRadioTuningTransitionEnabled(!radioTuningTransitionEnabled)}
              label="Toggle Radio-Tuning Track Switch"
            />
          </div>

          {/* GPU 3D Visual Effects Toggle */}
          <div className="p-3.5 nt-pearl-sub flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Monitor className="w-5 h-5 text-[#315efb] shrink-0" />
              <div>
                <div className="text-xs font-bold text-[#121a26]">GPU 3D Visual Effects</div>
                <div className="text-[10.5px] text-[#46556b]">
                  Enables real-time dynamic directional shadows, high-DPI canvas anti-aliasing, and glossy room materials.
                </div>
              </div>
            </div>
            <NeoToggle
              checked={gpuVisualEffects}
              onChange={() => setGpuVisualEffects(!gpuVisualEffects)}
              label="Toggle GPU 3D Visual Effects"
            />
          </div>

          {/* CPU Saver Mode Toggle */}
          <div className="p-3.5 nt-pearl-sub flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Cpu className="w-5 h-5 text-[#315efb] shrink-0" />
              <div>
                <div className="text-xs font-bold text-[#121a26]">CPU Saver Mode</div>
                <div className="text-[10.5px] text-[#46556b]">
                  Reduces background spectrum rendering rate to 30fps when minimized or inactive.
                </div>
              </div>
            </div>
            <NeoToggle
              checked={cpuSaverMode}
              onChange={() => setCpuSaverMode(!cpuSaverMode)}
              label="Toggle CPU Saver Mode"
            />
          </div>

          {/* Launch on Windows Startup Toggle */}
          <div className="p-3.5 nt-pearl-sub flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Zap className="w-5 h-5 text-[#315efb] shrink-0" />
              <div>
                <div className="text-xs font-bold text-[#121a26]">Launch on Windows Startup</div>
                <div className="text-[10.5px] text-[#46556b]">
                  Automatically launches Spatial Room Studio minimized to the system tray on user login.
                </div>
              </div>
            </div>
            <NeoToggle
              checked={launchOnStartup}
              onChange={() => setLaunchOnStartup(!launchOnStartup)}
              label="Toggle Launch on Windows Startup"
            />
          </div>

          {/* Minimize to System Tray Toggle */}
          <div className="p-3.5 nt-pearl-sub flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Minimize2 className="w-5 h-5 text-[#315efb] shrink-0" />
              <div>
                <div className="text-xs font-bold text-[#121a26]">Minimize to System Tray on Close</div>
                <div className="text-[10.5px] text-[#46556b]">
                  Closing the window keeps the DSP engine, loopback capture, and Wi-Fi phone bridge running uninterrupted.
                </div>
              </div>
            </div>
            <NeoToggle
              checked={minimizeToTray}
              onChange={() => setMinimizeToTray(!minimizeToTray)}
              label="Toggle Minimize to System Tray on Close"
            />
          </div>
        </div>
      </div>

      {/* 4. Real-Time Audio Engine Diagnostics & Health */}
      <div className="p-5 nt-shell space-y-4">
        <div className="flex flex-wrap items-center justify-between pb-3 border-b border-white/10 gap-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#2ee6ff]" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">
              Audio Engine Telemetry & Pipeline Diagnostics
            </h3>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Direct Hardware Bypass (Zero DSP) */}
            <button
              onClick={toggleDirectMode}
              className={`px-3.5 py-1.5 rounded-full flex items-center gap-1.5 text-xs font-bold cursor-pointer ${
                isDirectMode
                  ? 'nt-pill-active nt-cyan-ring'
                  : 'nt-pill'
              }`}
              title={isDirectMode ? 'Direct Mode ACTIVE: All DSP bypassed straight to hardware destination' : 'Enable Direct Hardware Bypass'}
            >
              <Zap className={`w-3.5 h-3.5 ${isDirectMode ? 'text-[#2ee6ff]' : 'text-[#315efb]'}`} />
              <span>{isDirectMode ? 'Direct Mode (DSP Bypassed)' : 'Direct Mode: Off'}</span>
            </button>

            <button
              onClick={async () => {
                await audioEngine.testSpeakerBeep();
              }}
              className="px-3.5 py-1.5 rounded-full nt-pill-emerald flex items-center gap-1.5 text-xs font-bold cursor-pointer"
              title="Test Speaker Beep: Direct 440Hz 0.3s tone to audioCtx.destination"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Test Speaker Beep (440Hz)</span>
            </button>
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${isDirectMode ? 'bg-amber-400' : 'bg-[#2ee6ff] animate-pulse'}`} />
              <span className={`text-[11px] font-bold uppercase ${isDirectMode ? 'text-amber-300' : 'text-cyan-200'}`}>
                {isDirectMode ? 'Direct (Zero DSP)' : 'DSP Bus Active'}
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3.5 nt-recessed">
            <div className="text-[10px] text-slate-400 uppercase">Context / Playback</div>
            <div className="text-sm font-bold text-emerald-300 uppercase mt-0.5">
              {engineHealth.state} • {engineHealth.playbackState}
            </div>
          </div>
          <div className="p-3.5 nt-recessed">
            <div className="text-[10px] text-slate-400 uppercase">Processing / Output Rate</div>
            <div className="text-xs font-bold text-white mt-0.5 tabular-nums">
              {engineHealth.processingSampleRate.toLocaleString()} Hz •{' '}
              <span className="text-slate-300">
                {engineHealth.outputSampleRate ? `${engineHealth.outputSampleRate.toLocaleString()} Hz` : 'OS Shared'}
              </span>
            </div>
          </div>
          <div className="p-3.5 nt-recessed">
            <div className="text-[10px] text-slate-400 uppercase">Buffer &amp; Latency</div>
            <div className="text-xs font-bold text-cyan-200 mt-0.5 tabular-nums">
              {engineHealth.bufferFrames}f ({engineHealth.bufferProfile}) • {engineHealth.totalLatencyMs}ms
            </div>
          </div>
          <div className="p-3.5 nt-recessed">
            <div className="text-[10px] text-slate-400 uppercase">Limiter &amp; Preamp</div>
            <div className={`text-xs font-bold mt-0.5 tabular-nums ${engineHealth.limiter.isLimiting ? 'text-amber-300' : 'text-slate-200'}`}>
              {engineHealth.limiter.reductionDb > 0 ? `-${engineHealth.limiter.reductionDb} dB` : '0.0 dB'} • Pre {engineHealth.preampDb} dB
            </div>
          </div>
          <div className="p-3.5 nt-recessed">
            <div className="text-[10px] text-slate-400 uppercase">Active Source Format</div>
            <div className="text-xs font-bold text-cyan-200 mt-0.5 truncate">
              {engineHealth.sourceMeta
                ? `${engineHealth.sourceMeta.codec || 'Audio'} ${engineHealth.sourceMeta.sampleRate ? `${Math.round(engineHealth.sourceMeta.sampleRate / 1000)}k` : ''} ${engineHealth.sourceMeta.isLossless ? '(Lossless)' : ''}`
                : 'Idle'}
            </div>
          </div>
          <div className="p-3.5 nt-recessed">
            <div className="text-[10px] text-slate-400 uppercase">Underruns / Clips Prevented</div>
            <div className="text-xs font-bold text-white mt-0.5 tabular-nums">
              {engineHealth.underrunCount} drops • {engineHealth.truePeak.preventedClips} prevented / {engineHealth.truePeak.clipCount} clipped
            </div>
          </div>
          <div className="p-3.5 nt-recessed">
            <div className="text-[10px] text-slate-400 uppercase">Output Sink / Dual Mode</div>
            <div className="text-xs font-bold text-slate-200 mt-0.5 truncate">
              {engineHealth.activeDeviceId || 'default'} • {engineHealth.multiSpeakerMode}
            </div>
          </div>
          <div className="p-3.5 nt-recessed">
            <div className="text-[10px] text-slate-400 uppercase">Renderer JS Heap</div>
            <div className="text-xs font-bold text-slate-200 mt-0.5 tabular-nums">
              {governorSnap.jsHeapUsedMb !== null
                ? `${governorSnap.jsHeapUsedMb} / ${governorSnap.jsHeapLimitMb} MB`
                : 'Unavailable in Sandbox'}
            </div>
          </div>
        </div>

        {/* Performance Governor & Recovery Actions */}
        <div className="p-4 nt-recessed space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-white flex items-center gap-2">
                <Cpu className="w-3.5 h-3.5 text-[#2ee6ff]" />
                <span>Audio Performance Governor: {governorSnap.label}</span>
              </div>
              <div className="text-[11px] text-slate-300 mt-0.5">
                {governorSnap.reason || 'Monitoring event-loop jitter, underruns, and memory cleanly without mutating user EQ/DSP.'}{' '}
                <span className="text-slate-400 tabular-nums">(Avg jitter: {governorSnap.avgLoopJitterMs} ms)</span>
              </div>
            </div>
            <button
              onClick={() => performanceGovernor.setAutoEnabled(!governorSnap.autoEnabled)}
              className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                governorSnap.autoEnabled ? 'nt-pill-active' : 'nt-pill'
              }`}
            >
              Auto-Governor: {governorSnap.autoEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
            <button
              onClick={handleResetAudioEngine}
              className="px-3.5 py-1.5 rounded-full text-xs font-bold nt-pill cursor-pointer flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#315efb]" />
              <span>Reset Audio Engine</span>
            </button>
            <button
              onClick={handleReconnectOutputDevice}
              className="px-3.5 py-1.5 rounded-full text-xs font-bold nt-pill cursor-pointer flex items-center gap-1.5"
            >
              <Volume2 className="w-3.5 h-3.5 text-[#315efb]" />
              <span>Reconnect Output Device</span>
            </button>
            <button
              onClick={handleClearTempAudioCache}
              className="px-3.5 py-1.5 rounded-full text-xs font-bold nt-pill cursor-pointer flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#315efb]" />
              <span>Clear Temp Stream Cache</span>
            </button>
            <button
              onClick={handleExportDiagnosticReport}
              className="px-3.5 py-1.5 rounded-full text-xs font-bold nt-pill-active cursor-pointer flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#2ee6ff]" />
              <span>Export Sanitized Report</span>
            </button>
          </div>

          {diagNotice && (
            <div className="text-xs font-semibold text-cyan-200 bg-cyan-500/10 border border-cyan-400/30 rounded-xl px-3 py-2">
              {diagNotice}
            </div>
          )}

          {engineHealth.recentErrors.length > 0 && (
            <div className="pt-2 border-t border-white/10">
              <div className="text-[10px] font-bold uppercase text-amber-300 mb-1.5">
                Recent Bounded Errors ({engineHealth.recentErrors.length})
              </div>
              <div className="space-y-1 max-h-28 overflow-y-auto text-[11px] font-mono text-slate-300">
                {engineHealth.recentErrors.slice(-6).map((err, i) => (
                  <div key={i} className="truncate">
                    [{new Date(err.timestamp).toLocaleTimeString()}] {err.source}: {err.message}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Active Audio Modules Pills */}
        <div className="p-3.5 nt-recessed">
          <div className="flex items-center gap-2 mb-2.5 text-xs font-bold text-slate-200">
            <Layers className="w-3.5 h-3.5 text-[#2ee6ff]" />
            <span>Active DSP Modules in Audio Processing Graph ({engineHealth.activeModules.length})</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {engineHealth.activeModules.map((mod, i) => (
              <span
                key={i}
                className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-500/15 border border-cyan-400/30 text-cyan-200"
              >
                {mod}
              </span>
            ))}
          </div>
        </div>

        {/* 12-Subsystem Self-Test Audit Suite */}
        <div className="pt-2 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#2ee6ff]" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-white">
                  Full 12-Subsystem Self-Test Suite (Phases 1–6)
                </h4>
              </div>
              <p className="text-[11px] text-slate-300 mt-0.5">
                Verifies AudioContext clock, 10-band EQ, Smart Bass, 8D kill switch, master presets, room acoustics, routing, calibration, Wi-Fi bridge, and storage.
              </p>
            </div>

            <button
              onClick={handleRunSelfTest}
              disabled={isTesting}
              className={`px-5 py-2.5 rounded-full text-xs font-bold cursor-pointer flex items-center gap-2 shrink-0 ${
                isTesting
                  ? 'nt-pill-active nt-cyan-ring'
                  : 'nt-pill-active'
              }`}
            >
              {isTesting ? (
                <>
                  <NeoDottedLoader size={18} />
                  <span className="tabular-nums">Testing Subsystems ({testProgress?.current || 0}/12)...</span>
                </>
              ) : (
                <>
                  <PlayCircle className="w-4 h-4 text-[#2ee6ff]" />
                  <span>Run 1-Click Full System Audit</span>
                </>
              )}
            </button>
          </div>

          {/* Testing Progress Banner */}
          {isTesting && testProgress && (
            <div className="p-3.5 nt-recessed nt-cyan-ring flex items-center justify-between text-xs text-cyan-200">
              <span className="flex items-center gap-2">
                <NeoDottedLoader size={18} />
                Probing: {testProgress.name}
              </span>
              <span className="font-bold tabular-nums">{testProgress.current} / {testProgress.total}</span>
            </div>
          )}

          {/* Full Audit Results */}
          {auditReport && (
            <div className={`p-4 rounded-2xl border space-y-4 ${
              auditReport.allPassed
                ? 'bg-emerald-950/25 border-emerald-400/40'
                : 'bg-rose-950/25 border-rose-400/40'
            }`}>
              {/* Header Summary */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/10">
                <div className="flex items-center gap-2.5">
                  {auditReport.allPassed ? (
                    <div className="w-7 h-7 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center">
                      <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                    </div>
                  ) : (
                    <div className="w-7 h-7 rounded-xl bg-rose-500/20 border border-rose-400/40 flex items-center justify-center">
                      <XCircle className="w-4 h-4 text-rose-300" />
                    </div>
                  )}
                  <div>
                    <div className="text-xs font-bold text-white flex items-center gap-2 flex-wrap">
                      <span>{auditReport.allPassed ? 'ALL 12 SUBSYSTEMS PASSED WITH 100% HEALTH' : 'AUDIT COMPLETED WITH ISSUES'}</span>
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                        auditReport.allPassed
                          ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                          : 'bg-rose-500/20 text-rose-200 border border-rose-400/35'
                      }`}>
                        {auditReport.passedTests} / {auditReport.totalTests} PASS
                      </span>
                    </div>
                    <div className="text-[10.5px] text-slate-300 flex items-center gap-3 mt-0.5 tabular-nums">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-[#2ee6ff]" />
                        Duration: {auditReport.durationMs}ms
                      </span>
                      <span>•</span>
                      <span>Timestamp: {new Date(auditReport.timestamp).toLocaleTimeString()}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Subsystem Results Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {auditReport.subsystems.map((sub) => (
                  <div
                    key={sub.id}
                    className={`p-3 nt-recessed text-xs space-y-1.5 ${
                      sub.passed
                        ? 'border-emerald-400/25 text-slate-200'
                        : 'border-rose-400/45 text-rose-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold truncate">
                        {sub.passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                        )}
                        <span className="truncate tabular-nums">
                          {String(sub.id).padStart(2, '0')}. {sub.name}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">{sub.durationMs}ms</span>
                    </div>
                    <div className="text-[11px] text-slate-300 pl-5 leading-relaxed">
                      {sub.message}
                    </div>
                    {sub.details && sub.details.length > 0 && (
                      <div className="pl-5 pt-1 space-y-0.5 text-[10px] text-slate-400">
                        {sub.details.map((d, idx) => (
                          <div key={idx} className="truncate">• {d}</div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 5. Backup, Restore & Reset Configuration */}
      <div className="p-5 nt-shell space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-[#2ee6ff]" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">
              Profile Backup, Restore & Reset
            </h3>
          </div>
          <span className="text-[10px] text-slate-400">
            JSON Schema v1
          </span>
        </div>

        <p className="text-xs text-slate-300">
          Export your complete studio profile including custom 10-band EQ presets, virtual surround width, 3D speaker coordinates, and multi-speaker delay calibration settings.
        </p>

        {importNotice && (
          <div className="p-3 nt-recessed nt-cyan-ring text-cyan-200 text-xs font-semibold">
            {importNotice}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {/* Export Button */}
          <button
            onClick={handleExportBackup}
            className="px-4 py-2 rounded-full text-xs font-bold nt-pill cursor-pointer flex items-center gap-2"
          >
            <Download className="w-3.5 h-3.5 text-[#315efb]" />
            <span>Export Studio Profile JSON</span>
          </button>

          {/* Import Button */}
          <label className="px-4 py-2 rounded-full text-xs font-bold nt-pill cursor-pointer flex items-center gap-2">
            <Upload className="w-3.5 h-3.5 text-[#315efb]" />
            <span>Import Studio Profile JSON</span>
            <input
              type="file"
              accept=".json"
              onChange={handleImportBackup}
              className="hidden"
            />
          </label>

          {/* Factory Reset */}
          <button
            onClick={() => {
              if (window.confirm('Reset all audio presets, room layout, and theme preferences to factory defaults?')) {
                resetDefaults();
                localStorage.removeItem('spatial_room_store_v1');
                localStorage.removeItem('spatial_studio_audio_store_v1');
                localStorage.removeItem('spatial_studio_multispeaker_v1');
                window.location.reload();
              }
            }}
            className="px-4 py-2 rounded-full text-xs font-bold nt-pill-danger cursor-pointer flex items-center gap-2 ml-auto"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Factory Reset Defaults</span>
          </button>
        </div>
      </div>

      {/* 6. Mobile & PC Companion Bridge */}
      <div className="p-5 nt-shell space-y-3">
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#2ee6ff]" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">
              Android Companion PC Server Bridge
            </h3>
          </div>
          <span className="text-[10px] font-mono text-slate-400">
            {isMobileViewportOrNative() ? 'Mobile APK Mode' : 'Desktop Mode'}
          </span>
        </div>
        <p className="text-xs text-slate-300">
          When running the Android APK, local audio files and the full Web Audio DSP engine run offline on your phone. To stream YouTube or control Dual Audio from this phone, enter your PC&apos;s Spatial Room Studio Wi-Fi URL (for example <code className="text-cyan-300">http://192.168.1.50:3005</code>).
        </p>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="url"
            value={companionUrlInput}
            onChange={(e) => setCompanionUrlInput(e.target.value)}
            placeholder="http://192.168.1.50:3005"
            className="flex-1 px-3.5 py-2 rounded-xl bg-black/40 border border-white/15 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
          />
          <button
            type="button"
            onClick={() => {
              const saved = setCompanionServerUrl(companionUrlInput);
              setCompanionUrlInput(saved);
              setCompanionStatus(saved ? `Saved PC Companion URL: ${saved}` : 'Cleared Companion URL (offline mobile mode).');
            }}
            className="px-4 py-2 rounded-full text-xs font-bold nt-pill-active cursor-pointer shrink-0"
          >
            Save URL
          </button>
          <button
            type="button"
            onClick={async () => {
              const saved = setCompanionServerUrl(companionUrlInput);
              setCompanionUrlInput(saved);
              setCompanionStatus('Testing connection...');
              try {
                const target = buildBackendUrl('/api/yt/status');
                const res = await fetch(target, { signal: AbortSignal.timeout(4000) });
                setCompanionStatus(res.ok ? `Connected cleanly to ${target}` : `Server responded HTTP ${res.status}`);
              } catch (err) {
                setCompanionStatus(`Unreachable (${err instanceof Error ? err.message : String(err)})`);
              }
            }}
            className="px-4 py-2 rounded-full text-xs font-bold nt-pill cursor-pointer shrink-0"
          >
            Test Connection
          </button>
        </div>
        {companionStatus && (
          <div className="text-[11px] font-mono text-cyan-300">{companionStatus}</div>
        )}
      </div>

      {/* 7. Language Selector */}
      <div className="p-5 nt-shell">
        <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#2ee6ff]" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">
              Language & Regionalization
            </h3>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {languages.map((l) => {
            const isSelected = language === l.id;
            return (
              <button
                key={l.id}
                onClick={() => setLanguage(l.id)}
                className={`p-3.5 rounded-2xl text-left text-xs font-bold cursor-pointer flex items-center justify-between ${
                  isSelected
                    ? 'nt-pill-active nt-cyan-ring'
                    : 'nt-pill'
                }`}
              >
                <span>{l.label}</span>
                {isSelected && <Check className="w-3.5 h-3.5 text-[#2ee6ff]" />}
              </button>
            );
          })}
        </div>
      </div>
      </div>
    </div>
  );
};
