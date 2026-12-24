import { useShallow } from 'zustand/react/shallow';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { isAppFocused, subscribeAppFocus } from '../utils/windowFocus';
import {
  Search,
  Play,
  Pause,
  SkipForward,
  SkipBack,
  Tv,
  ListPlus,
  Radio,
  Sparkles,
  ExternalLink,
  Flame,
  Music,
  Disc3,
  Waves,
  Headphones,
  Check,
  Mic2,
  FolderDown,
  Download,
  Loader2,
  Trash2,
} from 'lucide-react';
import { useYouTubeStore } from '../stores/youtubeStore';
import { useLyricsStore } from '../stores/lyricsStore';
import { useAudioStore } from '../stores/audioStore';
import { useSettingsStore } from '../stores/settingsStore';
import { audioEngine } from '../audio/AudioEngine';
import { vibeRadioService } from '../services/vibeRadioService';
import { youtubeClient } from '../services/youtubeClient';
import { NeoDottedLoader } from '../components/common/NeoTactileControls';
import { useRefSeekBarSync } from '../utils/uiAudioIsolation';
import { VinylArtworkDeck } from '../components/common/VinylArtworkDeck';
import { VibeAutoDjStrip } from '../components/VibeAutoDjStrip';

interface YouTubePageProps {
  onOpenCinema?: () => void;
}

const YouTubePlayerSeekBar: React.FC = React.memo(() => {
  const subscribe = useCallback(
    (schedule: () => void) => useYouTubeStore.subscribe(schedule),
    []
  );

  const { inputProps, currentLabelRef, durationLabelRef } = useRefSeekBarSync({
    getSnapshot: () => {
      const s = useYouTubeStore.getState();
      return {
        currentTime: s.currentTime || 0,
        duration: s.duration || s.currentTrack?.duration || 0,
      };
    },
    subscribe,
    onSeek: (val) => useYouTubeStore.getState().seek(val),
    cssPctVar: '--nt-pct',
    fps: 24,
  });

  return (
    <div className="flex items-center gap-3 text-xs text-slate-300 tabular-nums">
      <span ref={currentLabelRef} className="w-10 text-right">
        0:00
      </span>
      <div className="flex-1">
        <div className="w-full">
          <input
            type="range"
            min={0}
            max={100}
            step={0.5}
            aria-label="Track Seek Position"
            {...inputProps}
            className="w-full"
          />
        </div>
      </div>
      <span ref={durationLabelRef} className="w-10">
        0:00
      </span>
    </div>
  );
});

YouTubePlayerSeekBar.displayName = 'YouTubePlayerSeekBar';

const CATEGORIES = [
  { id: 'all', label: 'All Hits', icon: Flame },
  { id: 'offline', label: 'Downloaded', icon: FolderDown },
  { id: 'trending', label: 'Trending', icon: Radio },
  { id: 'bollywood', label: 'Bollywood', icon: Music },
  { id: 'hiphop', label: 'Hip-Hop / Rap', icon: Disc3 },
  { id: 'edm', label: 'EDM & Dance', icon: Waves },
  { id: 'lofi', label: 'Lofi Chill', icon: Headphones },
  { id: 'bass', label: 'Bass Boosted', icon: Sparkles },
  { id: 'acoustic', label: 'Acoustic', icon: Music },
  { id: 'gym', label: 'Gym & Phonk', icon: Flame },
  { id: 'chill', label: 'Chillout', icon: Waves },
];

export const YouTubePage: React.FC<YouTubePageProps> = ({ onOpenCinema }) => {
  const {
    status,
    checkingStatus,
    category,
    query,
    loading,
    tracks,
    upNext,
    currentTrack,
    isPlaying,
    videoUrl,
    videoLoading,
    videoMode,
    init,
    selectCategory,
    search,
    playTrack,
    togglePlay,
    nextTrack,
    prevTrack,
    setVideoMode,
    addToLocalPlaylist,
    chapters,
    currentChapter,
    seekToChapter,
    offlineTracks,
    downloadingIds,
    downloadTrack,
    deleteOfflineTrack,
    playOfflineTrack
  } = useYouTubeStore(useShallow(s => ({
    status: s.status,
    checkingStatus: s.checkingStatus,
    category: s.category,
    query: s.query,
    loading: s.loading,
    tracks: s.tracks,
    upNext: s.upNext,
    currentTrack: s.currentTrack,
    isPlaying: s.isPlaying,
    videoUrl: s.videoUrl,
    videoLoading: s.videoLoading,
    videoMode: s.videoMode,
    init: s.init,
    selectCategory: s.selectCategory,
    search: s.search,
    playTrack: s.playTrack,
    togglePlay: s.togglePlay,
    nextTrack: s.nextTrack,
    prevTrack: s.prevTrack,
    setVideoMode: s.setVideoMode,
    addToLocalPlaylist: s.addToLocalPlaylist,
    chapters: s.chapters,
    currentChapter: s.currentChapter,
    seekToChapter: s.seekToChapter,
    offlineTracks: s.offlineTracks,
    downloadingIds: s.downloadingIds,
    downloadTrack: s.downloadTrack,
    deleteOfflineTrack: s.deleteOfflineTrack,
    playOfflineTrack: s.playOfflineTrack
  })));

  const [searchInput, setSearchInput] = useState('');
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const showLyricsPanel = useLyricsStore((s) => s.showLyricsPanel);
  const hoverTimerRef = useRef<{ [key: string]: NodeJS.Timeout }>({});

  const handleTrackHover = (videoId: string) => {
    if (!videoId) return;
    if (hoverTimerRef.current[videoId]) return;
    hoverTimerRef.current[videoId] = setTimeout(() => {
      youtubeClient.prefetchTrack(videoId);
      delete hoverTimerRef.current[videoId];
    }, 120);
  };

  const handleTrackHoverLeave = (videoId: string) => {
    if (hoverTimerRef.current[videoId]) {
      clearTimeout(hoverTimerRef.current[videoId]);
      delete hoverTimerRef.current[videoId];
    }
  };

  useEffect(() => {
    init();
  }, []);

  // Silently prefetch top 4 visible discover tracks sequentially (concurrency = 1)
  useEffect(() => {
    if (!tracks || tracks.length === 0) return;
    const top4 = tracks.slice(0, 4);
    let cancelled = false;
    (async () => {
      for (const t of top4) {
        if (cancelled) break;
        if (t.id) {
          youtubeClient.prefetchTrack(t.id);
          await new Promise((r) => setTimeout(r, 350));
        }
      }
    })();
    return () => { cancelled = true; };
  }, [tracks]);

  // Synchronize video element playback & time with AudioEngine (only when in Video mode)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoUrl || videoMode !== 'video') return;

    video.muted = true; // Web Audio AudioEngine outputs the audio with full DSP!

    if (isPlaying) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [isPlaying, videoUrl, videoMode]);

  // Sync video time with audio time without re-rendering YouTubePage (drift threshold: 0.3s)
  useEffect(() => {
    const unsub = useYouTubeStore.subscribe((state) => {
      const video = videoRef.current;
      if (video && state.videoUrl && state.videoMode === 'video' && Math.abs(video.currentTime - state.currentTime) > 0.3) {
        video.currentTime = state.currentTime;
      }
    });
    return () => unsub();
  }, []);

  // Spectrum Visualizer on shared canvas (dormant when Off, paused, blurred, hidden, or Direct Safe Mode)
  const visualFxMode = useSettingsStore((s) => s.visualFxMode);
  const directSafeMode = useSettingsStore((s) => s.directSafeMode);
  useEffect(() => {
    const isVisualizerTab = videoMode === 'visualizer' || videoMode === 'liquid-wave';
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!isVisualizerTab || !isPlaying || visualFxMode === 'off' || directSafeMode) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let animId = 0;
    let disposed = false;
    let lastFrameTime = performance.now();
    const analyser = audioEngine.analyserNode;
    const dataArray = new Uint8Array(analyser.frequencyBinCount);

    // Pre-create vertical bar gradient outside the 64-bar loop
    const gradient = ctx.createLinearGradient(0, canvas.height, 0, 0);
    gradient.addColorStop(0, '#06B6D4');
    gradient.addColorStop(0.5, '#3B82F6');
    gradient.addColorStop(1, '#EC4899');

    const canRender = () =>
      !disposed &&
      !document.hidden &&
      isAppFocused() &&
      !useAudioStore.getState().isCinemaOpen;

    const render = (now: number) => {
      if (!canRender()) {
        animId = 0;
        return;
      }
      animId = requestAnimationFrame(render);

      if (now - lastFrameTime < 33) return;
      lastFrameTime = now;

      analyser.getByteFrequencyData(dataArray);

      ctx.fillStyle = '#0F0F0F';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const barWidth = (canvas.width / 64) * 0.8;
      let x = 0;

      ctx.fillStyle = gradient;
      for (let i = 0; i < 64; i++) {
        const val = dataArray[i * 2] / 255;
        const barHeight = val * (canvas.height - 20);
        ctx.fillRect(x, canvas.height - barHeight, barWidth, barHeight);
        x += barWidth + 3;
      }
    };

    if (canRender()) {
      animId = requestAnimationFrame(render);
    }

    const syncState = () => {
      if (canRender() && animId === 0) {
        lastFrameTime = performance.now();
        animId = requestAnimationFrame(render);
      } else if (!canRender() && animId !== 0) {
        cancelAnimationFrame(animId);
        animId = 0;
      }
    };

    const unsubFocus = subscribeAppFocus(() => syncState());
    document.addEventListener('visibilitychange', syncState);

    return () => {
      disposed = true;
      unsubFocus();
      document.removeEventListener('visibilitychange', syncState);
      if (animId !== 0) cancelAnimationFrame(animId);
    };
  }, [videoMode, isPlaying, visualFxMode, directSafeMode]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchInput.trim()) {
      search(searchInput);
    }
  };

  const handleAddToPlaylist = (track: typeof tracks[0]) => {
    addToLocalPlaylist(track);
    setAddedIds((prev) => new Set([...prev, track.id]));
    setTimeout(() => {
      setAddedIds((prev) => {
        const next = new Set(prev);
        next.delete(track.id);
        return next;
      });
    }, 2000);
  };

  const formatViews = (views: number) => {
    if (!views) return '';
    if (views >= 1000000) return `${(views / 1000000).toFixed(1)}M views`;
    if (views >= 1000) return `${(views / 1000).toFixed(0)}K views`;
    return `${views} views`;
  };

  return (
    <div className="neo-tactile-page p-6 overflow-y-auto h-full select-none">
      <div className="space-y-6 max-w-7xl mx-auto pb-20">
      {/* Top Banner & Search Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-5 nt-shell-hero">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl nt-pill-active flex items-center justify-center shrink-0">
            <Play className="w-6 h-6 fill-current ml-0.5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-black tracking-tight text-white">
                Discover & YouTube HD Studio
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/20 text-cyan-200 border border-cyan-400/40">
                OFFLINE AUDIO
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/20 text-blue-200 border border-blue-400/40">
                3D DSP LINKED
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-0.5">
              Streams untouched original YouTube audio straight through our 12-module 3D spatial soundstage & subwoofer DSP
            </p>
          </div>
        </div>

        {/* Search Bar */}
        <form onSubmit={handleSearchSubmit} className="relative flex-1 max-w-md">
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search YouTube songs, artists, albums, or mixes..."
            className="w-full nt-input-recessed rounded-full py-2.5 pl-10 pr-24 text-xs focus:outline-none"
          />
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <button
            type="submit"
            className="absolute right-1.5 top-1.5 px-4 py-1.5 rounded-full nt-pill-active text-xs font-bold cursor-pointer"
          >
            Search
          </button>
        </form>
      </div>

      {/* Backend yt-dlp Status Notice if missing */}
      {!checkingStatus && status && !status.available && (
        <div className="p-4 nt-card-pearl text-xs space-y-2">
          <div className="font-bold flex items-center gap-2 text-[#121a26] text-sm">
            <span>Notice: Python yt-dlp module required for YouTube streaming</span>
          </div>
          <p className="text-[#46556b]">
            To enable YouTube streaming, open PowerShell or Terminal and run:
          </p>
          <code className="block p-2.5 rounded-xl bg-[#121a26] text-cyan-300 font-bold select-all">
            winget install yt-dlp &nbsp; (or: pip install yt-dlp)
          </code>
        </div>
      )}

      {/* Vibe Auto DJ Mood Presets Strip */}
      <VibeAutoDjStrip />

      {/* Category Pills Bar */}
      <div className="flex items-center gap-2.5 overflow-x-auto pb-2 scrollbar-none">
        {CATEGORIES.map((cat) => {
          const Icon = cat.icon;
          const isSelected = category === cat.id && !query;
          return (
            <button
              key={cat.id}
              onClick={() => {
                setSearchInput('');
                selectCategory(cat.id);
              }}
              className={`px-4 py-2 rounded-full text-xs font-bold flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                isSelected
                  ? 'nt-pill-active nt-cyan-ring'
                  : 'nt-pill'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{cat.label}</span>
            </button>
          );
        })}
      </div>

      {/* Dedicated Player Section (when track is selected) */}
      {currentTrack && (
        <div className="p-5 nt-shell nt-cyan-ring space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Visual Screen / Video Player */}
            <div className="lg:col-span-7 aspect-video nt-recessed overflow-hidden relative flex items-center justify-center">
              {videoMode === 'video' && videoUrl ? (
                <video
                  ref={videoRef}
                  src={videoUrl}
                  playsInline
                  className="w-full h-full object-contain"
                  onClick={togglePlay}
                />
              ) : videoMode === 'visualizer' || videoMode === 'liquid-wave' ? (
                <canvas ref={canvasRef} width={640} height={360} className="w-full h-full" />
              ) : (
                <div className="flex flex-col items-center justify-center p-6 text-center space-y-3">
                  <VinylArtworkDeck
                    thumbnail={currentTrack.thumbnail}
                    title={currentTrack.title}
                    isPlaying={isPlaying}
                    visualFxMode={visualFxMode}
                  />
                  <div>
                    <div className="text-white font-bold text-sm">{currentTrack.title}</div>
                    <div className="text-slate-300 text-xs">{currentTrack.channel}</div>
                  </div>
                </div>
              )}

              {videoLoading && videoMode === 'video' && (
                <div className="absolute inset-0 bg-slate-950/75 flex flex-col items-center justify-center gap-2.5">
                  <NeoDottedLoader size={34} />
                  <span className="text-xs text-cyan-200 font-semibold">Resolving HD Video Stream...</span>
                </div>
              )}

              {/* Video Mode Switchers Overlay */}
              <div className="absolute top-3 right-3 flex items-center gap-1 p-1 rounded-full nt-recessed text-xs">
                <button
                  onClick={() => setVideoMode('video')}
                  className={`px-3 py-1 rounded-full cursor-pointer font-bold ${
                    videoMode === 'video' ? 'nt-pill-active' : 'text-slate-300 hover:text-white'
                  }`}
                  title="Show HD Video"
                >
                  <Tv className="w-3.5 h-3.5 inline mr-1" /> Video
                </button>
                <button
                  onClick={() => setVideoMode('visualizer')}
                  className={`px-3 py-1 rounded-full cursor-pointer font-bold ${
                    videoMode === 'visualizer' ? 'nt-pill-active' : 'text-slate-300 hover:text-white'
                  }`}
                  title="Show Spectrum Bars Visualizer"
                >
                  <Waves className="w-3.5 h-3.5 inline mr-1" /> Spectrum
                </button>
                <button
                  onClick={() => setVideoMode('hidden')}
                  className={`px-3 py-1 rounded-full cursor-pointer font-bold ${
                    videoMode === 'hidden' ? 'nt-pill-active' : 'text-slate-300 hover:text-white'
                  }`}
                  title="Audio Only Mode"
                >
                  Artwork
                </button>
              </div>
            </div>

            {/* Track Info & Up Next Sidebar */}
            <div className="lg:col-span-5 flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-white line-clamp-2">
                      {currentTrack.title}
                    </h3>
                    <p className="text-xs text-cyan-300 font-semibold mt-0.5">{currentTrack.channel}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                      {formatViews(currentTrack.viewCount)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* Vibe Radio Button */}
                    <button
                      onClick={() => {
                        vibeRadioService.startVibeRadio({
                          id: currentTrack.id,
                          title: currentTrack.title,
                          artist: currentTrack.channel,
                          isYouTube: true,
                        });
                      }}
                      className="p-2 rounded-full nt-pill-active cursor-pointer"
                      title="Start Vibe Radio: Queues 12 matching tracks"
                    >
                      <Radio className="w-4 h-4" />
                    </button>

                    {/* Synced Lyrics Toggle Button */}
                    <button
                      onClick={() => useLyricsStore.getState().toggleLyricsPanel()}
                      className={`p-2 rounded-full cursor-pointer ${
                        showLyricsPanel
                          ? 'nt-pill-active'
                          : 'nt-pill'
                      }`}
                      title="Toggle Live Synced Lyrics"
                    >
                      <Mic2 className="w-4 h-4" />
                    </button>

                    {/* Ambient Cinema Lounge Button */}
                    {onOpenCinema && (
                      <button
                        onClick={onOpenCinema}
                        className="p-2 rounded-full nt-pill cursor-pointer"
                        title="Fullscreen Ambient Cinema Lounge"
                      >
                        <Tv className="w-4 h-4 text-[#315efb]" />
                      </button>
                    )}

                    {/* Download Offline Button */}
                    <button
                      onClick={() => downloadTrack(currentTrack)}
                      disabled={downloadingIds.has(currentTrack.id) || offlineTracks.some((o) => o.videoId === currentTrack.id)}
                      className="p-2 rounded-full nt-pill cursor-pointer disabled:opacity-50"
                      title={
                        offlineTracks.some((o) => o.videoId === currentTrack.id)
                          ? 'Downloaded for Offline Playback'
                          : downloadingIds.has(currentTrack.id)
                          ? 'Downloading High-Quality Audio...'
                          : 'Download Audio for Offline Playback'
                      }
                    >
                      {offlineTracks.some((o) => o.videoId === currentTrack.id) ? (
                        <Check className="w-4 h-4 text-emerald-600" />
                      ) : downloadingIds.has(currentTrack.id) ? (
                        <Loader2 className="w-4 h-4 text-[#315efb] animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                    </button>

                    {/* Add to Local Playlist */}
                    <button
                      onClick={() => handleAddToPlaylist(currentTrack)}
                      className="p-2 rounded-full nt-pill cursor-pointer shrink-0"
                      title="Add to Local Studio Playlist"
                    >
                      {addedIds.has(currentTrack.id) ? (
                        <Check className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <ListPlus className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 mt-3">
                  <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 text-[10px] font-bold flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#2ee6ff] animate-ping" />
                    LIVE 3D DSP
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full nt-recessed text-slate-200 text-[10px] font-semibold">
                    OPUS 48kHz
                  </span>
                </div>

                {/* Interactive Clickable Chapters Row */}
                {chapters && chapters.length > 0 && (
                  <div className="space-y-1.5 border-t border-white/10 pt-3 mt-3">
                    <div className="text-[11px] font-bold text-slate-300 uppercase tracking-wider flex items-center justify-between">
                      <span>Chapters ({chapters.length})</span>
                      {currentChapter && <span className="text-cyan-300 font-normal">Active: {currentChapter}</span>}
                    </div>
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
                      {chapters.map((chap, idx) => (
                        <button
                          key={idx}
                          onClick={() => seekToChapter(chap.start)}
                          className={`px-3 py-1 rounded-full text-[10px] whitespace-nowrap cursor-pointer flex items-center gap-1.5 font-semibold ${
                            currentChapter === chap.title
                              ? 'nt-pill-active'
                              : 'nt-chip-dark'
                          }`}
                        >
                          <span className={currentChapter === chap.title ? 'text-cyan-100' : 'text-[#2ee6ff]'}>{chap.startStr}</span>
                          <span>{chap.title}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Up Next Autoplay Queue */}
              <div className="space-y-2 border-t border-white/10 pt-3">
                <div className="text-[11px] font-bold text-slate-300 uppercase tracking-wider flex items-center justify-between">
                  <span>Up Next (Continuous Autoplay)</span>
                  <span className="text-[10px] text-cyan-300 tabular-nums">{upNext.length} in queue</span>
                </div>
                <div className="space-y-1.5 max-h-44 overflow-y-auto scrollbar-thin pr-1">
                  {upNext.slice(0, 4).map((item) => (
                    <div
                      key={item.id}
                      onClick={() => playTrack(item)}
                      onMouseEnter={() => handleTrackHover(item.id)}
                      onMouseLeave={() => handleTrackHoverLeave(item.id)}
                      className="flex items-center gap-2.5 p-2 nt-recessed hover:border-cyan-400/40 cursor-pointer transition-colors group"
                    >
                      <img
                        src={item.thumbnail}
                        alt={item.title}
                        className="w-12 h-8 rounded-lg object-cover shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-[11px] font-semibold text-white truncate group-hover:text-cyan-200">
                          {item.title}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {item.channel}
                        </div>
                      </div>
                      <span className="text-[10px] text-slate-400 tabular-nums">{item.durationStr}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Player Transport Bar */}
          <div className="space-y-3 border-t border-white/10 pt-3">
            {/* Seek Slider (Isolated 60FPS Memoized Leaf) */}
            <YouTubePlayerSeekBar />

            {/* Transport Controls */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <button
                  onClick={prevTrack}
                  className="p-2.5 rounded-full nt-pill cursor-pointer"
                  title="Previous Song"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                <button
                  onClick={togglePlay}
                  className="p-3.5 rounded-full nt-pill-active cursor-pointer"
                  title={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
                </button>
                <button
                  onClick={nextTrack}
                  className="p-2.5 rounded-full nt-pill cursor-pointer"
                  title="Next Song"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-3">
                <a
                  href={currentTrack.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-slate-300 hover:text-cyan-300 flex items-center gap-1 font-medium"
                >
                  <span>Open in YouTube</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Video / Offline Grid Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-white flex items-center gap-2 uppercase tracking-wider">
            <span>
              {category === 'offline'
                ? 'Downloaded Offline Tracks'
                : query
                ? `Search Results for "${query}"`
                : `${CATEGORIES.find((c) => c.id === category)?.label || 'Trending'} Mixes`}
            </span>
            {loading && <NeoDottedLoader size={18} label="Loading..." />}
          </h3>
          <span className="text-xs text-slate-300 tabular-nums">
            {category === 'offline' ? `${offlineTracks.length} tracks offline` : `${tracks.length} videos found`}
          </span>
        </div>

        {category === 'offline' ? (
          offlineTracks.length === 0 ? (
            <div className="p-8 nt-shell text-center space-y-3">
              <FolderDown className="w-10 h-10 text-cyan-300 mx-auto" />
              <div className="text-white font-bold text-sm">No Downloaded Songs Yet</div>
              <p className="text-xs text-slate-300 max-w-md mx-auto">
                Click the download icon on any song or in the bottom player bar to save audio for offline listening.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {offlineTracks.map((item) => (
                <div
                  key={item.id}
                  className="group nt-card-dark overflow-hidden flex flex-col justify-between transition-transform duration-200 hover:-translate-y-0.5"
                >
                  <div
                    className="relative aspect-video overflow-hidden bg-slate-900 cursor-pointer"
                    onClick={() => playOfflineTrack(item)}
                  >
                    <img
                      src={item.thumbnail}
                      alt={item.title}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-emerald-950/90 border border-emerald-400/40 text-[10px] font-bold text-emerald-300">
                      OFFLINE
                    </span>
                    <div className="absolute inset-0 bg-slate-950/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <div className="w-12 h-12 rounded-full nt-pill-emerald flex items-center justify-center shadow-xl transform scale-90 group-hover:scale-100 transition-transform">
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      </div>
                    </div>
                  </div>

                  <div className="p-3.5 space-y-2 flex-1 flex flex-col justify-between">
                    <div>
                      <h4
                        className="text-xs font-bold text-white line-clamp-2 cursor-pointer hover:text-cyan-300 transition-colors"
                        onClick={() => playOfflineTrack(item)}
                        title={item.title}
                      >
                        {item.title}
                      </h4>
                      <p className="text-[11px] text-slate-300 mt-1 truncate">{item.artist}</p>
                      <p className="text-[10px] text-slate-400 tabular-nums">
                        {item.sizeBytes ? `${(item.sizeBytes / (1024 * 1024)).toFixed(1)} MB` : 'Direct Lossless'}
                      </p>
                    </div>

                    <div className="pt-2 flex items-center justify-between border-t border-white/10">
                      <button
                        onClick={() => playOfflineTrack(item)}
                        className="px-3 py-1 rounded-full nt-pill-emerald text-[10.5px] font-bold cursor-pointer flex items-center gap-1"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Play Offline</span>
                      </button>

                      <button
                        onClick={() => deleteOfflineTrack(item.id)}
                        className="p-1.5 rounded-full nt-chip-dark text-rose-300 hover:text-rose-200 cursor-pointer"
                        title="Delete from Offline Storage"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : loading && tracks.length === 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {[...Array(8)].map((_, i) => (
              <div key={i} className="aspect-video nt-card-dark animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {tracks.map((track) => {
              const isCurrent = currentTrack?.id === track.id;
              const isDownloaded = offlineTracks.some((o) => o.videoId === track.id);
              const isDownloading = downloadingIds.has(track.id);

              return (
                <div
                  key={track.id}
                  onMouseEnter={() => handleTrackHover(track.id)}
                  onMouseLeave={() => handleTrackHoverLeave(track.id)}
                  className={`group nt-card-dark overflow-hidden transition-transform duration-200 hover:-translate-y-0.5 flex flex-col justify-between ${
                    isCurrent ? 'nt-cyan-ring' : ''
                  }`}
                >
                  {/* Thumbnail Container */}
                  <div className="relative aspect-video overflow-hidden bg-slate-900 cursor-pointer" onClick={() => playTrack(track)}>
                    <img
                      src={track.thumbnail}
                      alt={track.title}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />

                    {/* Duration badge */}
                    <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-slate-950/85 text-[10px] font-bold text-white tabular-nums">
                      {track.durationStr}
                    </span>

                    {/* Play Overlay */}
                    <div className="absolute inset-0 bg-slate-950/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <div className="w-12 h-12 rounded-full nt-pill-active flex items-center justify-center shadow-xl transform scale-90 group-hover:scale-100 transition-transform">
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      </div>
                    </div>
                  </div>

                  {/* Metadata */}
                  <div className="p-3.5 space-y-2 flex-1 flex flex-col justify-between">
                    <div>
                      <h4
                        className="text-xs font-bold text-white line-clamp-2 cursor-pointer hover:text-cyan-300 transition-colors"
                        onClick={() => playTrack(track)}
                        title={track.title}
                      >
                        {track.title}
                      </h4>
                      <p className="text-[11px] text-slate-300 mt-1 truncate">{track.channel}</p>
                      <p className="text-[10px] text-slate-400 tabular-nums">{formatViews(track.viewCount)}</p>
                    </div>

                    <div className="pt-2 flex items-center justify-between border-t border-white/10">
                      <button
                        onClick={() => playTrack(track)}
                        className={`px-3 py-1 rounded-full text-[10.5px] font-bold cursor-pointer flex items-center gap-1 ${
                          isCurrent ? 'nt-pill-active' : 'nt-pill'
                        }`}
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Play in 3D</span>
                      </button>

                      <div className="flex items-center gap-1.5">
                        {/* 1-Click Download button */}
                        <button
                          onClick={() => downloadTrack(track)}
                          disabled={isDownloading || isDownloaded}
                          className="p-1.5 rounded-full nt-chip-dark cursor-pointer disabled:opacity-50"
                          title={
                            isDownloaded
                              ? 'Downloaded for Offline Playback'
                              : isDownloading
                              ? 'Downloading...'
                              : 'Download Audio'
                          }
                        >
                          {isDownloaded ? (
                            <Check className="w-3.5 h-3.5 text-emerald-300" />
                          ) : isDownloading ? (
                            <Loader2 className="w-3.5 h-3.5 text-cyan-300 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <button
                          onClick={() => handleAddToPlaylist(track)}
                          className="p-1.5 rounded-full nt-chip-dark cursor-pointer"
                          title="Add to Local Playlist"
                        >
                          {addedIds.has(track.id) ? (
                            <Check className="w-3.5 h-3.5 text-emerald-300" />
                          ) : (
                            <ListPlus className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      </div>
    </div>
  );
};
