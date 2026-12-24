import { useShallow } from 'zustand/react/shallow';
import React, { useRef, useEffect, useState } from 'react';
import {
  Waves,
  Compass,
  Radio,
  RotateCcw,
  Sparkles,
  Zap,
  Check,
  Eye,
  ShieldCheck,
  Headphones,
} from 'lucide-react';
import {
  useAudioStore,
  SPATIAL_MODES,
  EIGHT_D_PRESETS,
} from '../stores/audioStore';
import type {
  SpatialMode,
  ReverbType,
  EightDPattern,
  EightDPreset,
} from '../types/spatial';
import { audioEngine } from '../audio/AudioEngine';
import { useSettingsStore } from '../stores/settingsStore';
import { NeoToggle, NeoSlider } from '../components/common/NeoTactileControls';
import { ConcertDropToggleCard } from '../components/ConcertDropToggleCard';
import { AmbientLayerMixerCard } from '../components/AmbientLayerMixerCard';
import { HolographicRoomBlueprint } from '../components/room/HolographicRoomBlueprint';
import { isAppFocused, subscribeAppFocus } from '../utils/windowFocus';

export const SpatialAudioPage: React.FC = () => {
  const {
    spatialMode,
    setSpatialMode,
    surroundEnabled,
    surroundParams,
    setSurroundEnabled,
    setSurroundParams,
    resetSurroundRoomDefaults,
    reverbEnabled,
    reverbParams,
    setReverbEnabled,
    setReverbParams,
    eightDParams,
    setEightDParams,
    eightDPreset,
    setEightDPreset,
    toggleEightD,
    setStereoWidth,
    showOrbInRoom,
    setShowOrbInRoom
  } = useAudioStore(useShallow(s => ({
    spatialMode: s.spatialMode,
    setSpatialMode: s.setSpatialMode,
    surroundEnabled: s.surroundEnabled,
    surroundParams: s.surroundParams,
    setSurroundEnabled: s.setSurroundEnabled,
    setSurroundParams: s.setSurroundParams,
    resetSurroundRoomDefaults: s.resetSurroundRoomDefaults,
    reverbEnabled: s.reverbEnabled,
    reverbParams: s.reverbParams,
    setReverbEnabled: s.setReverbEnabled,
    setReverbParams: s.setReverbParams,
    eightDParams: s.eightDParams,
    setEightDParams: s.setEightDParams,
    eightDPreset: s.eightDPreset,
    setEightDPreset: s.setEightDPreset,
    toggleEightD: s.toggleEightD,
    setStereoWidth: s.setStereoWidth,
    showOrbInRoom: s.showOrbInRoom,
    setShowOrbInRoom: s.setShowOrbInRoom
  })));

  const { gpuVisualEffects, cpuSaverMode } = useSettingsStore();

  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [resetDefaultsFeedback, setResetDefaultsFeedback] = useState(false);

  // 60 FPS zero-React-re-render Radar Animation Loop
  useEffect(() => {
    const canvas = radarCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let disposed = false;
    let pulsePhase = 0;
    const trailPositions: Array<{ x: number; z: number; alpha: number }> = [];

    const render = () => {
      if (disposed || !isAppFocused() || useAudioStore.getState().isCinemaOpen) {
        animId = 0;
        return;
      }
      const width = canvas.width;
      const height = canvas.height;
      const centerX = width / 2;
      const centerY = height / 2;
      const maxRadius = Math.min(centerX, centerY) * 0.85;

      pulsePhase = (pulsePhase + 0.04) % (Math.PI * 2);

      // Clear with recessed obsidian slate tint
      ctx.fillStyle = '#090e17';
      ctx.fillRect(0, 0, width, height);

      // Concentric Range Rings (Electric Cyan Neo-Tactile Halo)
      const ringSteps = [0.3, 0.6, 0.9];
      ringSteps.forEach((step, idx) => {
        ctx.beginPath();
        ctx.arc(centerX, centerY, maxRadius * step, 0, Math.PI * 2);
        ctx.strokeStyle = idx === 2 ? 'rgba(46, 230, 255, 0.42)' : 'rgba(148, 175, 215, 0.14)';
        ctx.lineWidth = idx === 2 ? 1.5 : 1;
        ctx.stroke();
      });

      // Crosshairs
      ctx.beginPath();
      ctx.moveTo(centerX, centerY - maxRadius * 0.95);
      ctx.lineTo(centerX, centerY + maxRadius * 0.95);
      ctx.moveTo(centerX - maxRadius * 0.95, centerY);
      ctx.lineTo(centerX + maxRadius * 0.95, centerY);
      ctx.strokeStyle = 'rgba(148, 175, 215, 0.1)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      // "FRONT" Orientation marker
      ctx.fillStyle = 'rgba(46, 230, 255, 0.85)';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('FRONT', centerX, centerY - maxRadius * 0.95 - 5);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
      ctx.fillText('REAR', centerX, centerY + maxRadius * 0.95 + 11);
      ctx.fillText('L', centerX - maxRadius * 0.95 - 8, centerY + 3);
      ctx.fillText('R', centerX + maxRadius * 0.95 + 8, centerY + 3);

      // Listener Head Representation
      ctx.beginPath();
      ctx.arc(centerX, centerY, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#131d2d';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#2ee6ff';
      ctx.stroke();

      // Nose / forward direction triangle on listener head
      ctx.beginPath();
      ctx.moveTo(centerX - 4, centerY - 14);
      ctx.lineTo(centerX, centerY - 20);
      ctx.lineTo(centerX + 4, centerY - 14);
      ctx.fillStyle = '#2ee6ff';
      ctx.fill();

      // Listener Headphones Icon
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(centerX - 17, centerY - 4, 3, 8);
      ctx.fillRect(centerX + 14, centerY - 4, 3, 8);

      // Query live normalized coordinates from EightDModule
      const coords = audioEngine.eightD.getCoordinates();
      const orbX = centerX + coords.x * maxRadius;
      const orbY = centerY + coords.z * maxRadius; // z is inverted: -Z is front (up)

      // Record trailing points if 8D motion is active
      if (eightDParams.enabled) {
        trailPositions.push({ x: orbX, z: orbY, alpha: 1.0 });
        if (trailPositions.length > (gpuVisualEffects ? 18 : 8)) {
          trailPositions.shift();
        }
      } else {
        trailPositions.length = 0;
      }

      // Draw faint cobalt-cyan motion trail
      trailPositions.forEach((pos, idx) => {
        const factor = idx / trailPositions.length;
        ctx.beginPath();
        ctx.arc(pos.x, pos.z, 3 * factor, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(46, 230, 255, ${factor * 0.45})`;
        ctx.fill();
      });

      // Sound Source Distance Ray from Listener
      ctx.beginPath();
      ctx.moveTo(centerX, centerY);
      ctx.lineTo(orbX, orbY);
      ctx.strokeStyle = eightDParams.enabled
        ? 'rgba(46, 230, 255, 0.55)'
        : 'rgba(79, 128, 255, 0.42)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Sound Source Orb Pulsing Cyan Halo Ring
      const pulseSize = 11 + Math.sin(pulsePhase) * 3;
      ctx.beginPath();
      ctx.arc(orbX, orbY, pulseSize, 0, Math.PI * 2);
      ctx.fillStyle = eightDParams.enabled
        ? 'rgba(46, 230, 255, 0.25)'
        : 'rgba(79, 128, 255, 0.22)';
      ctx.fill();

      // Pearl-white Sound Source Orb Core with cobalt rim
      ctx.beginPath();
      ctx.arc(orbX, orbY, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = '#f4f7fc';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = eightDParams.enabled ? '#2ee6ff' : '#315efb';
      ctx.stroke();

      const canAnimate =
        eightDParams.enabled &&
        !cpuSaverMode &&
        !document.hidden &&
        isAppFocused() &&
        !useAudioStore.getState().isCinemaOpen;

      if (canAnimate) {
        animId = requestAnimationFrame(render);
      } else {
        animId = 0;
      }
    };

    if (!document.hidden && isAppFocused() && !useAudioStore.getState().isCinemaOpen) {
      render();
    }

    const syncRadarLoop = () => {
      const shouldRun =
        eightDParams.enabled &&
        !cpuSaverMode &&
        !document.hidden &&
        isAppFocused() &&
        !useAudioStore.getState().isCinemaOpen;

      if (shouldRun && !disposed && animId === 0) {
        animId = requestAnimationFrame(render);
      } else if (!shouldRun && animId !== 0) {
        cancelAnimationFrame(animId);
        animId = 0;
      }
    };

    const unsubFocus = subscribeAppFocus(() => syncRadarLoop());
    document.addEventListener('visibilitychange', syncRadarLoop);

    return () => {
      disposed = true;
      unsubFocus();
      document.removeEventListener('visibilitychange', syncRadarLoop);
      if (animId !== 0) cancelAnimationFrame(animId);
    };
  }, [eightDParams.enabled, gpuVisualEffects, cpuSaverMode]);

  const handleResetDefaults = () => {
    resetSurroundRoomDefaults();
    setResetDefaultsFeedback(true);
    setTimeout(() => setResetDefaultsFeedback(false), 2000);
  };

  const spatialModesList: SpatialMode[] = [
    'Stereo',
    'Wide Stereo',
    'Virtual Surround',
    'Spatial Music',
    'Cinematic',
    'Concert Hall',
    '8D Audio',
    'Gaming Spatial',
  ];

  const eightDPresetsList: EightDPreset[] = [
    'Slow Circle',
    'Gentle Movement',
    'Full 8D',
    'Concert Experience',
    'Dream Experience',
  ];

  const reverbTypes: ReverbType[] = ['small', 'medium', 'hall'];
  const movementPatterns: EightDPattern[] = ['circular', 'left-right', 'front-back'];

  return (
    <div className="neo-tactile-page p-6 overflow-y-auto h-full select-none">
      <div className="space-y-6 max-w-7xl mx-auto pb-28">
      {/* ==================== 1. TOP HEADER BANNER ==================== */}
      <div className="p-6 nt-shell-hero relative overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div>
            <div className="flex items-center gap-2.5 mb-1 flex-wrap">
              <span className="text-xl sm:text-2xl font-black tracking-tight text-white">
                VIRTUAL SPATIAL AUDIO & 8D STUDIO
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/20 text-cyan-200 border border-cyan-400/40">
                PHASE 3 ACTIVE
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-300">
              120Hz Linkwitz-Riley Sub-Bass Crossover • Mid/Side Virtual Surround • Procedural Reverb • 8D HRTF Orbit
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full nt-recessed text-emerald-300 text-xs font-bold">
              <ShieldCheck className="w-4 h-4 text-emerald-300" />
              <span>120Hz Sub-Bass Locked</span>
            </div>

            <button
              onClick={() => setShowOrbInRoom(!showOrbInRoom)}
              className={`px-4 py-2 rounded-full text-xs font-bold cursor-pointer flex items-center gap-1.5 ${
                showOrbInRoom
                  ? 'nt-pill-active nt-cyan-ring'
                  : 'nt-pill'
              }`}
              title="Mirror 8D orbit inside 3D Room Setup"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>3D Room Orb: {showOrbInRoom ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* ==================== 2. SPATIAL AUDIO MODE SELECTOR ==================== */}
      <div className="p-5 nt-shell space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Waves className="w-4 h-4 text-[#2ee6ff]" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">
              Spatial Acoustic Profiles (8 Modes)
            </h3>
          </div>
          <span className="text-[11px] text-cyan-200 nt-recessed px-3 py-1 rounded-full">
            Active: <strong>{spatialMode}</strong>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {spatialModesList.map((mode) => {
            const config = SPATIAL_MODES[mode];
            const isSelected = spatialMode === mode;

            return (
              <button
                key={mode}
                onClick={() => setSpatialMode(mode)}
                className={`p-4 rounded-2xl text-left cursor-pointer flex flex-col justify-between group ${
                  isSelected
                    ? 'nt-pill-active nt-cyan-ring'
                    : 'nt-pill'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className={`text-xs font-bold ${isSelected ? 'text-white' : 'text-[#121a26]'}`}>
                      {config.label}
                    </span>
                    <span
                      className={`text-[9px] px-2 py-0.5 rounded-full font-bold ${
                        isSelected
                          ? 'bg-white/20 text-white border border-white/30'
                          : 'bg-[#121a26]/10 text-[#121a26] border border-[#121a26]/15'
                      }`}
                    >
                      {config.badge}
                    </span>
                  </div>
                  <p className={`text-[10.5px] leading-relaxed ${isSelected ? 'text-blue-100' : 'text-[#46556b]'}`}>
                    {config.description}
                  </p>
                </div>

                <div className={`flex items-center justify-between mt-3 pt-2 border-t text-[9.5px] font-semibold tabular-nums ${
                  isSelected ? 'border-white/20 text-cyan-100' : 'border-slate-900/10 text-[#46556b]'
                }`}>
                  <span>Reverb: {Math.round(config.reverb.wetLevel * 100)}%</span>
                  <span>Width: {Math.round(config.surround.sideWidth * 100)}%</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* ==================== 3. MAIN WORKSPACE: 8D RADAR + SURROUND CONTROLS ==================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left 5 Cols: 8D Audio Experience Panel & Orbit Radar */}
        <div className="lg:col-span-5 p-5 nt-shell flex flex-col justify-between space-y-4">
          {/* Header & Instant 8D Toggle */}
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-3">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-[#2ee6ff]" />
                <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                  8D Audio Experience
                </h3>
              </div>

              {/* Instant Kill-Switch Button + Tactile Switch */}
              <div className="flex items-center gap-2">
                <button
                  onClick={toggleEightD}
                  className={`px-3 py-1 rounded-full text-xs font-black cursor-pointer flex items-center gap-1.5 ${
                    eightDParams.enabled
                      ? 'nt-pill-active'
                      : 'nt-chip-dark'
                  }`}
                  title="Instant 8D Kill-Switch: 40ms smooth recentering"
                >
                  <Zap className="w-3.5 h-3.5 text-[#2ee6ff]" />
                  <span>{eightDParams.enabled ? '8D ON' : '8D OFF'}</span>
                </button>
                <NeoToggle
                  checked={eightDParams.enabled}
                  onChange={toggleEightD}
                  label="Toggle 8D Orbit"
                />
              </div>
            </div>

            {/* 60 FPS Canvas Spatial Orbit Radar Screen */}
            <div className={`relative nt-recessed overflow-hidden p-2.5 flex items-center justify-center ${
              eightDParams.enabled ? 'nt-cyan-ring' : ''
            }`}>
              <canvas
                ref={radarCanvasRef}
                width={320}
                height={260}
                className="w-full h-auto max-w-[320px] aspect-[4/3] block rounded-xl"
              />
              <div className="absolute top-3 left-3 text-[9.5px] px-2.5 py-0.5 rounded-full bg-slate-950/80 border border-white/10 text-slate-300">
                Pattern: <strong className="text-[#2ee6ff] capitalize">{eightDParams.pattern}</strong>
              </div>
              <div className="absolute top-3 right-3 text-[9.5px] px-2.5 py-0.5 rounded-full bg-slate-950/80 border border-white/10 text-slate-300 tabular-nums">
                Speed: <strong className="text-cyan-200">{Math.round(eightDParams.rotationSpeed * 100)}%</strong>
              </div>
            </div>
          </div>

          {/* 8D Movement Patterns & 5 Presets */}
          <div className="space-y-3.5 text-xs">
            {/* Movement Pattern Selector */}
            <div>
              <div className="text-[10px] uppercase font-bold text-slate-300 mb-1.5">
                Orbit Trajectory Pattern
              </div>
              <div className="grid grid-cols-3 gap-2">
                {movementPatterns.map((pat) => (
                  <button
                    key={pat}
                    onClick={() => setEightDParams({ pattern: pat })}
                    className={`py-2 px-2.5 rounded-full text-[11px] font-bold capitalize cursor-pointer truncate ${
                      eightDParams.pattern === pat
                        ? 'nt-pill-active'
                        : 'nt-pill'
                    }`}
                  >
                    {pat.replace('-', ' ')}
                  </button>
                ))}
              </div>
            </div>

            {/* 5 8D Presets Chips */}
            <div>
              <div className="text-[10px] uppercase font-bold text-slate-300 mb-1.5">
                8D Presets
              </div>
              <div className="flex flex-wrap gap-1.5">
                {eightDPresetsList.map((preset) => {
                  const isCurrent = eightDPreset === preset && eightDParams.enabled;
                  return (
                    <button
                      key={preset}
                      onClick={() => setEightDPreset(preset)}
                      className={`px-3 py-1 rounded-full text-[10.5px] font-bold cursor-pointer ${
                        isCurrent
                          ? 'nt-pill-active'
                          : 'nt-pill'
                      }`}
                      title={EIGHT_D_PRESETS[preset].description}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sliders: Speed, Intensity, Depth */}
            <div className="space-y-3 pt-2 border-t border-white/10">
              {/* Rotation Speed */}
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-200">Orbit Speed</span>
                  <span className="text-cyan-200 font-bold tabular-nums">
                    {Math.round(eightDParams.rotationSpeed * 100)}%
                  </span>
                </div>
                <NeoSlider
                  min={0}
                  max={1.0}
                  step={0.02}
                  value={eightDParams.rotationSpeed}
                  showTicks
                  ariaLabel="Orbit Speed"
                  onChange={(val) => setEightDParams({ rotationSpeed: val })}
                />
              </div>

              {/* Movement Intensity */}
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-200">Movement Intensity</span>
                  <span className="text-cyan-200 font-bold tabular-nums">
                    {Math.round(eightDParams.movementIntensity * 100)}%
                  </span>
                </div>
                <NeoSlider
                  min={0}
                  max={1.0}
                  step={0.02}
                  value={eightDParams.movementIntensity}
                  ariaLabel="Movement Intensity"
                  onChange={(val) => setEightDParams({ movementIntensity: val })}
                />
              </div>

              {/* Spatial Depth */}
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-200">Spatial Orbit Radius</span>
                  <span className="text-cyan-200 font-bold tabular-nums">
                    {Math.round(eightDParams.spatialDepth * 100)}%
                  </span>
                </div>
                <NeoSlider
                  min={0}
                  max={1.0}
                  step={0.02}
                  value={eightDParams.spatialDepth}
                  ariaLabel="Spatial Orbit Radius"
                  onChange={(val) => setEightDParams({ spatialDepth: val })}
                />
              </div>

              {/* Manual Direction & Distance (when 8D auto-motion is OFF) */}
              {!eightDParams.enabled && (
                <div className="p-3.5 nt-recessed space-y-2.5 mt-2">
                  <div className="text-[10px] font-bold text-[#2ee6ff] uppercase">
                    Manual Directional Positioning
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between text-[10px] text-slate-300 mb-1">
                        <span>Direction</span>
                        <span className="text-white font-bold tabular-nums">{eightDParams.direction}°</span>
                      </div>
                      <NeoSlider
                        min={-180}
                        max={180}
                        step={5}
                        value={eightDParams.direction}
                        ariaLabel="Manual Direction"
                        onChange={(val) => setEightDParams({ direction: val })}
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] text-slate-300 mb-1">
                        <span>Distance</span>
                        <span className="text-white font-bold tabular-nums">{eightDParams.distance.toFixed(1)}m</span>
                      </div>
                      <NeoSlider
                        min={0.5}
                        max={5.0}
                        step={0.1}
                        value={eightDParams.distance}
                        ariaLabel="Manual Distance"
                        onChange={(val) => setEightDParams({ distance: val })}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right 7 Cols: Virtual Surround & Procedural Reverb Panels */}
        <div className="lg:col-span-7 space-y-5">
          {/* Virtual Surround Matrix Card */}
          <div className="p-5 nt-shell space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10 gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#2ee6ff]" />
                <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                  Virtual Surround Matrix
                </h3>
              </div>

              <div className="flex items-center gap-2.5">
                {/* Reset to 3.8m x 2.97m Room Defaults */}
                <button
                  onClick={handleResetDefaults}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold cursor-pointer flex items-center gap-1.5 ${
                    resetDefaultsFeedback
                      ? 'nt-pill-emerald'
                      : 'nt-pill'
                  }`}
                  title="Apply 3.8m × 2.97m room defaults: Width 110%, Spatial 15%, Reverb 5%, Center 70%"
                >
                  {resetDefaultsFeedback ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>Room Defaults Applied</span>
                    </>
                  ) : (
                    <>
                      <RotateCcw className="w-3 h-3 text-[#315efb]" />
                      <span>Reset Room Defaults</span>
                    </>
                  )}
                </button>

                <NeoToggle
                  checked={surroundEnabled}
                  onChange={() => setSurroundEnabled(!surroundEnabled)}
                  label="Toggle Virtual Surround Matrix"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              {/* Center Focus (Mid Anchor) */}
              <div className="p-3.5 nt-recessed space-y-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-200 font-bold">Center Focus (Mid Anchor)</span>
                  <span className="text-cyan-200 font-bold tabular-nums">{Math.round(surroundParams.centerFocus * 100)}%</span>
                </div>
                <NeoSlider
                  min={0}
                  max={1.0}
                  step={0.02}
                  disabled={!surroundEnabled}
                  value={surroundParams.centerFocus}
                  showTicks
                  ariaLabel="Center Focus"
                  onChange={(val) => setSurroundParams({ centerFocus: val })}
                />
                <p className="text-[10px] text-slate-300">
                  Anchors lead vocals and dialogue firmly to soundbar center.
                </p>
              </div>

              {/* Side Width (Stereo Expansion) */}
              <div className="p-3.5 nt-recessed space-y-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-200 font-bold">Side Width (Expansion)</span>
                  <span className="text-cyan-200 font-bold tabular-nums">{Math.round(surroundParams.sideWidth * 100)}%</span>
                </div>
                <NeoSlider
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  disabled={!surroundEnabled}
                  value={surroundParams.sideWidth}
                  showTicks
                  ariaLabel="Side Width"
                  onChange={(val) => {
                    setSurroundParams({ sideWidth: val });
                    setStereoWidth(val);
                  }}
                />
                <p className="text-[10px] text-slate-300">
                  Diffuses soundstage boundaries beyond physical speaker positions.
                </p>
              </div>

              {/* Front Soundstage Presence */}
              <div className="p-3.5 nt-recessed space-y-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-200 font-bold">Front Soundstage</span>
                  <span className="text-cyan-200 font-bold tabular-nums">{Math.round(surroundParams.frontSoundstage * 100)}%</span>
                </div>
                <NeoSlider
                  min={0}
                  max={1.5}
                  step={0.05}
                  disabled={!surroundEnabled}
                  value={surroundParams.frontSoundstage}
                  showTicks
                  ariaLabel="Front Soundstage"
                  onChange={(val) => setSurroundParams({ frontSoundstage: val })}
                />
                <p className="text-[10px] text-slate-300">
                  Controls direct sound presentation and frontal acoustic punch.
                </p>
              </div>

              {/* Rear Soundstage (Haas Micro-Delay) */}
              <div className="p-3.5 nt-recessed space-y-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-200 font-bold">Rear Soundstage (Haas)</span>
                  <span className="text-cyan-200 font-bold tabular-nums">{Math.round(surroundParams.rearSoundstage * 100)}%</span>
                </div>
                <NeoSlider
                  min={0}
                  max={1.5}
                  step={0.05}
                  disabled={!surroundEnabled}
                  value={surroundParams.rearSoundstage}
                  showTicks
                  ariaLabel="Rear Soundstage"
                  onChange={(val) => setSurroundParams({ rearSoundstage: val })}
                />
                <p className="text-[10px] text-slate-300">
                  18ms cross-channel Haas micro-delay creates rear surround perception.
                </p>
              </div>
            </div>
          </div>

          {/* Procedural Reverb Engine Card */}
          <div className="p-5 nt-shell space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#2ee6ff]" />
                <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                  Procedural Room Reverb (350Hz Guarded)
                </h3>
              </div>

              <div className="flex items-center gap-2.5">
                <span className="text-[10px] text-cyan-200 bg-cyan-500/15 px-2.5 py-1 rounded-full border border-cyan-400/30 font-bold">
                  18ms Pre-Delay
                </span>
                <NeoToggle
                  checked={reverbEnabled}
                  onChange={() => setReverbEnabled(!reverbEnabled)}
                  label="Toggle Procedural Reverb"
                />
              </div>
            </div>

            <div className="space-y-4 text-xs">
              {/* Room Size Selector */}
              <div>
                <div className="text-[10px] uppercase font-bold text-slate-300 mb-2">
                  Acoustic Space Impulse Response
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  {reverbTypes.map((type) => {
                    const isSelected = reverbParams.roomType === type;
                    return (
                      <button
                        key={type}
                        onClick={() => setReverbParams({ roomType: type })}
                        className={`p-3 rounded-2xl text-center font-bold capitalize cursor-pointer ${
                          isSelected
                            ? 'nt-pill-active nt-cyan-ring'
                            : 'nt-pill'
                        }`}
                      >
                        <div className={`text-xs font-bold capitalize ${isSelected ? 'text-white' : 'text-[#121a26]'}`}>
                          {type}
                        </div>
                        <div className={`text-[10px] mt-0.5 ${isSelected ? 'text-blue-100' : 'text-[#46556b]'}`}>
                          {type === 'small' ? '0.8s Studio' : type === 'medium' ? '1.8s Theater' : '3.2s Concert'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Wet Reverb Mix Slider */}
              <div className="p-3.5 nt-recessed space-y-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-200 font-bold">Reverb Wet Mix</span>
                  <span className="text-cyan-200 font-bold tabular-nums">{Math.round(reverbParams.wetLevel * 100)}%</span>
                </div>
                <NeoSlider
                  min={0}
                  max={0.4}
                  step={0.01}
                  disabled={!reverbEnabled}
                  value={reverbParams.wetLevel}
                  showTicks
                  ariaLabel="Reverb Wet Mix"
                  onChange={(val) => setReverbParams({ wetLevel: val })}
                />
                <p className="text-[10px] text-slate-300">
                  Pre-filtered above 350 Hz with 18ms pre-delay so vocals and bass kicks stay crystal clear.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ==================== 3.2 HOLOGRAPHIC ROOM BLUEPRINT ==================== */}
      <HolographicRoomBlueprint />

      {/* ==================== 3.5 CONCERT DROP ENGINEER & AMBIENT LAYER MIXER ==================== */}
      <ConcertDropToggleCard />
      <AmbientLayerMixerCard />

      {/* ==================== 4. ACOUSTIC HARDWARE ADVISORY ==================== */}
      <div className="p-4 nt-recessed flex items-center justify-between gap-4 text-xs text-slate-300">
        <div className="flex items-center gap-2.5">
          <Headphones className="w-4 h-4 text-[#2ee6ff] shrink-0" />
          <span>
            Acoustic Signal Path: <strong className="text-white">120 Hz Linkwitz-Riley Crossover</strong> isolates sub-bass to Sony subwoofer, while upper frequencies process through Virtual Surround, Reverb, and 8D HRTF.
          </span>
        </div>
        <span className="text-[10px] text-slate-400 hidden sm:inline shrink-0">
          Phase 3 Active
        </span>
      </div>
      </div>
    </div>
  );
};
