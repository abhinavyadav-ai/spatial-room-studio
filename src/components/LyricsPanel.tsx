import React, { useRef, useEffect, useState, useTransition } from 'react';
import {
  Mic2,
  X,
  Sparkles,
  Tv,
  RotateCcw,
  Search,
  ExternalLink,
} from 'lucide-react';
import { useLyricsStore } from '../stores/lyricsStore';
import { useAudioStore } from '../stores/audioStore';
import { useYouTubeStore } from '../stores/youtubeStore';
import { audioEngine } from '../audio/AudioEngine';

interface LyricsPanelProps {
  onClose?: () => void;
  onOpenCinema?: () => void;
  className?: string;
}

export const LyricsPanel: React.FC<LyricsPanelProps> = ({
  onClose,
  onOpenCinema,
  className = '',
}) => {
  const {
    currentLyrics,
    activeLineIndex,
    isLoading,
    error,
    toggleFloatingLyrics,
    isFloatingLyricsOpen,
    loadLyricsForTrack,
  } = useLyricsStore();

  const playlist = useAudioStore((s) => s.playlist);
  const currentTrackIndex = useAudioStore((s) => s.currentTrackIndex);
  const seekAudio = useAudioStore((s) => s.seek);
  const ytTrack = useYouTubeStore((s) => s.currentTrack);
  const seekYT = useYouTubeStore((s) => s.seek);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const isUserScrollingRef = useRef<boolean>(false);
  const scrollTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [showResumeScroll, setShowResumeScroll] = useState(false);

  const [isSearchingManual, setIsSearchingManual] = useState(false);
  const [manualQuery, setManualQuery] = useState('');
  const [, startTransition] = useTransition();

  const activeTrack = ytTrack
    ? { id: ytTrack.id, title: ytTrack.title, artist: ytTrack.channel, duration: ytTrack.duration }
    : playlist[currentTrackIndex]
    ? {
        id: playlist[currentTrackIndex].id,
        title: playlist[currentTrackIndex].title,
        artist: playlist[currentTrackIndex].artist,
        duration: playlist[currentTrackIndex].duration,
      }
    : null;

  // Auto-scroll to active lyric line (Apple Music style)
  useEffect(() => {
    if (isUserScrollingRef.current) return;
    if (activeLineIndex >= 0 && lineRefs.current[activeLineIndex]) {
      lineRefs.current[activeLineIndex]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeLineIndex]);

  // Handle user manual scroll
  const handleScroll = () => {
    isUserScrollingRef.current = true;
    setShowResumeScroll(true);

    if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
    scrollTimeoutRef.current = setTimeout(() => {
      isUserScrollingRef.current = false;
      setShowResumeScroll(false);
    }, 4500);
  };

  const resumeAutoScroll = () => {
    isUserScrollingRef.current = false;
    setShowResumeScroll(false);
    if (activeLineIndex >= 0 && lineRefs.current[activeLineIndex]) {
      lineRefs.current[activeLineIndex]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  };

  const handleLineClick = (timestamp: number) => {
    if (timestamp < 0) return;
    audioEngine.seek(timestamp);
    if (ytTrack) {
      seekYT(timestamp);
    } else {
      seekAudio(timestamp);
    }
    isUserScrollingRef.current = false;
    setShowResumeScroll(false);
  };

  const handleManualSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualQuery.trim()) return;
    startTransition(() => {
      loadLyricsForTrack({
        id: `manual_${Date.now()}`,
        title: manualQuery.trim(),
        artist: '',
      });
      setIsSearchingManual(false);
    });
  };

  return (
    <div
      className={`flex flex-col h-full rounded-2xl border border-white/[0.08] bg-[#150a30]/95 relative select-none overflow-hidden ${className}`}
    >
      {/* Top Header Bar */}
      <div className="p-4 border-b border-white/10 flex items-center justify-between shrink-0 bg-black/30">
        <div className="flex items-center gap-2.5 truncate">
          <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0 shadow-[0_0_10px_rgba(6,182,212,0.3)]">
            <Mic2 className="w-4 h-4" />
          </div>
          <div className="truncate">
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-white">
                Live Synced Lyrics
              </span>
              {currentLyrics?.synced && (
                <span className="px-1.5 py-0.2 rounded text-[8.5px] font-mono font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                  LRC SYNCED
                </span>
              )}
            </div>
            <p className="text-[10px] font-mono text-slate-400 truncate">
              {activeTrack ? `${activeTrack.title} • ${activeTrack.artist}` : 'No track loaded'}
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Manual Search Toggle */}
          <button
            onClick={() => setIsSearchingManual(!isSearchingManual)}
            className="p-1.5 rounded-lg border border-white/10 hover:border-cyan-400 text-slate-400 hover:text-white transition-all cursor-pointer"
            title="Manual Lyrics Search"
          >
            <Search className="w-3.5 h-3.5" />
          </button>

          {/* Floating Window Toggle */}
          <button
            onClick={toggleFloatingLyrics}
            className={`px-2 py-1 rounded-lg border text-xs font-mono font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              isFloatingLyricsOpen
                ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200 shadow-[0_0_8px_rgba(6,182,212,0.3)]'
                : 'border-white/10 bg-black/40 text-slate-400 hover:text-white'
            }`}
            title="Toggle Always-on-Top Floating Desktop Lyrics Bar"
          >
            <ExternalLink className="w-3 h-3" />
            <span className="hidden sm:inline text-[10px]">Floating Bar</span>
          </button>

          {/* Cinema Lounge Button */}
          {onOpenCinema && (
            <button
              onClick={onOpenCinema}
              className="p-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 transition-all cursor-pointer"
              title="Open Fullscreen Ambient Cinema Mode"
            >
              <Tv className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Close Panel Button */}
          {onClose && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg border border-white/10 hover:bg-white/10 text-slate-400 hover:text-white transition-all cursor-pointer"
              title="Close Lyrics Panel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Manual Search Bar (Collapsible) */}
      {isSearchingManual && (
        <form onSubmit={handleManualSearch} className="p-3 border-b border-white/10 bg-black/50 flex gap-2">
          <input
            type="text"
            placeholder="Search song title or artist (e.g. Starboy The Weeknd)..."
            value={manualQuery}
            onChange={(e) => setManualQuery(e.target.value)}
            className="flex-1 bg-black/60 border border-white/15 rounded-xl px-3 py-1.5 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            autoFocus
          />
          <button
            type="submit"
            className="px-3 py-1.5 rounded-xl bg-cyan-500 text-black font-mono font-bold text-xs hover:bg-cyan-400 transition-colors cursor-pointer"
          >
            Search
          </button>
        </form>
      )}

      {/* Main Lyrics Viewport */}
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-6 py-12 space-y-6 text-center relative scroll-smooth"
      >
        {isLoading ? (
          <div className="h-full flex flex-col items-center justify-center space-y-3 text-cyan-400 font-mono">
            <Mic2 className="w-8 h-8 animate-bounce opacity-70" />
            <div className="text-xs">Fetching time-synced lyrics from LRCLib...</div>
          </div>
        ) : error || !currentLyrics || currentLyrics.lines.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center space-y-3 text-slate-400 font-mono text-center p-6">
            <Mic2 className="w-10 h-10 text-slate-600 mb-1" />
            <div className="text-sm font-bold text-white">No Synced Lyrics Available</div>
            <p className="text-xs text-slate-500 max-w-xs">
              {error || 'No matching time-stamped lyrics were found for this audio track.'}
            </p>
            {activeTrack && (
              <button
                onClick={() => loadLyricsForTrack(activeTrack)}
                className="mt-2 px-3 py-1.5 rounded-xl border border-white/15 bg-black/30 hover:border-cyan-400 text-xs font-mono text-slate-300 hover:text-white flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry Fetch</span>
              </button>
            )}
          </div>
        ) : (
          currentLyrics.lines.map((line, idx) => {
            const isActive = idx === activeLineIndex;
            const isPast = activeLineIndex >= 0 && idx < activeLineIndex;

            return (
              <div
                key={`${idx}_${line.time}`}
                ref={(el) => {
                  lineRefs.current[idx] = el;
                }}
                onClick={() => handleLineClick(line.time)}
                className={`py-2 px-4 rounded-xl transition-all duration-300 cursor-pointer ${
                  isActive
                    ? 'text-cyan-200 text-xl sm:text-2xl font-bold scale-[1.04] bg-cyan-950/20 shadow-[0_0_20px_rgba(6,182,212,0.25)]'
                    : isPast
                    ? 'text-slate-400 opacity-60 hover:opacity-95 text-base sm:text-lg font-medium'
                    : 'text-slate-500 opacity-40 hover:opacity-90 text-base sm:text-lg font-medium'
                }`}
              >
                {line.text}
              </div>
            );
          })
        )}
      </div>

      {/* Floating "Resume Auto-Scroll" button when user scrolls manually */}
      {showResumeScroll && currentLyrics?.synced && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20">
          <button
            onClick={resumeAutoScroll}
            className="px-3.5 py-1.5 rounded-full bg-[#0f172a]/92 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-xs font-mono font-bold shadow-[0_0_12px_rgba(6,182,212,0.4)] cursor-pointer flex items-center gap-1.5 animate-fade-in"
          >
            <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
            <span>Resume Auto-Scroll</span>
          </button>
        </div>
      )}
    </div>
  );
};
