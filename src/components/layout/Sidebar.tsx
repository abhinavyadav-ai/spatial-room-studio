import React from 'react';
import {
  Home,
  Compass,
  SlidersHorizontal,
  Waves,
  Layers,
  Wand2,
  Disc3,
  Settings,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Moon,
  SkipBack,
  SkipForward,
  Play,
  Pause,
  Tv,
} from 'lucide-react';
import { useAudioStore } from '../../stores/audioStore';
import { useYouTubeStore } from '../../stores/youtubeStore';
import { useUnifiedTrackStore } from '../../stores/unifiedTrackStore';
import { useSoundscapeStore } from '../../stores/soundscapeStore';
import { useSleepTimerStore } from '../../stores/sleepTimerStore';
import { audioEngine } from '../../audio/AudioEngine';
import {
  DEFAULT_TRACK_THUMBNAIL,
  extractYouTubeId,
  getTrackThumbnail,
} from '../../utils/getTrackThumbnail';

interface SidebarProps {
  activePage: string;
  onNavigate: (page: string) => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onOpenCinema?: () => void;
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
}

// Dedicated React.memo leaf component for Mini-Player seek bar & timestamp (prevents 60fps re-rendering of entire Sidebar)
const SidebarMiniSeekBar: React.FC<{
  isPlaying: boolean;
  isPlayingYt: boolean;
  hasTrack: boolean;
  activeDuration: number;
  seekYt: (sec: number) => void;
  seekLocal: (sec: number) => void;
}> = React.memo(({ isPlaying, isPlayingYt, hasTrack, activeDuration, seekYt, seekLocal }) => {
  const unifiedTime = useUnifiedTrackStore((s) => s.currentTime);
  const localTime = useAudioStore((s) => s.currentTime);
  const ytTime = useYouTubeStore((s) => s.currentTime);

  const activeCurrentTime = isPlayingYt ? ytTime : (unifiedTime || localTime);

  const formatTime = (secs: number) => {
    if (isNaN(secs) || secs < 0) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const progressPct = activeDuration > 0
    ? Math.min(100, Math.max(0, (activeCurrentTime / activeDuration) * 100))
    : 0;

  const handleMiniSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!activeDuration || activeDuration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const ratio = clickX / rect.width;
    const targetSec = ratio * activeDuration;
    audioEngine.seek(targetSec);
    if (isPlayingYt) {
      seekYt(targetSec);
    } else {
      seekLocal(targetSec);
    }
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Seek track position"
      aria-valuemin={0}
      aria-valuemax={Math.round(activeDuration)}
      aria-valuenow={Math.round(activeCurrentTime)}
      aria-valuetext={`${formatTime(activeCurrentTime)} of ${formatTime(activeDuration)}`}
      onClick={handleMiniSeek}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          const target = Math.min(activeDuration, activeCurrentTime + 5);
          audioEngine.seek(target);
          if (isPlayingYt) seekYt(target); else seekLocal(target);
        } else if (e.key === 'ArrowLeft') {
          const target = Math.max(0, activeCurrentTime - 5);
          audioEngine.seek(target);
          if (isPlayingYt) seekYt(target); else seekLocal(target);
        }
      }}
      className="bg-black/15 border-b border-white/[0.08] px-2.5 py-1 flex items-center justify-between text-[9.5px] font-mono text-white/85 relative overflow-hidden cursor-pointer group hover:bg-black/30 transition-colors focus:outline-none focus:ring-1 focus:ring-[#ff4f6d]/60"
      title="Click or use arrow keys to seek track"
    >
      {/* Subtle Progress Fill */}
      <div
        className="absolute bottom-0 left-0 h-[2px] bg-gradient-to-r from-[#ff4f6d] to-[#2ee59d] transition-[width] duration-150 pointer-events-none"
        style={{ width: `${progressPct}%` }}
      />

      <div className="flex items-end gap-[2px] h-2.5 z-10">
        <span className={`w-[2px] h-2.5 bg-white rounded-full ${isPlaying ? 'eq-bar-1' : 'opacity-40'}`} />
        <span className={`w-[2px] h-2.5 bg-white rounded-full ${isPlaying ? 'eq-bar-2' : 'opacity-40'}`} />
        <span className={`w-[2px] h-2.5 bg-white rounded-full ${isPlaying ? 'eq-bar-3' : 'opacity-40'}`} />
        <span className={`w-[2px] h-2.5 bg-white rounded-full ${isPlaying ? 'eq-bar-1' : 'opacity-40'}`} />
      </div>
      <span className="tabular-nums z-10 text-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] group-hover:text-white transition-colors">
        {hasTrack ? `${formatTime(activeCurrentTime)} / ${formatTime(activeDuration)}` : '0:00 / 0:00'}
      </span>
    </div>
  );
});

interface SidebarMiniThumbTrack {
  id?: string;
  title: string;
  artist: string;
  duration: number;
  thumbnail?: string;
  coverArtUrl?: string;
}

const SidebarMiniBackdrop: React.FC<{ track: SidebarMiniThumbTrack | null }> = React.memo(({ track }) => {
  const rawThumb = track ? getTrackThumbnail(track) : DEFAULT_TRACK_THUMBNAIL;
  const hasRealArt = Boolean(track && rawThumb && rawThumb !== DEFAULT_TRACK_THUMBNAIL);
  const ytId = extractYouTubeId(track?.id || track?.thumbnail || track?.coverArtUrl);

  const [activeSrc, setActiveSrc] = React.useState<string | null>(hasRealArt ? rawThumb : null);
  const [prevSrc, setPrevSrc] = React.useState<string | null>(null);
  const [isLoaded, setIsLoaded] = React.useState<boolean>(false);
  const clearPrevTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (clearPrevTimerRef.current !== null) {
      window.clearTimeout(clearPrevTimerRef.current);
      clearPrevTimerRef.current = null;
    }

    if (!hasRealArt) {
      setPrevSrc(null);
      setActiveSrc(null);
      setIsLoaded(false);
      return;
    }

    setActiveSrc((curActive) => {
      if (curActive && curActive !== rawThumb) {
        setPrevSrc(curActive);
      }
      return rawThumb;
    });
    setIsLoaded(false);

    return () => {
      if (clearPrevTimerRef.current !== null) {
        window.clearTimeout(clearPrevTimerRef.current);
        clearPrevTimerRef.current = null;
      }
    };
  }, [rawThumb, hasRealArt]);

  const handleImgLoad = () => {
    setIsLoaded(true);
    if (clearPrevTimerRef.current !== null) {
      window.clearTimeout(clearPrevTimerRef.current);
    }
    clearPrevTimerRef.current = window.setTimeout(() => {
      setPrevSrc(null);
      clearPrevTimerRef.current = null;
    }, 320);
  };

  const handleImgError = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
    const fallbackHq = ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : null;
    if (fallbackHq && activeSrc !== fallbackHq) {
      setActiveSrc(fallbackHq);
      setIsLoaded(false);
      return;
    }
    e.currentTarget.onerror = null;
    setIsLoaded(false);
    setActiveSrc(null);
    setPrevSrc(null);
  };

  return (
    <>
      {prevSrc && (
        <img
          src={prevSrc}
          alt=""
          aria-hidden="true"
          decoding="async"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none"
        />
      )}
      {activeSrc && (
        <img
          key={activeSrc}
          src={activeSrc}
          alt=""
          aria-hidden="true"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={handleImgLoad}
          onError={handleImgError}
          className={`absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none transition-opacity duration-300 ${
            isLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </>
  );
});
SidebarMiniBackdrop.displayName = 'SidebarMiniBackdrop';

export const Sidebar: React.FC<SidebarProps> = React.memo(({
  activePage,
  onNavigate,
  isCollapsed,
  onToggleCollapse,
  onOpenCinema,
  isMobileOpen = false,
  onCloseMobile,
}) => {
  // Audio Store Selectors (no currentTime to preserve locked 60 FPS)
  const playlist = useAudioStore((s) => s.playlist);
  const currentTrackIndex = useAudioStore((s) => s.currentTrackIndex);
  const isLocalPlaying = useAudioStore((s) => s.isPlaying);
  const localDuration = useAudioStore((s) => s.duration);
  const toggleLocalPlay = useAudioStore((s) => s.togglePlay);
  const nextLocalTrack = useAudioStore((s) => s.nextTrack);
  const prevLocalTrack = useAudioStore((s) => s.prevTrack);
  const seekLocal = useAudioStore((s) => s.seek);

  // YouTube Store Selectors (no currentTime)
  const ytTrack = useYouTubeStore((s) => s.currentTrack);
  const isYtPlaying = useYouTubeStore((s) => s.isPlaying);
  const ytDuration = useYouTubeStore((s) => s.duration);
  const toggleYtPlay = useYouTubeStore((s) => s.togglePlay);
  const nextYtTrack = useYouTubeStore((s) => s.nextTrack);
  const prevYtTrack = useYouTubeStore((s) => s.prevTrack);
  const seekYt = useYouTubeStore((s) => s.seek);

  // Ambience & Sleep Selectors
  const toggleSoundscapes = useSoundscapeStore((s) => s.toggleOpen);
  const isSoundscapeActive = useSoundscapeStore((s) => s.isAnyActive);
  const toggleSleepTimer = useSleepTimerStore((s) => s.toggleOpen);
  const isSleepActive = useSleepTimerStore((s) => s.isActive);
  const sleepRemaining = useSleepTimerStore((s) => s.formattedTime);

  // Unified Track Store Selectors (no currentTime)
  const unifiedTrack = useUnifiedTrackStore((s) => s.activeTrack);
  const isUnifiedPlaying = useUnifiedTrackStore((s) => s.isPlaying);
  const unifiedDuration = useUnifiedTrackStore((s) => s.duration);

  // Determine active track state
  const isPlayingYt = unifiedTrack
    ? unifiedTrack.source === 'youtube'
    : (isLocalPlaying ? false : (isYtPlaying || (!!ytTrack && currentTrackIndex === -1)));
  const isPlaying = unifiedTrack ? isUnifiedPlaying : (isPlayingYt ? isYtPlaying : isLocalPlaying);
  const currentLocalTrack = playlist[currentTrackIndex];

  const activeTrack: SidebarMiniThumbTrack | null = unifiedTrack
    ? {
        id: unifiedTrack.id,
        title: unifiedTrack.title,
        artist: unifiedTrack.artist,
        duration: unifiedDuration || unifiedTrack.duration,
        thumbnail: unifiedTrack.thumbnail,
        coverArtUrl: unifiedTrack.thumbnail,
      }
    : (isPlayingYt && ytTrack)
    ? {
        id: ytTrack.id,
        title: ytTrack.title,
        artist: ytTrack.channel,
        duration: ytDuration || ytTrack.duration,
        thumbnail: ytTrack.thumbnail,
        coverArtUrl: ytTrack.thumbnail,
      }
    : currentLocalTrack
    ? {
        id: currentLocalTrack.id,
        title: currentLocalTrack.title,
        artist: currentLocalTrack.artist,
        duration: localDuration,
        thumbnail: currentLocalTrack.coverArtUrl,
        coverArtUrl: currentLocalTrack.coverArtUrl,
      }
    : null;

  const activeDuration = activeTrack?.duration || 0;

  const handleTrafficDot = (action: 'close' | 'minimize' | 'maximize') => {
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    if (api) {
      if (action === 'close') {
        api.closeWindow();
      } else if (action === 'minimize') {
        api.minimizeWindow();
      } else if (action === 'maximize') {
        if (api.toggleMaximizeWindow) {
          api.toggleMaximizeWindow();
        } else {
          api.maximizeWindow();
        }
      }
      return;
    }

    if (typeof document !== 'undefined') {
      if (action === 'maximize') {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen?.().catch(() => {});
        } else {
          document.exitFullscreen?.().catch(() => {});
        }
      } else if (action === 'minimize') {
        onToggleCollapse();
      } else if (action === 'close') {
        if (isPlaying) {
          if (isPlayingYt) toggleYtPlay();
          else toggleLocalPlay();
        }
      }
    }
  };

  const handleTogglePlay = () => {
    if (isPlayingYt) {
      toggleYtPlay();
    } else if (unifiedTrack?.source === 'discover' || (playlist.length === 0 || currentTrackIndex === -1)) {
      audioEngine.togglePlay();
      useUnifiedTrackStore.getState().setIsPlaying(!isUnifiedPlaying);
    } else {
      toggleLocalPlay();
    }
  };

  const handleNext = () => {
    if (isPlayingYt || unifiedTrack?.source === 'discover' || playlist.length === 0) {
      nextYtTrack();
    } else {
      nextLocalTrack();
    }
  };

  const handlePrev = () => {
    if (isPlayingYt || unifiedTrack?.source === 'discover' || playlist.length === 0) {
      prevYtTrack();
    } else {
      prevLocalTrack();
    }
  };

  const menuItems = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'discover', label: 'Discover', icon: Compass },
    { id: 'studio', label: 'Audio Studio', icon: SlidersHorizontal },
    { id: 'spatial', label: 'Spatial & 8D', icon: Waves, badge: 'pro' },
    { id: 'room-sync', label: 'Room & Sync', icon: Layers },
  ];

  const libraryItems = [
    { id: 'ai-calibrate', label: 'AI Calibrate', icon: Wand2, dotColor: '#38bdf8' },
    { id: 'local-stems', label: 'Local & Stems', icon: Disc3 },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const effectiveCollapsed = isMobileOpen ? false : isCollapsed;

  const handleNavClick = (page: string) => {
    onNavigate(page);
    onCloseMobile?.();
  };

  return (
    <>
      {isMobileOpen && (
        <div
          className="fixed inset-0 bg-black/70 z-40 md:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        style={{ contain: 'layout style paint' }}
        className={`h-full shrink-0 bg-[#120a26] border-r border-white/5 flex-col justify-between select-none transition-all duration-300 overflow-hidden ${
          isMobileOpen
            ? 'fixed inset-y-0 left-0 z-50 flex w-[250px] shadow-2xl'
            : `hidden md:flex relative z-30 ${effectiveCollapsed ? 'w-[68px]' : 'w-[225px]'}`
        }`}
      >
      {/* 1. TOP FIXED REGION (shrink-0): Window Controls + Profile Block */}
      <div className="shrink-0 flex flex-col">
        {/* macOS Traffic Window Controls */}
        <div
          className="h-10 px-3.5 flex items-center justify-between shrink-0 relative"
          style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
        >
          <div
            className="flex items-center gap-2 relative"
            style={{ WebkitAppRegion: 'no-drag', pointerEvents: 'auto', position: 'relative', zIndex: 9999 } as React.CSSProperties}
          >
            <button
              type="button"
              onClick={() => handleTrafficDot('close')}
              style={{ WebkitAppRegion: 'no-drag', pointerEvents: 'auto', position: 'relative', zIndex: 9999 } as React.CSSProperties}
              className="w-3 h-3 rounded-full bg-[#ff5f56] hover:brightness-110 shadow-sm transition-all cursor-pointer"
              title="Close Window"
              aria-label="Close Window"
            />
            <button
              type="button"
              onClick={() => handleTrafficDot('minimize')}
              style={{ WebkitAppRegion: 'no-drag', pointerEvents: 'auto', position: 'relative', zIndex: 9999 } as React.CSSProperties}
              className="w-3 h-3 rounded-full bg-[#ffbd2e] hover:brightness-110 shadow-sm transition-all cursor-pointer"
              title="Minimize Window"
              aria-label="Minimize Window"
            />
            <button
              type="button"
              onClick={() => handleTrafficDot('maximize')}
              onDoubleClick={() => window.electronAPI?.toggleFullscreenWindow?.()}
              style={{ WebkitAppRegion: 'no-drag', pointerEvents: 'auto', position: 'relative', zIndex: 9999 } as React.CSSProperties}
              className="w-3 h-3 rounded-full bg-[#27c93f] hover:brightness-110 shadow-sm transition-all cursor-pointer"
              title="Maximize / Restore Window"
              aria-label="Maximize or Restore Window"
            />
          </div>

          <button
            type="button"
            onClick={onToggleCollapse}
            style={{ WebkitAppRegion: 'no-drag', pointerEvents: 'auto', position: 'relative', zIndex: 9999 } as React.CSSProperties}
            className="w-6 h-6 rounded-lg bg-white/5 hover:bg-white/10 text-[#a89ac8] hover:text-white flex items-center justify-center transition cursor-pointer"
            title={isCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
          >
            {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Profile Block: 40px Rounded-2xl Avatar + "Hi, Abhinav" */}
        {!isCollapsed ? (
          <div className="px-3.5 pt-0.5 pb-2.5 flex items-center justify-between border-b border-white/[0.06] shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#ff4f6d] to-[#7c4dff] text-white flex items-center justify-center font-bold text-sm shadow-[0_4px_16px_rgba(255,79,109,0.3)] shrink-0 border border-white/15">
                A
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-[#a89ac8] font-medium leading-none">
                  Hi,
                </div>
                <div className="text-xs font-bold text-white tracking-tight truncate mt-0.5">
                  Abhinav
                </div>
              </div>
            </div>

            {/* Quick Ambience / Sleep Icons */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={toggleSoundscapes}
                className={`p-1 rounded-lg border transition cursor-pointer ${
                  isSoundscapeActive
                    ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300'
                    : 'bg-white/5 border-white/5 text-[#a89ac8] hover:text-white'
                }`}
                title="Ambient Soundscapes"
              >
                <CloudRain className="w-3 h-3 text-indigo-400" />
              </button>

              <button
                onClick={toggleSleepTimer}
                className={`p-1 rounded-lg border transition cursor-pointer ${
                  isSleepActive
                    ? 'bg-purple-500/20 border-purple-500/40 text-purple-300 animate-pulse'
                    : 'bg-white/5 border-white/5 text-[#a89ac8] hover:text-white'
                }`}
                title={isSleepActive ? `Sleep: ${sleepRemaining}` : 'Sleep Timer'}
              >
                <Moon className="w-3 h-3 text-purple-400" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex justify-center py-2 border-b border-white/[0.06] shrink-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#ff4f6d] to-[#7c4dff] text-white flex items-center justify-center font-bold text-xs shadow-md">
              A
            </div>
          </div>
        )}
      </div>

      {/* 2. MIDDLE SCROLLABLE NAVIGATION LINKS (flex-1 min-h-0 overflow-y-auto custom-scrollbar) */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-1 py-1 space-y-2">
        {/* Section 1: MENU (5 items) */}
        <div className="space-y-0.5">
          {!isCollapsed ? (
            <div className="px-3.5 py-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#a89ac8]">
              <span>Menu</span>
            </div>
          ) : (
            <div className="h-1" />
          )}

          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;

            return (
              <button
                key={item.id}
                onClick={() => handleNavClick(item.id)}
                className={`w-full relative flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer group ${
                  isActive
                    ? 'text-white bg-white/[0.08]'
                    : 'text-[#a89ac8] hover:text-white hover:bg-white/[0.03]'
                }`}
                title={item.label}
              >
                {/* Glowing Mint Green Indicator Pill on Far Left */}
                {isActive && (
                  <div className="absolute left-0 top-1 bottom-1 w-1 bg-[#2ee59d] rounded-r-full active-pill-glow" />
                )}

                <Icon
                  className={`w-3.5 h-3.5 shrink-0 transition-colors ${
                    isActive ? 'text-[#ff4f6d]' : 'group-hover:text-white'
                  }`}
                />

                {!isCollapsed && (
                  <div className="flex-1 flex items-center justify-between text-left truncate">
                    <span className="truncate">{item.label}</span>
                    {item.badge && (
                      <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-[#ff4f6d] text-white tracking-wide shadow-sm shadow-[#ff4f6d]/40">
                        {item.badge}
                      </span>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Section 2: LIBRARY (3 items) */}
        <div className="space-y-0.5">
          {!isCollapsed ? (
            <div className="px-3.5 py-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#a89ac8]">
              <span>Library</span>
            </div>
          ) : (
            <div className="h-1 border-t border-white/5 my-1" />
          )}

          {libraryItems.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;

            return (
              <button
                key={item.id}
                onClick={() => handleNavClick(item.id)}
                className={`w-full relative flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer group ${
                  isActive
                    ? 'text-white bg-white/[0.08]'
                    : 'text-[#a89ac8] hover:text-white hover:bg-white/[0.03]'
                }`}
                title={item.label}
              >
                {isActive && (
                  <div className="absolute left-0 top-1 bottom-1 w-1 bg-[#2ee59d] rounded-r-full active-pill-glow" />
                )}

                <Icon
                  className={`w-3.5 h-3.5 shrink-0 transition-colors ${
                    isActive ? 'text-[#ff4f6d]' : 'group-hover:text-white'
                  }`}
                />

                {!isCollapsed && (
                  <div className="flex-1 flex items-center justify-between text-left truncate">
                    <span className="truncate">{item.label}</span>
                    {item.dotColor && (
                      <span
                        className="w-2 h-2 rounded-full shadow-sm"
                        style={{ backgroundColor: item.dotColor }}
                      />
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. ANCHORED BOTTOM REGION: Signature Mini Player Card (shrink-0 mt-auto mb-2 p-2.5) */}
      <div className="p-2.5 border-t border-white/[0.06] shrink-0 mt-auto">
        {!isCollapsed ? (
          <div className="relative rounded-[20px] overflow-hidden border border-white/12 bg-gradient-to-br from-[#23144a] via-[#180c34] to-[#110824] shadow-[0_12px_30px_rgba(0,0,0,0.45)]">
            {/* Full-Bleed HD Thumbnail Layer (maxresdefault -> hqdefault -> Dark Royal Violet fallback) */}
            <SidebarMiniBackdrop track={activeTrack} />

            {/* Multi-stop Dark Readability Scrim */}
            <div
              aria-hidden="true"
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  'linear-gradient(180deg, rgba(12,7,26,0.72) 0%, rgba(12,7,26,0.28) 42%, rgba(10,6,22,0.88) 100%)',
              }}
            />

            {/* Foreground Layer: Top Seek Bar + Unobstructed Artwork Center + Bottom Info/Controls */}
            <div className="relative z-10 flex flex-col">
              {/* Top Frosted Waveform Cap with Live Timestamp & Interactive Scrubbing (Isolated Leaf Component) */}
              <SidebarMiniSeekBar
                isPlaying={isPlaying}
                isPlayingYt={isPlayingYt}
                hasTrack={!!activeTrack}
                activeDuration={activeDuration}
                seekYt={seekYt}
                seekLocal={seekLocal}
              />

              <div className="p-2.5 text-white space-y-2">
                {/* Row 1: Title/Artist Overlay (No small square icon blocking wide 16:9 artwork) */}
                <div
                  role={onOpenCinema ? 'button' : undefined}
                  tabIndex={onOpenCinema ? 0 : undefined}
                  onClick={onOpenCinema}
                  onKeyDown={onOpenCinema ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenCinema();
                    }
                  } : undefined}
                  className={`min-w-0 min-h-[36px] flex flex-col justify-end ${onOpenCinema ? 'cursor-pointer group/art focus:outline-none focus:ring-1 focus:ring-[#ff4f6d]/60 rounded-xl px-0.5' : ''}`}
                  title={onOpenCinema ? 'Open Fullscreen Ambient Cinema Lounge' : undefined}
                  aria-label={onOpenCinema ? 'Open Fullscreen Ambient Cinema Lounge' : undefined}
                >
                  <div
                    className="text-[11px] font-bold text-white truncate group-hover/art:underline leading-tight drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
                    title={activeTrack?.title || 'No Track Selected'}
                  >
                    {activeTrack?.title || 'Spatial Studio 2.0'}
                  </div>
                  <div className="text-[9.5px] text-white/85 truncate leading-tight mt-0.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                    {activeTrack?.artist || 'Select a track to play'}
                  </div>
                </div>

                {/* Row 2: Transport Controls Prev / Play-Pause / Next */}
                <div className="flex items-center justify-center gap-3 pt-0">
                  <button
                    type="button"
                    onClick={handlePrev}
                    className="text-white/90 hover:text-white transition active:scale-90 cursor-pointer drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]"
                    title="Previous Track"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    className="w-7 h-7 rounded-full bg-white text-[#120a26] flex items-center justify-center shadow-[0_3px_12px_rgba(0,0,0,0.5)] hover:scale-105 active:scale-95 transition cursor-pointer"
                    title={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isPlaying ? (
                      <Pause className="w-3.5 h-3.5 fill-[#120a26]" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-[#120a26] ml-0.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleNext}
                    className="text-white/90 hover:text-white transition active:scale-90 cursor-pointer drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]"
                    title="Next Track"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <button
              onClick={handleTogglePlay}
              className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#ff4f6d] to-[#7c4dff] text-white flex items-center justify-center shadow-md cursor-pointer hover:scale-105"
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white ml-0.5" />}
            </button>
            {onOpenCinema && (
              <button
                onClick={onOpenCinema}
                className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 text-amber-300 flex items-center justify-center cursor-pointer transition hover:scale-105"
                title="Open Ambient Cinema Lounge"
                aria-label="Open Ambient Cinema Lounge"
              >
                <Tv className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
    </>
  );
});

Sidebar.displayName = 'Sidebar';
