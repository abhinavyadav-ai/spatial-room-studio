import React, { useState, useEffect } from 'react';
import {
  GripHorizontal,
  Lock,
  Unlock,
  Type,
  Eye,
  X,
  Music2,
} from 'lucide-react';
import { useLyricsStore } from '../stores/lyricsStore';

interface LyricsSyncPayload {
  currentLine: string;
  nextLine: string;
  trackTitle: string;
  artistName: string;
  hasLyrics: boolean;
}

export const FloatingLyricsWindow: React.FC = () => {
  const {
    currentLyrics,
    activeLineIndex,
    isFloatingLyricsLocked,
    setFloatingLyricsLocked,
    floatingLyricsOpacity,
    setFloatingLyricsOpacity,
    floatingLyricsFontSize,
    setFloatingLyricsFontSize,
    setFloatingLyricsOpen,
  } = useLyricsStore();

  const [data, setData] = useState<LyricsSyncPayload>({
    currentLine: 'Waiting for music playback...',
    nextLine: '',
    trackTitle: '',
    artistName: '',
    hasLyrics: false,
  });

  const [isHovered, setIsHovered] = useState(false);

  // 1. Electron IPC sync listener
  useEffect(() => {
    if (window.electronAPI?.floatingLyrics?.onLyricsSync) {
      const cleanup = window.electronAPI.floatingLyrics.onLyricsSync((payload) => {
        setData(payload);
      });
      return () => {
        cleanup();
      };
    }
  }, []);

  // 2. In-browser direct store sync (fallback when running in standard browser mode)
  useEffect(() => {
    if (!window.electronAPI?.floatingLyrics) {
      if (currentLyrics && currentLyrics.lines.length > 0) {
        const line = activeLineIndex >= 0 ? currentLyrics.lines[activeLineIndex]?.text || '' : '';
        const next =
          activeLineIndex + 1 < currentLyrics.lines.length
            ? currentLyrics.lines[activeLineIndex + 1]?.text || ''
            : '';
        setData({
          currentLine: line || currentLyrics.title,
          nextLine: next,
          trackTitle: currentLyrics.title,
          artistName: currentLyrics.artist,
          hasLyrics: true,
        });
      }
    }
  }, [currentLyrics, activeLineIndex]);

  const toggleLock = () => {
    const nextLocked = !isFloatingLyricsLocked;
    setFloatingLyricsLocked(nextLocked);
  };

  const cycleOpacity = () => {
    const options = [0.5, 0.75, 0.95];
    const currIdx = options.indexOf(floatingLyricsOpacity);
    const next = options[(currIdx + 1) % options.length];
    setFloatingLyricsOpacity(next);
  };

  const cycleFontSize = () => {
    const sizes: ('sm' | 'md' | 'lg')[] = ['sm', 'md', 'lg'];
    const currIdx = sizes.indexOf(floatingLyricsFontSize);
    const next = sizes[(currIdx + 1) % sizes.length];
    setFloatingLyricsFontSize(next);
  };

  const handleClose = () => {
    setFloatingLyricsOpen(false);
    if (window.electronAPI?.floatingLyrics?.close) {
      window.electronAPI.floatingLyrics.close().catch(() => {});
    }
  };

  const getFontSizeClasses = () => {
    switch (floatingLyricsFontSize) {
      case 'sm':
        return {
          current: 'text-sm sm:text-base font-bold',
          next: 'text-[11px] opacity-60',
        };
      case 'lg':
        return {
          current: 'text-xl sm:text-2xl font-extrabold',
          next: 'text-sm opacity-60',
        };
      case 'md':
      default:
        return {
          current: 'text-base sm:text-lg font-bold',
          next: 'text-xs opacity-60',
        };
    }
  };

  const fontClasses = getFontSizeClasses();

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        opacity: floatingLyricsOpacity,
        // @ts-expect-error - Electron drag region
        WebkitAppRegion: isFloatingLyricsLocked ? 'no-drag' : 'drag',
      }}
      className="w-full h-full flex flex-col justify-between p-3.5 rounded-2xl border border-white/15 bg-[#0c0816]/94 shadow-[0_10px_35px_rgba(0,0,0,0.8)] select-none transition-all group overflow-hidden"
    >
      {/* Top Mini-Toolbar (Visible on hover or when not locked) */}
      <div
        style={{
          // @ts-expect-error - Electron drag region
          WebkitAppRegion: 'no-drag',
        }}
        className={`flex items-center justify-between transition-opacity duration-200 pb-1 border-b border-white/10 ${
          isHovered || !isFloatingLyricsLocked ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="flex items-center gap-2 text-cyan-400 font-mono text-[10px]">
          <Music2 className="w-3.5 h-3.5" />
          <span className="font-bold truncate max-w-[280px]">
            {data.trackTitle ? `${data.trackTitle} - ${data.artistName}` : 'Floating Desktop Lyrics'}
          </span>
        </div>

        {/* Toolbar Buttons */}
        <div className="flex items-center gap-1">
          {/* Drag Handle Indicator */}
          {!isFloatingLyricsLocked && (
            <div
              className="p-1 text-slate-500 cursor-move"
              title="Drag to reposition anywhere on your desktop"
            >
              <GripHorizontal className="w-3.5 h-3.5" />
            </div>
          )}

          {/* Lock / Click-Through Toggle */}
          <button
            onClick={toggleLock}
            className={`p-1 rounded cursor-pointer transition-colors ${
              isFloatingLyricsLocked
                ? 'text-amber-400 bg-amber-500/20'
                : 'text-slate-400 hover:text-white hover:bg-white/10'
            }`}
            title={
              isFloatingLyricsLocked
                ? 'Locked (Click-Through Mode active: clicks pass through to your game/app)'
                : 'Unlocked (Click to enable Click-Through mode)'
            }
          >
            {isFloatingLyricsLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
          </button>

          {/* Font Size Cycle */}
          <button
            onClick={cycleFontSize}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer flex items-center text-[10px] font-mono"
            title={`Font Size: ${floatingLyricsFontSize.toUpperCase()} (Click to cycle)`}
          >
            <Type className="w-3 h-3 mr-0.5" />
            <span>{floatingLyricsFontSize.toUpperCase()}</span>
          </button>

          {/* Opacity Cycle */}
          <button
            onClick={cycleOpacity}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer flex items-center text-[10px] font-mono"
            title={`Opacity: ${Math.round(floatingLyricsOpacity * 100)}% (Click to cycle)`}
          >
            <Eye className="w-3 h-3 mr-0.5" />
            <span>{Math.round(floatingLyricsOpacity * 100)}%</span>
          </button>

          {/* Close Window */}
          <button
            onClick={handleClose}
            className="p-1 rounded text-slate-400 hover:text-red-400 hover:bg-red-500/20 cursor-pointer"
            title="Close Floating Lyrics"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Main Dual-Line Lyrics Display */}
      <div className="flex-1 flex flex-col justify-center text-center px-2 py-0.5 leading-snug">
        {/* Active Line */}
        <div
          className={`${fontClasses.current} text-white font-mono tracking-tight text-shadow-[0_0_12px_rgba(6,182,212,0.6)] text-cyan-200 transition-all duration-300 truncate`}
        >
          {data.currentLine || data.trackTitle || '♪ ♪ ♪'}
        </div>

        {/* Upcoming Line */}
        {data.nextLine && (
          <div
            className={`${fontClasses.next} text-slate-400 font-mono tracking-tight transition-all duration-300 truncate mt-0.5`}
          >
            {data.nextLine}
          </div>
        )}
      </div>
    </div>
  );
};
