import React from 'react';
import {
  Volume2,
  Box,
  Activity,
  Sparkles,
  Minus,
  Square,
  X,
  Radio,
  Layers,
  Mic2,
  Tv,
  ExternalLink,
  Moon,
  CloudRain,
} from 'lucide-react';
import { useRoomStore } from '../../stores/roomStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useDeviceStore } from '../../stores/deviceStore';
import { useSystemAudioStore } from '../../stores/systemAudioStore';
import { useMultiSpeakerStore } from '../../stores/multiSpeakerStore';
import { useLyricsStore } from '../../stores/lyricsStore';
import { useSoundscapeStore } from '../../stores/soundscapeStore';
import { useSleepTimerStore } from '../../stores/sleepTimerStore';
import { calculateRoomModes } from '../../types/room';

interface NavbarProps {
  onNavigate: (page: string) => void;
  activePage: string;
  onOpenCinema?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ onNavigate, onOpenCinema }) => {
  const { dimensions } = useRoomStore();
  const { gpuVisualEffects, setGpuVisualEffects } = useSettingsStore();
  const { outputs, primaryDeviceId } = useDeviceStore();
  const { isCapturing } = useSystemAudioStore();
  const { isEnabled: isMultiSpeakerEnabled } = useMultiSpeakerStore();
  const { isFloatingLyricsOpen, toggleFloatingLyrics, showLyricsPanel, toggleLyricsPanel } = useLyricsStore();
  const { toggleOpen: toggleSoundscapes, isAnyActive: isSoundscapeActive } = useSoundscapeStore();
  const { toggleOpen: toggleSleepTimer, isActive: isSleepTimerActive, formattedTime: sleepTimeRemaining } = useSleepTimerStore();

  const primaryDevice = outputs.find((o) => o.deviceId === primaryDeviceId) || outputs[0];
  const modes = calculateRoomModes(dimensions.length, dimensions.width);

  return (
    <header
      className="h-13 border-b flex items-center justify-between px-4 select-none shrink-0 z-30 transition-colors"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        backdropFilter: 'blur(var(--glass-blur))',
      }}
    >
      {/* Left: App Branding & Status */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center font-black font-mono text-sm shadow-md"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--bg-base)',
            }}
          >
            S
          </div>
          <div>
            <div className="flex items-center gap-1.5 leading-none">
              <span className="font-extrabold text-xs sm:text-sm tracking-wide font-mono" style={{ color: 'var(--text-main)' }}>
                SPATIAL ROOM STUDIO
              </span>
              <span className="px-1.5 py-0.2 rounded text-[8.5px] font-mono font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/25">
                PHASES 1–5
              </span>
            </div>
            <span className="text-[9.5px] font-mono tracking-tight" style={{ color: 'var(--text-muted)' }}>
              Virtual Spatial Audio & Room Acoustics Engine
            </span>
          </div>
        </div>
      </div>

      {/* Middle: Live Room & Output Status Bar Badges */}
      <div className="hidden md:flex items-center gap-2">
        {/* Dual-Speaker Sync Pill */}
        {isMultiSpeakerEnabled && (
          <button
            onClick={() => onNavigate('multi-speaker')}
            className="px-2.5 py-1 rounded-lg border flex items-center gap-1.5 border-amber-500/40 bg-amber-500/10 text-amber-300 cursor-pointer"
            title="Multi-Speaker mode active - click to configure dual sync"
          >
            <Layers className="w-3.5 h-3.5 text-amber-400" />
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider">
              DUAL-SPEAKER SYNC
            </span>
          </button>
        )}

        {/* Live System Audio Active Pill */}
        {isCapturing ? (
          <button
            onClick={() => onNavigate('system-audio')}
            className="px-2.5 py-1 rounded-lg border flex items-center gap-2 border-emerald-500/50 bg-emerald-500/15 text-emerald-300 shadow-[0_0_15px_rgba(16,185,129,0.3)] animate-pulse cursor-pointer"
            title="Live System Audio actively routing - click to view patchbay"
          >
            <Radio className="w-3.5 h-3.5 text-emerald-400" />
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider">
              LIVE SYSTEM AUDIO
            </span>
          </button>
        ) : (
          <button
            onClick={() => onNavigate('system-audio')}
            className="px-2.5 py-1 rounded-lg border flex items-center gap-1.5 transition-all hover:border-cyan-400 cursor-pointer text-slate-400 hover:text-white"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
            title="Route Windows Audio (Spotify, Chrome, Games) through Spatial DSP"
          >
            <Radio className="w-3.5 h-3.5 text-cyan-400" />
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider">
              System Audio
            </span>
          </button>
        )}
        {/* Active Audio Output Device Pill */}
        <button
          onClick={() => onNavigate('devices')}
          className="px-2.5 py-1 rounded-lg border flex items-center gap-2 transition-all hover:border-cyan-400 cursor-pointer text-left"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
          title="Click to manage audio output hardware devices"
        >
          <Volume2 className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
          <div className="flex flex-col">
            <span className="text-[8px] font-mono uppercase tracking-wider text-cyan-400/90 font-bold">
              Primary Output
            </span>
            <span className="text-[10px] font-bold font-mono truncate max-w-[150px]" style={{ color: 'var(--text-main)' }}>
              {primaryDevice?.label || 'Default Output Device'}
            </span>
          </div>
        </button>

        {/* Room Dimensions Readout Pill */}
        <button
          onClick={() => onNavigate('room')}
          className="px-2.5 py-1 rounded-lg border flex items-center gap-2 transition-all hover:border-indigo-400 cursor-pointer text-left"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
          title="Click to open 3D Room Setup"
        >
          <Box className="w-3.5 h-3.5 shrink-0 text-indigo-400" />
          <div className="flex flex-col">
            <span className="text-[8px] font-mono uppercase tracking-wider text-indigo-400/90 font-bold">
              Room Dimensions
            </span>
            <span className="text-[10px] font-bold font-mono" style={{ color: 'var(--text-main)' }}>
              {dimensions.length}m × {dimensions.width}m × {dimensions.height}m
            </span>
          </div>
        </button>

        {/* Room Modes Acoustic Resonance Pill */}
        <div
          className="px-2.5 py-1 rounded-lg border flex items-center gap-2 select-none"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
          title="Computed axial room resonances (lowest standing waves for Length and Width)"
        >
          <Activity className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
          <div className="flex flex-col">
            <span className="text-[8px] font-mono uppercase tracking-wider text-emerald-400/90 font-bold">
              Room Modes
            </span>
            <span className="text-[10px] font-bold font-mono text-emerald-300">
              {modes.lengthModeHz} Hz (L) / {modes.widthModeHz} Hz (W)
            </span>
          </div>
        </div>
      </div>

      {/* Right: Controls & GPU Visual Toggle */}
      <div className="flex items-center gap-2">
        {/* Ambient Soundscapes Drawer Toggle */}
        <button
          onClick={toggleSoundscapes}
          className={`px-2 py-1 rounded-lg border flex items-center gap-1.5 transition-all text-xs font-mono font-bold cursor-pointer ${
            isSoundscapeActive
              ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200 shadow-[0_0_10px_rgba(99,102,241,0.3)]'
              : 'border-white/10 bg-black/40 text-slate-400 hover:text-white'
          }`}
          title="Toggle Ambient Soundscapes (Rain, Fireplace, Vinyl, Deep Space)"
        >
          <CloudRain className="w-3.5 h-3.5 text-indigo-400" />
          <span className="text-[10px] hidden lg:inline">Ambience</span>
        </button>

        {/* Gradual Sleep Fade Timer Button */}
        <button
          onClick={toggleSleepTimer}
          className={`px-2 py-1 rounded-lg border flex items-center gap-1.5 transition-all text-xs font-mono font-bold cursor-pointer ${
            isSleepTimerActive
              ? 'border-purple-400 bg-purple-500/20 text-purple-200 shadow-[0_0_10px_rgba(168,85,247,0.3)] animate-pulse'
              : 'border-white/10 bg-black/40 text-slate-400 hover:text-white'
          }`}
          title="Toggle Intelligent Gradual Sleep Fade-Out Timer"
        >
          <Moon className="w-3.5 h-3.5 text-purple-400" />
          <span className="text-[10px] hidden sm:inline">
            {isSleepTimerActive ? sleepTimeRemaining : 'Sleep'}
          </span>
        </button>

        {/* Floating Desktop Lyrics Overlay Button */}
        <button
          onClick={toggleFloatingLyrics}
          className={`px-2 py-1 rounded-lg border flex items-center gap-1.5 transition-all text-xs font-mono font-bold cursor-pointer ${
            isFloatingLyricsOpen
              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200 shadow-[0_0_10px_rgba(6,182,212,0.3)]'
              : 'border-white/10 bg-black/40 text-slate-400 hover:text-white'
          }`}
          title="Toggle Always-on-Top Floating Desktop Lyrics Bar (renders over games & apps)"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span className="text-[10px] hidden lg:inline">Floating Lyrics</span>
        </button>

        {/* Synced Lyrics Panel Drawer Toggle */}
        <button
          onClick={toggleLyricsPanel}
          className={`px-2 py-1 rounded-lg border flex items-center gap-1.5 transition-all text-xs font-mono font-bold cursor-pointer ${
            showLyricsPanel
              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200 shadow-[0_0_10px_rgba(6,182,212,0.3)]'
              : 'border-white/10 bg-black/40 text-slate-400 hover:text-white'
          }`}
          title="Toggle Synced Lyrics Panel"
        >
          <Mic2 className="w-3.5 h-3.5" />
          <span className="text-[10px] hidden lg:inline">Lyrics</span>
        </button>

        {/* Cinema Lounge Fullscreen Button */}
        {onOpenCinema && (
          <button
            onClick={onOpenCinema}
            className="px-2 py-1 rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 flex items-center gap-1.5 text-xs font-mono font-bold cursor-pointer transition-all shadow-[0_0_8px_rgba(245,158,11,0.2)]"
            title="Open Fullscreen Ambient Cinema Mode with Beat Light Sync"
          >
            <Tv className="w-3.5 h-3.5 text-amber-400" />
            <span className="text-[10px] hidden sm:inline">Cinema</span>
          </button>
        )}

        {/* GPU Visual Effects Toggle Button */}
        <button
          onClick={() => setGpuVisualEffects(!gpuVisualEffects)}
          className={`px-2 py-1 rounded-lg border flex items-center gap-1.5 transition-all text-xs font-mono font-bold cursor-pointer ${
            gpuVisualEffects
              ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300 shadow-[0_0_10px_rgba(6,182,212,0.2)]'
              : 'border-slate-700 bg-slate-900/60 text-slate-400'
          }`}
          title="Toggle GPU 3D Visual Effects (shadows, high-DPI resolution, dynamic lighting)"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span className="text-[10px] hidden sm:inline">
            GPU 3D: {gpuVisualEffects ? 'HIGH' : 'SAVER'}
          </span>
        </button>

        {/* Window controls if in Electron */}
        {typeof window !== 'undefined' && window.electronAPI && (
          <div className="flex items-center gap-1 border-l pl-2 ml-1" style={{ borderColor: 'var(--border-subtle)' }}>
            <button
              onClick={() => window.electronAPI?.minimizeWindow()}
              className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              title="Minimize Window"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => window.electronAPI?.maximizeWindow()}
              className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              title="Maximize Window"
            >
              <Square className="w-3 h-3" />
            </button>
            <button
              onClick={() => window.electronAPI?.closeWindow()}
              className="p-1 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-400 cursor-pointer"
              title="Close Application"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
