import React from 'react';
import { Mic2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useLyricsStore } from '../../stores/lyricsStore';

interface FloatingStageLyricsProps {
  onSeek: (seconds: number) => void;
  compact?: boolean;
}

/**
 * Isolated synced lyrics overlay displaying previous, active, and next lines
 * with GPU-only transform/opacity transitions and pauseable zero-gravity float.
 * Re-renders ONLY when the active line index actually changes.
 */
export const FloatingStageLyrics: React.FC<FloatingStageLyricsProps> = React.memo(
  ({ onSeek, compact = false }) => {
    const { currentLyrics, activeLineIndex } = useLyricsStore(
      useShallow((s) => ({
        currentLyrics: s.currentLyrics,
        activeLineIndex: s.activeLineIndex,
      })),
    );
    const lines = currentLyrics?.lines ?? [];

    if (!lines.length) {
      return (
        <div
          className={`flex justify-center pointer-events-none select-none px-4 ${
            compact ? 'mt-2' : 'mt-3'
          }`}
        >
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#16161b] border border-white/10 text-[11px] font-medium text-white/60">
            <Mic2 className="w-3.5 h-3.5 text-white/60" />
            <span>Instrumental or unsynced track</span>
          </div>
        </div>
      );
    }

    const focusIdx = activeLineIndex >= 0 ? activeLineIndex : 0;
    const prevLine = focusIdx > 0 ? lines[focusIdx - 1] : null;
    const activeLine = lines[focusIdx] ?? null;
    const nextLine = focusIdx + 1 < lines.length ? lines[focusIdx + 1] : null;

    return (
      <div
        className={`w-full max-w-[min(84vw,760px)] mx-auto px-4 text-center select-none pointer-events-auto z-30 ${
          compact ? 'mt-2' : 'mt-4'
        }`}
      >
        <div className="flex flex-col items-center justify-center gap-1">
          {/* Previous line */}
          <div
            onClick={() => prevLine && onSeek(prevLine.time)}
            className={`min-h-[1.25rem] max-w-full truncate px-3 text-xs sm:text-sm font-medium text-white/40 ${
              prevLine ? 'opacity-100 cursor-pointer hover:text-white/75' : 'opacity-0 pointer-events-none'
            }`}
          >
            {prevLine?.text || ''}
          </div>

          {/* Active line */}
          {activeLine && (
            <div
              key={`${focusIdx}_${activeLine.time}`}
              onClick={() => onSeek(activeLine.time)}
              className={`max-w-full px-4 py-1 rounded-2xl cursor-pointer font-bold tracking-tight leading-snug text-white ${
                compact ? 'text-base sm:text-xl' : 'text-lg sm:text-2xl'
              }`}
            >
              {activeLine.text}
            </div>
          )}

          {/* Next line */}
          <div
            onClick={() => nextLine && onSeek(nextLine.time)}
            className={`min-h-[1.25rem] max-w-full truncate px-3 text-xs sm:text-sm font-medium text-white/45 ${
              nextLine ? 'opacity-100 cursor-pointer hover:text-white/80' : 'opacity-0 pointer-events-none'
            }`}
          >
            {nextLine?.text || ''}
          </div>
        </div>
      </div>
    );
  },
);

FloatingStageLyrics.displayName = 'FloatingStageLyrics';
