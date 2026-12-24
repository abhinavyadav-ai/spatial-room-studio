import React, { useRef, useEffect, useState, useCallback } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Volume2,
  VolumeX,
  Disc,
  Mic2,
  Tv,
  Radio,
  CloudRain,
  Moon,
  Speaker,
} from 'lucide-react';
import { useAudioStore } from '../../stores/audioStore';
import { useYouTubeStore } from '../../stores/youtubeStore';
import { useLyricsStore } from '../../stores/lyricsStore';
import { useSoundscapeStore } from '../../stores/soundscapeStore';
import { useSleepTimerStore } from '../../stores/sleepTimerStore';
import { useDeviceStore } from '../../stores/deviceStore';
import { useMultiSpeakerStore } from '../../stores/multiSpeakerStore';
import { vibeRadioService } from '../../services/vibeRadioService';
import { audioEngine } from '../../audio/AudioEngine';
import { isAppFocused, subscribeAppFocus } from '../../utils/windowFocus';
import { useSettingsStore } from '../../stores/settingsStore';
import { useRefSeekBarSync } from '../../utils/uiAudioIsolation';

interface RightPlayerPanelProps {
  onOpenCinema?: () => void;
}

interface RightPanelSeekBarProps {
  isPlayingYt: boolean;
}

const RightPanelSeekBar: React.FC<RightPanelSeekBarProps> = React.memo(({ isPlayingYt }) => {
  const subscribe = useCallback(
    (schedule: () => void) =>
      isPlayingYt
        ? useYouTubeStore.subscribe(schedule)
        : useAudioStore.subscribe(schedule),
    [isPlayingYt]
  );

  const { inputProps, currentLabelRef, durationLabelRef } = useRefSeekBarSync({
    getSnapshot: () => {
      if (isPlayingYt) {
        const yt = useYouTubeStore.getState();
        return {
          currentTime: yt.currentTime || 0,
          duration: yt.duration || yt.currentTrack?.duration || 0,
        };
      }
      const local = useAudioStore.getState();
      return {
        currentTime: local.currentTime || 0,
        duration: local.duration || 0,
      };
    },
    subscribe,
    onSeek: (sec) => {
      if (isPlayingYt) useYouTubeStore.getState().seek(sec);
      else useAudioStore.getState().seek(sec);
    },
    fps: 24,
  });

  return (
    <div className="space-y-1 py-1">
      <input
        type="range"
        min="0"
        max={100}
        step="0.5"
        aria-label="Track Seek Position"
        {...inputProps}
        className="w-full accent-[#ff4655] cursor-pointer h-1.5 rounded-full bg-white/10"
      />
      <div className="flex items-center justify-between text-[10px] font-mono text-[#8e7fb5]">
        <span ref={currentLabelRef}>0:00</span>
        <span ref={durationLabelRef}>0:00</span>
      </div>
    </div>
  );
});

RightPanelSeekBar.displayName = 'RightPanelSeekBar';

export const RightPlayerPanel: React.FC<RightPlayerPanelProps> = ({ onOpenCinema }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const playlist = useAudioStore((s) => s.playlist);
  const currentTrackIndex = useAudioStore((s) => s.currentTrackIndex);
  const isLocalPlaying = useAudioStore((s) => s.isPlaying);
  const localDuration = useAudioStore((s) => s.duration);
  const volume = useAudioStore((s) => s.volume);
  const repeatMode = useAudioStore((s) => s.repeatMode);
  const isShuffled = useAudioStore((s) => s.isShuffled);
  const toggleLocalPlay = useAudioStore((s) => s.togglePlay);
  const nextLocalTrack = useAudioStore((s) => s.nextTrack);
  const prevLocalTrack = useAudioStore((s) => s.prevTrack);
  const setVolume = useAudioStore((s) => s.setVolume);
  const setRepeatMode = useAudioStore((s) => s.setRepeatMode);
  const toggleShuffle = useAudioStore((s) => s.toggleShuffle);
  const limiterEnabled = useAudioStore((s) => s.limiterEnabled);

  const ytTrack = useYouTubeStore((s) => s.currentTrack);
  const isYtPlaying = useYouTubeStore((s) => s.isPlaying);
  const ytDuration = useYouTubeStore((s) => s.duration);
  const toggleYtPlay = useYouTubeStore((s) => s.togglePlay);
  const nextYtTrack = useYouTubeStore((s) => s.nextTrack);
  const prevYtTrack = useYouTubeStore((s) => s.prevTrack);

  const { toggleLyricsPanel, showLyricsPanel, activeLineIndex, currentLyrics } = useLyricsStore();
  const { toggleOpen: toggleSoundscapes, isAnyActive: isSoundscapeActive } = useSoundscapeStore();
  const { toggleOpen: toggleSleepTimer, isActive: isSleepActive, formattedTime: sleepRemaining } = useSleepTimerStore();
  const { outputs, primaryDeviceId } = useDeviceStore();
  const { isEnabled: isMultiSpeakerEnabled } = useMultiSpeakerStore();

  const [limiterStatus, setLimiterStatus] = useState({ isLimiting: false, reductionDb: 0 });

  // Resolve active track (YouTube track takes precedence if playing, otherwise local playlist track)
  const isPlayingYt = !!ytTrack;
  const activeTrack = isPlayingYt
    ? {
        title: ytTrack.title,
        artist: ytTrack.channel,
        album: 'YouTube HD Opus 160kbps',
        duration: ytDuration || ytTrack.duration,
        coverArtUrl: ytTrack.thumbnail,
        formatTag: 'YouTube Opus HD',
      }
    : playlist[currentTrackIndex]
    ? {
        title: playlist[currentTrackIndex].title,
        artist: playlist[currentTrackIndex].artist,
        album: playlist[currentTrackIndex].album || 'Studio Master',
        duration: localDuration,
        coverArtUrl: playlist[currentTrackIndex].coverArtUrl,
        formatTag: 'Hi-Res Lossless 96kHz',
      }
    : null;

  const isPlaying = isPlayingYt ? isYtPlaying : isLocalPlaying;

  // Poll limiter status with delta check
  useEffect(() => {
    const t = setInterval(() => {
      const status = audioEngine.dynamics.getLimiterReduction();
      setLimiterStatus((prev) => {
        if (prev.isLimiting === status.isLimiting && Math.abs(prev.reductionDb - status.reductionDb) < 0.2) {
          return prev;
        }
        return status;
      });
    }, 250);
    return () => clearInterval(t);
  }, []);

  // 60 FPS real-time mini spectrum visualizer (dormant when stopped, unfocused, hidden, or Direct Safe Mode)
  const directSafeMode = useSettingsStore((s) => s.directSafeMode);
  useEffect(() => {
    if (!isPlaying || directSafeMode) return;

    const cvs = canvasRef.current;
    if (!cvs) return;
    const ctx = cvs.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let disposed = false;
    const freq = new Uint8Array(64);
    const time = new Uint8Array(64);

    const grad = ctx.createLinearGradient(0, 0, 0, cvs.height);
    grad.addColorStop(0, '#ff4655');
    grad.addColorStop(0.5, '#a855f7');
    grad.addColorStop(1, '#2ee59d');

    const canRender = () => !disposed && !document.hidden && isAppFocused();

    const render = () => {
      if (!canRender()) {
        animId = 0;
        return;
      }
      animId = requestAnimationFrame(render);

      audioEngine.getAnalyserData(freq, time);
      ctx.clearRect(0, 0, cvs.width, cvs.height);

      const barWidth = cvs.width / 24;
      ctx.fillStyle = grad;
      for (let i = 0; i < 24; i++) {
        const val = freq[i * 2] / 255;
        const barHeight = Math.max(3, val * (cvs.height - 4));
        const x = i * barWidth;
        const y = cvs.height - barHeight;

        ctx.beginPath();
        ctx.roundRect(x + 1, y, barWidth - 2, barHeight, 2);
        ctx.fill();
      }
    };

    const syncLoop = () => {
      if (canRender() && animId === 0) {
        animId = requestAnimationFrame(render);
      } else if (!canRender() && animId !== 0) {
        cancelAnimationFrame(animId);
        animId = 0;
      }
    };

    const unsubFocus = subscribeAppFocus(syncLoop);
    document.addEventListener('visibilitychange', syncLoop);
    syncLoop();

    return () => {
      disposed = true;
      unsubFocus();
      document.removeEventListener('visibilitychange', syncLoop);
      if (animId !== 0) cancelAnimationFrame(animId);
    };
  }, [isPlaying, directSafeMode]);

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

  const activeLyricText =
    currentLyrics && activeLineIndex >= 0 && currentLyrics.lines[activeLineIndex]
      ? currentLyrics.lines[activeLineIndex].text
      : null;

  const primaryDevice = outputs.find((o) => o.deviceId === primaryDeviceId) || outputs[0];

  return (
    <aside className="w-[305px] shrink-0 bg-[#180d38]/95 border-l border-white/[0.07] flex flex-col justify-between p-5 text-white select-none shadow-2xl relative z-20 overflow-y-auto custom-scrollbar">
      {/* Top Header */}
      <div className="flex items-center justify-between pb-3 border-b border-white/5">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#8e7fb5]">
          Now Playing
        </span>
        <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-[#ff4655]/15 text-[#ff4655] border border-[#ff4655]/25">
          {activeTrack?.formatTag || 'DSP Online'}
        </span>
      </div>

      {/* Album Artwork Card */}
      <div className="py-4 flex flex-col items-center">
        <div className="relative w-52 h-52 rounded-[22px] overflow-hidden shadow-[0_12px_40px_rgba(255,70,85,0.22)] border border-white/10 group bg-[#110729] flex items-center justify-center">
          {activeTrack?.coverArtUrl ? (
            <img
              src={activeTrack.coverArtUrl}
              alt="Album Artwork"
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#24124e] to-[#12082b] text-[#8e7fb5] p-4 text-center">
              <Disc className={`w-20 h-20 text-[#ff4655]/40 mb-2 ${isPlaying ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
              <span className="text-xs font-mono font-medium text-white/80">Spatial Room Studio</span>
            </div>
          )}

          {/* Subtle vinyl center spindle */}
          <div className="absolute w-6 h-6 rounded-full bg-[#140a33] border-2 border-white/20 shadow-inner flex items-center justify-center">
            <div className="w-2 h-2 rounded-full bg-[#ff4655]" />
          </div>
        </div>

        {/* Track Title & Artist */}
        <div className="text-center mt-4 w-full px-2 space-y-0.5">
          <h3 className="font-bold text-sm text-white truncate" title={activeTrack?.title || 'No Track Playing'}>
            {activeTrack?.title || 'No Track Playing'}
          </h3>
          <p className="text-xs text-[#8e7fb5] truncate font-medium">
            {activeTrack?.artist || 'Select a song from Home or Discover'}
          </p>
        </div>

        {/* Synced Lyric Snippet or Mini-Visualizer Canvas */}
        <div className="w-full mt-3 h-10 rounded-xl bg-black/30 border border-white/5 p-1.5 flex items-center justify-center overflow-hidden">
          {activeLyricText ? (
            <div className="text-[11px] text-[#2ee59d] font-semibold truncate text-center px-2 animate-fade-in">
              &ldquo;{activeLyricText}&rdquo;
            </div>
          ) : (
            <canvas ref={canvasRef} width={260} height={32} className="w-full h-full opacity-90" />
          )}
        </div>
      </div>

      {/* Scrub Timeline (Isolated 60FPS Memoized Leaf) */}
      <RightPanelSeekBar isPlayingYt={isPlayingYt} />

      {/* Transport Controls */}
      <div className="flex items-center justify-between py-2 px-1">
        <button
          onClick={toggleShuffle}
          className={`p-2 rounded-xl transition cursor-pointer ${
            isShuffled ? 'text-[#ff4655] bg-white/10' : 'text-[#8e7fb5] hover:text-white'
          }`}
          title={isShuffled ? 'Shuffle Enabled' : 'Enable Shuffle'}
        >
          <Shuffle className="w-4 h-4" />
        </button>

        <button
          onClick={handlePrev}
          className="p-2 rounded-xl text-[#8e7fb5] hover:text-white transition cursor-pointer"
          title="Previous Track"
        >
          <SkipBack className="w-5 h-5 fill-current" />
        </button>

        {/* Large Vibrant Coral Play/Pause Button */}
        <button
          onClick={handleTogglePlay}
          className="w-12 h-12 rounded-full bg-[#ff4655] hover:bg-[#ff5c6a] text-white flex items-center justify-center shadow-lg shadow-[#ff4655]/40 transition transform active:scale-95 cursor-pointer"
          title={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? (
            <Pause className="w-5 h-5 fill-white" />
          ) : (
            <Play className="w-5 h-5 fill-white ml-0.5" />
          )}
        </button>

        <button
          onClick={handleNext}
          className="p-2 rounded-xl text-[#8e7fb5] hover:text-white transition cursor-pointer"
          title="Next Track"
        >
          <SkipForward className="w-5 h-5 fill-current" />
        </button>

        <button
          onClick={() => {
            const next = repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
            setRepeatMode(next);
          }}
          className={`p-2 rounded-xl transition cursor-pointer ${
            repeatMode !== 'off' ? 'text-[#ff4655] bg-white/10' : 'text-[#8e7fb5] hover:text-white'
          }`}
          title={`Repeat: ${repeatMode}`}
        >
          {repeatMode === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
        </button>
      </div>

      {/* Master Volume & Limiter Status */}
      <div className="p-3 rounded-2xl bg-black/25 border border-white/5 space-y-2">
        <div className="flex items-center justify-between text-[10px] font-mono">
          <span className="text-[#8e7fb5] flex items-center gap-1">
            <Volume2 className="w-3 h-3 text-[#ff4655]" />
            Volume
          </span>
          <span className="text-[#2ee59d] font-bold">
            {!limiterEnabled
              ? 'LIMITER OFF'
              : limiterStatus.isLimiting
              ? `LIMIT -${limiterStatus.reductionDb}dB`
              : 'LIMITER OK'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setVolume(volume === 0 ? 1.0 : 0)}
            className="text-[#8e7fb5] hover:text-white cursor-pointer"
          >
            {volume === 0 ? <VolumeX className="w-4 h-4 text-[#ff4655]" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <input
            type="range"
            min="0"
            max="1.5"
            step="0.02"
            value={volume}
            onChange={(e) => setVolume(parseFloat(e.target.value))}
            className="w-full accent-[#ff4655] cursor-pointer h-1.5 rounded-full bg-white/10"
          />
          <span className="text-[10px] font-mono text-white w-7 text-right">
            {Math.round(volume * 100)}%
          </span>
        </div>
      </div>

      {/* Quick Studio Tools Bar */}
      <div className="grid grid-cols-5 gap-1.5 py-1">
        <button
          onClick={toggleLyricsPanel}
          className={`p-2 rounded-xl border flex flex-col items-center justify-center transition cursor-pointer ${
            showLyricsPanel
              ? 'bg-[#ff4655]/20 border-[#ff4655]/40 text-white'
              : 'bg-white/5 border-white/5 text-[#8e7fb5] hover:text-white'
          }`}
          title="Synced Lyrics Drawer"
        >
          <Mic2 className="w-3.5 h-3.5" />
          <span className="text-[8px] font-bold mt-1">Lyrics</span>
        </button>

        {onOpenCinema && (
          <button
            onClick={onOpenCinema}
            className="p-2 rounded-xl bg-white/5 border border-white/5 text-[#8e7fb5] hover:text-[#ff4655] hover:border-[#ff4655]/30 flex flex-col items-center justify-center transition cursor-pointer"
            title="Fullscreen Ambient Cinema Lounge"
          >
            <Tv className="w-3.5 h-3.5 text-amber-400" />
            <span className="text-[8px] font-bold mt-1">Cinema</span>
          </button>
        )}

        <button
          onClick={toggleSoundscapes}
          className={`p-2 rounded-xl border flex flex-col items-center justify-center transition cursor-pointer ${
            isSoundscapeActive
              ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300'
              : 'bg-white/5 border-white/5 text-[#8e7fb5] hover:text-white'
          }`}
          title="Ambient Soundscapes (Rain, Fireplace, Vinyl, Deep Space)"
        >
          <CloudRain className="w-3.5 h-3.5 text-indigo-400" />
          <span className="text-[8px] font-bold mt-1">Ambience</span>
        </button>

        <button
          onClick={toggleSleepTimer}
          className={`p-2 rounded-xl border flex flex-col items-center justify-center transition cursor-pointer ${
            isSleepActive
              ? 'bg-purple-500/20 border-purple-500/40 text-purple-300 animate-pulse'
              : 'bg-white/5 border-white/5 text-[#8e7fb5] hover:text-white'
          }`}
          title="Gradual Sleep Fade-Out Timer"
        >
          <Moon className="w-3.5 h-3.5 text-purple-400" />
          <span className="text-[8px] font-bold mt-1">
            {isSleepActive ? sleepRemaining : 'Sleep'}
          </span>
        </button>

        <button
          onClick={() => {
            if (activeTrack) {
              vibeRadioService.startVibeRadio({
                id: isPlayingYt ? ytTrack.id : playlist[currentTrackIndex]?.id || 'radio_seed',
                title: activeTrack.title,
                artist: activeTrack.artist,
                isYouTube: isPlayingYt,
              });
            }
          }}
          disabled={!activeTrack}
          className="p-2 rounded-xl bg-white/5 border border-white/5 text-[#8e7fb5] hover:text-[#2ee59d] hover:border-[#2ee59d]/30 disabled:opacity-30 flex flex-col items-center justify-center transition cursor-pointer"
          title="Start Vibe Radio"
        >
          <Radio className="w-3.5 h-3.5 text-[#2ee59d]" />
          <span className="text-[8px] font-bold mt-1">Vibe</span>
        </button>
      </div>

      {/* Hardware Target Badge */}
      <div className="pt-2 text-[10px] font-mono text-[#8e7fb5] border-t border-white/5 flex items-center justify-between">
        <div className="flex items-center gap-1.5 truncate pr-2">
          <Speaker className="w-3.5 h-3.5 text-[#2ee59d] shrink-0" />
          <span className="truncate">
            {isMultiSpeakerEnabled
              ? 'Sony SA-D40 AUX + Mivi BT'
              : primaryDevice?.label || 'Default Windows Speaker'}
          </span>
        </div>
        <span className="text-white font-bold shrink-0">
          {audioEngine.getPipelineLatencyMs()}ms
        </span>
      </div>
    </aside>
  );
};
