import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  Volume1,
  VolumeX,
  X,
  Mic2,
  ListMusic,
  MoreHorizontal,
  Radio,
  Music,
  Quote,
  Film,
  Image as ImageIcon,
  Sparkles,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAudioStore } from '../stores/audioStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useYouTubeStore, DEFAULT_TRENDING_TRACKS } from '../stores/youtubeStore';
import { useUnifiedTrackStore } from '../stores/unifiedTrackStore';
import type { YouTubeTrack } from '../services/youtubeClient';
import { useLyricsStore } from '../stores/lyricsStore';
import { audioEngine } from '../audio/AudioEngine';
import { FloatingStageLyrics } from '../components/cinema/FloatingStageLyrics';
import { CinemaVideoStage } from '../components/cinema/CinemaVideoStage';
import { vibeRadioService } from '../services/vibeRadioService';
import { getTrackThumbnail } from '../utils/getTrackThumbnail';
import { buildBackendUrl } from '../utils/backendUrl';
import { runTransitionSafe, useRefSeekBarSync } from '../utils/uiAudioIsolation';

interface AmbientCinemaModeProps {
  isOpen: boolean;
  onClose: () => void;
}

interface CoverCard {
  id: string;
  title: string;
  artist: string;
  coverUrl?: string;
  duration?: number;
  type: 'yt' | 'local' | 'demo';
  rawYt?: YouTubeTrack;
  localIndex?: number;
}

// =========================================================================
// ISOLATED CHILD COMPONENT 1: CinemaCard (React.memo, Matte-Dark 5-Card Carousel)
// =========================================================================
interface CinemaCardProps {
  card: CoverCard;
  offset: number;
  onClick: () => void;
}

const CinemaCard: React.FC<CinemaCardProps> = React.memo(({ card, offset, onClick }) => {
  const getCardTransform = (off: number) => {
    switch (off) {
      case -2:
        return {
          transform: 'translate3d(-96%, 0, 0) scale(0.70)',
          opacity: 0.60,
          zIndex: 10,
        };
      case -1:
        return {
          transform: 'translate3d(-54%, 0, 0) scale(0.84)',
          opacity: 0.85,
          zIndex: 20,
        };
      case 0:
        return {
          transform: 'translate3d(0%, 0, 0) scale(1.0)',
          opacity: 1.0,
          zIndex: 30,
        };
      case 1:
        return {
          transform: 'translate3d(54%, 0, 0) scale(0.84)',
          opacity: 0.85,
          zIndex: 20,
        };
      case 2:
        return {
          transform: 'translate3d(96%, 0, 0) scale(0.70)',
          opacity: 0.60,
          zIndex: 10,
        };
      default:
        return {
          transform: 'translate3d(0%, 0, 0) scale(0.5)',
          opacity: 0,
          zIndex: 0,
        };
    }
  };

  const style = getCardTransform(offset);
  const isCenter = offset === 0;

  return (
    <div
      onClick={onClick}
      style={{
        ...style,
        transition: 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease',
        transformOrigin: 'center center',
      }}
      className="absolute top-0 left-0 w-full h-full cursor-pointer select-none"
    >
      <div
        className={`relative z-10 w-full h-full rounded-[20px] overflow-hidden border bg-[#16161b] ${
          isCenter ? 'border-white/25' : 'border-white/10'
        }`}
      >
        {card.coverUrl ? (
          <img
            src={card.coverUrl}
            alt={card.title}
            decoding="async"
            className="w-full h-full object-cover select-none pointer-events-none"
          />
        ) : (
          <div className="w-full h-full bg-[#16161b] flex items-center justify-center text-white/40">
            <Music className="w-16 h-16 opacity-40" />
          </div>
        )}
      </div>
    </div>
  );
});
CinemaCard.displayName = 'CinemaCard';

// =========================================================================
// ISOLATED CHILD COMPONENT 1.5: CinemaAmbientBackdrop (Plain Matte-Dark)
// =========================================================================
interface CinemaAmbientBackdropProps {
  coverUrl: string;
}

export const CinemaAmbientBackdrop: React.FC<CinemaAmbientBackdropProps> = React.memo(() => {
  return (
    <div
      className="fixed inset-0 overflow-hidden pointer-events-none z-0 bg-[#0d0d10]"
      aria-hidden="true"
    />
  );
});
CinemaAmbientBackdrop.displayName = 'CinemaAmbientBackdrop';

interface CinemaLyricsPopoverProps {
  onClose: () => void;
  onSeek: (seconds: number) => void;
}

const CinemaLyricsPopover: React.FC<CinemaLyricsPopoverProps> = React.memo(({ onClose, onSeek }) => {
  const { currentLyrics, activeLineIndex } = useLyricsStore(
    useShallow((s) => ({
      currentLyrics: s.currentLyrics,
      activeLineIndex: s.activeLineIndex,
    })),
  );
  const activeLyricRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeLineIndex >= 0 && activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeLineIndex]);

  return (
    <div className="absolute bottom-20 right-4 sm:right-12 z-50 w-[min(92vw,440px)] max-h-[480px] rounded-3xl bg-[#040f0c]/96 border border-emerald-400/25 p-5 flex flex-col">
      <div className="flex items-center justify-between pb-3 border-b border-white/15">
        <div className="flex items-center gap-2">
          <Mic2 className="w-4 h-4 text-[#00ff88]" />
          <span
            style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
            className="font-bold text-white text-sm"
          >
            Synced Lyrics
          </span>
        </div>
        <button
          onClick={onClose}
          className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
          aria-label="Close Synced Lyrics Panel"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-4 space-y-4 text-center scroll-smooth scrollbar-none">
        {currentLyrics && currentLyrics.lines.length > 0 ? (
          currentLyrics.lines.map((line, idx) => {
            const isActive = idx === activeLineIndex;
            return (
              <div
                key={`${idx}_${line.time}`}
                ref={isActive ? activeLyricRef : null}
                onClick={() => onSeek(line.time)}
                style={{
                  transform: isActive ? 'translate3d(0, 0, 0) scale(1.04)' : 'translate3d(0, 0, 0) scale(1)',
                  transition: 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease',
                }}
                className={`py-1.5 px-3 rounded-2xl cursor-pointer ${
                  isActive
                    ? 'text-[#a7f3d0] text-xl sm:text-2xl font-extrabold opacity-100'
                    : 'text-white/40 hover:text-white/75 text-sm sm:text-base font-medium opacity-80'
                }`}
              >
                {line.text}
              </div>
            );
          })
        ) : (
          <div className="h-44 flex flex-col items-center justify-center text-white/40 space-y-2 font-mono text-xs">
            <Mic2 className="w-7 h-7 opacity-40" />
            <div>Enjoy the instrumental audio vibe...</div>
          </div>
        )}
      </div>
    </div>
  );
});
CinemaLyricsPopover.displayName = 'CinemaLyricsPopover';

// =========================================================================
// ISOLATED CHILD COMPONENT 2: CinemaSeekBar (React.memo, Timeupdate Isolated)
// =========================================================================
interface CinemaSeekBarProps {
  onSeek: (seconds: number) => void;
}

export const CinemaSeekBar: React.FC<CinemaSeekBarProps> = React.memo(({ onSeek }) => {
  const subscribe = useCallback((schedule: () => void) => {
    const unsubUnified = useUnifiedTrackStore.subscribe(schedule);
    const unsubLocal = useAudioStore.subscribe(schedule);
    const unsubYt = useYouTubeStore.subscribe(schedule);
    return () => {
      unsubUnified();
      unsubLocal();
      unsubYt();
    };
  }, []);

  const { inputProps, fillScaleRef } = useRefSeekBarSync({
    getSnapshot: () => {
      const unified = useUnifiedTrackStore.getState();
      if (unified.activeTrack) {
        return {
          currentTime: unified.currentTime || 0,
          duration: unified.duration || unified.activeTrack.duration || 0,
        };
      }
      const local = useAudioStore.getState();
      const yt = useYouTubeStore.getState();
      const isLocalActive =
        local.playlist.length > 0 &&
        local.currentTrackIndex >= 0 &&
        (!yt.currentTrack || local.isPlaying);
      const isPlayingYt =
        !isLocalActive && (yt.isPlaying || (Boolean(yt.currentTrack) && local.currentTrackIndex === -1));

      return isPlayingYt
        ? { currentTime: yt.currentTime || 0, duration: yt.duration || yt.currentTrack?.duration || 0 }
        : { currentTime: local.currentTime || 0, duration: local.duration || 0 };
    },
    subscribe,
    onSeek,
    syncTitle: true,
    fps: 24,
  });

  return (
    <div className="relative w-full h-[3px] hover:h-[5px] transition-all bg-white/20 rounded-full overflow-hidden mt-1 cursor-pointer">
      <div
        ref={fillScaleRef}
        className="h-full w-full origin-left bg-white rounded-full transition-transform duration-100 ease-out"
        style={{ transform: 'scaleX(0)' }}
      />
      <input
        type="range"
        min="0"
        max={100}
        step="0.2"
        aria-label="Cinema Seek Position"
        {...inputProps}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
      />
    </div>
  );
});
CinemaSeekBar.displayName = 'CinemaSeekBar';

// =========================================================================
// MAIN CINEMA LOUNGE COMPONENT (AmbientCinemaMode)
// =========================================================================
export const AmbientCinemaMode: React.FC<AmbientCinemaModeProps> = ({
  isOpen,
  onClose,
}) => {
  // 1. Audio Store Selectors (Excluding currentTime/duration to prevent 60fps re-renders)
  const playlist = useAudioStore((s) => s.playlist);
  const currentTrackIndex = useAudioStore((s) => s.currentTrackIndex);
  const isLocalPlaying = useAudioStore((s) => s.isPlaying);
  const volume = useAudioStore((s) => s.volume);
  const playbackSpeed = useAudioStore((s) => s.playbackSpeed);
  const toggleLocalPlay = useAudioStore((s) => s.togglePlay);
  const playTrackAtIndex = useAudioStore((s) => s.playTrackAtIndex);
  const nextLocalTrack = useAudioStore((s) => s.nextTrack);
  const prevLocalTrack = useAudioStore((s) => s.prevTrack);
  const seekLocal = useAudioStore((s) => s.seek);
  const setVolume = useAudioStore((s) => s.setVolume);

  // 2. YouTube Store Selectors
  const ytTrack = useYouTubeStore((s) => s.currentTrack);
  const isYtPlaying = useYouTubeStore((s) => s.isPlaying);
  const ytTracks = useYouTubeStore((s) => s.tracks);
  const upNext = useYouTubeStore((s) => s.upNext);
  const ytPlayTrack = useYouTubeStore((s) => s.playTrack);
  const toggleYtPlay = useYouTubeStore((s) => s.togglePlay);
  const nextYtTrack = useYouTubeStore((s) => s.nextTrack);
  const prevYtTrack = useYouTubeStore((s) => s.prevTrack);
  const seekYt = useYouTubeStore((s) => s.seek);

  // Local UI State
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const [stageMode, setStageMode] = useState<'artwork' | 'video'>('artwork');
  const [showFloatingLyrics, setShowFloatingLyrics] = useState<boolean>(true);
  const [showLyricsOverlay, setShowLyricsOverlay] = useState<boolean>(false);
  const [showQueuePopover, setShowQueuePopover] = useState<boolean>(false);
  const [showMoreMenu, setShowMoreMenu] = useState<boolean>(false);
  const [prevVolume, setPrevVolume] = useState<number>(volume > 0 ? volume : 1.0);
  const [vibeRadioActive, setVibeRadioActive] = useState<boolean>(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mouseTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastWheelTimeRef = useRef<number>(0);

  // Unified Track Store Selectors
  const unifiedTrack = useUnifiedTrackStore((s) => s.activeTrack);
  const isUnifiedPlaying = useUnifiedTrackStore((s) => s.isPlaying);
  const losslessClarityEnabled = useSettingsStore((s) => s.losslessClarityEnabled);
  const setLosslessClarityEnabled = useSettingsStore((s) => s.setLosslessClarityEnabled);

  // Determine active audio playback source
  const isLocalActive = unifiedTrack
    ? unifiedTrack.source === 'local'
    : playlist.length > 0 && currentTrackIndex >= 0 && (!ytTrack || isLocalPlaying);
  const isPlayingYt = unifiedTrack
    ? unifiedTrack.source === 'youtube'
    : !isLocalActive && (isYtPlaying || (!!ytTrack && currentTrackIndex === -1));
  const activeIsPlaying = unifiedTrack
    ? isUnifiedPlaying
    : isPlayingYt
    ? isYtPlaying
    : isLocalPlaying;

  const currentLocalTrack = playlist[currentTrackIndex];
  const activeTitle = unifiedTrack
    ? unifiedTrack.title
    : isPlayingYt && ytTrack
    ? ytTrack.title
    : currentLocalTrack
    ? currentLocalTrack.title
    : ytTrack
    ? ytTrack.title
    : 'Spatial Room Studio';

  const activeArtist = unifiedTrack
    ? unifiedTrack.artist
    : isPlayingYt && ytTrack
    ? ytTrack.channel
    : currentLocalTrack
    ? currentLocalTrack.artist
    : ytTrack
    ? ytTrack.channel
    : 'Select a Track to Begin';

  const activeTrackCandidate = unifiedTrack || (isPlayingYt ? ytTrack : currentLocalTrack) || ytTrack;
  const activeTrackRecord = activeTrackCandidate as ({ id?: string; videoId?: string } | null | undefined);
  const activeTrackKey = activeTrackRecord?.id || activeTrackRecord?.videoId || (currentLocalTrack ? `local-${currentTrackIndex}` : '');
  const activeCoverUrl = useMemo(
    () => getTrackThumbnail(activeTrackCandidate),
    [activeTrackCandidate]
  );

  const localVideoUrl = useMemo(() => {
    if (!currentLocalTrack || isPlayingYt) return null;
    const isVideoFile = /\.(mp4|webm|m4v|mov)$/i.test(currentLocalTrack.fileName || '');
    if (!isVideoFile) return null;
    const cachedUrl = (currentLocalTrack as unknown as { _objectUrl?: string })._objectUrl;
    if (cachedUrl) return cachedUrl;
    return currentLocalTrack.filePath
      ? buildBackendUrl(`/api/audio/file-stream?path=${encodeURIComponent(currentLocalTrack.filePath)}`)
      : null;
  }, [currentLocalTrack, isPlayingYt]);

  const activeVideoTrackId = isPlayingYt
    ? (ytTrack?.videoId || ytTrack?.id || activeTrackRecord?.videoId || activeTrackRecord?.id || '')
    : activeTrackKey;

  // Build unified card list & active card index for Cover-Flow
  const { cards, activeCardIdx } = useMemo(() => {
    // 1. Local playlist has tracks
    if (isLocalActive && playlist.length > 0) {
      const items: CoverCard[] = playlist.map((t, idx) => ({
        id: t.id,
        title: t.title,
        artist: t.artist,
        coverUrl: getTrackThumbnail(t),
        duration: t.duration,
        type: 'local',
        localIndex: idx,
      }));
      const idx = Math.max(0, Math.min(currentTrackIndex, items.length - 1));
      return { cards: items, activeCardIdx: idx };
    }

    // 2. YouTube track active
    if (ytTrack) {
      const foundIdx = ytTracks.findIndex((t) => t.id === ytTrack.id);
      if (foundIdx !== -1 && ytTracks.length >= 2) {
        const items: CoverCard[] = ytTracks.map((t) => ({
          id: t.id,
          title: t.title,
          artist: t.channel,
          coverUrl: getTrackThumbnail(t),
          duration: t.duration,
          type: 'yt',
          rawYt: t,
        }));
        return { cards: items, activeCardIdx: foundIdx };
      }

      // Build from current + upNext or fallback demo
      const pool =
        upNext.length > 0
          ? upNext
          : DEFAULT_TRENDING_TRACKS.filter((t) => t.id !== ytTrack.id);
      const combined = [ytTrack, ...pool];
      const items: CoverCard[] = combined.map((t) => ({
        id: t.id,
        title: t.title,
        artist: t.channel,
        coverUrl: getTrackThumbnail(t),
        duration: t.duration,
        type: 'yt',
        rawYt: t,
      }));
      return { cards: items, activeCardIdx: 0 };
    }

    // 3. Local playlist exists but not yet playing
    if (playlist.length > 0) {
      const items: CoverCard[] = playlist.map((t, idx) => ({
        id: t.id,
        title: t.title,
        artist: t.artist,
        coverUrl: getTrackThumbnail(t),
        duration: t.duration,
        type: 'local',
        localIndex: idx,
      }));
      return { cards: items, activeCardIdx: 0 };
    }

    // 4. Fallback to demo trending tracks
    const items: CoverCard[] = DEFAULT_TRENDING_TRACKS.map((t) => ({
      id: t.id,
      title: t.title,
      artist: t.channel,
      coverUrl: getTrackThumbnail(t),
      duration: t.duration,
      type: 'demo',
      rawYt: t,
    }));
    return { cards: items, activeCardIdx: 0 };
  }, [isLocalActive, playlist, currentTrackIndex, ytTrack, ytTracks, upNext]);

  // Compute 5 cards for offsets -2, -1, 0, 1, 2 with stable track keys so CSS transforms glide at 60 FPS without remounting
  const visibleCards = useMemo(() => {
    if (cards.length === 0) return [];
    const offsets = [-2, -1, 0, 1, 2];
    return offsets.map((offset, slotIdx) => {
      const total = cards.length;
      const targetIndex = ((activeCardIdx + offset) % total + total) % total;
      const targetCard = cards[targetIndex];
      return {
        card: targetCard,
        offset,
        stableKey: total >= 5 ? `${targetCard.id}_${targetIndex}` : `${targetCard.id}_slot${slotIdx}`,
      };
    });
  }, [cards, activeCardIdx]);

  // Playback Handlers
  const handleTogglePlay = useCallback(() => {
    if (isPlayingYt) {
      toggleYtPlay();
    } else if (playlist.length > 0) {
      toggleLocalPlay();
    } else if (cards.length > 0 && cards[0].rawYt) {
      ytPlayTrack(cards[0].rawYt);
    }
  }, [isPlayingYt, toggleYtPlay, playlist.length, toggleLocalPlay, cards, ytPlayTrack]);

  const handleNext = useCallback(() => {
    if (isPlayingYt) {
      nextYtTrack();
    } else if (playlist.length > 0) {
      nextLocalTrack();
    } else if (cards.length > 0) {
      const nextIdx = (activeCardIdx + 1) % cards.length;
      const target = cards[nextIdx];
      if (target?.rawYt) ytPlayTrack(target.rawYt);
    }
  }, [isPlayingYt, nextYtTrack, playlist.length, nextLocalTrack, cards, activeCardIdx, ytPlayTrack]);

  const handlePrev = useCallback(() => {
    if (isPlayingYt) {
      prevYtTrack();
    } else if (playlist.length > 0) {
      prevLocalTrack();
    } else if (cards.length > 0) {
      const prevIdx = (activeCardIdx - 1 + cards.length) % cards.length;
      const target = cards[prevIdx];
      if (target?.rawYt) ytPlayTrack(target.rawYt);
    }
  }, [isPlayingYt, prevYtTrack, playlist.length, prevLocalTrack, cards, activeCardIdx, ytPlayTrack]);

  const handleSeek = useCallback(
    (seconds: number) => {
      audioEngine.seek(seconds);
      if (isPlayingYt) seekYt(seconds);
      else seekLocal(seconds);
    },
    [isPlayingYt, seekYt, seekLocal]
  );

  const handleVolumeChange = (newVol: number) => {
    const clamped = Math.max(0, Math.min(1.5, newVol));
    setVolume(clamped);
    audioEngine.setMasterVolume(clamped);
  };

  const handleMuteToggle = () => {
    if (volume > 0) {
      setPrevVolume(volume);
      handleVolumeChange(0);
    } else {
      const restore = prevVolume > 0 ? prevVolume : 1.0;
      handleVolumeChange(restore);
    }
  };

  // Card click: clicking active card toggles play/pause; clicking side card selects and plays it
  const handleCardClick = (card: CoverCard, offset: number) => {
    if (offset === 0) {
      handleTogglePlay();
      return;
    }
    if (card.type === 'local' && card.localIndex !== undefined) {
      playTrackAtIndex(card.localIndex);
    } else if (card.rawYt) {
      ytPlayTrack(card.rawYt);
    }
  };

  // Vibe Radio trigger
  const handleStartVibeRadio = async () => {
    if (!activeTitle) return;
    setVibeRadioActive(true);
    await vibeRadioService.startVibeRadio({
      id: ytTrack ? ytTrack.id : currentLocalTrack?.id || 'current',
      title: activeTitle,
      artist: activeArtist,
      isYouTube: Boolean(ytTrack),
    });
    setTimeout(() => setVibeRadioActive(false), 3500);
  };

  useEffect(() => {
    return () => {
      if (mouseTimeoutRef.current) clearTimeout(mouseTimeoutRef.current);
    };
  }, [isOpen]);

  // Auto-hide mouse & controls on idle (keeps visible if popover is open)
  const handleMouseMove = useCallback(() => {
    setControlsVisible(true);
    if (mouseTimeoutRef.current) clearTimeout(mouseTimeoutRef.current);
    mouseTimeoutRef.current = setTimeout(() => {
      if (!showLyricsOverlay && !showQueuePopover && !showMoreMenu) {
        setControlsVisible(false);
      }
    }, 4000);
  }, [showLyricsOverlay, showQueuePopover, showMoreMenu]);

  // Horizontal mouse wheel navigation
  const handleWheel = (e: React.WheelEvent) => {
    const now = Date.now();
    if (now - lastWheelTimeRef.current < 320) return;

    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (delta > 22) {
      lastWheelTimeRef.current = now;
      handleNext();
    } else if (delta < -22) {
      lastWheelTimeRef.current = now;
      handlePrev();
    }
  };

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showLyricsOverlay) setShowLyricsOverlay(false);
        else if (showQueuePopover) setShowQueuePopover(false);
        else if (showMoreMenu) setShowMoreMenu(false);
        else onClose();
      } else if (e.key === ' ') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    onClose,
    handleTogglePlay,
    handleNext,
    handlePrev,
    showLyricsOverlay,
    showQueuePopover,
    showMoreMenu,
  ]);

  if (!isOpen) return null;

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      className={`fixed inset-0 z-50 h-screen w-screen overflow-hidden bg-[#0d0d10] select-none ${
        controlsVisible ? '' : 'cursor-none'
      }`}
    >
      {/* =========================================================================
          LAYER 1: UI CONTENT STACK (PLAIN MATTE-DARK BACKGROUND, ZERO VISUAL FX)
          ========================================================================= */}
      <div className="relative z-10 h-full w-full flex flex-col justify-between items-center">

      {/* =========================================================================
          LAYER 2: TOP SAFE ZONE (h-14, STAGE TABS + FLOATING LYRICS + CLOSE)
          ========================================================================= */}
      <div className="w-full h-14 flex items-center justify-between gap-2.5 px-6 z-40 shrink-0">
        <div className="w-28 hidden sm:flex items-center">
          <span className="text-[10px] font-bold uppercase tracking-widest text-white/55">
            Cinema Lounge
          </span>
        </div>

        <div
          className={`flex items-center gap-2 transition-opacity duration-200 ${
            controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Artwork | Video Stage Tab Switcher */}
          <div
            className="flex items-center gap-1 p-1 rounded-full bg-[#16161b] border border-white/10"
            role="tablist"
            aria-label="Cinema Stage View"
          >
            <button
              type="button"
              role="tab"
              aria-selected={stageMode === 'artwork'}
              onClick={() => runTransitionSafe(() => setStageMode('artwork'))}
              className={`px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                stageMode === 'artwork'
                  ? 'bg-white/15 text-white border border-white/25'
                  : 'text-white/65 hover:text-white border border-transparent'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Artwork</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={stageMode === 'video'}
              onClick={() => runTransitionSafe(() => setStageMode('video'))}
              className={`px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                stageMode === 'video'
                  ? 'bg-white/15 text-white border border-white/25'
                  : 'text-white/65 hover:text-white border border-transparent'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>Video Stage</span>
            </button>
          </div>

          {/* Floating Synced Lyrics Toggle */}
          <button
            type="button"
            onClick={() => runTransitionSafe(() => setShowFloatingLyrics((prev) => !prev))}
            className={`px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer border transition-colors ${
              showFloatingLyrics
                ? 'bg-white/15 text-white border-white/25'
                : 'bg-[#16161b] text-white/65 hover:text-white border-white/10'
            }`}
            title="Toggle Synced Lyrics"
            aria-pressed={showFloatingLyrics}
          >
            <Mic2 className="w-3.5 h-3.5" />
            <span>Floating Lyrics</span>
          </button>
        </div>

        <div className="w-28 flex items-center justify-end">
          <button
            onClick={onClose}
            className={`w-10 h-10 rounded-full bg-[#16161b] hover:bg-[#1f1f26] border border-white/15 flex items-center justify-center text-white/85 hover:text-white cursor-pointer ${
              controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
            title="Exit Cinema Mode (Esc)"
            aria-label="Exit Cinema Mode"
          >
            <X className="w-5 h-5 stroke-[2.2]" />
          </button>
        </div>
      </div>

      {/* =========================================================================
          LAYER 3: MIDDLE STAGE (PURE MATTE-DARK 5-CARD CAROUSEL)
          ========================================================================= */}
      <div
        onWheel={handleWheel}
        className="flex-1 w-full flex flex-col items-center justify-center overflow-hidden px-6 z-20 relative -mt-2"
      >
        {stageMode === 'video' ? (
          <CinemaVideoStage
            trackId={activeVideoTrackId}
            isYoutube={Boolean(isPlayingYt)}
            localVideoUrl={localVideoUrl}
            coverUrl={activeCoverUrl}
            title={activeTitle}
            artist={activeArtist}
            isPlaying={activeIsPlaying}
            playbackSpeed={playbackSpeed}
            onTogglePlay={handleTogglePlay}
          />
        ) : (
          <div
            className="relative flex items-center justify-center"
            style={{
              width: showFloatingLyrics
                ? 'clamp(360px, min(42vw, 56vh), 680px)'
                : 'clamp(400px, min(46vw, 66vh), 760px)',
              aspectRatio: '16 / 10',
            }}
          >
            {visibleCards.map(({ card, offset, stableKey }) => (
              <CinemaCard
                key={stableKey}
                card={card}
                offset={offset}
                onClick={() => handleCardClick(card, offset)}
              />
            ))}
          </div>
        )}

        {showFloatingLyrics && (
          <FloatingStageLyrics
            onSeek={handleSeek}
            compact={stageMode === 'video'}
          />
        )}
      </div>

      {/* =========================================================================
          LAYER 4: BOTTOM SAFE ZONE & MINIMALIST MATTE-DARK DOCK
          ========================================================================= */}
      <div
        className={`w-full flex justify-center pb-10 px-6 z-30 shrink-0 transition-opacity duration-200 relative ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="max-w-[min(86vw,780px)] w-full h-[64px] rounded-full bg-[#16161b] border border-white/15 px-5 flex items-center justify-between gap-3">
          {/* LEFT: TRANSPORT CONTROLS */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Prev */}
            <button
              onClick={handlePrev}
              className="p-1.5 text-white/90 hover:text-white hover:scale-110 active:scale-95 transition-transform cursor-pointer"
              title="Previous Track (Left Arrow)"
              aria-label="Previous Track"
            >
              <SkipBack className="w-4 h-4 fill-current" />
            </button>

            {/* Play / Pause */}
            <button
              onClick={handleTogglePlay}
              className="w-10 h-10 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-pointer"
              title={activeIsPlaying ? 'Pause (Space)' : 'Play (Space)'}
              aria-label={activeIsPlaying ? 'Pause' : 'Play'}
            >
              {activeIsPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            {/* Next */}
            <button
              onClick={handleNext}
              className="p-1.5 text-white/90 hover:text-white hover:scale-110 active:scale-95 transition-transform cursor-pointer"
              title="Next Track (Right Arrow)"
              aria-label="Next Track"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>
          </div>

          {/* CENTER: NOW-PLAYING TITLE, ARTIST, WAVEFORM & ISOLATED SEEK BAR */}
          <div className="flex-1 max-w-[340px] flex flex-col justify-center min-w-0 px-2">
            <div className="flex items-center gap-2 min-w-0">
              {/* 30px rounded album thumbnail */}
              <div className="w-[30px] h-[30px] rounded-lg overflow-hidden bg-white/10 shrink-0 border border-white/15 shadow-sm">
                {activeCoverUrl ? (
                  <img
                    src={activeCoverUrl}
                    alt={activeTitle}
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-slate-800 flex items-center justify-center text-white/50">
                    <Music className="w-3.5 h-3.5" />
                  </div>
                )}
              </div>

              {/* Title & Artist */}
              <div className="flex-1 min-w-0 leading-tight">
                <div
                  style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                  className="text-xs font-bold text-white truncate [text-shadow:0_1px_6px_rgba(0,0,0,0.45)]"
                >
                  {activeTitle}
                </div>
                <div
                  style={{ fontFamily: "'DM Sans', sans-serif" }}
                  className="text-[10px] text-white/70 truncate [text-shadow:0_1px_4px_rgba(0,0,0,0.45)]"
                >
                  {activeArtist || 'Spatial Audio'}
                </div>
              </div>

              {/* Static subtle audio indicator (no continuous keyframe animations) */}
              <div
                className="flex items-end gap-[2px] h-[14px] px-1 shrink-0"
                title={activeIsPlaying ? 'Playing' : 'Paused'}
              >
                <span className={`w-[2.5px] bg-white/75 rounded-full ${activeIsPlaying ? 'h-[9px]' : 'h-[4px]'}`} />
                <span className={`w-[2.5px] bg-white/90 rounded-full ${activeIsPlaying ? 'h-[12px]' : 'h-[5px]'}`} />
                <span className={`w-[2.5px] bg-white/75 rounded-full ${activeIsPlaying ? 'h-[8px]' : 'h-[4px]'}`} />
              </div>

              {/* More button (...) */}
              <button
                onClick={() => setShowMoreMenu((prev) => !prev)}
                className={`w-5 h-5 rounded-md flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                  showMoreMenu
                    ? 'bg-white/25 text-white'
                    : 'text-white/70 hover:text-white hover:bg-white/15'
                }`}
                title="Audio Studio Options"
                aria-label="Options"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Isolated CinemaSeekBar (Renders separately from main lounge) */}
            <CinemaSeekBar onSeek={handleSeek} />
          </div>

          {/* RIGHT: SYNCED LYRICS, QUEUE & VOLUME SLIDER */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {/* Synced Lyrics Toggle Button */}
            <button
              onClick={() => {
                setShowLyricsOverlay((prev) => !prev);
                setShowQueuePopover(false);
              }}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer relative ${
                showLyricsOverlay
                  ? 'bg-white/25 text-white border border-white/30'
                  : 'text-white/80 hover:text-white hover:bg-white/10'
              }`}
              title="Toggle Synced Lyrics"
              aria-label="Lyrics"
            >
              <Quote className="w-3.5 h-3.5" />
            </button>

            {/* Up-Next Queue Popover Button */}
            <button
              onClick={() => {
                setShowQueuePopover((prev) => !prev);
                setShowLyricsOverlay(false);
              }}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer relative ${
                showQueuePopover
                  ? 'bg-white/25 text-white border border-white/30'
                  : 'text-white/80 hover:text-white hover:bg-white/10'
              }`}
              title="Up-Next Queue"
              aria-label="Queue"
            >
              <ListMusic className="w-3.5 h-3.5" />
            </button>

            {/* Volume Icon (Click to Mute) & Slider */}
            <div className="flex items-center gap-1.5 pl-1">
              <button
                onClick={handleMuteToggle}
                className="p-1 text-white/80 hover:text-white hover:scale-110 active:scale-95 transition-transform cursor-pointer"
                title={volume === 0 ? 'Unmute' : 'Mute'}
                aria-label="Volume"
              >
                {volume === 0 ? (
                  <VolumeX className="w-3.5 h-3.5 text-red-400" />
                ) : volume < 0.5 ? (
                  <Volume1 className="w-3.5 h-3.5" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
              </button>
              <input
                type="range"
                min="0"
                max="1.5"
                step="0.02"
                value={volume}
                onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                className="w-14 sm:w-20 accent-white h-1 rounded-full bg-white/20 cursor-pointer"
                title={`Volume: ${Math.round(volume * 100)}%`}
              />
            </div>
          </div>
        </div>

        {/* =========================================================================
            LAYER 5: GLASS POPOVERS (OPTIONS, QUEUE, SYNCED LYRICS)
            ========================================================================= */}

        {/* 1. More Options Popover (...) */}
        {showMoreMenu && (
          <div className="absolute bottom-20 z-50 w-60 rounded-2xl bg-[#16161b] border border-white/15 p-3 space-y-1.5 text-xs font-mono">
            <div className="text-[10px] uppercase font-bold text-white/50 px-2 pb-1 border-b border-white/10">
              Studio Features
            </div>
            {/* Lossless Clarity Toggle */}
            <button
              type="button"
              onClick={() => {
                runTransitionSafe(() => setLosslessClarityEnabled(!losslessClarityEnabled));
              }}
              className="w-full px-2.5 py-2 rounded-xl hover:bg-white/10 text-left text-white flex items-center justify-between cursor-pointer transition-colors"
            >
              <div className="flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-white/75" />
                <span>Lossless Clarity</span>
              </div>
              <span className={`text-[10px] font-bold ${losslessClarityEnabled ? 'text-white' : 'text-white/45'}`}>
                {losslessClarityEnabled ? 'ON' : 'OFF'}
              </span>
            </button>
            {/* Start Vibe Radio */}
            <button
              onClick={() => {
                handleStartVibeRadio();
                setShowMoreMenu(false);
              }}
              className="w-full px-2.5 py-2 rounded-xl hover:bg-white/10 text-left text-white flex items-center justify-between cursor-pointer transition-colors"
            >
              <div className="flex items-center gap-2">
                <Radio className="w-3.5 h-3.5 text-white/75" />
                <span>Start Vibe Radio</span>
              </div>
              {vibeRadioActive && (
                <span className="text-[10px] text-white font-bold">ACTIVE</span>
              )}
            </button>
          </div>
        )}

        {/* 2. Floating Up-Next Queue Popover */}
        {showQueuePopover && (
          <div className="absolute bottom-20 right-4 sm:right-24 z-50 w-[min(92vw,360px)] max-h-[420px] rounded-3xl bg-[#16161b] border border-white/15 p-4 flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-white/15">
              <div className="flex items-center gap-2">
                <ListMusic className="w-4 h-4 text-cyan-400" />
                <span
                  style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                  className="font-bold text-white text-sm"
                >
                  Up Next Queue
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/15 text-white/80">
                  {cards.length}
                </span>
              </div>
              <button
                onClick={() => setShowQueuePopover(false)}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5 mt-3 pr-1 scrollbar-thin scrollbar-thumb-white/20">
              {cards.map((item, idx) => {
                const isCurrent = idx === activeCardIdx;
                return (
                  <div
                    key={`${item.id}_${idx}`}
                    onClick={() => {
                      if (item.type === 'local' && item.localIndex !== undefined) {
                        playTrackAtIndex(item.localIndex);
                      } else if (item.rawYt) {
                        ytPlayTrack(item.rawYt);
                      }
                      setShowQueuePopover(false);
                    }}
                    className={`p-2 rounded-2xl flex items-center gap-3 cursor-pointer transition-colors ${
                      isCurrent
                        ? 'bg-white/20 border border-white/25 text-white'
                        : 'hover:bg-white/10 text-white/80 hover:text-white'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-xl overflow-hidden bg-black/40 shrink-0 border border-white/15">
                      {item.coverUrl ? (
                        <img
                          src={item.coverUrl}
                          alt={item.title}
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-white/40">
                          <Music className="w-4 h-4" />
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold truncate leading-tight">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-white/60 truncate mt-0.5">
                        {item.artist}
                      </div>
                    </div>
                    {isCurrent && (
                      <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 3. Full Scrollable Synced Lyrics Drawer Popover */}
        {showLyricsOverlay && (
          <CinemaLyricsPopover
            onClose={() => setShowLyricsOverlay(false)}
            onSeek={handleSeek}
          />
        )}
      </div>
      </div>
    </div>
  );
};

export { AmbientCinemaMode as CinemaLounge };
export default AmbientCinemaMode;
