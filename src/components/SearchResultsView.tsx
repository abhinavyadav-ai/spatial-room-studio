import React, { useState } from 'react';
import {
  Search,
  Play,
  Pause,
  Plus,
  Check,
  ArrowLeft,
  RotateCcw,
  Radio,
  Tv,
} from 'lucide-react';
import { useYouTubeStore } from '../stores/youtubeStore';
import { youtubeClient, type YouTubeTrack } from '../services/youtubeClient';
import { vibeRadioService } from '../services/vibeRadioService';
import {
  getTrackThumbnail,
  handleThumbnailError,
} from '../utils/getTrackThumbnail';

interface SearchResultsViewProps {
  onOpenCinema?: () => void;
}

export const SearchResultsView: React.FC<SearchResultsViewProps> = React.memo(({ onOpenCinema }) => {
  const query = useYouTubeStore((s) => s.query);
  const loading = useYouTubeStore((s) => s.loading);
  const tracks = useYouTubeStore((s) => s.tracks);
  const searchError = useYouTubeStore((s) => s.searchError);
  const search = useYouTubeStore((s) => s.search);
  const clearSearch = useYouTubeStore((s) => s.clearSearch);
  const currentTrack = useYouTubeStore((s) => s.currentTrack);
  const isPlaying = useYouTubeStore((s) => s.isPlaying);
  const playTrack = useYouTubeStore((s) => s.playTrack);
  const togglePlay = useYouTubeStore((s) => s.togglePlay);
  const addToLocalPlaylist = useYouTubeStore((s) => s.addToLocalPlaylist);

  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());

  const handleAddToQueue = (track: YouTubeTrack) => {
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

  const handleTrackClick = (track: YouTubeTrack) => {
    if (currentTrack?.id === track.id) {
      togglePlay();
    } else {
      playTrack(track);
    }
  };

  return (
    <div className="neo-tactile-page flex-1 overflow-y-auto px-6 py-5 custom-scrollbar text-white select-none">
      <div className="space-y-6 max-w-7xl mx-auto pb-24">
      {/* 1. TOP HEADER BAR: Clear Search Back Button + Query Title */}
      <div className="flex items-center justify-between p-5 nt-shell-hero">
        <div className="flex items-center gap-3.5 min-w-0">
          <button
            type="button"
            onClick={clearSearch}
            className="px-4 py-2 rounded-full nt-pill flex items-center gap-1.5 text-xs font-bold cursor-pointer shrink-0"
            title="Clear search and return to previous view"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Clear Search</span>
          </button>

          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight flex items-center gap-2 truncate">
              <span>Search Results for</span>
              <span className="text-[#2ee6ff] truncate">"{query}"</span>
            </h2>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-xs text-slate-300 font-medium tabular-nums">
                {tracks.length} tracks found
              </span>
              <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 font-bold">
                OPUS 96kHz 3D DSP
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenCinema && (
            <button
              type="button"
              onClick={onOpenCinema}
              className="px-3.5 py-2 rounded-full nt-pill flex items-center gap-1.5 text-xs font-bold cursor-pointer"
              title="Fullscreen Ambient Cinema Lounge"
            >
              <Tv className="w-3.5 h-3.5 text-[#315efb]" />
              <span className="hidden sm:inline">Cinema</span>
            </button>
          )}

          {/* Refresh / Retry Button */}
          <button
            type="button"
            onClick={() => search(query)}
            className="p-2.5 rounded-full nt-pill cursor-pointer"
            title="Refresh search results"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#315efb]' : ''}`} />
          </button>
        </div>
      </div>

      {/* 2. LOADING SKELETON */}
      {loading ? (
        <div className="space-y-2.5">
          {[...Array(8)].map((_, i) => (
            <div
              key={i}
              className="h-16 nt-card-dark animate-pulse flex items-center px-4 gap-4"
            >
              <div className="w-6 h-4 bg-white/10 rounded shrink-0" />
              <div className="w-12 h-12 rounded-xl bg-white/10 shrink-0" />
              <div className="flex-1 space-y-2 min-w-0">
                <div className="w-2/3 h-3.5 bg-white/10 rounded" />
                <div className="w-1/3 h-2.5 bg-white/5 rounded" />
              </div>
              <div className="w-12 h-3 bg-white/10 rounded shrink-0" />
              <div className="w-20 h-8 bg-white/10 rounded-full shrink-0" />
            </div>
          ))}
        </div>
      ) : tracks.length === 0 ? (
        /* 3. ZERO RESULTS / ERROR STATE */
        <div className="p-10 nt-shell text-center space-y-4 my-6 max-w-lg mx-auto">
          <div className="w-14 h-14 rounded-2xl nt-recessed flex items-center justify-center mx-auto text-[#2ee6ff]">
            <Search className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-white">
              {searchError || `No results found for "${query}"`}
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Try searching with artist name, song title, or paste a direct YouTube video link.
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => search(query)}
              className="px-6 py-2.5 rounded-full nt-pill-active font-bold text-xs cursor-pointer"
            >
              Retry Search
            </button>
            <button
              type="button"
              onClick={clearSearch}
              className="px-6 py-2.5 rounded-full nt-pill font-bold text-xs cursor-pointer"
            >
              Clear Search
            </button>
          </div>
        </div>
      ) : (
        /* 4. CRISP SEARCH RESULTS LIST */
        <div className="nt-shell overflow-hidden divide-y divide-white/[0.06]">
          {tracks.map((track, idx) => {
            const isCurrent = currentTrack?.id === track.id;
            const isAdded = addedIds.has(track.id);

            return (
              <div
                key={track.id}
                onClick={() => handleTrackClick(track)}
                onMouseEnter={() => youtubeClient.prefetchTrackOnHover(track.id)}
                onMouseLeave={() => youtubeClient.cancelHoverPrefetch(track.id)}
                className={`flex items-center justify-between px-4 py-3 transition-colors duration-150 cursor-pointer group track-row-contain ${
                  isCurrent
                    ? 'bg-cyan-500/10 text-white font-semibold'
                    : 'text-slate-200 hover:bg-white/[0.05]'
                }`}
              >
                {/* Left: Numbering/Equalizer + Artwork Thumbnail + Title/Artist */}
                <div className="flex items-center gap-3.5 min-w-0 pr-4 flex-1">
                  {/* 2-Digit Index or Live 3-Bar Equalizer */}
                  <div className="w-6 text-xs text-slate-400 shrink-0 text-center tabular-nums">
                    {isCurrent && isPlaying ? (
                      <div className="flex items-end justify-center gap-[2px] h-3.5">
                        <span className="w-[2.5px] h-full bg-[#2ee6ff] rounded-full eq-bar-1" />
                        <span className="w-[2.5px] h-full bg-[#2ee6ff] rounded-full eq-bar-2" />
                        <span className="w-[2.5px] h-full bg-[#2ee6ff] rounded-full eq-bar-3" />
                      </div>
                    ) : (
                      <span>{idx + 1 < 10 ? `0${idx + 1}` : idx + 1}</span>
                    )}
                  </div>

                  {/* 48px Crisp Artwork Thumbnail */}
                  <img
                    src={getTrackThumbnail(track)}
                    alt={track.title}
                    className="w-12 h-12 rounded-xl object-cover shrink-0 border border-white/15 shadow-sm group-hover:scale-105 transition-transform"
                    decoding="async"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={handleThumbnailError}
                  />

                  {/* Track Title and Artist */}
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs truncate font-bold ${
                        isCurrent ? 'text-[#2ee6ff]' : 'text-white group-hover:text-cyan-200'
                      }`}
                      title={track.title}
                    >
                      {track.title}
                    </div>
                    <div className="text-[11px] text-slate-300 truncate mt-0.5">
                      {track.channel} • {track.durationStr}
                    </div>
                  </div>
                </div>

                {/* Right Action Controls: Play CTA + Add to Queue + Vibe Radio */}
                <div className="flex items-center gap-2 shrink-0">
                  {/* Working Play / Pause Button */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleTrackClick(track);
                    }}
                    className="px-4 py-1.5 rounded-full nt-pill-active font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    title={isCurrent && isPlaying ? 'Pause Track' : 'Play Track'}
                  >
                    {isCurrent && isPlaying ? (
                      <Pause className="w-3.5 h-3.5 fill-white" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-white ml-0.5" />
                    )}
                    <span>{isCurrent && isPlaying ? 'Pause' : 'Play'}</span>
                  </button>

                  {/* Working Add to Queue Button with Visual Feedback */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAddToQueue(track);
                    }}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                      isAdded
                        ? 'nt-pill-emerald'
                        : 'nt-pill'
                    }`}
                    title={isAdded ? 'Added to Queue' : 'Add to Queue'}
                  >
                    {isAdded ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>{isAdded ? 'Added' : 'Queue'}</span>
                  </button>

                  {/* Vibe Radio Button */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      vibeRadioService.startVibeRadio({
                        id: track.id,
                        title: track.title,
                        artist: track.channel,
                        isYouTube: true,
                      });
                    }}
                    className="p-2 rounded-full nt-chip-dark cursor-pointer"
                    title="Start 12-Track Vibe Radio for this song"
                  >
                    <Radio className="w-3.5 h-3.5 text-[#2ee6ff]" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      </div>
    </div>
  );
});

SearchResultsView.displayName = 'SearchResultsView';
