import { useShallow } from 'zustand/react/shallow';
import React, { useState, useEffect, useCallback } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Repeat,
  Repeat1,
  Shuffle,
  Disc,
  Maximize2,
  ListMusic,
  Mic2,
  Tv,
  Radio,
  Moon,
  CloudRain,
} from 'lucide-react';
import { useAudioStore } from '../../stores/audioStore';
import { useLyricsStore } from '../../stores/lyricsStore';
import { useYouTubeStore } from '../../stores/youtubeStore';
import { useSoundscapeStore } from '../../stores/soundscapeStore';
import { useSleepTimerStore } from '../../stores/sleepTimerStore';
import { audioEngine } from '../../audio/AudioEngine';
import { vibeRadioService } from '../../services/vibeRadioService';
import { useRefSeekBarSync } from '../../utils/uiAudioIsolation';

interface PlayerBottomBarProps {
  onOpenPlayer: () => void;
  onOpenCinema?: () => void;
}

const BottomBarSeekBar: React.FC = React.memo(() => {
  const subscribe = useCallback(
    (schedule: () => void) => useAudioStore.subscribe(schedule),
    []
  );

  const { inputProps, currentLabelRef, durationLabelRef } = useRefSeekBarSync({
    getSnapshot: () => {
      const s = useAudioStore.getState();
      return { currentTime: s.currentTime, duration: s.duration };
    },
    subscribe,
    onSeek: (secs) => useAudioStore.getState().seek(secs),
    fps: 24,
  });

  return (
    <div className="w-full flex items-center gap-2 text-[10px] font-mono text-slate-400">
      <span ref={currentLabelRef} className="w-9 text-right">
        0:00
      </span>
      <input
        type="range"
        min="0"
        max={100}
        step="0.5"
        aria-label="Track Seek Position"
        {...inputProps}
        className="flex-1 accent-cyan-400 cursor-pointer h-1.5 rounded-lg bg-black/40"
      />
      <span ref={durationLabelRef} className="w-9 text-left">
        0:00
      </span>
    </div>
  );
});
BottomBarSeekBar.displayName = 'BottomBarSeekBar';

export const PlayerBottomBar: React.FC<PlayerBottomBarProps> = ({ onOpenPlayer, onOpenCinema }) => {
  const {
    playlist,
    currentTrackIndex,
    isPlaying,
    volume,
    repeatMode,
    isShuffled,
    togglePlay,
    nextTrack,
    prevTrack,
    setVolume,
    setRepeatMode,
    toggleShuffle,
    limiterEnabled,
  } = useAudioStore(
    useShallow((s) => ({
      playlist: s.playlist,
      currentTrackIndex: s.currentTrackIndex,
      isPlaying: s.isPlaying,
      volume: s.volume,
      repeatMode: s.repeatMode,
      isShuffled: s.isShuffled,
      togglePlay: s.togglePlay,
      nextTrack: s.nextTrack,
      prevTrack: s.prevTrack,
      setVolume: s.setVolume,
      setRepeatMode: s.setRepeatMode,
      toggleShuffle: s.toggleShuffle,
      limiterEnabled: s.limiterEnabled,
    }))
  );

  const isSoundscapeActive = useSoundscapeStore((s) => s.isAnyActive);
  const isSleepTimerActive = useSleepTimerStore((s) => s.isActive);
  const showLyricsPanel = useLyricsStore((s) => s.showLyricsPanel);

  const [limiterStatus, setLimiterStatus] = useState({ isLimiting: false, reductionDb: 0 });
  const [prevVolume, setPrevVolume] = useState(volume);

  const currentTrack = playlist[currentTrackIndex];

  // Poll limiter telemetry only when active and value changed
  useEffect(() => {
    if (!limiterEnabled) {
      setLimiterStatus({ isLimiting: false, reductionDb: 0 });
      return;
    }
    const timer = setInterval(() => {
      const status = audioEngine.dynamics.getLimiterReduction();
      setLimiterStatus((prev) => {
        if (prev.isLimiting === status.isLimiting && Math.abs(prev.reductionDb - status.reductionDb) < 0.2) {
          return prev;
        }
        return status;
      });
    }, 250);
    return () => clearInterval(timer);
  }, [limiterEnabled]);

  const handleMuteToggle = () => {
    if (volume > 0) {
      setPrevVolume(volume);
      setVolume(0);
    } else {
      setVolume(prevVolume || 1.0);
    }
  };

  const handleRepeatClick = () => {
    if (repeatMode === 'off') setRepeatMode('all');
    else if (repeatMode === 'all') setRepeatMode('one');
    else setRepeatMode('off');
  };

  return (
    <div
      className="h-18 border-t px-4 flex items-center justify-between select-none z-30 shrink-0 transition-colors"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        backdropFilter: 'blur(var(--glass-blur))',
      }}
    >
      {/* 1. Left: Track Info & Artwork */}
      <div className="flex items-center gap-3 w-1/4 min-w-[200px] truncate">
        {currentTrack ? (
          <>
            <div
              onClick={onOpenPlayer}
              className="w-11 h-11 rounded-lg overflow-hidden shrink-0 border border-white/10 relative group cursor-pointer shadow-md"
              title="Click to open full Music Player & Visualizer"
            >
              {currentTrack.coverArtUrl ? (
                <img
                  src={currentTrack.coverArtUrl}
                  alt={currentTrack.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-slate-800 flex items-center justify-center text-cyan-400">
                  <Disc className={`w-6 h-6 ${isPlaying ? 'animate-spin' : ''}`} style={{ animationDuration: '3s' }} />
                </div>
              )}
              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                <Maximize2 className="w-4 h-4 text-white" />
              </div>
            </div>

            <div className="truncate">
              <div
                onClick={onOpenPlayer}
                className="text-xs font-mono font-bold truncate text-white hover:text-cyan-400 cursor-pointer"
              >
                {currentTrack.title}
              </div>
              <div className="text-[10px] font-mono text-slate-400 truncate">
                {currentTrack.artist} • {currentTrack.album}
              </div>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2.5 text-slate-500">
            <div className="w-10 h-10 rounded-lg bg-black/40 border border-white/5 flex items-center justify-center">
              <Disc className="w-5 h-5 text-slate-600" />
            </div>
            <span className="text-xs font-mono">No audio loaded</span>
          </div>
        )}
      </div>

      {/* 2. Middle: Transport Controls & Scrubber */}
      <div className="flex flex-col items-center gap-1.5 flex-1 max-w-xl px-4">
        {/* Buttons Row */}
        <div className="flex items-center gap-4">
          {/* Shuffle */}
          <button
            onClick={toggleShuffle}
            className={`p-1.5 rounded hover:bg-white/5 transition-colors cursor-pointer ${
              isShuffled ? 'text-cyan-400' : 'text-slate-500 hover:text-slate-300'
            }`}
            title={`Shuffle: ${isShuffled ? 'ON' : 'OFF'}`}
          >
            <Shuffle className="w-3.5 h-3.5" />
          </button>

          {/* Previous Track */}
          <button
            onClick={prevTrack}
            className="p-1.5 rounded hover:bg-white/5 text-slate-300 hover:text-white transition-colors cursor-pointer active:scale-95"
            title="Previous track"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          {/* Large Play/Pause */}
          <button
            onClick={togglePlay}
            className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer active:scale-95 transition-all shadow-md"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--bg-base)',
            }}
            title={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          {/* Next Track */}
          <button
            onClick={nextTrack}
            className="p-1.5 rounded hover:bg-white/5 text-slate-300 hover:text-white transition-colors cursor-pointer active:scale-95"
            title="Next track"
          >
            <SkipForward className="w-4 h-4" />
          </button>

          {/* Repeat */}
          <button
            onClick={handleRepeatClick}
            className={`p-1.5 rounded hover:bg-white/5 transition-colors cursor-pointer ${
              repeatMode !== 'off' ? 'text-cyan-400' : 'text-slate-500 hover:text-slate-300'
            }`}
            title={`Repeat: ${repeatMode.toUpperCase()}`}
          >
            {repeatMode === 'one' ? <Repeat1 className="w-3.5 h-3.5" /> : <Repeat className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Scrubber Bar (isolated 4Hz leaf) */}
        <BottomBarSeekBar />
      </div>

      {/* 3. Right: Volume Fader, Limiter Status & Full Player Toggle */}
      <div className="flex items-center gap-3 w-1/4 min-w-[200px] justify-end">
        {/* Anti-Clip Limiter LED Indicator */}
        <div
          className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[9px] font-mono font-bold transition-all ${
            !limiterEnabled
              ? 'border-slate-800 bg-slate-900/40 text-slate-500'
              : limiterStatus.isLimiting
              ? 'border-amber-500/50 bg-amber-500/20 text-amber-300 shadow-[0_0_8px_rgba(245,158,11,0.4)] animate-pulse'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
          }`}
          title="Studio true-peak limiter status"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              !limiterEnabled
                ? 'bg-slate-600'
                : limiterStatus.isLimiting
                ? 'bg-amber-400'
                : 'bg-emerald-400 shadow-[0_0_5px_#10B981]'
            }`}
          />
          <span>
            {!limiterEnabled
              ? 'LIMITER OFF'
              : limiterStatus.isLimiting
              ? `LIMIT -${limiterStatus.reductionDb}dB`
              : 'LIMITER OK'}
          </span>
        </div>

        {/* Volume Slider */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleMuteToggle}
            className="text-slate-400 hover:text-white cursor-pointer"
            title="Mute / Unmute"
          >
            {volume === 0 ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <input
            type="range"
            min="0"
            max="1.5"
            step="0.02"
            value={volume}
            onChange={(e) => setVolume(parseFloat(e.target.value))}
            className="w-18 accent-cyan-400 cursor-pointer h-1.5 rounded bg-black/40"
            title={`Master Volume: ${Math.round(volume * 100)}%`}
          />
          <span className="text-[10px] font-mono text-cyan-300 w-7 text-right">
            {Math.round(volume * 100)}%
          </span>
        </div>

        {/* Ambient Soundscapes Drawer Toggle */}
        <button
          onClick={() => useSoundscapeStore.getState().toggleOpen()}
          className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
            isSoundscapeActive
              ? 'border-indigo-400 bg-indigo-500/20 text-indigo-300'
              : 'border-white/10 hover:border-indigo-400 text-slate-400 hover:text-indigo-300'
          }`}
          title="Toggle Ambient Soundscapes"
        >
          <CloudRain className="w-4 h-4" />
        </button>

        {/* Gradual Sleep Fade-Out Timer */}
        <button
          onClick={() => useSleepTimerStore.getState().toggleOpen()}
          className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
            isSleepTimerActive
              ? 'border-purple-400 bg-purple-500/20 text-purple-300 animate-pulse'
              : 'border-white/10 hover:border-purple-400 text-slate-400 hover:text-purple-300'
          }`}
          title={
            useSleepTimerStore.getState().isActive
              ? `Sleep Timer: ${useSleepTimerStore.getState().formattedTime}`
              : 'Set Gradual Sleep Fade-Out Timer'
          }
        >
          <Moon className="w-4 h-4" />
        </button>

        {/* One-Click Vibe Radio Button */}
        <button
          onClick={() => {
            const ytT = useYouTubeStore.getState().currentTrack;
            const currentT = ytT
              ? { id: ytT.id, title: ytT.title, artist: ytT.channel, isYouTube: true }
              : currentTrack
              ? { id: currentTrack.id, title: currentTrack.title, artist: currentTrack.artist, isYouTube: false }
              : null;
            if (currentT) {
              vibeRadioService.startVibeRadio(currentT);
            }
          }}
          disabled={!currentTrack && !useYouTubeStore.getState().currentTrack}
          className="p-1.5 rounded-lg border border-white/10 hover:border-cyan-400 text-slate-400 hover:text-cyan-300 disabled:opacity-40 transition-colors cursor-pointer"
          title="Start Vibe Radio (Auto-queues 12 acoustically matched songs)"
        >
          <Radio className="w-4 h-4" />
        </button>

        {/* Live Synced Lyrics Drawer Toggle */}
        <button
          onClick={() => useLyricsStore.getState().toggleLyricsPanel()}
          className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
            showLyricsPanel
              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
              : 'border-white/10 hover:border-cyan-400 text-slate-400 hover:text-cyan-300'
          }`}
          title="Toggle Synced Lyrics Panel"
        >
          <Mic2 className="w-4 h-4" />
        </button>

        {/* Fullscreen Ambient Cinema Lounge Button */}
        {onOpenCinema && (
          <button
            onClick={onOpenCinema}
            className="p-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 transition-colors cursor-pointer"
            title="Open Fullscreen Ambient Cinema Lounge"
          >
            <Tv className="w-4 h-4" />
          </button>
        )}

        {/* Full Player / Playlist Shortcut */}
        <button
          onClick={onOpenPlayer}
          className="p-1.5 rounded-lg border border-white/10 hover:border-cyan-400 hover:text-cyan-300 text-slate-400 transition-colors cursor-pointer"
          title="Open Music Player & Visualizers"
        >
          <ListMusic className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
