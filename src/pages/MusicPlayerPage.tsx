import { useShallow } from 'zustand/react/shallow';
import React, { useRef, useState, useEffect } from 'react';
import {
  Upload,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat,
  Repeat1,
  Shuffle,
  Volume2,
  VolumeX,
  Trash2,
  ListMusic,
  Disc,
  Music2,
  Activity,
  Layers,
  Radio,
  Sparkles,
  Waves,
  Mic2,
  Tv,
} from 'lucide-react';
import { useAudioStore } from '../stores/audioStore';
import { useLyricsStore } from '../stores/lyricsStore';
import type { VisualizerType } from '../stores/audioStore';
import { AudioVisualizer } from '../components/AudioVisualizer';
import { parseAudioMetadata } from '../utils/metadata/trackMetadata';
import { audioEngine } from '../audio/AudioEngine';
import { vibeRadioService } from '../services/vibeRadioService';
import { isAppFocused } from '../utils/windowFocus';

interface MusicPlayerPageProps {
  onOpenCinema?: () => void;
}

const formatPlayerTime = (secs: number) => {
  if (isNaN(secs) || secs < 0) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
};

const MusicPlayerSeekBar: React.FC = React.memo(() => {
  const slider = useRef<HTMLInputElement>(null);
  const elapsed = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    const paint = () => {
      frame = 0;
      const time = useAudioStore.getState().currentTime;
      if (slider.current) slider.current.value = String(time);
      if (elapsed.current) elapsed.current.textContent = formatPlayerTime(time);
    };
    paint();
    const unsubscribe = useAudioStore.subscribe((next, prev) => {
      if (next.currentTime !== prev.currentTime && !frame) frame = requestAnimationFrame(paint);
    });
    return () => { unsubscribe(); cancelAnimationFrame(frame); };
  }, []);
  const duration = useAudioStore((s) => s.duration);
  const seek = useAudioStore((s) => s.seek);

  return (
    <div className="space-y-1">
      <input
        type="range"
        min="0"
        max={duration || 100}
        step="0.5"
        ref={slider} defaultValue={0}
        onChange={(e) => seek(parseFloat(e.target.value))}
        className="w-full accent-cyan-400 cursor-pointer h-2 rounded-lg bg-black/50"
      />
      <div className="flex justify-between text-[11px] font-medium text-slate-400 tabular-nums">
        <span ref={elapsed} />
        <span>{formatPlayerTime(duration)}</span>
      </div>
    </div>
  );
});
MusicPlayerSeekBar.displayName = 'MusicPlayerSeekBar';

export const MusicPlayerPage: React.FC<MusicPlayerPageProps> = ({ onOpenCinema }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);

  const {
    playlist,
    currentTrackIndex,
    isPlaying,
    volume,
    repeatMode,
    isShuffled,
    activeVisualizer,
    addTracksToPlaylist,
    removeTrack,
    playTrackAtIndex,
    togglePlay,
    nextTrack,
    prevTrack,
    setVolume,
    setRepeatMode,
    toggleShuffle,
    setActiveVisualizer,
    sweetFadesEnabled,
    sweetFadeDurationSec,
    autoLoudnessEnabled,
    setSweetFadesEnabled,
    setSweetFadeDurationSec,
    setAutoLoudnessEnabled,
  } = useAudioStore(
    useShallow((s) => ({
      playlist: s.playlist,
      currentTrackIndex: s.currentTrackIndex,
      isPlaying: s.isPlaying,
      volume: s.volume,
      repeatMode: s.repeatMode,
      isShuffled: s.isShuffled,
      activeVisualizer: s.activeVisualizer,
      addTracksToPlaylist: s.addTracksToPlaylist,
      removeTrack: s.removeTrack,
      playTrackAtIndex: s.playTrackAtIndex,
      togglePlay: s.togglePlay,
      nextTrack: s.nextTrack,
      prevTrack: s.prevTrack,
      setVolume: s.setVolume,
      setRepeatMode: s.setRepeatMode,
      toggleShuffle: s.toggleShuffle,
      setActiveVisualizer: s.setActiveVisualizer,
      sweetFadesEnabled: s.sweetFadesEnabled,
      sweetFadeDurationSec: s.sweetFadeDurationSec,
      autoLoudnessEnabled: s.autoLoudnessEnabled,
      setSweetFadesEnabled: s.setSweetFadesEnabled,
      setSweetFadeDurationSec: s.setSweetFadeDurationSec,
      setAutoLoudnessEnabled: s.setAutoLoudnessEnabled,
    }))
  );

  const showLyricsPanel = useLyricsStore((s) => s.showLyricsPanel);

  const [loudnessTelemetry, setLoudnessTelemetry] = useState(() =>
    audioEngine.playbackManager.getAutoLoudnessTelemetry()
  );

  // Poll live Auto-Loudness leveling telemetry only when active
  useEffect(() => {
    if (!autoLoudnessEnabled) return;
    const timer = setInterval(() => {
      if (!isAppFocused() || document.hidden) return;
      const next = audioEngine.playbackManager.getAutoLoudnessTelemetry();
      setLoudnessTelemetry((prev) => {
        if (prev.appliedTrimDb === next.appliedTrimDb && prev.targetLoudnessDb === next.targetLoudnessDb) {
          return prev;
        }
        return next;
      });
    }, 500);
    return () => clearInterval(timer);
  }, [autoLoudnessEnabled]);

  const queueRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ top: 0, height: 420 });
  useEffect(() => {
    const element = queueRef.current;
    if (!element) return;
    const syncSize = () => setViewport({ top: element.scrollTop, height: element.clientHeight });
    const observer = new ResizeObserver(syncSize);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const rowPitch = 60;
  const visible = Math.ceil(viewport.height / rowPitch) + 8;
  const first = Math.min(Math.max(0, playlist.length - visible), Math.max(0, Math.floor(viewport.top / rowPitch) - 4));
  const end = Math.min(playlist.length, first + visible);
  const currentTrack = playlist[currentTrackIndex];

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsLoadingFiles(true);
    try {
      const parsedTracks = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (file.type.startsWith('audio/') || /\.(mp3|wav|flac|aac|ogg|m4a)$/i.test(file.name)) {
          const track = await parseAudioMetadata(file);
          parsedTracks.push(track);
        }
      }
      if (parsedTracks.length > 0) {
        addTracksToPlaylist(parsedTracks);
      }
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
    handleFiles(e.dataTransfer.files);
  };

  const formatTime = (secs: number) => {
    if (isNaN(secs) || secs < 0) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const visualizerTabs: { id: VisualizerType; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'waveform', label: 'Waveform', icon: Activity },
    { id: 'spectrum', label: 'Spectrum', icon: Layers },
    { id: 'circular', label: 'Circular', icon: Disc },
    { id: 'bass', label: 'Bass-Reactive', icon: Radio },
  ];

  return (
    <div
      className="p-6 h-full flex flex-col lg:flex-row gap-6 overflow-hidden select-none max-w-7xl mx-auto"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={handleDrop}
    >
      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,.mp3,.wav,.flac,.aac,.ogg,.m4a"
        onChange={(e) => handleFiles(e.target.files)}
        className="hidden"
      />

      {/* ==================== LEFT: VISUALIZER & TRACK HERO ==================== */}
      <div className="flex-1 flex flex-col justify-between overflow-y-auto pr-1 gap-4">
        {/* Top Visualizer Type Selector */}
        <div
          className="p-3 rounded-2xl border flex items-center justify-between gap-2 shrink-0 shadow-lg"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {visualizerTabs.map((tab) => {
              const Icon = tab.icon;
              const isCurrent = activeVisualizer === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveVisualizer(tab.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                    isCurrent
                      ? 'border border-cyan-400 bg-cyan-500/20 text-cyan-200 shadow-[0_0_8px_rgba(6,182,212,0.3)]'
                      : 'border border-white/5 bg-black/20 text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Vibe Radio Button */}
            <button
              onClick={() => {
                if (currentTrack) {
                  vibeRadioService.startVibeRadio({
                    id: currentTrack.id,
                    title: currentTrack.title,
                    artist: currentTrack.artist,
                    isYouTube: false,
                  });
                }
              }}
              disabled={!currentTrack}
              className="px-2.5 py-1.5 rounded-xl text-xs font-semibold border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 disabled:opacity-40 cursor-pointer flex items-center gap-1.5 shadow transition-all"
              title="Start Vibe Radio: Auto-queues 12 similar tracks"
            >
              <Radio className="w-3.5 h-3.5 text-cyan-400" />
              <span className="hidden sm:inline">Vibe Radio</span>
            </button>

            {/* Synced Lyrics Toggle Button */}
            <button
              onClick={() => useLyricsStore.getState().toggleLyricsPanel()}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5 ${
                showLyricsPanel
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                  : 'border-white/10 bg-black/20 text-slate-400 hover:text-white'
              }`}
              title="Open Live Synced Lyrics"
            >
              <Mic2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Lyrics</span>
            </button>

            {/* Ambient Cinema Lounge Button */}
            {onOpenCinema && (
              <button
                onClick={onOpenCinema}
                className="px-2.5 py-1.5 rounded-xl text-xs font-semibold border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 cursor-pointer flex items-center gap-1.5 shadow transition-all"
                title="Fullscreen Ambient Cinema Lounge"
              >
                <Tv className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">Cinema</span>
              </button>
            )}

            {/* Import Audio Button */}
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isLoadingFiles}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 cursor-pointer flex items-center gap-1.5 shadow transition-all shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{isLoadingFiles ? 'Parsing...' : 'Add Music Files'}</span>
            </button>
          </div>
        </div>

        {/* Center: Real-Time Audio Visualizer Screen */}
        <div
          className={`flex-1 rounded-2xl border relative overflow-hidden flex items-center justify-center p-2 min-h-[240px] shadow-2xl transition-all ${
            isDraggingOver ? 'border-cyan-400 ring-4 ring-cyan-500/20 scale-[0.99]' : ''
          }`}
          style={{
            backgroundColor: 'rgba(5, 10, 20, 0.95)',
            borderColor: isDraggingOver ? '#38BDF8' : 'var(--border-subtle)',
          }}
        >
          {isDraggingOver ? (
            <div className="text-center text-cyan-300 space-y-2 pointer-events-none">
              <Upload className="w-10 h-10 mx-auto animate-bounce" />
              <div className="text-sm font-bold">Drop local audio files (.mp3, .wav, .flac) to import</div>
            </div>
          ) : (
            <AudioVisualizer
              type={activeVisualizer}
              className="w-full h-full"
            />
          )}
        </div>

        {/* Track Title Banner & Timeline Scrubber */}
        <div
          className="p-5 rounded-2xl border shadow-lg space-y-3 shrink-0"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {/* Track Details */}
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-xl overflow-hidden shrink-0 border border-white/10 shadow-md relative">
              {currentTrack?.coverArtUrl ? (
                <img
                  src={currentTrack.coverArtUrl}
                  alt={currentTrack.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-slate-800 flex items-center justify-center text-cyan-400">
                  <Disc className={`w-8 h-8 ${isPlaying ? 'animate-spin' : ''}`} style={{ animationDuration: '4s' }} />
                </div>
              )}
            </div>

            <div className="flex-1 truncate">
              <h3 className="text-base font-bold text-white truncate">
                {currentTrack ? currentTrack.title : 'No track loaded (Import local files)'}
              </h3>
              <p className="text-xs text-slate-400 truncate">
                {currentTrack ? `${currentTrack.artist} • ${currentTrack.album}` : 'Drop MP3, WAV, FLAC, AAC, or OGG'}
              </p>
            </div>
          </div>

          {/* Time Scrubber (isolated leaf prevents full-page re-renders on currentTime ticks) */}
          <MusicPlayerSeekBar />

          {/* Transport Controls Bar */}
          <div className="flex items-center justify-between pt-2 border-t border-white/10">
            <div className="flex items-center gap-3">
              <button
                onClick={toggleShuffle}
                className={`p-1.5 rounded hover:bg-white/5 transition-colors cursor-pointer ${
                  isShuffled ? 'text-cyan-400' : 'text-slate-500 hover:text-slate-300'
                }`}
                title={`Shuffle: ${isShuffled ? 'ON' : 'OFF'}`}
              >
                <Shuffle className="w-4 h-4" />
              </button>

              <button
                onClick={() => {
                  if (repeatMode === 'off') setRepeatMode('all');
                  else if (repeatMode === 'all') setRepeatMode('one');
                  else setRepeatMode('off');
                }}
                className={`p-1.5 rounded hover:bg-white/5 transition-colors cursor-pointer ${
                  repeatMode !== 'off' ? 'text-cyan-400' : 'text-slate-500 hover:text-slate-300'
                }`}
                title={`Repeat: ${repeatMode.toUpperCase()}`}
              >
                {repeatMode === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
              </button>
            </div>

            <div className="flex items-center gap-4">
              <button
                onClick={prevTrack}
                className="p-2 rounded-full hover:bg-white/10 text-slate-300 hover:text-white transition-all cursor-pointer active:scale-95"
                title="Previous track"
              >
                <SkipBack className="w-5 h-5" />
              </button>

              <button
                onClick={togglePlay}
                className="w-10 h-10 rounded-full flex items-center justify-center cursor-pointer active:scale-95 transition-all shadow-md"
                style={{
                  backgroundColor: 'var(--accent-primary)',
                  color: 'var(--bg-base)',
                }}
                title={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
              </button>

              <button
                onClick={nextTrack}
                className="p-2 rounded-full hover:bg-white/10 text-slate-300 hover:text-white transition-all cursor-pointer active:scale-95"
                title="Next track"
              >
                <SkipForward className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setVolume(volume > 0 ? 0 : 1.0)}
                className="text-slate-400 hover:text-white cursor-pointer"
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
                className="w-20 accent-cyan-400 cursor-pointer h-1.5 rounded bg-black/50"
              />
            </div>
          </div>

          {/* ==================== AUDIOPHILE SWEET FADES & AUTO-LOUDNESS ==================== */}
          <div className="pt-3 border-t border-white/10 space-y-3 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Sweet Fades Card */}
              <div className="p-3 rounded-xl bg-black/30 border border-white/10 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Waves className="w-3.5 h-3.5 text-cyan-400" />
                    <span className="font-bold text-white text-[11px]">
                      Plexamp Sweet Fades
                    </span>
                  </div>
                  <button
                    onClick={() => setSweetFadesEnabled(!sweetFadesEnabled)}
                    className={`px-2 py-0.5 rounded text-[9px] font-bold border transition-all cursor-pointer ${
                      sweetFadesEnabled
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 shadow-[0_0_8px_rgba(6,182,212,0.25)]'
                        : 'bg-slate-800 text-slate-500 border-slate-700'
                    }`}
                  >
                    {sweetFadesEnabled ? 'ACTIVE' : 'OFF'}
                  </button>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-slate-400">Equal-Power Duration</span>
                    <span className="text-cyan-300 font-bold">{sweetFadeDurationSec.toFixed(1)}s</span>
                  </div>
                  <input
                    type="range"
                    min="1.0"
                    max="10.0"
                    step="0.5"
                    disabled={!sweetFadesEnabled}
                    value={sweetFadeDurationSec}
                    onChange={(e) => setSweetFadeDurationSec(parseFloat(e.target.value))}
                    className="w-full accent-cyan-400 h-1 rounded cursor-pointer disabled:opacity-40"
                  />
                </div>

                <div className="text-[9px] text-slate-400 leading-tight">
                  Trims trailing silence (&lt;-38 dBFS) and transitions via cos/sin power blend.
                </div>
              </div>

              {/* Auto-Loudness (ReplayGain -14 LUFS) Card */}
              <div className="p-3 rounded-xl bg-black/30 border border-white/10 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                    <span className="font-bold text-white text-[11px]">
                      Auto-Loudness Leveling
                    </span>
                  </div>
                  <button
                    onClick={() => setAutoLoudnessEnabled(!autoLoudnessEnabled)}
                    className={`px-2 py-0.5 rounded text-[9px] font-bold border transition-all cursor-pointer ${
                      autoLoudnessEnabled
                        ? 'bg-purple-500/20 text-purple-300 border-purple-500/40 shadow-[0_0_8px_rgba(168,85,247,0.25)]'
                        : 'bg-slate-800 text-slate-500 border-slate-700'
                    }`}
                  >
                    {autoLoudnessEnabled ? '-14 LUFS' : 'OFF'}
                  </button>
                </div>

                {/* Telemetry Readout */}
                <div className="p-2 rounded-lg bg-black/40 border border-white/5 space-y-1 text-[10px]">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Target Loudness:</span>
                    <span className="text-purple-300 font-bold">-14.0 LUFS</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Applied Trim:</span>
                    <span className={`font-bold ${
                      loudnessTelemetry.appliedTrimDb > 0
                        ? 'text-emerald-400'
                        : loudnessTelemetry.appliedTrimDb < 0
                        ? 'text-amber-400'
                        : 'text-slate-300'
                    }`}>
                      {autoLoudnessEnabled
                        ? `${loudnessTelemetry.appliedTrimDb > 0 ? '+' : ''}${loudnessTelemetry.appliedTrimDb.toFixed(1)} dB`
                        : '0.0 dB (Bypass)'}
                    </span>
                  </div>
                </div>

                <div className="text-[9px] text-slate-400 leading-tight">
                  Smooth 1.5s gain matching cached in memory per track ID.
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ==================== RIGHT: PLAYLIST QUEUE & FILE DROP ==================== */}
      <div
        className="w-full lg:w-84 rounded-2xl border p-4 flex flex-col justify-between overflow-hidden shadow-xl shrink-0"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-3">
          <div className="flex items-center gap-2">
            <ListMusic className="w-4 h-4 text-cyan-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
              Playback Queue ({playlist.length})
            </h3>
          </div>
          <span className="text-[10px] font-medium text-slate-400">
            Local Tracks
          </span>
        </div>

        {/* Playlist Items */}
        <div ref={queueRef} className="flex-1 overflow-y-auto pr-1 min-h-[220px]"
          onScroll={e => { const top = e.currentTarget.scrollTop;
            setViewport(prev => Math.floor(prev.top / rowPitch) === Math.floor(top / rowPitch) ? prev : { ...prev, top }); }}>
          {playlist.length === 0 ? (
            <div
              onClick={() => fileInputRef.current?.click()}
              className="h-full border-2 border-dashed border-white/10 hover:border-cyan-400/50 rounded-2xl p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-colors text-slate-400 gap-2"
            >
              <Music2 className="w-8 h-8 text-cyan-400/60" />
              <div className="text-xs font-bold text-white">Playlist is empty</div>
              <div className="text-[11px] text-slate-500">
                Click here or drag & drop audio files to begin playback
              </div>
            </div>
          ) : (
            <div style={{ paddingTop: first * rowPitch, paddingBottom: (playlist.length-end) * rowPitch }}>
            {playlist.slice(first,end).map((track, offset) => {
              const idx = first + offset;
              const isSelected = currentTrackIndex === idx;

              return (
                <div
                  key={track.id}
                  onClick={() => playTrackAtIndex(idx)}
                  className={`h-[54px] mb-[6px] p-2.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition-colors group ${
                    isSelected
                      ? 'border-cyan-400 bg-cyan-950/40 text-cyan-200 shadow-[0_0_10px_rgba(6,182,212,0.2)]'
                      : 'border-white/5 bg-black/20 text-slate-400 hover:text-white hover:border-white/15'
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <span className="text-[10px] font-medium text-slate-500 w-4 text-center tabular-nums">
                      {isSelected ? (
                        <Disc className={`w-3.5 h-3.5 text-cyan-400 ${isPlaying ? 'animate-spin' : ''}`} />
                      ) : (
                        idx + 1
                      )}
                    </span>
                    <div className="truncate">
                      <div className="text-xs font-bold truncate text-white">
                        {track.title}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {track.artist}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] font-medium text-slate-500 tabular-nums">
                      {formatTime(track.duration)}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        removeTrack(track.id);
                      }}
                      className="p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-red-500/20 hover:text-red-400 text-slate-500 transition-all"
                      title="Remove from queue"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}</div>
          )}
        </div>

        {/* Drop zone bottom hint */}
        <div className="mt-3 pt-3 border-t border-white/10 text-[10px] text-slate-500 text-center">
          Drop files directly anywhere on this window to load tracks.
        </div>
      </div>
    </div>
  );
};
