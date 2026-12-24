import { useShallow } from 'zustand/react/shallow';
import React, { useState, useEffect, useRef, useMemo, Suspense } from 'react';
import {
  Layers,
  Box,
  Volume2,
  RotateCw,
  Play,
  Square,
  Activity,
  CheckCircle,
  AlertTriangle,
  RotateCcw,
  Armchair,
  Bed,
  Sofa,
  X,
  Speaker,
  Bluetooth,
  Cable,
  Sparkles,
  Mic,
  Radio,
} from 'lucide-react';
import { useNativeDualStore } from '../stores/nativeDualStore';
import { useRoomStore } from '../stores/roomStore';
import { useSystemAudioStore } from '../stores/systemAudioStore';
import { useDeviceStore } from '../stores/deviceStore';
import { isAppFocused } from '../utils/windowFocus';
import { nativeDualClient } from '../services/nativeDualClient';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { NeoSlider, NeoDottedLoader } from '../components/common/NeoTactileControls';
import { SavedProfilesBar } from '../components/common/SavedProfilesBar';
import { DualRoutingAndSonarPanel } from '../components/DualRoutingAndSonarPanel';
import { DualStemRouterPanel } from '../components/DualStemRouterPanel';
import { HolographicRoomBlueprint } from '../components/room/HolographicRoomBlueprint';
import type { RoomLayoutPreset, ListenerModelType } from '../types/room';

// Lazy-load Three.js 3D Canvas so GPU/CPU is 0% when Tab 1 (Dual Speaker Sync) is active
const Room3DCanvas = React.lazy(() =>
  import('../components/3d/Room3DCanvas').then((m) => ({ default: m.Room3DCanvas }))
);

interface RoomSetupPageProps {
  onNavigate?: (page: string) => void;
}

export const RoomSetupPage: React.FC<RoomSetupPageProps> = () => {
  // =========================================================================
  // HOOKS: All Zustand stores and React hooks called unconditionally at top
  // =========================================================================
  const {
    isNativeDualActive,
    devices,
    auxDeviceId,
    btDeviceId,
    auxDelayMs,
    auxVolume,
    btVolume,
    status,
    isLoadingDevices,
    isSyncTesting,
    isAutoCalibrating,
    autoCalibrationResult,
    error: nativeDualError,
    toggleNativeDual,
    refreshDevices,
    setAuxDeviceId,
    setBtDeviceId,
    setAuxDelayMs,
    adjustAuxDelayMs,
    setAuxVolume,
    setBtVolume,
    runSyncClickTest,
    runAutoSyncCalibration,
    pollStatus,
  } = useNativeDualStore(
    useShallow((s) => ({
      isNativeDualActive: s.isNativeDualActive,
      devices: s.devices,
      auxDeviceId: s.auxDeviceId,
      btDeviceId: s.btDeviceId,
      auxDelayMs: s.auxDelayMs,
      auxVolume: s.auxVolume,
      btVolume: s.btVolume,
      status: s.status,
      isLoadingDevices: s.isLoadingDevices,
      isSyncTesting: s.isSyncTesting,
      isAutoCalibrating: s.isAutoCalibrating,
      autoCalibrationResult: s.autoCalibrationResult,
      error: s.error,
      toggleNativeDual: s.toggleNativeDual,
      refreshDevices: s.refreshDevices,
      setAuxDeviceId: s.setAuxDeviceId,
      setBtDeviceId: s.setBtDeviceId,
      setAuxDelayMs: s.setAuxDelayMs,
      adjustAuxDelayMs: s.adjustAuxDelayMs,
      setAuxVolume: s.setAuxVolume,
      setBtVolume: s.setBtVolume,
      runSyncClickTest: s.runSyncClickTest,
      runAutoSyncCalibration: s.runAutoSyncCalibration,
      pollStatus: s.pollStatus,
    }))
  );

  const {
    dimensions,
    setDimensions,
    preset,
    applyPreset,
    resetToRecommended,
    listenerType,
    setListenerType,
    entities,
    setEntityPosition,
    warnings,
  } = useRoomStore(
    useShallow((s) => ({
      dimensions: s.dimensions,
      setDimensions: s.setDimensions,
      preset: s.preset,
      applyPreset: s.applyPreset,
      resetToRecommended: s.resetToRecommended,
      listenerType: s.listenerType,
      setListenerType: s.setListenerType,
      entities: s.entities,
      setEntityPosition: s.setEntityPosition,
      warnings: s.warnings,
    }))
  );

  const isSystemCapturing = useSystemAudioStore((s) => s.isCapturing);
  const startSystemCapture = useSystemAudioStore((s) => s.startCapture);
  const stopSystemCapture = useSystemAudioStore((s) => s.stopCapture);
  const systemLatencyMs = useSystemAudioStore((s) => s.latencyMs);
  const systemDroppedFrames = useSystemAudioStore((s) => s.droppedFrames);
  const systemError = useSystemAudioStore((s) => s.errorMessage);
  const primaryDev = useDeviceStore((s) => s.outputs.find((o) => o.deviceId === s.primaryDeviceId));

  // Local tab and interaction state
  const [activeTab, setActiveTab] = useState<'sync' | 'room'>('sync');
  const [localDelay, setLocalDelay] = useState<number>(auxDelayMs);
  const [isDraggingSlider, setIsDraggingSlider] = useState<boolean>(false);
  const [testingSpeaker, setTestingSpeaker] = useState<'aux' | 'bt' | null>(null);
  const [dismissedError, setDismissedError] = useState<boolean>(false);
  const [canvasResetKey, setCanvasResetKey] = useState<number>(0);

  // References for timers
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const testTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Sync local slider delay when store updates from fine-tune buttons or presets
  useEffect(() => {
    if (!isDraggingSlider) {
      setLocalDelay(auxDelayMs);
    }
  }, [auxDelayMs, isDraggingSlider]);

  // Telemetry polling: Poll engine status with non-overlapping loop when Dual Mode is active
  useEffect(() => {
    let isCancelled = false;
    let timer: NodeJS.Timeout | null = null;

    if (isNativeDualActive) {
      refreshDevices();

      const pollLoop = async () => {
        if (isCancelled) return;
        if (isAppFocused() && !document.hidden) {
          try {
            await pollStatus();
          } catch {}
        }
        if (!isCancelled) {
          timer = setTimeout(pollLoop, 1000);
        }
      };

      timer = setTimeout(pollLoop, 500);
    }

    return () => {
      isCancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [isNativeDualActive, refreshDevices, pollStatus]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (testTimeoutRef.current) clearTimeout(testTimeoutRef.current);
    };
  }, []);

  // Filter clean WASAPI devices (exclude hands-free & mono endpoints)
  const wiredDevices = useMemo(() => {
    const list = devices.filter((d) => d.type === 'wired');
    return list.length > 0 ? list : devices.filter((d) => !d.name.toLowerCase().includes('bluetooth'));
  }, [devices]);

  const bluetoothDevices = useMemo(() => {
    const list = devices.filter((d) => d.type === 'bluetooth');
    return list.length > 0 ? list : devices;
  }, [devices]);

  // =========================================================================
  // HANDLERS
  // =========================================================================

  // Smooth 40ms debounced live delay adjustment
  const handleDelayChange = (value: number) => {
    setLocalDelay(value);
    setIsDraggingSlider(true);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(async () => {
      await setAuxDelayMs(value);
      setIsDraggingSlider(false);
    }, 40);
  };

  // 1-Click Preset selection
  const handlePresetSelect = async (presetMs: number) => {
    setLocalDelay(presetMs);
    await setAuxDelayMs(presetMs);
  };

  // One-Click AI Auto-Sync Calibration (0 Sound Delay)
  const handleAutoCalibrateSync = async () => {
    try {
      const res = await runAutoSyncCalibration();
      if (res && typeof res.offsetMs === 'number') {
        setLocalDelay(res.offsetMs);
      }
    } catch (e) {
      console.warn('[RoomSync] Auto-calibrate error:', e);
    }
  };

  // Test Tone for Speaker A (AUX only)
  const handleTestAux = async () => {
    if (testingSpeaker) return;
    setTestingSpeaker('aux');
    try {
      await nativeDualClient.testSpeaker({
        speaker: 'aux',
        deviceId: auxDeviceId ?? undefined,
        volume: auxVolume,
        durationSec: 1.5,
      });
    } catch (e) {
      console.warn('[RoomSync] Test AUX notice:', e);
      try {
        await nativeDualClient.startSyncTest({
          auxDeviceId: auxDeviceId ?? undefined,
          btDeviceId: null,
          auxDelayMs: 0,
          auxVolume: auxVolume,
          btVolume: 0.0,
          durationSec: 1.5,
        });
      } catch {}
    }
    testTimeoutRef.current = setTimeout(() => {
      setTestingSpeaker(null);
    }, 1500);
  };

  // Test Tone for Speaker B (Bluetooth only)
  const handleTestBt = async () => {
    if (testingSpeaker) return;
    setTestingSpeaker('bt');
    try {
      await nativeDualClient.testSpeaker({
        speaker: 'bt',
        deviceId: btDeviceId ?? undefined,
        volume: btVolume,
        durationSec: 1.5,
      });
    } catch (e) {
      console.warn('[RoomSync] Test BT notice:', e);
      try {
        await nativeDualClient.startSyncTest({
          auxDeviceId: null,
          btDeviceId: btDeviceId ?? undefined,
          auxDelayMs: 0,
          auxVolume: 0.0,
          btVolume: btVolume,
          durationSec: 1.5,
        });
      } catch {}
    }
    testTimeoutRef.current = setTimeout(() => {
      setTestingSpeaker(null);
    }, 1500);
  };

  // 3D Room Acoustic Presets
  const handleRoomLayoutPreset = (layout: RoomLayoutPreset) => {
    applyPreset(layout);
  };

  const handleSpeakerPositionPreset = (type: 'desk' | 'walls' | 'surround') => {
    const halfL = dimensions.length / 2;
    const halfW = dimensions.width / 2;

    if (type === 'desk') {
      // Desk Front: Soundbar & satellites right at front desk boundary
      const sb = entities.find((e) => e.role === 'soundbar');
      const fl = entities.find((e) => e.id === 'sony-fl');
      const fr = entities.find((e) => e.id === 'sony-fr');
      const sub = entities.find((e) => e.role === 'subwoofer');

      if (sb) setEntityPosition(sb.id, { x: 0, y: 0.85, z: -halfL + 0.35 });
      if (fl) setEntityPosition(fl.id, { x: -0.65, y: 0.95, z: -halfL + 0.5 });
      if (fr) setEntityPosition(fr.id, { x: 0.65, y: 0.95, z: -halfL + 0.5 });
      if (sub) setEntityPosition(sub.id, { x: -halfW + 0.35, y: 0.25, z: -halfL + 0.4 });
    } else if (type === 'walls') {
      // Opposite Walls: Front Wired AUX vs Rear Bluetooth Array
      const sb = entities.find((e) => e.role === 'soundbar');
      const fl = entities.find((e) => e.id === 'sony-fl');
      const fr = entities.find((e) => e.id === 'sony-fr');
      const rl = entities.find((e) => e.id === 'sony-rl');
      const rr = entities.find((e) => e.id === 'sony-rr');

      if (sb) setEntityPosition(sb.id, { x: 0, y: 0.9, z: -halfL + 0.25 });
      if (fl) setEntityPosition(fl.id, { x: -halfW + 0.3, y: 1.0, z: -halfL + 0.3 });
      if (fr) setEntityPosition(fr.id, { x: halfW - 0.3, y: 1.0, z: -halfL + 0.3 });
      if (rl) setEntityPosition(rl.id, { x: -halfW + 0.3, y: 1.0, z: halfL - 0.3 });
      if (rr) setEntityPosition(rr.id, { x: halfW - 0.3, y: 1.0, z: halfL - 0.3 });
    } else if (type === 'surround') {
      // Surround Corners: Equal perimeter geometry
      const fl = entities.find((e) => e.id === 'sony-fl');
      const fr = entities.find((e) => e.id === 'sony-fr');
      const rl = entities.find((e) => e.id === 'sony-rl');
      const rr = entities.find((e) => e.id === 'sony-rr');

      if (fl) setEntityPosition(fl.id, { x: -halfW + 0.4, y: 1.1, z: -halfL + 0.4 });
      if (fr) setEntityPosition(fr.id, { x: halfW - 0.4, y: 1.1, z: -halfL + 0.4 });
      if (rl) setEntityPosition(rl.id, { x: -halfW + 0.4, y: 1.1, z: halfL - 0.4 });
      if (rr) setEntityPosition(rr.id, { x: halfW - 0.4, y: 1.1, z: halfL - 0.4 });
    }
  };

  const layoutPresets: { id: RoomLayoutPreset; label: string }[] = [
    { id: 'music', label: 'Music' },
    { id: 'cinema', label: 'Cinema' },
    { id: 'gaming', label: 'Gaming' },
    { id: 'spatial', label: 'Spatial' },
  ];

  const listenerOptions: { id: ListenerModelType; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'chair', label: 'Studio Chair', icon: Armchair },
    { id: 'bed', label: 'Bed Position', icon: Bed },
    { id: 'sofa', label: 'Couch / Sofa', icon: Sofa },
  ];

  // Telemetry status formatting
  const driftMs = status?.driftMs !== undefined ? Math.abs(status.driftMs) : undefined;
  const isEngineError = Boolean(isNativeDualActive && nativeDualError && !dismissedError);

  const formattedError = useMemo(() => {
    if (!nativeDualError) return null;
    if (
      nativeDualError.includes('PaErrorCode') ||
      nativeDualError.includes('WASAPI') ||
      nativeDualError.includes('DirectSound') ||
      nativeDualError.includes('MME') ||
      nativeDualError.includes('could not be opened') ||
      nativeDualError.includes('Invalid device') ||
      nativeDualError.includes('offline') ||
      nativeDualError.includes('unreachable')
    ) {
      return 'Bluetooth speaker is offline. Power on your speaker to sync, or use Direct Single mode.';
    }
    return nativeDualError;
  }, [nativeDualError]);

  return (
    <div className="neo-tactile-page flex-1 flex flex-col h-full overflow-y-auto custom-scrollbar select-none text-white px-5 sm:px-8 pt-5 pb-28">
      {/* =========================================================================
          1. CLEAN TOP HEADER & 2-TAB SUB-NAVIGATION
          ========================================================================= */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5 shrink-0">
        {/* Left: Title + Dynamic Status Badge */}
        <div className="flex items-center gap-3.5 flex-wrap">
          <h1 className="font-extrabold text-2xl tracking-tight text-white">
            Room & Sync
          </h1>

          {/* Live Status Badge */}
          {isEngineError ? (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-500/20 text-rose-200 border border-rose-400/40">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-300 shrink-0" />
              <span>Native Dual Offline</span>
            </div>
          ) : isNativeDualActive ? (
            <div className="flex items-center gap-2 px-3.5 py-1 rounded-full text-xs font-semibold bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 shadow-[0_0_14px_rgba(46,230,255,0.2)] tabular-nums">
              <span className="w-2 h-2 rounded-full bg-[#2ee6ff] animate-pulse shrink-0" />
              <span>
                AUX + BT Locked • {driftMs !== undefined ? `${driftMs.toFixed(1)}ms drift` : '< 1ms drift'}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 px-3.5 py-1 rounded-full text-xs font-semibold nt-recessed text-slate-200">
              <span className="w-2 h-2 rounded-full bg-[#4f80ff] shrink-0" />
              <span>Pure Direct Single</span>
            </div>
          )}
        </div>

        {/* Right: Refresh Devices + Segmented Mode Pill */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => refreshDevices()}
            disabled={isLoadingDevices}
            className="p-2.5 rounded-full nt-pill cursor-pointer disabled:opacity-40"
            title="Refresh Windows WASAPI Devices"
          >
            <RotateCw className={`w-4 h-4 ${isLoadingDevices ? 'animate-spin text-[#315efb]' : ''}`} />
          </button>

          {/* Segmented Mode Pill */}
          <div className="flex items-center p-1 rounded-full nt-recessed gap-1">
            <button
              onClick={() => toggleNativeDual(false)}
              className={`px-4 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                !isNativeDualActive
                  ? 'nt-pill-active'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Single Speaker
            </button>
            <button
              onClick={() => toggleNativeDual(true)}
              className={`px-4 py-1.5 rounded-full text-xs font-bold cursor-pointer flex items-center gap-1.5 ${
                isNativeDualActive
                  ? 'nt-pill-active nt-cyan-ring'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Sparkles className="w-3 h-3 text-[#2ee6ff]" />
              <span>Dual AUX + BT</span>
            </button>
          </div>
        </div>
      </div>

      {/* Compact Windows WASAPI System Audio Input Strip */}
      <div className="nt-shell px-4 py-2.5 mb-5 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
        <div className="flex items-center gap-2.5">
          <Radio className={`w-4 h-4 ${isSystemCapturing ? 'text-emerald-400 animate-pulse' : 'text-cyan-400'}`} />
          <span className="font-bold text-white">System Audio Input (Windows WASAPI)</span>
          <span className="text-[11px] text-slate-300">
            {isSystemCapturing
              ? `Live • ${systemLatencyMs}ms latency • ${systemDroppedFrames} drops`
              : systemError || 'Dormant (0% CPU until started)'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            if (isSystemCapturing) {
              stopSystemCapture();
            } else {
              startSystemCapture(primaryDev?.label || 'Default Output');
            }
          }}
          className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold cursor-pointer ${
            isSystemCapturing ? 'nt-pill-danger' : 'nt-pill-active'
          }`}
        >
          {isSystemCapturing ? 'Stop System Audio' : 'Start WASAPI Loopback'}
        </button>
      </div>

      {/* Sub-tab Switcher right below header */}
      <div className="flex items-center gap-1.5 p-1.5 rounded-full nt-recessed mb-6 w-fit shrink-0">
        <button
          onClick={() => setActiveTab('sync')}
          className={`px-4 py-2 rounded-full text-xs font-bold flex items-center gap-2 cursor-pointer ${
            activeTab === 'sync'
              ? 'nt-pill-active'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>Dual Speaker Sync</span>
        </button>

        <button
          onClick={() => setActiveTab('room')}
          className={`px-4 py-2 rounded-full text-xs font-bold flex items-center gap-2 cursor-pointer ${
            activeTab === 'room'
              ? 'nt-pill-active'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Box className="w-4 h-4" />
          <span>3D Room Map</span>
        </button>
      </div>

      {/* Inline Error Banner (Only shown when error exists and not dismissed) */}
      {isEngineError && formattedError && (
        <div className="p-4 mb-5 nt-card-pearl flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2.5 text-[#121a26]">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>
              <strong>Hardware Engine Notice:</strong> {formattedError}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                toggleNativeDual(false);
                setDismissedError(true);
              }}
              className="px-3.5 py-1.5 rounded-full nt-pill-active font-bold cursor-pointer text-[11px]"
            >
              Use Direct Single
            </button>
            {typeof window !== 'undefined' && (window as unknown as { electronAPI?: { systemAudio?: { openSoundSettings?: () => void } } }).electronAPI?.systemAudio?.openSoundSettings && (
              <button
                onClick={() => {
                  try {
                    (window as unknown as { electronAPI?: { systemAudio?: { openSoundSettings?: () => void } } }).electronAPI?.systemAudio?.openSoundSettings?.();
                  } catch {}
                }}
                className="px-3.5 py-1.5 rounded-full nt-pill font-bold cursor-pointer text-[11px]"
              >
                Sound Settings
              </button>
            )}
            <button
              onClick={() => {
                setDismissedError(false);
                refreshDevices(true);
              }}
              className="px-3.5 py-1.5 rounded-full nt-pill-danger font-bold cursor-pointer text-[11px]"
            >
              Retry
            </button>
            <button
              onClick={() => setDismissedError(true)}
              className="p-1.5 rounded-full text-slate-600 hover:text-slate-900 cursor-pointer"
              title="Dismiss warning"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 1: DUAL SPEAKER SYNC (Instant-render Audio Calibration)
          ========================================================================= */}
      {activeTab === 'sync' && (
        <div className="flex flex-col gap-5">
          {/* Row 0: Physical Stem-Split / Room Orbit + 2s Sonar Auto-Sync + Phone Swarm QR */}
          <DualRoutingAndSonarPanel />

          {/* Row 1: Side-by-Side Speaker Cards (Zero overlap) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* CARD A — Wired AUX Speaker */}
            <div className="nt-shell-hero p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl nt-recessed text-[#2ee6ff]">
                      <Cable className="w-4 h-4" />
                    </div>
                    <span className="font-bold text-sm text-white">
                      Wired Primary Speaker
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold nt-recessed text-slate-200 uppercase tracking-wider">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        auxDeviceId !== null ? 'bg-[#2ee6ff] shadow-[0_0_8px_#2ee6ff]' : 'bg-slate-500'
                      }`}
                    />
                    <span>WIRED AUX</span>
                  </div>
                </div>

                {/* Frosted Light-Pearl Ceramic Device Dropdown */}
                <label className="block text-[11px] font-semibold text-slate-300 mb-1.5">
                  Output Endpoint (WASAPI Stereo)
                </label>
                <select
                  value={auxDeviceId ?? ''}
                  onChange={(e) => setAuxDeviceId(e.target.value ? Number(e.target.value) : null)}
                  className="w-full nt-select-pearl text-xs font-bold px-3.5 py-2.5 cursor-pointer"
                >
                  <option value="" disabled>
                    Select Wired Speaker / Headphones...
                  </option>
                  {wiredDevices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} {d.isOnline === false ? '(Offline)' : ''} {d.id === auxDeviceId ? '(Active)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Volume & Test Action */}
              <div className="pt-3 border-t border-white/10 flex flex-col gap-3">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5 text-slate-300">
                    <Volume2 className="w-3.5 h-3.5 text-[#2ee6ff]" />
                    <span className="font-semibold">Volume</span>
                  </div>
                  <span className="text-cyan-200 font-bold tabular-nums">
                    {Math.round(auxVolume * 100)}%
                  </span>
                </div>
                <NeoSlider
                  min={0}
                  max={1.5}
                  step={0.01}
                  value={auxVolume}
                  showTicks
                  ariaLabel="Wired AUX Volume"
                  onChange={(val) => setAuxVolume(val)}
                />

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-300">
                    Direct analog or 3.5mm AUX jack
                  </span>
                  <button
                    onClick={handleTestAux}
                    disabled={testingSpeaker !== null}
                    className={`px-4 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                      testingSpeaker === 'aux'
                        ? 'nt-pill-active nt-cyan-ring animate-pulse'
                        : 'nt-pill'
                    }`}
                  >
                    <Speaker className="w-3.5 h-3.5" />
                    <span>{testingSpeaker === 'aux' ? 'Testing...' : 'Test AUX'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* CARD B — Bluetooth Speaker */}
            <div className="nt-shell-hero p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl nt-recessed text-[#2ee6ff]">
                      <Bluetooth className="w-4 h-4" />
                    </div>
                    <span className="font-bold text-sm text-white">
                      Wireless Bluetooth Speaker
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-cyan-500/20 text-cyan-200 border border-cyan-400/35 uppercase tracking-wider">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        btDeviceId !== null ? 'bg-[#2ee6ff] shadow-[0_0_8px_#2ee6ff]' : 'bg-slate-500'
                      }`}
                    />
                    <span>BLUETOOTH • 0ms REF</span>
                  </div>
                </div>

                {/* Frosted Light-Pearl Ceramic Device Dropdown */}
                <label className="block text-[11px] font-semibold text-slate-300 mb-1.5">
                  Output Endpoint (WASAPI Stereo)
                </label>
                <select
                  value={btDeviceId ?? ''}
                  onChange={(e) => setBtDeviceId(e.target.value ? Number(e.target.value) : null)}
                  className="w-full nt-select-pearl text-xs font-bold px-3.5 py-2.5 cursor-pointer"
                >
                  <option value="" disabled>
                    Select Bluetooth Soundbar / Speaker...
                  </option>
                  {bluetoothDevices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} {d.isOnline === false ? '(Disconnected / Asleep)' : ''} {d.id === btDeviceId ? '(Active)' : ''}
                    </option>
                  ))}
                </select>
                {formattedError && formattedError.toLowerCase().includes('bluetooth') && (
                  <p className="mt-2 text-[11px] text-rose-300 font-medium flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{formattedError}</span>
                  </p>
                )}
              </div>

              {/* Volume & Test Action */}
              <div className="pt-3 border-t border-white/10 flex flex-col gap-3">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5 text-slate-300">
                    <Volume2 className="w-3.5 h-3.5 text-[#2ee6ff]" />
                    <span className="font-semibold">Volume</span>
                  </div>
                  <span className="text-cyan-200 font-bold tabular-nums">
                    {Math.round(btVolume * 100)}%
                  </span>
                </div>
                <NeoSlider
                  min={0}
                  max={1.5}
                  step={0.01}
                  value={btVolume}
                  showTicks
                  ariaLabel="Bluetooth Speaker Volume"
                  onChange={(val) => setBtVolume(val)}
                />

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-300">
                    A2DP Stereo Mode (Hands-free mic disabled)
                  </span>
                  <button
                    onClick={handleTestBt}
                    disabled={testingSpeaker !== null}
                    className={`px-4 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                      testingSpeaker === 'bt'
                        ? 'nt-pill-active nt-cyan-ring animate-pulse'
                        : 'nt-pill'
                    }`}
                  >
                    <Bluetooth className="w-3.5 h-3.5" />
                    <span>{testingSpeaker === 'bt' ? 'Testing...' : 'Test Bluetooth'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Row 2: Dual Speaker Stem Matrix (Vocals / Instruments / Bass) */}
          <DualStemRouterPanel />

          {/* Row 3: Unified Precision Sync Calibration Card */}
          <div className="nt-shell p-5">
            {/* Header row: Title + live engine telemetry pill */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="font-bold text-base text-white">
                  Precision Sync Calibration
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Micro-resampling phase-locked delay compensation (0.01ms sample-level lock)
                </p>
              </div>

              {/* Telemetry pill */}
              <div className="flex flex-wrap items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold nt-recessed">
                <Activity className="w-3.5 h-3.5 text-[#2ee6ff]" />
                <span className="tabular-nums text-white">
                  AUX {status?.auxSampleRate ? `${Math.round(status.auxSampleRate / 1000)}k` : '48k'} ({status?.auxBufferMs ?? 0}ms buf) • BT {status?.btSampleRate ? `${Math.round(status.btSampleRate / 1000)}k` : '48k'} ({status?.btBufferMs ?? 0}ms buf) •{' '}
                  {driftMs !== undefined ? `Drift: ${driftMs.toFixed(1)} ms` : 'Ready'}
                  {typeof status?.driftCorrectionPpm === 'number' && status.driftCorrectionPpm !== 0
                    ? ` (${status.driftCorrectionPpm > 0 ? '+' : ''}${status.driftCorrectionPpm} ppm)`
                    : ''}
                  {((status?.auxUnderruns || 0) + (status?.btUnderruns || 0)) > 0
                    ? ` • Drops: ${(status?.auxUnderruns || 0) + (status?.btUnderruns || 0)}`
                    : ''}
                </span>
              </div>
            </div>

            {isNativeDualActive && status?.hardwareSyncNote && (
              <div className="mb-4 px-3.5 py-2 rounded-xl bg-indigo-500/10 border border-indigo-400/25 text-[11px] text-slate-300">
                <strong className="text-indigo-300">Bluetooth Stack Sync Note:</strong> {status.hardwareSyncNote}
              </div>
            )}

            {/* Auto-Sync Calibration One-Click Banner */}
            <div className="p-4 nt-recessed mb-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="p-2.5 rounded-2xl nt-pill-active shrink-0">
                  <Sparkles className="w-5 h-5 text-[#2ee6ff]" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-white">
                      AI Auto-Sync Acoustic Calibration
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-200 border border-emerald-400/35 uppercase tracking-wider">
                      0 ms Sound Delay Lock
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Emits dual acoustic chirps through AUX & Bluetooth to measure buffer latency via mic and lock 0ms echo.
                  </p>
                </div>
              </div>

              <button
                onClick={handleAutoCalibrateSync}
                disabled={isAutoCalibrating}
                className={`px-5 py-2.5 rounded-full font-bold text-xs flex items-center gap-2 cursor-pointer disabled:opacity-60 shrink-0 ${
                  isAutoCalibrating
                    ? 'nt-pill-active nt-cyan-ring'
                    : 'nt-pill-active'
                }`}
              >
                {isAutoCalibrating ? (
                  <>
                    <NeoDottedLoader size={18} />
                    <span>Listening for Chirps...</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4 text-[#2ee6ff]" />
                    <span>Auto-Calibrate (0 Delay)</span>
                  </>
                )}
              </button>
            </div>

            {/* Auto-Calibration Result Callout if available */}
            {autoCalibrationResult && (
              <div className="mb-4 p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-emerald-200">
                  <CheckCircle className="w-4 h-4 shrink-0 text-emerald-300" />
                  <span>
                    <strong>Auto-calibrated offset:</strong> {autoCalibrationResult.offsetMs} ms (
                    {autoCalibrationResult.confidence} confidence) • {autoCalibrationResult.details}
                  </span>
                </div>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-500/25 text-emerald-100 shrink-0">
                  Phase-Locked
                </span>
              </div>
            )}

            {/* Delay readout alongside fine-tune buttons & presets (Recessed Cyan Halo Bay) */}
            <div className="flex flex-wrap items-center justify-between gap-4 p-4 nt-recessed nt-cyan-ring mb-4">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 block mb-0.5">
                  Wired AUX Delay Offset
                </span>
                <div className="flex items-baseline gap-1.5">
                  <span className="font-extrabold text-4xl text-white tabular-nums tracking-tight drop-shadow-[0_0_12px_rgba(46,230,255,0.28)]">
                    {Math.round(localDelay)}
                  </span>
                  <span className="text-sm font-bold text-[#2ee6ff]">
                    ms
                  </span>
                </div>
              </div>

              {/* Fine-tune pills (-10ms, -2ms, +2ms, +10ms) */}
              <div className="flex items-center gap-1.5">
                {[-10, -2, 2, 10].map((delta) => (
                  <button
                    key={delta}
                    onClick={() => adjustAuxDelayMs(delta)}
                    className="px-3 py-1.5 rounded-full text-xs font-bold tabular-nums nt-pill cursor-pointer"
                  >
                    {delta > 0 ? `+${delta}ms` : `${delta}ms`}
                  </button>
                ))}
              </div>

              {/* 1-Click Preset chips */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] text-slate-300 font-semibold uppercase mr-1">
                  Presets:
                </span>
                {[160, 185, 195, 200, 220].map((presetVal) => {
                  const isCurrent = Math.round(localDelay) === presetVal;
                  return (
                    <button
                      key={presetVal}
                      onClick={() => handlePresetSelect(presetVal)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold tabular-nums cursor-pointer ${
                        isCurrent
                          ? 'nt-pill-active nt-cyan-ring'
                          : 'nt-pill'
                      }`}
                    >
                      {presetVal}ms {presetVal === 195 ? 'Ref' : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Smooth live AUX Delay Range Slider (0 to 400ms) */}
            <div className="space-y-2 mb-5">
              <NeoSlider
                min={0}
                max={400}
                step={1}
                value={localDelay}
                showTicks
                ariaLabel="AUX Delay Offset in Milliseconds"
                onChange={(val) => handleDelayChange(val)}
              />
              <div className="flex items-center justify-between text-[11px] text-slate-300 tabular-nums">
                <span>0 ms (Instant)</span>
                <span>100 ms</span>
                <span className="text-[#2ee6ff] font-bold">195 ms (Mivi Reference)</span>
                <span>300 ms</span>
                <span>400 ms</span>
              </div>
            </div>

            {/* Footer action row */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/10">
              <button
                onClick={() => runSyncClickTest()}
                className={`px-5 py-2.5 rounded-full font-bold text-xs flex items-center gap-2 cursor-pointer ${
                  isSyncTesting
                    ? 'nt-pill-danger animate-pulse'
                    : 'nt-pill-active'
                }`}
              >
                {isSyncTesting ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>Stop Click Test</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Run Sync Click Test (10s)</span>
                  </>
                )}
              </button>

              <p className="text-xs text-slate-300">
                Bluetooth stays locked at 0ms. Slide AUX Delay until both clicks merge into a single sharp beat.
              </p>
            </div>
          </div>

          {/* Interactive 2D Holographic Room Blueprint with live auxDelayMs Wavefront Convergence */}
          <HolographicRoomBlueprint />
        </div>
      )}

      {/* =========================================================================
          TAB 2: 3D ROOM MAP (Lazy-Mounted Three.js Acoustic Layout)
          ========================================================================= */}
      {activeTab === 'room' && (
        <div className="flex flex-col gap-5">
          {/* 3D Stage Viewport (h-[340px] rounded recessed shell) */}
          <div className="h-[340px] nt-recessed overflow-hidden relative">
            <ErrorBoundary
              key={canvasResetKey}
              fallbackTitle="3D Room Simulation Suspended"
              onReset={() => setCanvasResetKey((k) => k + 1)}
            >
              <Suspense
                fallback={
                  <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-[#090e17] text-cyan-200">
                    <NeoDottedLoader size={36} />
                    <span className="text-xs font-semibold text-slate-200">
                      Mounting 3D Acoustic Simulation...
                    </span>
                  </div>
                }
              >
                <Room3DCanvas key={canvasResetKey} />
              </Suspense>
            </ErrorBoundary>
          </div>

          {/* Compact Control Bar Underneath */}
          <div className="nt-shell p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-sm text-white">
                  Acoustic Room Setup & Presets
                </h3>
                <p className="text-xs text-slate-300 tabular-nums">
                  {dimensions.length}m × {dimensions.width}m × {dimensions.height}m Studio Enclosure
                </p>
              </div>

              {/* Clearance Status */}
              {warnings.length > 0 ? (
                <div className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-200 border border-amber-400/40">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>{warnings.length} Clearance Notice(s)</span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-200 border border-emerald-400/40">
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span>Optimal Wall Clearance Pass</span>
                </div>
              )}
            </div>

            {/* Room Dimension Inputs + Presets Grid */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-3 border-t border-white/10">
              {/* Dimensions */}
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 block mb-2">
                  Dimensions (Meters)
                </span>
                <div className="grid grid-cols-3 gap-2">
                  <label className="flex items-center gap-1 nt-input-recessed px-2.5 py-2 rounded-xl">
                    <span className="text-xs text-[#2ee6ff] font-bold">L:</span>
                    <input
                      type="number"
                      step="0.1"
                      min="2.0"
                      max="12.0"
                      value={dimensions.length}
                      onChange={(e) => setDimensions({ length: parseFloat(e.target.value) || 3.8 })}
                      className="w-full bg-transparent text-white font-bold text-xs tabular-nums focus:outline-none text-right"
                    />
                  </label>
                  <label className="flex items-center gap-1 nt-input-recessed px-2.5 py-2 rounded-xl">
                    <span className="text-xs text-[#2ee6ff] font-bold">W:</span>
                    <input
                      type="number"
                      step="0.1"
                      min="2.0"
                      max="10.0"
                      value={dimensions.width}
                      onChange={(e) => setDimensions({ width: parseFloat(e.target.value) || 2.97 })}
                      className="w-full bg-transparent text-white font-bold text-xs tabular-nums focus:outline-none text-right"
                    />
                  </label>
                  <label className="flex items-center gap-1 nt-input-recessed px-2.5 py-2 rounded-xl">
                    <span className="text-xs text-[#2ee6ff] font-bold">H:</span>
                    <input
                      type="number"
                      step="0.1"
                      min="2.0"
                      max="5.0"
                      value={dimensions.height}
                      onChange={(e) => setDimensions({ height: parseFloat(e.target.value) || 2.8 })}
                      className="w-full bg-transparent text-white font-bold text-xs tabular-nums focus:outline-none text-right"
                    />
                  </label>
                </div>
              </div>

              {/* Acoustic Presets */}
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 block mb-2">
                  Acoustic Profile
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {layoutPresets.map((lp) => (
                    <button
                      key={lp.id}
                      onClick={() => handleRoomLayoutPreset(lp.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                        preset === lp.id
                          ? 'nt-pill-active'
                          : 'nt-pill'
                      }`}
                    >
                      {lp.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Speaker Position Presets */}
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 block mb-2">
                  Speaker Placement
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    onClick={() => handleSpeakerPositionPreset('desk')}
                    className="px-3 py-1.5 rounded-full nt-pill text-xs font-bold cursor-pointer"
                  >
                    Desk Front
                  </button>
                  <button
                    onClick={() => handleSpeakerPositionPreset('walls')}
                    className="px-3 py-1.5 rounded-full nt-pill text-xs font-bold cursor-pointer"
                  >
                    Opposite Walls
                  </button>
                  <button
                    onClick={() => handleSpeakerPositionPreset('surround')}
                    className="px-3 py-1.5 rounded-full nt-pill text-xs font-bold cursor-pointer"
                  >
                    Surround Corners
                  </button>
                  <button
                    onClick={resetToRecommended}
                    className="px-3 py-1.5 rounded-full nt-pill-active text-xs font-bold cursor-pointer flex items-center gap-1"
                    title="Auto-Recommend (38% Boundary Rule)"
                  >
                    <RotateCcw className="w-3 h-3 text-[#2ee6ff]" />
                    <span>Auto 38%</span>
                  </button>
                </div>
              </div>

              {/* Listener Setup */}
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 block mb-2">
                  Listening Setup
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {listenerOptions.map((opt) => {
                    const Icon = opt.icon;
                    const isSelected = listenerType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        onClick={() => setListenerType(opt.id)}
                        className={`py-2 px-2 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                          isSelected
                            ? 'nt-pill-active nt-cyan-ring'
                            : 'nt-pill'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{opt.label.split(' ')[0]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* One-Click Saved Room & Vibe Profiles */}
      <div className="mt-5">
        <SavedProfilesBar compact />
      </div>
    </div>
  );
};
