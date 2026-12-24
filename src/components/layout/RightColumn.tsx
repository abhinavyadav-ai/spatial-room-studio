import React, { useState, useEffect, useRef } from 'react';
import {
  Play,
  Pause,
  Plus,
  Check,
  Tv,
  Music,
  Video,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Volume2,
  Volume1,
  VolumeX,
  MoreHorizontal,
} from 'lucide-react';
import { useAudioStore } from '../../stores/audioStore';
import { useYouTubeStore } from '../../stores/youtubeStore';
import { useUnifiedTrackStore } from '../../stores/unifiedTrackStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { vibeRadioService } from '../../services/vibeRadioService';
import { audioEngine } from '../../audio/AudioEngine';
import { VinylArtworkDeck } from '../common/VinylArtworkDeck';
import {
  getTrackThumbnail,
  handleThumbnailError,
} from '../../utils/getTrackThumbnail';

interface RightColumnProps {
  onOpenCinema?: () => void;
  onNavigate?: (page: string) => void;
}

export const TagPill = React.memo<{
  id: string;
  label: string;
  isActive: boolean;
  onClick: () => void;
}>(({ label, isActive, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`px-2.5 py-0.5 rounded-lg text-[11px] font-medium transition-all duration-150 flex items-center justify-center gap-1 cursor-pointer hover:translate-x-0.5 ${
      isActive
        ? 'bg-[#ff4f6d] text-white shadow-md shadow-[#ff4f6d]/30 font-bold'
        : 'bg-white/5 border border-white/10 text-[#a89ac8] hover:text-white hover:bg-white/10 hover:border-purple-400/30'
    }`}
  >
    <span>{label}</span>
  </button>
));
TagPill.displayName = 'TagPill';

// 36 Stylized Waveform Bar Heights for Natural Sound Envelope
const WAVEFORM_HEIGHTS = [
  35, 45, 60, 80, 50, 65, 90, 75, 100, 85, 70, 95, 80, 60, 45, 55, 75, 90,
  100, 85, 70, 60, 75, 90, 80, 65, 50, 70, 85, 65, 45, 60, 75, 55, 40, 30,
];

const formatSeekTime = (secs: number) => {
  if (isNaN(secs) || secs < 0) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
};

interface RightColumnSeekBarProps {
  activeDuration: number;
  isPlayingYt: boolean;
  hasUnifiedTrack: boolean;
  onSeekLocal: (sec: number) => void;
  onSeekYt: (sec: number) => void;
}

/**
 * Leaf-level seek bar that isolates 4Hz currentTime updates from RightColumn,
 * eliminating redundant layout/re-renders across artwork, presets, and track lists.
 */
const RightColumnSeekBar: React.FC<RightColumnSeekBarProps> = React.memo(({
  activeDuration,
  isPlayingYt,
  hasUnifiedTrack,
  onSeekLocal,
  onSeekYt,
}) => {
  const localTime = useAudioStore((s) => s.currentTime);
  const ytTime = useYouTubeStore((s) => s.currentTime);
  const unifiedTime = useUnifiedTrackStore((s) => s.currentTime);

  const activeCurrentTime = hasUnifiedTrack
    ? unifiedTime
    : isPlayingYt
    ? ytTime
    : localTime;

  const progress = activeDuration > 0
    ? Math.min(1, Math.max(0, activeCurrentTime / activeDuration))
    : 0;

  const activeBarIndex = Math.floor(progress * 36);

  const handleWaveformClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!activeDuration || activeDuration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const ratio = clickX / rect.width;
    const targetSec = ratio * activeDuration;
    audioEngine.seek(targetSec);
    useUnifiedTrackStore.getState().syncTime(targetSec, activeDuration);
    if (isPlayingYt) onSeekYt(targetSec);
    else onSeekLocal(targetSec);
  };

  return (
    <div className="space-y-1 pt-0">
      <div
        onClick={handleWaveformClick}
        className="flex items-end justify-between gap-[2px] h-7 px-1 rounded-lg bg-white/[0.03] border border-white/5 hover:border-white/20 transition-colors cursor-pointer group"
        title="Click or drag to seek anywhere in the track"
      >
        {WAVEFORM_HEIGHTS.map((heightPercent, idx) => {
          const isPassed = idx <= activeBarIndex;
          return (
            <div
              key={idx}
              className="flex-1 flex items-end justify-center h-full"
            >
              <div
                style={{ height: `${heightPercent}%` }}
                className={`w-[2.5px] rounded-full ${
                  isPassed
                    ? 'bg-gradient-to-t from-[#ff4f6d] to-white'
                    : 'bg-white/20 group-hover:bg-white/35'
                }`}
              />
            </div>
          );
        })}
      </div>

      {/* Time Indicators */}
      <div className="flex items-center justify-between text-[9.5px] font-mono text-[#a89ac8] px-0.5 tabular-nums">
        <span>{formatSeekTime(activeCurrentTime)}</span>
        <span>{formatSeekTime(activeDuration)}</span>
      </div>
    </div>
  );
});
RightColumnSeekBar.displayName = 'RightColumnSeekBar';

export const RightColumn: React.FC<RightColumnProps> = React.memo(({ onOpenCinema, onNavigate }) => {
  const [addedFeedback, setAddedFeedback] = useState(false);
  const [prevVolume, setPrevVolume] = useState(0.85);
  const visualFxMode = useSettingsStore((s) => s.visualFxMode);

  // Audio Store Selectors
  const playlist = useAudioStore((s) => s.playlist);
  const currentTrackIndex = useAudioStore((s) => s.currentTrackIndex);
  const isLocalPlaying = useAudioStore((s) => s.isPlaying);
  const localDuration = useAudioStore((s) => s.duration);
  const volume = useAudioStore((s) => s.volume);
  const repeatMode = useAudioStore((s) => s.repeatMode);
  const isShuffled = useAudioStore((s) => s.isShuffled);
  const masterPreset = useAudioStore((s) => s.masterPreset);
  const applyMasterPreset = useAudioStore((s) => s.applyMasterPreset);
  const toggleLocalPlay = useAudioStore((s) => s.togglePlay);
  const nextLocalTrack = useAudioStore((s) => s.nextTrack);
  const prevLocalTrack = useAudioStore((s) => s.prevTrack);
  const seekLocal = useAudioStore((s) => s.seek);
  const setVolume = useAudioStore((s) => s.setVolume);
  const setRepeatMode = useAudioStore((s) => s.setRepeatMode);
  const toggleShuffle = useAudioStore((s) => s.toggleShuffle);

  // YouTube Store Selectors
  const ytTrack = useYouTubeStore((s) => s.currentTrack);
  const isYtPlaying = useYouTubeStore((s) => s.isPlaying);
  const ytDuration = useYouTubeStore((s) => s.duration);
  const toggleYtPlay = useYouTubeStore((s) => s.togglePlay);
  const nextYtTrack = useYouTubeStore((s) => s.nextTrack);
  const prevYtTrack = useYouTubeStore((s) => s.prevTrack);
  const seekYt = useYouTubeStore((s) => s.seek);
  const videoUrl = useYouTubeStore((s) => s.videoUrl);
  const videoLoading = useYouTubeStore((s) => s.videoLoading);
  const activeMediaTab = useYouTubeStore((s) => s.activeMediaTab);
  const setActiveMediaTab = useYouTubeStore((s) => s.setActiveMediaTab);
  const searchYt = useYouTubeStore((s) => s.search);

  // Unified Track Store Selectors
  const unifiedTrack = useUnifiedTrackStore((s) => s.activeTrack);
  const isUnifiedPlaying = useUnifiedTrackStore((s) => s.isPlaying);
  const unifiedDuration = useUnifiedTrackStore((s) => s.duration);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  const currentLocalTrack = playlist[currentTrackIndex];
  const isPlayingYt = unifiedTrack
    ? unifiedTrack.source === 'youtube'
    : (isLocalPlaying ? false : (isYtPlaying || (!!ytTrack && currentTrackIndex === -1)));
  const isPlaying = unifiedTrack ? isUnifiedPlaying : (isPlayingYt ? isYtPlaying : isLocalPlaying);

  // Keep muted video in sync with AudioEngine
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !videoUrl || activeMediaTab !== 'video') return;
    v.muted = true;
    if (isPlaying) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  }, [isPlaying, videoUrl, activeMediaTab]);

  // Sync video time via store subscriptions (zero RightColumn React re-renders)
  useEffect(() => {
    if (!videoUrl || activeMediaTab !== 'video') return;
    const syncVideo = (curTime: number) => {
      const v = videoRef.current;
      if (v && Math.abs(v.currentTime - curTime) > 0.35) {
        v.currentTime = curTime;
      }
    };
    const unsubUnified = useUnifiedTrackStore.subscribe((state) => {
      if (state.activeTrack) syncVideo(state.currentTime);
    });
    const unsubYt = useYouTubeStore.subscribe((state) => {
      if (!useUnifiedTrackStore.getState().activeTrack) syncVideo(state.currentTime);
    });
    return () => {
      unsubUnified();
      unsubYt();
    };
  }, [videoUrl, activeMediaTab]);

  const activeTrack = unifiedTrack
    ? {
        id: unifiedTrack.id,
        title: unifiedTrack.title,
        artist: unifiedTrack.artist,
        duration: unifiedDuration || unifiedTrack.duration,
        coverArtUrl: unifiedTrack.thumbnail,
        formatTag: unifiedTrack.source === 'youtube' ? 'YouTube Opus HD' : '96 kHz Lossless',
        isYt: unifiedTrack.source === 'youtube',
      }
    : (isPlayingYt && ytTrack)
    ? {
        id: ytTrack.id,
        title: ytTrack.title,
        artist: ytTrack.channel,
        duration: ytDuration || ytTrack.duration,
        coverArtUrl: ytTrack.thumbnail,
        formatTag: 'YouTube Opus HD',
        isYt: true,
      }
    : currentLocalTrack
    ? {
        id: currentLocalTrack.id,
        title: currentLocalTrack.title,
        artist: currentLocalTrack.artist,
        duration: localDuration,
        coverArtUrl: currentLocalTrack.coverArtUrl,
        formatTag: '96 kHz Lossless',
        isYt: false,
      }
    : {
        id: 'default-track',
        title: 'Lossless Spatial Master',
        artist: 'Studio Reference Audio',
        duration: 225,
        coverArtUrl: '',
        formatTag: '96 kHz 24-bit',
        isYt: false,
      };

  const activeDuration = activeTrack.duration || 0;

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

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setVolume(val);
    audioEngine.setMasterVolume(val);
  };

  const handleMuteToggle = () => {
    if (volume > 0) {
      setPrevVolume(volume);
      setVolume(0);
      audioEngine.setMasterVolume(0);
    } else {
      const restored = prevVolume > 0 ? prevVolume : 0.85;
      setVolume(restored);
      audioEngine.setMasterVolume(restored);
    }
  };

  const handleRepeatClick = () => {
    if (repeatMode === 'off') setRepeatMode('all');
    else if (repeatMode === 'all') setRepeatMode('one');
    else setRepeatMode('off');
  };

  const tags = [
    { id: 'VOCAL', label: '🎷 Accoustic' },
    { id: 'BALANCED', label: '🎹 Piano jazz' },
    { id: 'SPATIAL MUSIC', label: '🎺 Jazz' },
    { id: 'DEEP BASS', label: '🔥 Indie pop' },
  ];

  // Curated recent played tracks matching reference design
  const playedTracks = [
    {
      id: 'blank-space',
      title: 'Blank Space',
      artist: 'Taylor Swift',
      timeAgo: '4 min ago',
      coverUrl: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=120&auto=format&fit=crop&q=80',
    },
    {
      id: 'side-effects',
      title: 'Side Effects',
      artist: 'The Chainsmokers',
      timeAgo: '20 min ago',
      coverUrl: 'https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=120&auto=format&fit=crop&q=80',
    },
    {
      id: 'no-one-like-you',
      title: 'No One Like You',
      artist: 'Scorpions',
      timeAgo: '2 hr ago',
      coverUrl: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=120&auto=format&fit=crop&q=80',
    },
    {
      id: 'always-love-you',
      title: 'Always Love You',
      artist: 'Elton John',
      timeAgo: '3 hr ago',
      coverUrl: 'https://images.unsplash.com/photo-1487180144351-b8472da7d491?w=120&auto=format&fit=crop&q=80',
    },
  ];

  const handlePlayArtist = (artistName: string) => {
    searchYt(artistName);
    onNavigate?.('discover');
  };

  const handleAddTrack = () => {
    setAddedFeedback(true);
    if (activeTrack) {
      vibeRadioService.startVibeRadio({
        id: activeTrack.id,
        title: activeTrack.title,
        artist: activeTrack.artist,
        isYouTube: activeTrack.isYt,
      });
    }
    setTimeout(() => setAddedFeedback(false), 2000);
  };

  return (
    <aside
      style={{ contain: 'layout style paint' }}
      className="hidden lg:flex w-[310px] h-full shrink-0 bg-[#160c2e] border-l border-white/[0.06] flex-col justify-between p-3 gap-2 text-white select-none overflow-hidden"
    >
      {/* 0. TOP SECTION: Tags with More (...) */}
      <div className="space-y-1.5 shrink-0">
        <div className="flex items-center justify-between pb-0.5">
          <h3 className="text-sm font-extrabold text-white tracking-tight">Tags</h3>
          <button
            type="button"
            onClick={() => onNavigate?.('discover')}
            className="text-[#a89ac8] hover:text-white transition cursor-pointer p-0.5"
            title="More Tags"
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {tags.map((t) => (
            <TagPill
              key={t.id}
              id={t.id}
              label={t.label}
              isActive={masterPreset === t.id}
              onClick={() => applyMasterPreset(t.id as any)}
            />
          ))}
        </div>
      </div>

      {/* 1. MIDDLE SECTION: Played (Scrollable when window height is compact) */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar space-y-1.5 my-0.5 pr-0.5">
        <div className="flex items-center justify-between pb-0.5 sticky top-0 bg-[#160c2e] z-10">
          <h3 className="text-sm font-extrabold text-white tracking-tight">Played</h3>
          <button
            type="button"
            onClick={() => onNavigate?.('discover')}
            className="text-[11px] font-semibold text-[#a89ac8] hover:text-white transition cursor-pointer"
          >
            See all
          </button>
        </div>

        <div className="space-y-1">
          {playedTracks.map((track) => (
            <div
              key={track.id}
              onClick={() => handlePlayArtist(track.title + ' ' + track.artist)}
              className="flex items-center justify-between p-1.5 rounded-xl bg-white/[0.03] border border-white/5 hover:border-white/15 hover:bg-white/[0.07] transition-all duration-150 cursor-pointer group"
            >
              <div className="flex items-center gap-2 min-w-0 pr-1.5">
                <img
                  src={track.coverUrl}
                  alt={track.title}
                  className="w-8 h-8 rounded-lg object-cover shrink-0 border border-white/10 shadow-sm group-hover:scale-105 transition-transform"
                  decoding="async"
                  onError={handleThumbnailError}
                />

                <div className="min-w-0">
                  <div className="text-[11.5px] font-bold text-white truncate group-hover:text-[#ff4f6d] transition-colors">
                    {track.title}
                  </div>
                  <div className="text-[9.5px] text-[#a89ac8] truncate">
                    {track.artist}
                  </div>
                </div>
              </div>

              <span className="text-[9.5px] text-[#8e7fb5] font-mono shrink-0">
                {track.timeAgo}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 2. BOTTOM SECTION: Signature Dark Royal Violet Now Playing Card (100% visible at 100% zoom) */}
      <div className="shrink-0 pt-0.5 pb-1">
        <div className="rounded-[22px] bg-[#1c1038] border border-white/10 p-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.4)] space-y-2">
          {/* Artwork Box: Compact landscape aspect-[16/9] with max-h-[145px] */}
          <div className="w-full aspect-[16/9] max-h-[145px] rounded-[16px] bg-black/50 border border-white/10 overflow-hidden relative group">
            {/* Song | Video Segmented Toggle Pill (when YouTube track is active) */}
            {activeTrack.isYt && (
              <div className="absolute top-2 left-2 z-20 flex items-center p-0.5 rounded-md bg-black/90 border border-white/20 text-[9.5px] font-medium">
                <button
                  type="button"
                  onClick={() => setActiveMediaTab('song')}
                  className={`px-1.5 py-0.5 rounded flex items-center gap-1 transition-all cursor-pointer ${
                    activeMediaTab === 'song'
                      ? 'bg-[#ff4f6d] text-white font-bold shadow-sm'
                      : 'text-slate-300 hover:text-white'
                  }`}
                  title="Show Cover Artwork"
                >
                  <Music className="w-2.5 h-2.5" />
                  <span>Song</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveMediaTab('video')}
                  className={`px-1.5 py-0.5 rounded flex items-center gap-1 transition-all cursor-pointer ${
                    activeMediaTab === 'video'
                      ? 'bg-[#ff4f6d] text-white font-bold shadow-sm'
                      : 'text-slate-300 hover:text-white'
                  }`}
                  title="Stream Muted HD Video"
                >
                  <Video className="w-2.5 h-2.5" />
                  <span>Video</span>
                </button>
              </div>
            )}

            {/* Video Mode View */}
            {activeTrack.isYt && activeMediaTab === 'video' ? (
              videoLoading ? (
                <div className="w-full h-full bg-black/90 flex flex-col items-center justify-center gap-1.5">
                  <div className="w-6 h-6 border-2 border-[#ff4f6d] border-t-transparent rounded-full animate-spin" />
                  <span className="text-[9.5px] font-mono text-slate-300">Resolving HD Video...</span>
                </div>
              ) : videoUrl ? (
                <video
                  ref={videoRef}
                  src={videoUrl}
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-black/80 flex flex-col items-center justify-center gap-1 text-slate-400 p-3 text-center">
                  <Video className="w-6 h-6 text-slate-500 mb-0.5" />
                  <span className="text-[10px] font-mono text-slate-300">Video mode ready</span>
                </div>
              )
            ) : (
              <div
                className="w-full h-full flex items-center justify-center relative overflow-hidden track-accent-surface"
                style={{
                  background:
                    visualFxMode !== 'off'
                      ? 'radial-gradient(circle at 35% 30%, rgba(var(--track-accent-1-rgb, 255, 79, 109), 0.24), rgba(14, 7, 34, 0.94) 72%)'
                      : 'rgba(14, 7, 34, 0.94)',
                }}
              >
                <VinylArtworkDeck
                  thumbnail={getTrackThumbnail(activeTrack)}
                  title={activeTrack.title}
                  isPlaying={isPlaying}
                  visualFxMode={visualFxMode}
                  compact
                  className="w-full h-full"
                />
              </div>
            )}

            {/* Cinema mode quick icon on artwork */}
            {onOpenCinema && (
              <button
                type="button"
                onClick={onOpenCinema}
                className="absolute top-2 right-2 z-20 w-6 h-6 rounded-md bg-black/60 hover:bg-black/90 text-amber-300 border border-white/15 flex items-center justify-center transition-transform hover:scale-105 cursor-pointer shadow-lg"
                title="Fullscreen Cinema Lounge"
              >
                <Tv className="w-3 h-3" />
              </button>
            )}

            {/* Live Playing White Equalizer Badge on Artwork */}
            {isPlaying && (
              <div className="absolute bottom-2 left-2 z-20 px-1.5 py-0.2 rounded-md bg-black/70 border border-white/15 flex items-center gap-1 shadow-md">
                <div className="flex items-end gap-[1.5px] h-2 w-2">
                  <span className="w-[1.5px] h-2 bg-white rounded-full eq-bar-1" />
                  <span className="w-[1.5px] h-2 bg-white rounded-full eq-bar-2" />
                  <span className="w-[1.5px] h-2 bg-white rounded-full eq-bar-3" />
                </div>
                <span className="text-[8.5px] font-bold text-white uppercase tracking-wider font-mono">
                  Live 96kHz
                </span>
              </div>
            )}
          </div>

          {/* Track Title, Artist, and Plus Button */}
          <div className="flex items-center justify-between gap-1.5 pt-0">
            <div className="min-w-0 flex-1">
              <div className="text-[11.5px] font-bold text-white truncate" title={activeTrack.title}>
                {activeTrack.title}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-[10px] text-[#a89ac8] truncate">
                  {activeTrack.artist}
                </span>
                <span className="text-[8.5px] font-semibold px-1 py-0.2 rounded bg-white/5 border border-white/10 text-cyan-300 shrink-0">
                  {activeTrack.formatTag}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleAddTrack}
              className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 transition-all duration-200 cursor-pointer ${
                addedFeedback
                  ? 'bg-[#2ee59d] border-[#2ee59d] text-black shadow-md shadow-[#2ee59d]/40'
                  : 'bg-white/10 border-white/15 text-white hover:bg-[#ff4f6d] hover:border-[#ff4f6d] hover:scale-105 active:scale-95'
              }`}
              title={addedFeedback ? 'Added to Vibe Radio Queue!' : 'Add to Queue / Vibe Radio'}
            >
              {addedFeedback ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            </button>
          </div>

          {/* Interactive 36-Bar Audio Waveform Scrubber (Isolated 4Hz Leaf Component) */}
          <RightColumnSeekBar
            activeDuration={activeDuration}
            isPlayingYt={isPlayingYt}
            hasUnifiedTrack={Boolean(unifiedTrack)}
            onSeekLocal={seekLocal}
            onSeekYt={seekYt}
          />

          {/* Transport Controls Row: Repeat | Prev | Play/Pause | Next | Shuffle */}
          <div className="flex items-center justify-between px-0.5 pt-0">
            <button
              type="button"
              onClick={handleRepeatClick}
              className={`p-1 rounded-md transition cursor-pointer ${
                repeatMode !== 'off'
                  ? 'text-[#ff4f6d] bg-[#ff4f6d]/15 shadow-sm'
                  : 'text-[#a89ac8] hover:text-white'
              }`}
              title={`Repeat: ${repeatMode}`}
            >
              {repeatMode === 'one' ? <Repeat1 className="w-3 h-3" /> : <Repeat className="w-3 h-3" />}
            </button>

            <button
              type="button"
              onClick={handlePrev}
              className="p-1 text-[#a89ac8] hover:text-white transition cursor-pointer active:scale-90"
              title="Previous Track"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>

            <div className="relative flex items-center justify-center">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="relative z-10 w-8 h-8 rounded-full bg-white text-[#120a26] flex items-center justify-center shadow-md hover:scale-105 active:scale-[0.96] transition-transform duration-100 cursor-pointer"
                title={isPlaying ? 'Pause' : 'Play'}
              >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-[#120a26]" />
              ) : (
                <Play className="w-4 h-4 fill-[#120a26] ml-0.5" />
              )}
              </button>
            </div>

            <button
              type="button"
              onClick={handleNext}
              className="p-1 text-[#a89ac8] hover:text-white transition cursor-pointer active:scale-90"
              title="Next Track"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={toggleShuffle}
              className={`p-1 rounded-md transition cursor-pointer ${
                isShuffled
                  ? 'text-[#2ee59d] bg-[#2ee59d]/15 shadow-sm'
                  : 'text-[#a89ac8] hover:text-white'
              }`}
              title={isShuffled ? 'Shuffle Enabled' : 'Shuffle Disabled'}
            >
              <Shuffle className="w-3 h-3" />
            </button>
          </div>

          {/* Compact Volume Row with Coral Accent Slider (shrink-0, guaranteed visible) */}
          <div className="flex items-center gap-2 pt-1.5 border-t border-white/[0.06] shrink-0">
            <button
              type="button"
              onClick={handleMuteToggle}
              className="p-0.5 text-[#a89ac8] hover:text-white transition cursor-pointer"
              title={volume === 0 ? 'Unmute' : 'Mute'}
            >
              {volume === 0 ? (
                <VolumeX className="w-3 h-3 text-red-400" />
              ) : volume < 0.5 ? (
                <Volume1 className="w-3 h-3" />
              ) : (
                <Volume2 className="w-3 h-3" />
              )}
            </button>

            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={handleVolumeChange}
              className="flex-1 h-1.5 rounded-full bg-white/15 cursor-pointer accent-[#ff4f6d]"
              title={`Volume: ${Math.round(volume * 100)}%`}
            />

            <span className="text-[9.5px] font-mono text-[#a89ac8] w-7 text-right tabular-nums">
              {Math.round(volume * 100)}%
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
});

RightColumn.displayName = 'RightColumn';
