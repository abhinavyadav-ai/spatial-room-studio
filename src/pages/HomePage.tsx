import React, { useEffect } from 'react';
import {
  Play,
  Pause,
  Radio,
  Sparkles,
  Waves,
  Sliders,
  Box,
  Layers,
  Wand2,
  Disc3,
  ChevronRight,
  TrendingUp,
  MoreHorizontal,
} from 'lucide-react';
import { useAudioStore } from '../stores/audioStore';
import { useYouTubeStore } from '../stores/youtubeStore';
import { useUnifiedTrackStore } from '../stores/unifiedTrackStore';
import { vibeRadioService } from '../services/vibeRadioService';
import { VibeAutoDjStrip } from '../components/VibeAutoDjStrip';
import { youtubeClient, type YouTubeTrack } from '../services/youtubeClient';
import {
  getTrackThumbnail,
  handleThumbnailError,
  DEFAULT_TRACK_THUMBNAIL,
} from '../utils/getTrackThumbnail';

interface HomePageProps {
  onNavigate: (page: string) => void;
}

interface UnifiedPlaylistItem {
  id: string;
  index: number;
  title: string;
  artist: string;
  album: string;
  durationStr: string;
  coverArtUrl?: string;
  isCurrent: boolean;
  isYt: boolean;
  rawLocalIdx?: number;
  rawYtItem?: YouTubeTrack;
}

interface PlaylistCardData {
  id: string;
  title: string;
  subtitle: string;
  trackCount: string;
  bgGradient: string;
  coverImg?: string;
  preset?: 'SPATIAL MUSIC' | 'DEEP BASS' | 'VOCAL' | 'BALANCED';
}

export const HomePage: React.FC<HomePageProps> = React.memo(({ onNavigate }) => {
  // Audio Store Selectors
  const playlist = useAudioStore((s) => s.playlist);
  const currentTrackIndex = useAudioStore((s) => s.currentTrackIndex);
  const isLocalPlaying = useAudioStore((s) => s.isPlaying);
  const toggleLocalPlay = useAudioStore((s) => s.togglePlay);
  const playTrackAtIndex = useAudioStore((s) => s.playTrackAtIndex);
  const applyMasterPreset = useAudioStore((s) => s.applyMasterPreset);

  // YouTube Store Selectors
  const ytTracks = useYouTubeStore((s) => s.tracks);
  const currentYtTrack = useYouTubeStore((s) => s.currentTrack);
  const isYtPlaying = useYouTubeStore((s) => s.isPlaying);
  const playYtTrack = useYouTubeStore((s) => s.playTrack);
  const toggleYtPlay = useYouTubeStore((s) => s.togglePlay);
  const initYt = useYouTubeStore((s) => s.init);

  // Unified Track Store Selectors
  const unifiedTrack = useUnifiedTrackStore((s) => s.activeTrack);
  const isUnifiedPlaying = useUnifiedTrackStore((s) => s.isPlaying);

  useEffect(() => {
    // Non-blocking background sync for fresh trending
    initYt();
  }, [initYt]);

  // Silently prefetch the top 4 visible Trending tracks (concurrency = 1, polite delay)
  useEffect(() => {
    if (!ytTracks || ytTracks.length === 0) return;
    const top4 = ytTracks.slice(0, 4);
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
  }, [ytTracks]);

  const activeTrack = unifiedTrack || currentYtTrack || playlist[currentTrackIndex] || null;
  const isPlaying = unifiedTrack ? isUnifiedPlaying : (activeTrack ? (currentYtTrack ? isYtPlaying : isLocalPlaying) : false);

  const ytCandidate = currentYtTrack || (ytTracks.length > 0 ? ytTracks[0] : null);
  const localCandidate = playlist.length > 0 ? playlist[0] : null;

  const heroTitle = currentYtTrack
    ? currentYtTrack.title
    : ytCandidate
    ? ytCandidate.title
    : localCandidate
    ? localCandidate.title
    : 'Starboy (Spatial 8D Master)';

  const heroArtist = currentYtTrack
    ? currentYtTrack.channel
    : ytCandidate
    ? ytCandidate.channel
    : localCandidate
    ? localCandidate.artist
    : 'The Weeknd • Spatial Room Studio';

  const heroCandidate = currentYtTrack || ytCandidate || localCandidate;
  const heroThumbnail = getTrackThumbnail(heroCandidate);

  const handleHeroPlay = () => {
    if (currentYtTrack) {
      toggleYtPlay();
    } else if (playlist.length > 0 && currentTrackIndex >= 0) {
      toggleLocalPlay();
    } else if (ytTracks.length > 0) {
      playYtTrack(ytTracks[0]);
    } else if (playlist.length > 0) {
      playTrackAtIndex(0);
    }
  };

  const handleHeroVibeRadio = () => {
    if (currentYtTrack) {
      vibeRadioService.startVibeRadio({
        id: currentYtTrack.id,
        title: currentYtTrack.title,
        artist: currentYtTrack.channel,
        isYouTube: true,
      });
    } else if (ytCandidate) {
      vibeRadioService.startVibeRadio({
        id: ytCandidate.id,
        title: ytCandidate.title,
        artist: ytCandidate.channel,
        isYouTube: true,
      });
    } else if (localCandidate) {
      vibeRadioService.startVibeRadio({
        id: localCandidate.id,
        title: localCandidate.title,
        artist: localCandidate.artist,
        isYouTube: false,
      });
    }
  };

  function formatDuration(sec: number): string {
    if (!sec || isNaN(sec)) return '3:45';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  // Compile unified playlist items for the numbered Trending list
  const unifiedPlaylist: UnifiedPlaylistItem[] = React.useMemo(() => {
    if (playlist.length > 0) {
      return playlist.map((item, idx) => ({
        id: item.id,
        index: idx + 1,
        title: item.title,
        artist: item.artist,
        album: item.album || 'Local Studio Lossless',
        durationStr: formatDuration(item.duration),
        coverArtUrl: item.coverArtUrl,
        isCurrent: !currentYtTrack && currentTrackIndex === idx,
        isYt: false,
        rawLocalIdx: idx,
      }));
    }
    return ytTracks.slice(0, 8).map((item, idx) => ({
      id: item.id,
      index: idx + 1,
      title: item.title,
      artist: item.channel,
      album: 'YouTube HD Stream (Opus 160kbps)',
      durationStr: item.durationStr || formatDuration(item.duration),
      coverArtUrl: item.thumbnail,
      isCurrent: currentYtTrack?.id === item.id,
      isYt: true,
      rawYtItem: item,
    }));
  }, [playlist, ytTracks, currentYtTrack, currentTrackIndex]);

  const handleSelectRow = (row: UnifiedPlaylistItem) => {
    if (row.isYt && row.rawYtItem) {
      playYtTrack(row.rawYtItem);
    } else if (typeof row.rawLocalIdx === 'number') {
      playTrackAtIndex(row.rawLocalIdx);
    }
  };

  // 4 Square Curated Playlist Cards
  const playlistCards: PlaylistCardData[] = [
    {
      id: 'global-top',
      title: 'Global Top Hits',
      subtitle: 'Worldwide viral sensation',
      trackCount: '50 tracks',
      bgGradient: 'from-[#ff4f6d] via-[#b83b8a] to-[#5a2ea6]',
      coverImg: getTrackThumbnail(ytTracks[0] || playlist[0]),
      preset: 'BALANCED',
    },
    {
      id: 'spatial-8d',
      title: 'Spatial 8D Experience',
      subtitle: '360° Orbital Soundstage',
      trackCount: '25 tracks',
      bgGradient: 'from-[#7c4dff] via-[#4f46e5] to-[#1e1b4b]',
      coverImg: getTrackThumbnail(ytTracks[1] || playlist[1]),
      preset: 'SPATIAL MUSIC',
    },
    {
      id: 'deep-bass',
      title: 'Deep Bass & Lo-Fi',
      subtitle: 'Sub-bass tuned beats',
      trackCount: '32 tracks',
      bgGradient: 'from-[#0ea5e9] via-[#2563eb] to-[#1e1b4b]',
      coverImg: getTrackThumbnail(ytTracks[2] || playlist[2]),
      preset: 'DEEP BASS',
    },
    {
      id: 'vocal-master',
      title: 'Acoustic & Vocal',
      subtitle: 'Audiophile vocal presence',
      trackCount: '28 tracks',
      bgGradient: 'from-[#ec4899] via-[#f43f5e] to-[#831843]',
      coverImg: getTrackThumbnail(ytTracks[3] || playlist[3]),
      preset: 'VOCAL',
    },
  ];

  const handlePlayPlaylistCard = (card: PlaylistCardData, index = 0) => {
    if (card.preset) {
      applyMasterPreset(card.preset);
    }
    if (ytTracks.length > index) {
      playYtTrack(ytTracks[index]);
    } else if (playlist.length > index) {
      playTrackAtIndex(index);
    } else if (ytTracks.length > 0) {
      playYtTrack(ytTracks[0]);
    } else if (playlist.length > 0) {
      playTrackAtIndex(0);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-5 space-y-7 custom-scrollbar text-white select-none">
      {/* 1. HERO BANNER: Trending Now with Ambient Blend */}
      <section className="space-y-3">
        <div className="relative rounded-[24px] bg-gradient-to-r from-[#24144e] via-[#2d185e] to-[#1c0e3a] border border-white/10 overflow-hidden min-h-[190px] shadow-2xl flex flex-col justify-between p-6 sm:p-7 group">
          {/* Subtle Ambient Artwork Blend */}
          {heroThumbnail && (
            <img
              src={heroThumbnail}
              alt={heroTitle}
              fetchPriority="high"
              decoding="async"
              loading="eager"
              referrerPolicy="no-referrer"
              onError={handleThumbnailError}
              className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none group-hover:scale-105 transition-transform duration-700"
            />
          )}

          {/* Ambient Right Artwork / Neon Visual Glow */}
          <div className="absolute right-0 top-0 bottom-0 w-1/2 pointer-events-none overflow-hidden">
            <div className="absolute -right-16 -top-16 w-80 h-80 rounded-full bg-gradient-to-br from-[#ff4f6d]/35 via-[#7c4dff]/30 to-[#2ee59d]/20 blur-3xl" />
          </div>

          {/* Top Kicker & Live Telemetry Badge */}
          <div className="flex items-center justify-between relative z-10">
            <span className="text-[10px] font-mono font-bold tracking-widest text-[#ff4f6d] uppercase">
              TRENDING NOW
            </span>

            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-full text-[10px] font-mono font-bold bg-[#ff4f6d]/20 text-[#ff4f6d] border border-[#ff4f6d]/30 shadow-sm flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#ff4f6d] animate-ping" />
                96 kHz 24-bit Hi-Res
              </span>
            </div>
          </div>

          {/* Hero 2-Line Headline & Subtitle */}
          <div className="relative z-10 max-w-xl space-y-1 my-3">
            <h1 className="text-2xl sm:text-3xl font-extrabold leading-tight text-white tracking-tight drop-shadow-md line-clamp-2">
              {heroTitle}
            </h1>
            <p className="text-xs text-[#a89ac8] font-medium">
              {heroArtist} • Spatial Room Studio 3D DSP
            </p>
          </div>

          {/* Action Buttons: Play Now CTA + Vibe Radio Glass Pill */}
          <div className="flex items-center gap-3 relative z-10 pt-1">
            <button
              type="button"
              onClick={handleHeroPlay}
              className="bg-[#ff4f6d] hover:bg-[#ff5a6e] text-white font-bold text-xs rounded-full px-7 py-2.5 shadow-lg shadow-[#ff4f6d]/35 transition-all duration-150 hover:scale-[1.03] active:scale-[0.97] flex items-center gap-2 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white ml-0.5" />}
              <span>{isPlaying ? 'Pause' : 'Play Now'}</span>
            </button>

            <button
              type="button"
              onClick={handleHeroVibeRadio}
              className="border border-white/20 bg-white/15 hover:bg-white/22 text-white font-semibold text-xs rounded-full px-7 py-2.5 transition-all duration-150 hover:scale-[1.02] active:scale-[0.98] flex items-center gap-2 cursor-pointer"
            >
              <Radio className="w-3.5 h-3.5 text-[#2ee59d]" />
              <span>Vibe Radio</span>
            </button>
          </div>
        </div>
      </section>

      {/* 1.5 VIBE AUTO DJ MOOD STRIP */}
      <VibeAutoDjStrip variant="home" />

      {/* 2. PLAYLIST SECTION: 4 Square Cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-xl font-bold tracking-tight text-white">Playlist</h3>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-white/5 text-[#a89ac8] font-mono border border-white/5">
              4 Featured Mixes
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('discover')}
            className="text-xs font-semibold text-[#a89ac8] hover:text-white transition flex items-center gap-1 cursor-pointer"
          >
            <span>Show all</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* 4 Square Cards Grid */}
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
          {playlistCards.map((card, idx) => (
            <div
              key={card.id}
              onClick={() => handlePlayPlaylistCard(card, idx)}
              className="aspect-square rounded-[20px] bg-[#1e123c] border border-white/[0.08] overflow-hidden relative group cursor-pointer shadow-lg hover:border-white/25 transition-all duration-300 hover:translate-y-[-2px]"
            >
              {/* Background Artwork */}
              <img
                src={card.coverImg || DEFAULT_TRACK_THUMBNAIL}
                alt={card.title}
                className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                decoding="async"
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={handleThumbnailError}
              />

              {/* Subtle Dark Gradient Overlay */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent pointer-events-none" />

              {/* Bottom Scrim Bar with Title, Track Count & White Circular Play Button */}
              <div className="absolute bottom-0 inset-x-0 p-3 bg-black/80 border-t border-white/10 flex items-center justify-between z-10">
                <div className="min-w-0 pr-2">
                  <div className="text-xs font-bold text-white truncate" title={card.title}>
                    {card.title}
                  </div>
                  <div className="text-[10px] text-[#a89ac8] truncate">
                    {card.trackCount}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePlayPlaylistCard(card, idx);
                  }}
                  className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center shadow-lg group-hover:scale-110 active:scale-95 transition-transform shrink-0 cursor-pointer"
                  title={`Play ${card.title}`}
                >
                  <Play className="w-3.5 h-3.5 fill-black ml-0.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 3. TRENDING SECTION: Numbered Rows (01, 02, 03... or 3-bar equalizer) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
              <span>Trending</span>
              <TrendingUp className="w-5 h-5 text-[#ff4f6d]" />
            </h3>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-white/5 text-[#a89ac8] font-mono border border-white/5">
              {unifiedPlaylist.length} tracks
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate(playlist.length > 0 ? 'local-stems' : 'discover')}
            className="text-xs font-semibold text-[#a89ac8] hover:text-white transition cursor-pointer"
          >
            Show all
          </button>
        </div>

        {/* Numbered Rows Container */}
        <div className="rounded-[20px] bg-[#1e123c]/90 border border-white/[0.08] overflow-hidden divide-y divide-white/[0.04]">
          {unifiedPlaylist.map((row) => (
            <div
              key={row.id}
              onClick={() => handleSelectRow(row)}
              onMouseEnter={() => {
                if (row.isYt && row.id) youtubeClient.prefetchTrackOnHover(row.id);
              }}
              onMouseLeave={() => {
                if (row.isYt && row.id) youtubeClient.cancelHoverPrefetch(row.id);
              }}
              className={`flex items-center justify-between px-4 py-3 transition-colors duration-150 cursor-pointer group track-row-contain ${
                row.isCurrent
                  ? 'bg-white/[0.08] text-white font-semibold'
                  : 'text-gray-300 hover:bg-white/[0.05]'
              }`}
            >
              {/* Left: Numbering/Equalizer + Artwork Thumbnail + Title/Artist */}
              <div className="flex items-center gap-3.5 min-w-0 pr-4 flex-1">
                {/* 2-Digit Number or 3-Bar Equalizer */}
                <div className="w-6 font-mono text-xs text-[#a89ac8] shrink-0 text-center">
                  {row.isCurrent && isPlaying ? (
                    <div className="flex items-end justify-center gap-[2px] h-3.5">
                      <span className="w-[2.5px] h-full bg-white rounded-full eq-bar-1" />
                      <span className="w-[2.5px] h-full bg-white rounded-full eq-bar-2" />
                      <span className="w-[2.5px] h-full bg-white rounded-full eq-bar-3" />
                    </div>
                  ) : (
                    <span>{row.index < 10 ? `0${row.index}` : row.index}</span>
                  )}
                </div>

                {/* 44px Artwork Thumbnail */}
                <img
                  src={getTrackThumbnail(row.rawYtItem || row)}
                  alt={row.title}
                  className="w-11 h-11 rounded-xl object-cover shrink-0 border border-white/10"
                  decoding="async"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={handleThumbnailError}
                />

                {/* Title and Artist */}
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-xs truncate font-bold ${
                      row.isCurrent ? 'text-[#ff4f6d]' : 'text-white'
                    }`}
                  >
                    {row.title}
                  </div>
                  <div className="text-[11px] text-[#a89ac8] truncate mt-0.5">
                    {row.artist}
                  </div>
                </div>
              </div>

              {/* Right: Duration + Circular Play Button + More Icon */}
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono text-[11px] text-[#a89ac8] tabular-nums">
                  {row.durationStr}
                </span>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSelectRow(row);
                  }}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-[#ff4f6d] text-white flex items-center justify-center transition hover:scale-105 active:scale-95 cursor-pointer shadow-sm"
                  title="Play Track"
                >
                  <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (row.isYt && row.rawYtItem) {
                      vibeRadioService.startVibeRadio({
                        id: row.id,
                        title: row.title,
                        artist: row.artist,
                        isYouTube: true,
                      });
                    }
                  }}
                  className="p-1 text-[#a89ac8] hover:text-white transition cursor-pointer"
                  title="More Options / Vibe Radio"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 4. STUDIO ENGINE SHORTCUTS GRID */}
      <section className="space-y-3 pt-2">
        <h3 className="text-base font-bold tracking-tight text-white flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#ff4f6d]" />
          <span>Acoustic Hub & Studio Engines</span>
        </h3>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            {
              id: 'studio',
              title: 'Audio Studio',
              desc: '10-Band & Parametric EQ',
              icon: <Sliders className="w-4 h-4 text-sky-400" />,
              badge: 'DSP',
            },
            {
              id: 'spatial',
              title: 'Spatial & 8D',
              desc: 'Virtual Surround Orbit',
              icon: <Waves className="w-4 h-4 text-[#ff4f6d]" />,
              badge: 'PRO',
            },
            {
              id: 'room-sync',
              title: 'Room & Sync',
              desc: 'Sony + Mivi Dual Sync',
              icon: <Layers className="w-4 h-4 text-[#2ee59d]" />,
              badge: 'WASAPI',
            },
            {
              id: 'ai-calibrate',
              title: 'AI Calibrate',
              desc: 'Auto-Sync & Room EQ',
              icon: <Wand2 className="w-4 h-4 text-purple-400" />,
              badge: 'AI',
            },
            {
              id: 'local-stems',
              title: '4-Stem AI DJ',
              desc: 'Demucs Vocal / Beat Isolation',
              icon: <Disc3 className="w-4 h-4 text-amber-400" />,
              badge: 'STEMS',
            },
            {
              id: 'settings',
              title: 'Audio Devices',
              desc: 'Hardware & Sink Setup',
              icon: <Box className="w-4 h-4 text-indigo-400" />,
              badge: '0ms',
            },
          ].map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => onNavigate(card.id)}
              className="p-3.5 rounded-2xl bg-[#1e123c]/80 border border-white/5 hover:border-white/20 hover:bg-[#25164a] transition-all duration-150 text-left flex flex-col justify-between h-28 group cursor-pointer shadow-lg hover:translate-y-[-2px]"
            >
              <div className="flex items-center justify-between">
                <div className="p-2 rounded-xl bg-white/5 border border-white/10 group-hover:scale-110 transition-transform">
                  {card.icon}
                </div>
                <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-white/5 text-[#a89ac8] border border-white/5">
                  {card.badge}
                </span>
              </div>
              <div>
                <h4 className="text-xs font-bold text-white group-hover:text-[#ff4f6d] transition-colors">
                  {card.title}
                </h4>
                <p className="text-[10px] text-[#a89ac8] truncate">{card.desc}</p>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
});

HomePage.displayName = 'HomePage';
