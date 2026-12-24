import React, { useState, useEffect } from 'react';
import { Sidebar } from './components/layout/Sidebar';
import { RightColumn } from './components/layout/RightColumn';
import { TopSearchBar } from './components/layout/TopSearchBar';
import { SearchResultsView } from './components/SearchResultsView';
import { HomePage } from './pages/HomePage';

// Lazy-load all non-Home tabs to isolate Three.js and heavy studio engines from initial bundle
const RoomAndSyncPage = React.lazy(() => import('./pages/RoomAndSyncPage').then((m) => ({ default: m.RoomAndSyncPage })));
const LocalAndStemsPage = React.lazy(() => import('./pages/LocalAndStemsPage').then((m) => ({ default: m.LocalAndStemsPage })));
const RoomSetupPage = React.lazy(() => import('./pages/RoomSetupPage').then((m) => ({ default: m.RoomSetupPage })));
const SpatialAudioPage = React.lazy(() => import('./pages/SpatialAudioPage').then((m) => ({ default: m.SpatialAudioPage })));
const AudioStudioPage = React.lazy(() => import('./pages/AudioStudioPage').then((m) => ({ default: m.AudioStudioPage })));
const MusicPlayerPage = React.lazy(() => import('./pages/MusicPlayerPage').then((m) => ({ default: m.MusicPlayerPage })));
const DeviceManagerPage = React.lazy(() => import('./pages/DeviceManagerPage').then((m) => ({ default: m.DeviceManagerPage })));
const SettingsPage = React.lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const SystemAudioPage = React.lazy(() => import('./pages/SystemAudioPage').then((m) => ({ default: m.SystemAudioPage })));
const MultiSpeakerPage = React.lazy(() => import('./pages/MultiSpeakerPage').then((m) => ({ default: m.MultiSpeakerPage })));
const CalibrationPage = React.lazy(() => import('./pages/CalibrationPage').then((m) => ({ default: m.CalibrationPage })));
const YouTubePage = React.lazy(() => import('./pages/YouTubePage').then((m) => ({ default: m.YouTubePage })));
const StemMixerPage = React.lazy(() => import('./pages/StemMixerPage').then((m) => ({ default: m.StemMixerPage })));
const AmbientCinemaMode = React.lazy(() => import('./pages/AmbientCinemaMode').then((m) => ({ default: m.AmbientCinemaMode })));
const LyricsPanel = React.lazy(() => import('./components/LyricsPanel').then((m) => ({ default: m.LyricsPanel })));

import { FloatingLyricsWindow } from './components/FloatingLyricsWindow';
import { SoundscapeDrawer } from './components/SoundscapeDrawer';
import { SleepTimerWidget } from './components/SleepTimerWidget';
import { UpcomingPhaseModal } from './components/common/UpcomingPhaseModal';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { HeaderSleepTimerPill } from './components/common/HeaderSleepTimerPill';
import { useSleepTimerStore } from './stores/sleepTimerStore';
import { useDeviceStore } from './stores/deviceStore';
import { useAudioStore } from './stores/audioStore';
import { useYouTubeStore } from './stores/youtubeStore';
import { useLyricsStore } from './stores/lyricsStore';
import { performanceGovernor } from './audio/PerformanceGovernor';
import {
  clearRecoverySnapshot,
  loadRecoverableSession,
  markCleanShutdown,
  saveRecoverySnapshot,
  type PlaybackRecoverySnapshot,
} from './utils/playbackRecovery';
import { useSettingsStore } from './stores/settingsStore';
import { useMultiSpeakerStore } from './stores/multiSpeakerStore';
import { audioEngine } from './audio/AudioEngine';
import { wifiBridgeSender } from './audio/WifiBridgeSender';
import { vibeRadioService } from './services/vibeRadioService';
import { initWindowFocusTracker } from './utils/windowFocus';
import { useUnifiedTrackStore } from './stores/unifiedTrackStore';
import { extractTrackAccentColors, resetTrackAccentColors } from './utils/colorExtract';
import { getTrackThumbnail } from './utils/getTrackThumbnail';
import type { VisualFxMode } from './types/settings';
import { phoneSwarmClient, type PhoneSwarmStatus } from './services/phoneSwarmClient';
import { PhoneSwarmModal } from './components/PhoneSwarmModal';
import { AudioHealthPill } from './components/common/AudioHealthPill';
import { buildBackendUrl } from './utils/backendUrl';
import {
  ChevronLeft,
  ChevronRight,
  Tv,
  Sparkles,
  Radio,
  Mic2,
  QrCode,
  ShieldCheck,
  Menu,
  Home,
  Compass,
  SlidersHorizontal,
  Disc3,
  Play,
  Pause,
} from 'lucide-react';

const TabFallback: React.FC = () => (
  <div className="flex-1 flex flex-col items-center justify-center p-12 text-[#a89ac8] space-y-3 min-h-[400px]">
    <div className="w-8 h-8 rounded-full border-2 border-[#ff4f6d] border-t-transparent animate-spin" />
    <span className="text-xs font-mono tracking-wider uppercase text-slate-400">Loading Studio Engine...</span>
  </div>
);

export const App: React.FC = () => {
  // If window is spawned as the transparent desktop floating lyrics window, render only that
  if (typeof window !== 'undefined' && window.location.hash.includes('floating-lyrics')) {
    return (
      <div className="w-screen h-screen bg-transparent p-1 overflow-hidden select-none">
        <FloatingLyricsWindow />
      </div>
    );
  }
  return <MainStudioApp />;
};

const MainStudioApp: React.FC = () => {
  // Navigation History Stack (Back < and Forward >)
  const [history, setHistory] = useState<string[]>(['home']);
  const [historyIndex, setHistoryIndex] = useState<number>(0);
  const activePage = history[historyIndex] || 'home';

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);
  const [upcomingPhaseModal, setUpcomingPhaseModal] = useState<number | null>(null);
  const [isCinemaOpen, setIsCinemaOpen] = useState<boolean>(false);
  const [vibeNotification, setVibeNotification] = useState<{ title: string; count: number } | null>(null);
  const [recoveryPrompt, setRecoveryPrompt] = useState<PlaybackRecoverySnapshot | null>(() =>
    loadRecoverableSession()
  );

  const handleOpenCinema = React.useCallback(() => {
    setIsCinemaOpen(true);
    useAudioStore.getState().setCinemaOpen(true);
  }, []);
  const handleCloseCinema = React.useCallback(() => {
    setIsCinemaOpen(false);
    useAudioStore.getState().setCinemaOpen(false);
  }, []);

  // Atomic Zustand Selectors
  const primaryDeviceId = useDeviceStore((s) => s.primaryDeviceId);
  const playlist = useAudioStore((s) => s.playlist);
  const currentTrackIndex = useAudioStore((s) => s.currentTrackIndex);
  const gpuVisualEffects = useSettingsStore((s) => s.gpuVisualEffects);
  const setGpuVisualEffects = useSettingsStore((s) => s.setGpuVisualEffects);
  const visualFxMode = useSettingsStore((s) => s.visualFxMode);
  const setVisualFxMode = useSettingsStore((s) => s.setVisualFxMode);
  const directSafeMode = useSettingsStore((s) => s.directSafeMode);
  const setDirectSafeMode = useSettingsStore((s) => s.setDirectSafeMode);
  const isMultiSpeakerEnabled = useMultiSpeakerStore((s) => s.isEnabled);
  const ytTrack = useYouTubeStore((s) => s.currentTrack);
  const unifiedTrack = useUnifiedTrackStore((s) => s.activeTrack);

  const handleCycleVisualFx = React.useCallback(() => {
    const order: VisualFxMode[] = ['off', 'lite', 'studio'];
    const idx = order.indexOf(visualFxMode);
    React.startTransition(() => {
      setVisualFxMode(order[(idx + 1) % order.length]);
    });
  }, [visualFxMode, setVisualFxMode]);

  const activeTrackForColor = unifiedTrack || ytTrack || playlist[currentTrackIndex] || null;
  const activeTrackColorKey = activeTrackForColor
    ? `${activeTrackForColor.id}:${(activeTrackForColor as { thumbnail?: string }).thumbnail || ''}`
    : '';

  // Dynamic Album-Color Morphing: runs ONLY on track change or FX toggle
  useEffect(() => {
    if (visualFxMode === 'off' || !activeTrackForColor) {
      resetTrackAccentColors();
      return;
    }
    const thumb = getTrackThumbnail(activeTrackForColor);
    void extractTrackAccentColors(thumb);
  }, [activeTrackColorKey, visualFxMode]);

  const showLyricsPanel = useLyricsStore((s) => s.showLyricsPanel);
  const setShowLyricsPanel = useLyricsStore((s) => s.setShowLyricsPanel);
  const isFloatingLyricsOpen = useLyricsStore((s) => s.isFloatingLyricsOpen);
  const loadLyricsForTrack = useLyricsStore((s) => s.loadLyricsForTrack);

  const searchQuery = useYouTubeStore((s) => s.query);
  const clearSearch = useYouTubeStore((s) => s.clearSearch);

  const navigateToPage = (page: string) => {
    clearSearch();
    let target = page;
    if (page === 'dashboard') target = 'home';
    if (page === 'room' || page === 'multi-speaker') target = 'room-sync';
    if (page === 'player' || page === 'stems') target = 'local-stems';
    if (page === 'calibration') target = 'ai-calibrate';
    if (page === 'youtube') target = 'discover';

    if (target === activePage) return;
    React.startTransition(() => {
      setHistory((prev) => [...prev.slice(0, historyIndex + 1), target]);
      setHistoryIndex((prev) => prev + 1);
    });
  };

  const handleBack = () => {
    if (searchQuery) {
      clearSearch();
      return;
    }
    if (historyIndex > 0) {
      React.startTransition(() => {
        setHistoryIndex((prev) => prev - 1);
      });
    }
  };

  const handleForward = () => {
    if (historyIndex < history.length - 1) {
      React.startTransition(() => {
        setHistoryIndex((prev) => prev + 1);
      });
    }
  };

  // Global first-gesture AudioContext unlock (<8ms instant response, non-blocking)
  useEffect(() => {
    const unlockAudio = () => {
      requestAnimationFrame(() => {
        audioEngine.ensureContextRunning();
      });
    };

    window.addEventListener('pointerdown', unlockAudio, { passive: true, once: true });
    window.addEventListener('keydown', unlockAudio, { passive: true, once: true });

    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  // Wire primary audio device selection to AudioEngine output sink
  useEffect(() => {
    if (primaryDeviceId) {
      audioEngine.setAudioOutputDevice(primaryDeviceId).catch((err) => {
        console.warn('Could not set sinkId to:', primaryDeviceId, err);
      });
    }
  }, [primaryDeviceId]);

  // Pre-initialize Wi-Fi Phone Bridge host socket so incoming phones connect instantly with 0 wait
  useEffect(() => {
    wifiBridgeSender.initialize().catch(() => {});
  }, []);

  // Automatically fetch time-synced lyrics whenever local track changes
  useEffect(() => {
    if (ytTrack) return;
    const currentTrack = playlist[currentTrackIndex];
    if (currentTrack) {
      loadLyricsForTrack({
        id: currentTrack.id,
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        duration: currentTrack.duration,
      });
    }
  }, [playlist, currentTrackIndex, ytTrack, loadLyricsForTrack]);

  // Automatically fetch time-synced lyrics whenever YouTube track changes
  useEffect(() => {
    if (ytTrack) {
      loadLyricsForTrack({
        id: ytTrack.id,
        title: ytTrack.title,
        artist: ytTrack.channel,
        duration: ytTrack.duration,
      });
    }
  }, [ytTrack, loadLyricsForTrack]);

  // Sync real-time playback time to lyrics engine via direct store subscriptions (ZERO App re-renders)
  useEffect(() => {
    let lastAudioTime = 0;
    const unsubAudio = useAudioStore.subscribe((state) => {
      if (!useYouTubeStore.getState().currentTrack && Math.abs(state.currentTime - lastAudioTime) >= 0.25) {
        lastAudioTime = state.currentTime;
        useLyricsStore.getState().updateActiveTime(state.currentTime);
      }
    });

    let lastYtTime = 0;
    const unsubYt = useYouTubeStore.subscribe((state) => {
      if (useYouTubeStore.getState().currentTrack && Math.abs(state.currentTime - lastYtTime) >= 0.25) {
        lastYtTime = state.currentTime;
        useLyricsStore.getState().updateActiveTime(state.currentTime);
      }
    });

    return () => {
      unsubAudio();
      unsubYt();
    };
  }, []);

  // Listen for Vibe Radio queue notifications
  useEffect(() => {
    const cleanup = vibeRadioService.onVibeStarted((res) => {
      setVibeNotification({ title: res.seedTitle, count: res.queuedCount });
      setTimeout(() => setVibeNotification(null), 4500);
    });
    return () => cleanup();
  }, []);

  // Layer 1 Synchronous Audio & Dual-Audio Teardown on window close / beforeunload + Focus Tracker & PowerSave Sync
  useEffect(() => {
    initWindowFocusTracker();

    let lastPlaybackActive = false;
    const syncPowerBlocker = () => {
      const nextActive = Boolean(
        useUnifiedTrackStore.getState().isPlaying ||
        useAudioStore.getState().isPlaying ||
        useYouTubeStore.getState().isPlaying
      );
      if (nextActive !== lastPlaybackActive) {
        lastPlaybackActive = nextActive;
        window.electronAPI?.setAudioPlaybackState?.(nextActive);
      }
    };
    const unsubUnifiedPlay = useUnifiedTrackStore.subscribe(syncPowerBlocker);
    const unsubAudioPlay = useAudioStore.subscribe(syncPowerBlocker);
    const unsubYtPlay = useYouTubeStore.subscribe(syncPowerBlocker);

    performanceGovernor.start();

    const recoveryTimer = setInterval(() => {
      const yt = useYouTubeStore.getState();
      const loc = useAudioStore.getState();
      const dev = useDeviceStore.getState();
      if (yt.isPlaying && yt.currentTrack) {
        saveRecoverySnapshot({
          trackId: yt.currentTrack.id,
          title: yt.currentTrack.title,
          artist: yt.currentTrack.channel,
          source: 'youtube',
          positionSec: yt.currentTime || 0,
          volume: loc.volume,
          processingMode: loc.processingMode,
          masterPreset: loc.masterPreset,
          primaryDeviceId: dev.primaryDeviceId || 'default',
          secondaryDeviceId: dev.secondaryDeviceId,
        });
      } else if (loc.isPlaying && loc.playlist[loc.currentTrackIndex]) {
        const cur = loc.playlist[loc.currentTrackIndex];
        saveRecoverySnapshot({
          trackId: cur.id,
          title: cur.title,
          artist: cur.artist,
          source: 'local',
          positionSec: loc.currentTime || 0,
          volume: loc.volume,
          processingMode: loc.processingMode,
          masterPreset: loc.masterPreset,
          primaryDeviceId: dev.primaryDeviceId || 'default',
          secondaryDeviceId: dev.secondaryDeviceId,
        });
      }
    }, 5000);

    let tornDown = false;
    const handleImmediateAudioKill = () => {
      if (tornDown) return;
      tornDown = true;
      performanceGovernor.stop();
      markCleanShutdown();
      window.electronAPI?.setAudioPlaybackState?.(false);
      try {
        audioEngine.emergencyShutdown();
      } catch {}
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          navigator.sendBeacon(buildBackendUrl('/api/native-dual/stop'));
          navigator.sendBeacon(buildBackendUrl('/api/system-audio/loopback/stop'));
        }
      } catch {}
    };

    window.addEventListener('beforeunload', handleImmediateAudioKill);
    const cleanupClosingIpc = window.electronAPI?.onAppClosing?.(handleImmediateAudioKill);

    return () => {
      clearInterval(recoveryTimer);
      performanceGovernor.stop();
      unsubUnifiedPlay();
      unsubAudioPlay();
      unsubYtPlay();
      window.electronAPI?.setAudioPlaybackState?.(false);
      window.removeEventListener('beforeunload', handleImmediateAudioKill);
      cleanupClosingIpc?.();
    };
  }, []);

  // Listen for native Windows System Tray context menu actions
  useEffect(() => {
    if (!window.electronAPI?.onTrayAction) return;

    const cleanup = window.electronAPI.onTrayAction((action: string) => {
      switch (action) {
        case 'toggle-play': {
          const ytState = useYouTubeStore.getState();
          const audioState = useAudioStore.getState();
          if (ytState.currentTrack && (audioState.currentTrackIndex === -1 || ytState.isPlaying)) {
            ytState.togglePlay();
          } else {
            audioState.togglePlay();
          }
          break;
        }
        case 'next-track': {
          const ytState = useYouTubeStore.getState();
          const audioState = useAudioStore.getState();
          if (ytState.currentTrack && (audioState.currentTrackIndex === -1 || ytState.isPlaying)) {
            ytState.nextTrack();
          } else {
            audioState.nextTrack();
          }
          break;
        }
        case 'prev-track': {
          const ytState = useYouTubeStore.getState();
          const audioState = useAudioStore.getState();
          if (ytState.currentTrack && (audioState.currentTrackIndex === -1 || ytState.isPlaying)) {
            ytState.prevTrack();
          } else {
            audioState.prevTrack();
          }
          break;
        }
        case 'toggle-spatial': {
          const { surroundEnabled, setSurroundEnabled } = useAudioStore.getState();
          setSurroundEnabled(!surroundEnabled);
          break;
        }
        case 'toggle-8d':
          useAudioStore.getState().toggleEightD();
          break;
        case 'toggle-wifi':
          useMultiSpeakerStore.getState().toggleWifiBridge();
          break;
        case 'preset:balanced':
          useAudioStore.getState().applyMasterPreset('BALANCED');
          break;
        case 'preset:bass':
          useAudioStore.getState().applyMasterPreset('DEEP BASS');
          break;
        case 'preset:spatial':
          useAudioStore.getState().applyMasterPreset('SPATIAL MUSIC');
          break;
        case 'preset:cinema':
          useAudioStore.getState().applyMasterPreset('CINEMA');
          break;
        case 'preset:vocal':
          useAudioStore.getState().applyMasterPreset('VOCAL');
          break;
      }
    });

    return () => cleanup();
  }, []);

  const getPageTitle = (id: string): string => {
    switch (id) {
      case 'home':
        return 'Home • Trending';
      case 'discover':
        return 'Discover • YouTube HD Mixes';
      case 'studio':
        return 'Audio Studio • EQ & DSP';
      case 'spatial':
        return 'Spatial & 8D • Virtual Surround';
      case 'room-sync':
        return 'Room & Sync • Sony AUX + Mivi BT';
      case 'ai-calibrate':
        return 'AI Calibration • Acoustic Tuning';
      case 'local-stems':
        return 'Library & 4-Stem AI DJ';
      case 'settings':
        return 'Settings & Hardware';
      case 'system-audio':
        return 'System Audio WASAPI Routing';
      case 'devices':
        return 'Device Manager';
      default:
        return 'Spatial Room Studio';
    }
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#0d071d] font-sans select-none text-white relative">
      {/* Background Dashboard Shell: display:none when Fullscreen Cinema Lounge is active to eliminate GPU repaints */}
      <div className={isCinemaOpen ? 'hidden' : 'flex flex-1 min-h-0 min-w-0 overflow-hidden relative'}>
      {/* COLUMN 1: Fixed Left Sidebar (225px, zero overflow, profile block at top + mini player at bottom) */}
      <Sidebar
        activePage={activePage}
        onNavigate={navigateToPage}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        onOpenCinema={handleOpenCinema}
        isMobileOpen={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
      />

      {/* FRAMED INNER MAIN STAGE: rounded elevated container locked inside viewport */}
      <div className="md:my-2 md:mr-2 md:ml-1 md:rounded-[24px] bg-[#140b2b] border border-white/[0.07] flex-1 min-h-0 min-w-0 overflow-hidden flex flex-col shadow-2xl relative">
        
        {/* UNIFIED TOP HEADER BAR: History Chevrons + Title + Speaker Status + Utility Buttons + Pill Search Bar */}
        <header
          className="px-3 md:px-5 py-2.5 flex flex-wrap md:flex-nowrap items-center justify-between gap-2 md:gap-3 border-b border-white/[0.06] bg-[#160c2e]/90 shrink-0 z-20"
          style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
        >
          {/* Left: Mobile Drawer Toggle + History Nav Buttons + Bold Page Title */}
          <div
            className="flex items-center gap-2.5 md:gap-3.5 min-w-0"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              className="md:hidden w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleBack}
                disabled={historyIndex <= 0}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:hover:bg-white/10 text-white flex items-center justify-center transition cursor-pointer"
                title="Back"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleForward}
                disabled={historyIndex >= history.length - 1}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:hover:bg-white/10 text-white flex items-center justify-center transition cursor-pointer"
                title="Forward"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <span className="text-sm font-bold text-white tracking-wide font-sans">
              {getPageTitle(activePage)}
            </span>
          </div>

          {/* Right: Speaker Status Badge + Floating Lyrics + Cinema + 3D Toggle + Pill Search Bar */}
          <div
            className="flex items-center gap-2.5"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            {/* Dual Speaker Quick Status Badge */}
            <button
              type="button"
              onClick={() => navigateToPage('room-sync')}
              className={`px-2.5 py-1.5 rounded-full text-[11px] font-mono font-bold flex items-center gap-1.5 border transition-all cursor-pointer ${
                isMultiSpeakerEnabled
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shadow-[0_0_10px_rgba(16,185,129,0.25)]'
                  : 'bg-white/5 text-slate-300 border-white/10 hover:border-white/25 hover:text-white'
              }`}
              title="Click to configure AUX + Bluetooth Dual Speakers in Room & Sync"
            >
              <span className={`w-1.5 h-1.5 rounded-full ${isMultiSpeakerEnabled ? 'bg-emerald-400 animate-pulse' : 'bg-slate-400'}`} />
              <span>{isMultiSpeakerEnabled ? 'AUX + BT Active' : '1 Speaker'}</span>
            </button>

            {/* Sleep Timer Countdown Pill (isolated 1s component) */}
            <HeaderSleepTimerPill />

            {/* Phone Swarm (QR) Remote & 3rd Speaker Button */}
            <HeaderPhoneSwarmButton />

            {/* Synced Lyrics Drawer Toggle Button */}
            <button
              type="button"
              onClick={() => React.startTransition(() => setShowLyricsPanel(!showLyricsPanel))}
              className={`px-2.5 py-1.5 rounded-full border flex items-center gap-1.5 transition text-xs font-mono font-bold cursor-pointer ${
                showLyricsPanel
                  ? 'border-[#2ee59d] bg-[#2ee59d]/15 text-[#2ee59d] shadow-[0_0_10px_rgba(46,229,157,0.3)]'
                  : 'border-white/10 bg-white/5 text-[#a89ac8] hover:text-white'
              }`}
              title="Toggle Live Synced Lyrics Drawer"
            >
              <Mic2 className="w-3.5 h-3.5" />
              <span className="text-[10px] hidden xl:inline">Lyrics</span>
            </button>

            {/* Ambient Cinema Lounge Button */}
            <button
              type="button"
              onClick={handleOpenCinema}
              className="px-2.5 py-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 flex items-center gap-1.5 text-xs font-mono font-bold cursor-pointer transition shadow-[0_0_8px_rgba(245,158,11,0.2)]"
              title="Open Fullscreen Ambient Cinema Mode with Beat Light Sync"
            >
              <Tv className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-[10px] hidden xl:inline">Cinema</span>
            </button>

            {/* Direct Safe Mode (Bypass DSP & Visuals) Quick Pill */}
            <button
              type="button"
              onClick={() => React.startTransition(() => setDirectSafeMode(!directSafeMode))}
              data-testid="direct-safe-header-pill"
              className={`px-2.5 py-1.5 rounded-full border flex items-center gap-1.5 transition-transform duration-100 active:scale-[0.96] text-xs font-mono font-bold cursor-pointer ${
                directSafeMode
                  ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                  : 'border-white/10 bg-white/5 text-[#a89ac8] hover:text-white'
              }`}
              title="Direct Safe Mode: Bypass all DSP filters, AudioWorklet, Dual Audio, and canvas visualizers"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span className="text-[10px] hidden xl:inline">
                {directSafeMode ? 'DIRECT SAFE' : 'Safe Bypass'}
              </span>
            </button>

            {/* Visual FX Quality Quick Pill (OFF / LITE / STUDIO) */}
            <button
              type="button"
              onClick={handleCycleVisualFx}
              data-testid="visual-fx-pill"
              className={`px-2.5 py-1.5 rounded-full border flex items-center gap-1.5 transition-transform duration-100 active:scale-[0.96] text-xs font-mono font-bold cursor-pointer ${
                visualFxMode === 'studio'
                  ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                  : visualFxMode === 'lite'
                  ? 'border-[#ff4f6d]/40 bg-[#ff4f6d]/15 text-[#ff8fa3]'
                  : 'border-white/10 bg-white/5 text-[#a89ac8]'
              }`}
              title={`Visual FX Quality: ${visualFxMode.toUpperCase()} (click to cycle Off / Lite / Studio)`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="text-[10px] hidden sm:inline">
                FX: {visualFxMode.toUpperCase()}
              </span>
            </button>

            {/* GPU 3D Visual Effects Toggle */}
            <button
              type="button"
              onClick={() => React.startTransition(() => setGpuVisualEffects(!gpuVisualEffects))}
              className={`px-2.5 py-1.5 rounded-full border flex items-center gap-1.5 transition text-xs font-mono font-bold cursor-pointer ${
                gpuVisualEffects
                  ? 'border-[#ff4f6d]/40 bg-[#ff4f6d]/15 text-[#ff4f6d]'
                  : 'border-white/10 bg-white/5 text-[#a89ac8]'
              }`}
              title="Toggle GPU 3D Visual Effects"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="text-[10px] hidden sm:inline">
                {gpuVisualEffects ? '3D HIGH' : 'SAVER'}
              </span>
            </button>

            {/* Top-Right Pill Search Bar */}
            <TopSearchBar onNavigate={navigateToPage} />
          </div>
        </header>

        {/* BODY: Center Main Content + Right Column (310px) */}
        <div className="flex-1 min-h-0 min-w-0 flex overflow-hidden">
          {/* Main Page Scroll Container */}
          <div
            className="flex-1 min-w-0 min-h-0 overflow-y-auto custom-scrollbar flex flex-col relative"
            style={{ contain: 'layout style paint' }}
          >
            <main className="flex-1 animate-tab-in" key={searchQuery ? `search-${searchQuery}` : activePage}>
              <ErrorBoundary fallbackTitle="Workspace View Interrupted">
                <React.Suspense fallback={<TabFallback />}>
                  {searchQuery ? (
                    <SearchResultsView
                      onOpenCinema={handleOpenCinema}
                    />
                  ) : (
                    <>
                      {activePage === 'home' && <HomePage onNavigate={navigateToPage} />}
                      {activePage === 'discover' && <YouTubePage onOpenCinema={handleOpenCinema} />}
                      {activePage === 'studio' && <AudioStudioPage />}
                      {activePage === 'spatial' && <SpatialAudioPage />}
                      {activePage === 'room-sync' && <RoomAndSyncPage onNavigate={navigateToPage} />}
                      {activePage === 'ai-calibrate' && <CalibrationPage onNavigate={navigateToPage} />}
                      {activePage === 'local-stems' && <LocalAndStemsPage onOpenCinema={handleOpenCinema} />}
                      {activePage === 'settings' && <SettingsPage />}

                      {/* Direct fallback routes to guarantee 100% legacy link compatibility */}
                      {activePage === 'dashboard' && <HomePage onNavigate={navigateToPage} />}
                      {activePage === 'room' && <RoomSetupPage />}
                      {activePage === 'multi-speaker' && <MultiSpeakerPage onNavigate={navigateToPage} />}
                      {activePage === 'player' && <MusicPlayerPage onOpenCinema={handleOpenCinema} />}
                      {activePage === 'stems' && <StemMixerPage />}
                      {activePage === 'calibration' && <CalibrationPage onNavigate={navigateToPage} />}
                      {activePage === 'system-audio' && <SystemAudioPage onNavigate={navigateToPage} />}
                      {activePage === 'devices' && <DeviceManagerPage />}
                    </>
                  )}
                </React.Suspense>
              </ErrorBoundary>
            </main>
          </div>

          {/* COLUMN 3: Right Column (310px fixed on desktop lg+: DSP Presets -> Top Artists -> Now-Playing Waveform Card) */}
          <RightColumn onOpenCinema={handleOpenCinema} onNavigate={navigateToPage} />
        </div>

        {/* MOBILE BOTTOM NAVIGATION & MINI TRANSPORT BAR (hidden on desktop md+) */}
        <MobileBottomBar activePage={activePage} onNavigate={navigateToPage} onOpenCinema={handleOpenCinema} />
      </div>

      {/* Slide-out Synced Lyrics Panel Drawer */}
      {showLyricsPanel && (
        <div className="absolute right-0 top-0 bottom-0 w-80 sm:w-96 border-l border-white/10 shrink-0 z-40 transition-all shadow-2xl bg-[#140a33]/98">
          <React.Suspense fallback={<div className="p-8 text-center text-xs text-[#a89ac8]">Loading Lyrics...</div>}>
            <LyricsPanel
              onClose={() => setShowLyricsPanel(false)}
              onOpenCinema={() => {
                setShowLyricsPanel(false);
                handleOpenCinema();
              }}
            />
          </React.Suspense>
        </div>
      )}
      </div>

      {/* Fullscreen Ambient Cinema Mode Lounge */}
      {isCinemaOpen && (
        <React.Suspense fallback={null}>
          <AmbientCinemaMode
            isOpen={isCinemaOpen}
            onClose={handleCloseCinema}
          />
        </React.Suspense>
      )}

      {/* In-browser floating lyrics fallback when outside Electron */}
      {isFloatingLyricsOpen && !window.electronAPI?.floatingLyrics && (
        <div className="fixed bottom-24 right-6 w-80 sm:w-96 h-28 z-50 shadow-2xl animate-fade-in">
          <FloatingLyricsWindow />
        </div>
      )}

      {/* Vibe Radio Activated Toast Popup */}
      {vibeNotification && (
        <div className="fixed top-16 right-6 z-50 p-3.5 rounded-2xl bg-cyan-950/95 border border-cyan-400 text-cyan-200 shadow-[0_0_20px_rgba(6,182,212,0.4)] flex items-center gap-3 animate-slide-in">
          <div className="w-8 h-8 rounded-xl bg-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
            <Radio className="w-4 h-4 animate-pulse" />
          </div>
          <div>
            <div className="text-xs font-mono font-bold flex items-center gap-1.5 text-white">
              <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
              <span>Vibe Radio Started</span>
            </div>
            <div className="text-[11px] font-mono text-cyan-300">
              Queued {vibeNotification.count} similar tracks based on &ldquo;{vibeNotification.title}&rdquo;
            </div>
          </div>
        </div>
      )}

      {/* Crash Recovery Safe Restore Banner */}
      {recoveryPrompt && (
        <div className="fixed bottom-24 left-6 z-50 max-w-md p-3.5 rounded-2xl bg-[#161e2e] border border-cyan-400/45 shadow-2xl flex items-center justify-between gap-3 text-xs">
          <div className="min-w-0">
            <div className="font-bold text-cyan-200">Session Recovery Ready</div>
            <div className="text-[11px] text-slate-300 truncate">
              {recoveryPrompt.title} • {Math.floor(recoveryPrompt.positionSec)}s (Vol capped {Math.round(recoveryPrompt.volume * 100)}%)
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={async () => {
                const snap = recoveryPrompt;
                setRecoveryPrompt(null);
                clearRecoverySnapshot();
                const loc = useAudioStore.getState();
                loc.setVolume(snap.volume);
                loc.setProcessingMode(snap.processingMode);
                if (snap.source === 'youtube') {
                  await useYouTubeStore.getState().playTrack({
                    id: snap.trackId,
                    title: snap.title,
                    channel: snap.artist || 'YouTube',
                    duration: 0,
                    durationStr: '',
                    thumbnail: '',
                    viewCount: 0,
                    url: `https://youtube.com/watch?v=${snap.trackId}`,
                  });
                  useYouTubeStore.getState().togglePlay(); // restore safely paused first
                  useYouTubeStore.getState().seek(snap.positionSec);
                }
              }}
              className="px-3 py-1.5 rounded-full nt-pill-active text-[11px] font-bold cursor-pointer"
            >
              Restore Paused
            </button>
            <button
              type="button"
              onClick={() => {
                setRecoveryPrompt(null);
                clearRecoverySnapshot();
              }}
              className="px-2.5 py-1.5 rounded-full nt-pill text-[11px] font-bold cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Ambient Soundscapes Drawer Modal */}
      <SoundscapeDrawer />

      {/* Gradual Sleep Fade-Out Timer Widget & Toast */}
      <SleepTimerWidget />
      <SleepTimerToast />
      <AudioHealthPill />
      <PhoneSwarmModalHost />

      {/* Transparent Roadmap Popover for Phases 4–5 */}
      <UpcomingPhaseModal
        phase={upcomingPhaseModal}
        onClose={() => setUpcomingPhaseModal(null)}
      />
    </div>
  );
};

const SleepTimerToast: React.FC = React.memo(() => {
  const toastMessage = useSleepTimerStore((s) => s.toastMessage);
  const clearToast = useSleepTimerStore((s) => s.clearToast);
  if (!toastMessage) return null;

  return (
    <div className="fixed bottom-6 right-6 z-50 px-4 py-3 rounded-2xl bg-[#161e2e] border border-cyan-400/50 text-cyan-100 shadow-xl flex items-center gap-3">
      <span className="w-2 h-2 rounded-full bg-[#2ee6ff] shrink-0" />
      <span className="text-xs font-semibold">{toastMessage}</span>
      <button
        type="button"
        onClick={clearToast}
        className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
      >
        Dismiss
      </button>
    </div>
  );
});
SleepTimerToast.displayName = 'SleepTimerToast';

const HeaderPhoneSwarmButton: React.FC = React.memo(() => {
  const [swarm, setSwarm] = useState<PhoneSwarmStatus>(() => phoneSwarmClient.getStatus());

  useEffect(() => phoneSwarmClient.subscribe(setSwarm), []);

  return (
    <button
      type="button"
      onClick={() => phoneSwarmClient.setModalOpen(true)}
      className={`px-2.5 py-1.5 rounded-full border flex items-center gap-1.5 transition text-xs font-mono font-bold cursor-pointer ${
        swarm.connectedPhones > 0
          ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
          : 'border-white/10 bg-white/5 text-[#a89ac8] hover:text-white'
      }`}
      title="Open Phone Swarm (QR) Remote, 3rd Speaker & Beat Strobe"
      aria-label="Phone Swarm QR"
    >
      <QrCode className="w-3.5 h-3.5 text-[#2ee6ff]" />
      <span className="text-[10px] hidden xl:inline tabular-nums">
        {swarm.connectedPhones > 0 ? `${swarm.connectedPhones} Swarm` : 'Swarm'}
      </span>
    </button>
  );
});
HeaderPhoneSwarmButton.displayName = 'HeaderPhoneSwarmButton';

const PhoneSwarmModalHost: React.FC = React.memo(() => {
  const [isOpen, setIsOpen] = useState(() => phoneSwarmClient.getStatus().isModalOpen);

  useEffect(() => {
    const unsub = phoneSwarmClient.subscribe((s) => setIsOpen(s.isModalOpen));
    return () => {
      unsub();
      phoneSwarmClient.stopAllStreaming();
    };
  }, []);

  return <PhoneSwarmModal isOpen={isOpen} onClose={() => phoneSwarmClient.setModalOpen(false)} />;
});
PhoneSwarmModalHost.displayName = 'PhoneSwarmModalHost';

const MobileBottomBar: React.FC<{
  activePage: string;
  onNavigate: (page: string) => void;
  onOpenCinema: () => void;
}> = React.memo(({ activePage, onNavigate, onOpenCinema }) => {
  const isLocalPlaying = useAudioStore((s) => s.isPlaying);
  const playlist = useAudioStore((s) => s.playlist);
  const currentTrackIndex = useAudioStore((s) => s.currentTrackIndex);
  const toggleLocalPlay = useAudioStore((s) => s.togglePlay);

  const isYtPlaying = useYouTubeStore((s) => s.isPlaying);
  const ytTrack = useYouTubeStore((s) => s.currentTrack);
  const toggleYtPlay = useYouTubeStore((s) => s.togglePlay);

  const unifiedPlaying = useUnifiedTrackStore((s) => s.isPlaying);
  const unifiedTrack = useUnifiedTrackStore((s) => s.activeTrack);

  const isPlayingYt = Boolean(
    unifiedTrack?.source === 'youtube' ||
    (!unifiedTrack && (isYtPlaying || (ytTrack && currentTrackIndex === -1)))
  );
  const isPlaying = isPlayingYt
    ? isYtPlaying
    : unifiedTrack?.source === 'discover'
    ? unifiedPlaying
    : isLocalPlaying;

  const handlePlayToggle = () => {
    if (isPlayingYt) {
      toggleYtPlay();
    } else if (unifiedTrack?.source === 'discover' || playlist.length === 0 || currentTrackIndex === -1) {
      audioEngine.togglePlay();
      useUnifiedTrackStore.getState().setIsPlaying(!unifiedPlaying);
    } else {
      toggleLocalPlay();
    }
  };

  const navButtons = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'discover', label: 'Discover', icon: Compass },
    { id: 'studio', label: 'Studio', icon: SlidersHorizontal },
    { id: 'local-stems', label: 'Library', icon: Disc3 },
  ];

  return (
    <nav
      aria-label="Mobile Navigation"
      className="md:hidden shrink-0 h-14 px-2.5 bg-[#120a26]/95 border-t border-white/10 flex items-center justify-between gap-1 z-30"
    >
      {navButtons.map((btn) => {
        const Icon = btn.icon;
        const active = activePage === btn.id;
        return (
          <button
            key={btn.id}
            type="button"
            onClick={() => onNavigate(btn.id)}
            className={`flex-1 flex flex-col items-center justify-center py-1 rounded-xl text-[10px] font-semibold transition cursor-pointer ${
              active ? 'text-[#2ee59d] bg-white/[0.06]' : 'text-[#a89ac8]'
            }`}
          >
            <Icon className={`w-4 h-4 ${active ? 'text-[#ff4f6d]' : ''}`} />
            <span className="truncate mt-0.5">{btn.label}</span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={handlePlayToggle}
        className="w-10 h-10 rounded-full bg-gradient-to-tr from-[#ff4f6d] to-[#7c4dff] text-white flex items-center justify-center shadow-lg shrink-0 mx-1 cursor-pointer active:scale-95"
        aria-label={isPlaying ? 'Pause' : 'Play'}
      >
        {isPlaying ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white ml-0.5" />}
      </button>
      <button
        type="button"
        onClick={onOpenCinema}
        className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0 cursor-pointer"
        aria-label="Open Cinema Lounge"
      >
        <Tv className="w-4 h-4" />
      </button>
    </nav>
  );
});
MobileBottomBar.displayName = 'MobileBottomBar';

export default App;
