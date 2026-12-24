import React, { useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Volume2,
  Volume1,
  VolumeX,
  Mic2,
  CloudRain,
  Moon,
  Heart,
  Download,
  Loader2,
  Check,
} from 'lucide-react';
import { useAudioStore } from '../../stores/audioStore';
import { useYouTubeStore } from '../../stores/youtubeStore';
import { useLyricsStore } from '../../stores/lyricsStore';
import { useSoundscapeStore } from '../../stores/soundscapeStore';
import { useSleepTimerStore } from '../../stores/sleepTimerStore';
import { audioEngine } from '../../audio/AudioEngine';

interface FloatingPlayerDockProps {
  onOpenCinema?: () => void;
}

interface FloatingDockSeekBarProps {
  isPlayingYt: boolean;
}

const FloatingDockSeekBar: React.FC<FloatingDockSeekBarProps> = React.memo(({ isPlayingYt }) => {
  const localTime = useAudioStore((s) => s.currentTime);
  const localDuration = useAudioStore((s) => s.duration);
  const seekLocal = useAudioStore((s) => s.seek);

  const ytTime = useYouTubeStore((s) => s.currentTime);
  const ytDuration = useYouTubeStore((s) => s.duration);
  const ytTrack = useYouTubeStore((s) => s.currentTrack);
  const seekYt = useYouTubeStore((s) => s.seek);
  const chapters = useYouTubeStore((s) => s.chapters);
  const seekToChapter = useYouTubeStore((s) => s.seekToChapter);

  const activeDuration = isPlayingYt ? (ytDuration || ytTrack?.duration || 0) : localDuration;
  const activeCurrentTime = isPlayingYt ? ytTime : localTime;

  const progressPct = activeDuration > 0
    ? Math.min(100, Math.max(0, (activeCurrentTime / activeDuration) * 100))
    : 0;

  const formatTime = (secs: number) => {
    if (isNaN(secs) || secs < 0) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    audioEngine.seek(val);
    if (isPlayingYt) seekYt(val);
    else seekLocal(val);
  };

  return (
    <div className="flex items-center gap-3 w-full">
      <span className="text-xs text-[#9d8ec4] tabular-nums shrink-0">{formatTime(activeCurrentTime)}</span>
      <div className="flex-1 relative flex items-center h-4">
        {/* Rock-solid, reactive seek progress fill bound to progressPct */}
        <div className="absolute inset-x-0 h-1 bg-white/10 rounded-full overflow-hidden pointer-events-none">
          <div
            className="h-full bg-gradient-to-r from-violet-500 to-[#ff4655] origin-left rounded-full transition-all duration-150"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Clickable Chapter Markers */}
        {isPlayingYt && chapters && chapters.length > 0 && activeDuration > 0 && (
          <div className="absolute inset-x-0 h-1 pointer-events-none z-20 flex items-center">
            {chapters.map((chap, i) => {
              const pct = Math.min(100, Math.max(0, (chap.start / activeDuration) * 100));
              return (
                <div
                  key={i}
                  style={{ left: `${pct}%` }}
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 group pointer-events-auto"
                >
                  <button
                    type="button"
                    onClick={() => seekToChapter(chap.start)}
                    className="w-2 h-2 rounded-full bg-white/70 hover:bg-[#ff4655] hover:scale-150 transition-all cursor-pointer shadow-sm border border-black/40"
                    title={`${chap.startStr} - ${chap.title}`}
                  />
                  <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover:flex flex-col items-center z-30 pointer-events-none">
                    <div className="px-2 py-1 rounded bg-[#0f0722]/95 border border-white/20 text-[10px] font-mono text-white whitespace-nowrap shadow-xl">
                      <span className="text-cyan-300 mr-1 font-bold">{chap.startStr}</span>
                      <span>{chap.title}</span>
                    </div>
                    <div className="w-1.5 h-1.5 bg-[#0f0722] rotate-45 border-r border-b border-white/20 -mt-1" />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <input
          type="range"
          min={0}
          max={activeDuration > 0 ? activeDuration : 100}
          step={0.25}
          value={activeCurrentTime}
          onChange={handleSeekChange}
          style={{
            background: `linear-gradient(to right, #ff4655 ${progressPct}%, rgba(255, 255, 255, 0.1) ${progressPct}%)`,
          }}
          className="w-full h-1 bg-transparent rounded-full appearance-none cursor-pointer accent-[#ff4655] transition-all relative z-10"
        />
      </div>
      <span className="text-xs text-[#9d8ec4] tabular-nums shrink-0">{formatTime(activeDuration)}</span>
    </div>
  );
});

FloatingDockSeekBar.displayName = 'FloatingDockSeekBar';

export const FloatingPlayerDock: React.FC<FloatingPlayerDockProps> = React.memo(() => {
  // Atomic Zustand Selectors
  const playlist = useAudioStore((s) => s.playlist);
  const currentTrackIndex = useAudioStore((s) => s.currentTrackIndex);
  const isLocalPlaying = useAudioStore((s) => s.isPlaying);
  const volume = useAudioStore((s) => s.volume);
  const repeatMode = useAudioStore((s) => s.repeatMode);
  const isShuffled = useAudioStore((s) => s.isShuffled);
  const toggleLocalPlay = useAudioStore((s) => s.togglePlay);
  const nextLocalTrack = useAudioStore((s) => s.nextTrack);
  const prevLocalTrack = useAudioStore((s) => s.prevTrack);
  const setVolume = useAudioStore((s) => s.setVolume);
  const setRepeatMode = useAudioStore((s) => s.setRepeatMode);
  const toggleShuffle = useAudioStore((s) => s.toggleShuffle);

  const ytTrack = useYouTubeStore((s) => s.currentTrack);
  const isYtPlaying = useYouTubeStore((s) => s.isPlaying);
  const toggleYtPlay = useYouTubeStore((s) => s.togglePlay);
  const nextYtTrack = useYouTubeStore((s) => s.nextTrack);
  const prevYtTrack = useYouTubeStore((s) => s.prevTrack);

  // Chapters & Offline Download Selectors
  const currentChapter = useYouTubeStore((s) => s.currentChapter);
  const downloadTrack = useYouTubeStore((s) => s.downloadTrack);
  const downloadingIds = useYouTubeStore((s) => s.downloadingIds);
  const offlineTracks = useYouTubeStore((s) => s.offlineTracks);

  const toggleLyricsPanel = useLyricsStore((s) => s.toggleLyricsPanel);
  const showLyricsPanel = useLyricsStore((s) => s.showLyricsPanel);
  const toggleSoundscapes = useSoundscapeStore((s) => s.toggleOpen);
  const isSoundscapeActive = useSoundscapeStore((s) => s.isAnyActive);
  const toggleSleepTimer = useSleepTimerStore((s) => s.toggleOpen);
  const isSleepActive = useSleepTimerStore((s) => s.isActive);
  const sleepRemaining = useSleepTimerStore((s) => s.formattedTime);

  const [isLiked, setIsLiked] = useState<boolean>(false);
  const [prevVolume, setPrevVolume] = useState(volume);

  const isPlayingYt = isLocalPlaying ? false : (isYtPlaying || (!!ytTrack && currentTrackIndex === -1));
  const isPlaying = isPlayingYt ? isYtPlaying : isLocalPlaying;
  const isDownloading = !!ytTrack && downloadingIds.has(ytTrack.id);
  const isDownloaded = !!ytTrack && offlineTracks.some((t) => t.videoId === ytTrack.id);

  const currentLocalTrack = playlist[currentTrackIndex];
  const activeTrack = (isPlayingYt && ytTrack)
    ? {
        title: ytTrack.title,
        artist: ytTrack.channel,
      }
    : currentLocalTrack
    ? {
        title: currentLocalTrack.title,
        artist: currentLocalTrack.artist,
      }
    : null;

  const handleTogglePlay = () => {
    if (isPlayingYt) toggleYtPlay();
    else toggleLocalPlay();
  };

  const handleNext = () => {
    if (isPlayingYt) nextYtTrack();
    else nextLocalTrack();
  };

  const handlePrev = () => {
    if (isPlayingYt) prevYtTrack();
    else prevLocalTrack();
  };

  const handleMuteToggle = () => {
    if (volume > 0) {
      setPrevVolume(volume);
      setVolume(0);
    } else {
      setVolume(prevVolume > 0 ? prevVolume : 1.0);
    }
  };

  const handleRepeatClick = () => {
    if (repeatMode === 'off') setRepeatMode('all');
    else if (repeatMode === 'all') setRepeatMode('one');
    else setRepeatMode('off');
  };

  return (
    <div className="sticky bottom-3 mx-4 z-30 shrink-0 select-none">
      <div className="rounded-[22px] bg-[#190e3a]/96 border border-white/10 px-6 py-3 flex flex-col gap-2.5 shadow-xl text-white">
        {/* Row 1: 3-column CSS Grid (NO absolute positioning, zero overlap) */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
          {/* Left: Single compact dark pill with 4 clean icons only */}
          <div className="flex items-center justify-start gap-3 min-w-0">
            <div className="bg-white/8 rounded-xl px-3 py-1.5 flex items-center gap-3 shrink-0">
              {/* 1. Like */}
              <button
                onClick={() => setIsLiked(!isLiked)}
                className={`transition-colors cursor-pointer ${
                  isLiked ? 'text-pink-400 fill-pink-400' : 'text-[#9d8ec4] hover:text-white'
                }`}
                title={isLiked ? 'Liked' : 'Like'}
              >
                <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
              </button>

              {/* 2. Lyrics */}
              <button
                onClick={toggleLyricsPanel}
                className={`transition-colors cursor-pointer ${
                  showLyricsPanel ? 'text-[#2ee59d]' : 'text-[#9d8ec4] hover:text-white'
                }`}
                title="Synced Lyrics"
              >
                <Mic2 className="w-4 h-4" />
              </button>

              {/* 3. Ambient / Soundscapes */}
              <button
                onClick={toggleSoundscapes}
                className={`transition-colors cursor-pointer ${
                  isSoundscapeActive ? 'text-cyan-400' : 'text-[#9d8ec4] hover:text-white'
                }`}
                title="Ambient Soundscapes"
              >
                <CloudRain className="w-4 h-4" />
              </button>

              {/* 4. Sleep Timer */}
              <button
                onClick={toggleSleepTimer}
                className={`transition-colors cursor-pointer ${
                  isSleepActive ? 'text-indigo-400' : 'text-[#9d8ec4] hover:text-white'
                }`}
                title={isSleepActive ? `Sleep: ${sleepRemaining}` : 'Sleep Timer'}
              >
                <Moon className="w-4 h-4" />
              </button>

              {/* 5. 1-Click Offline Download */}
              {isPlayingYt && ytTrack && (
                <button
                  type="button"
                  onClick={() => downloadTrack(ytTrack)}
                  disabled={isDownloading || isDownloaded}
                  className={`transition-colors cursor-pointer ${
                    isDownloaded
                      ? 'text-emerald-400'
                      : isDownloading
                      ? 'text-cyan-400'
                      : 'text-[#9d8ec4] hover:text-white'
                  }`}
                  title={
                    isDownloaded
                      ? 'Saved for Offline Playback'
                      : isDownloading
                      ? 'Downloading High-Quality Audio...'
                      : 'Download for Offline Playback'
                  }
                >
                  {isDownloaded ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : isDownloading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>

            {/* Subtle now-playing track name for wide screens (gracefully truncating) */}
            {activeTrack?.title && (
              <div className="hidden xl:flex items-center gap-1.5 min-w-0 max-w-[260px] text-xs truncate">
                <span className="font-semibold text-white truncate">{activeTrack.title}</span>
                {isPlayingYt && currentChapter ? (
                  <span
                    className="text-cyan-300 text-[10px] font-mono font-medium truncate shrink-0 px-1.5 py-0.5 rounded bg-white/5 border border-white/10"
                    title={`Chapter: ${currentChapter}`}
                  >
                    § {currentChapter}
                  </span>
                ) : (
                  <span className="text-[#9d8ec4] truncate">• {activeTrack.artist}</span>
                )}
              </div>
            )}
          </div>

          {/* Center: Repeat, Previous, crisp solid white circular Play/Pause button, Next, Shuffle */}
          <div className="flex items-center justify-center gap-4 shrink-0">
            <button
              onClick={handleRepeatClick}
              className={`p-1 rounded-lg transition-colors cursor-pointer ${
                repeatMode !== 'off' ? 'text-[#ff4655]' : 'text-[#9d8ec4] hover:text-white'
              }`}
              title={`Repeat: ${repeatMode}`}
            >
              {repeatMode === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
            </button>

            <button
              onClick={handlePrev}
              className="p-1 text-[#9d8ec4] hover:text-white transition-colors cursor-pointer"
              title="Previous Track"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            {/* Crisp solid white circular Play/Pause button */}
            <button
              onClick={handleTogglePlay}
              className="w-10 h-10 rounded-full bg-white text-[#190e3a] hover:scale-105 transition-transform flex items-center justify-center shadow-md cursor-pointer"
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
            </button>

            <button
              onClick={handleNext}
              className="p-1 text-[#9d8ec4] hover:text-white transition-colors cursor-pointer"
              title="Next Track"
            >
              <SkipForward className="w-4 h-4" />
            </button>

            <button
              onClick={toggleShuffle}
              className={`p-1 rounded-lg transition-colors cursor-pointer ${
                isShuffled ? 'text-[#ff4655]' : 'text-[#9d8ec4] hover:text-white'
              }`}
              title="Shuffle"
            >
              <Shuffle className="w-4 h-4" />
            </button>
          </div>

          {/* Right: Low-volume icon, smooth compact volume slider (w-24), volume percentage, high-volume icon */}
          <div className="flex items-center justify-end gap-2.5">
            <button
              onClick={handleMuteToggle}
              className="text-[#9d8ec4] hover:text-white transition-colors cursor-pointer"
              title={volume === 0 ? 'Unmute' : 'Mute'}
            >
              {volume === 0 ? (
                <VolumeX className="w-4 h-4 text-[#ff4655]" />
              ) : volume > 0.5 ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <Volume1 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={(e) => setVolume(parseFloat(e.target.value))}
              style={{
                background: `linear-gradient(to right, #ffffff ${Math.round(volume * 100)}%, rgba(255, 255, 255, 0.15) ${Math.round(volume * 100)}%)`,
              }}
              className="w-24 h-1 rounded-full appearance-none cursor-pointer accent-white"
            />
            <span className="text-[11px] font-mono text-[#9d8ec4] w-8 text-right tabular-nums select-none">
              {Math.round(volume * 100)}%
            </span>
            <button
              onClick={() => setVolume(1.0)}
              className="text-[#9d8ec4] hover:text-white transition-colors cursor-pointer"
              title="Max Volume (100%)"
            >
              <Volume2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Row 2: Elapsed time + thin full-width seek slider with chapter markers + total time (Isolated 60FPS Memoized Leaf) */}
        <FloatingDockSeekBar isPlayingYt={isPlayingYt} />
      </div>
    </div>
  );
});

FloatingPlayerDock.displayName = 'FloatingPlayerDock';
