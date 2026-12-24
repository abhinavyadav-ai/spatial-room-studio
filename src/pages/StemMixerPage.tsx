import { useShallow } from 'zustand/react/shallow';
import React, { useRef } from 'react';
import {
  Mic2,
  Drum,
  Disc3,
  Sliders,
  Play,
  Pause,
  RotateCcw,
  Sparkles,
  Zap,
  FileAudio,
  AlertCircle,
  CheckCircle2,
  Cpu,
  Layers,
  Wand2,
} from 'lucide-react';
import { useStemMixerStore } from '../stores/stemMixerStore';
import { useAudioStore } from '../stores/audioStore';
import type { StemType, StemPresetName } from '../audio/StemMixerEngine';

const PRESETS: { name: StemPresetName; desc: string }[] = [
  { name: 'Full Mix', desc: 'Balanced original master stems' },
  { name: 'Acapella', desc: 'Isolated vocal clarity, zero instruments' },
  { name: 'Karaoke', desc: 'Instrumental backing track, vocal removed' },
  { name: 'Drums & Bass Club', desc: 'Heavy rhythm foundation' },
  { name: 'Bass Isolation', desc: 'Pure sub & low-end bassline' },
];

const STEM_CONFIG: Record<
  StemType,
  {
    label: string;
    icon: React.ReactNode;
    color: string;
    glowColor: string;
    bgColor: string;
    borderColor: string;
  }
> = {
  vocals: {
    label: 'Vocals',
    icon: <Mic2 className="w-5 h-5 text-sky-400" />,
    color: 'from-sky-500 to-blue-600',
    glowColor: 'shadow-sky-500/30',
    bgColor: 'bg-sky-500/10',
    borderColor: 'border-sky-500/30',
  },
  drums: {
    label: 'Drums',
    icon: <Drum className="w-5 h-5 text-amber-400" />,
    color: 'from-amber-500 to-orange-600',
    glowColor: 'shadow-amber-500/30',
    bgColor: 'bg-amber-500/10',
    borderColor: 'border-amber-500/30',
  },
  bass: {
    label: 'Bass',
    icon: <Disc3 className="w-5 h-5 text-purple-400" />,
    color: 'from-purple-500 to-pink-600',
    glowColor: 'shadow-purple-500/30',
    bgColor: 'bg-purple-500/10',
    borderColor: 'border-purple-500/30',
  },
  other: {
    label: 'Instruments',
    icon: <Layers className="w-5 h-5 text-emerald-400" />,
    color: 'from-emerald-500 to-teal-600',
    glowColor: 'shadow-emerald-500/30',
    bgColor: 'bg-emerald-500/10',
    borderColor: 'border-emerald-500/30',
  },
};

export const StemMixerPage: React.FC = () => {
  const {
    demucsAvailable,
    demucsVersion,
    installCmd,
    isCheckingAvailability,
    availabilityChecked,
    activeTrackTitle,
    status,
    progress,
    error,
    activeMode,
    channels,
    activePreset,
    isPlaying,
    currentTime,
    duration,
    checkAvailability,
    startSeparation,
    setStemVolume,
    toggleMute,
    toggleSolo,
    applyPreset,
    togglePlay,
    seek,
    setMode,
    reset,
  } = useStemMixerStore();

  const {
    playlist,
    currentTrackIndex
  } = useAudioStore(useShallow(s => ({
    playlist: s.playlist,
    currentTrackIndex: s.currentTrackIndex
  })));
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Demucs status stays dormant until the user explicitly checks or initiates separation

  const handleSeparateCurrentTrack = () => {
    const currentTrack = playlist[currentTrackIndex];
    if (!currentTrack) return;
    startSeparation({
      filePath: currentTrack.filePath,
      fileBlob: currentTrack.fileBlob,
      fileName: currentTrack.title,
      trackId: currentTrack.id,
      title: currentTrack.title,
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fileWithPotentialPath = file as unknown as { path?: string };
    const trackId = `upload_${Date.now()}`;
    startSeparation({
      filePath: fileWithPotentialPath?.path,
      fileBlob: file,
      fileName: file.name,
      trackId,
      title: file.name,
    });
  };

  const formatTime = (secs: number) => {
    if (isNaN(secs) || secs < 0) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  return (
    <div className="flex-1 overflow-y-auto bg-gradient-to-b from-gray-950 via-gray-900 to-black text-gray-100 p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-gray-800">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-gradient-to-br from-indigo-500/20 to-purple-500/20 border border-indigo-500/30 text-indigo-400">
              <Sliders className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight bg-gradient-to-r from-white via-gray-200 to-indigo-300 bg-clip-text text-transparent">
                Real-Time 4-Stem AI DJ Mixer
              </h1>
              <p className="text-sm text-gray-400">
                Meta Demucs htdemucs neural stem isolation & instant 0ms DSP band-split crossover
              </p>
            </div>
          </div>
        </div>

        {/* Engine status pills */}
        <div className="flex items-center gap-3">
          <div
            className={`px-3 py-1.5 rounded-full text-xs font-medium border flex items-center gap-2 ${
              demucsAvailable
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-400'
            }`}
          >
            {demucsAvailable ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Demucs v{demucsVersion || '4.1'} Ready</span>
              </>
            ) : (
              <>
                <AlertCircle className="w-3.5 h-3.5" />
                <span>DSP Band-Split Mode</span>
              </>
            )}
          </div>

          {/* Mode switch */}
          <div className="flex items-center bg-gray-800/80 p-1 rounded-xl border border-gray-700/60">
            <button
              onClick={() => setMode('demucs')}
              disabled={!demucsAvailable}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                activeMode === 'demucs'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'text-gray-400 hover:text-white disabled:opacity-40'
              }`}
            >
              Neural Demucs
            </button>
            <button
              onClick={() => setMode('dsp-fallback')}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                activeMode === 'dsp-fallback'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              0ms DSP Crossover
            </button>
          </div>
        </div>
      </div>

      {/* Demucs Missing Guidance Alert (if not installed) */}
      {!demucsAvailable && availabilityChecked && (
        <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-500/30 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-sm">
              <span className="font-semibold text-amber-300">Demucs Neural Engine Not Detected</span>
              <p className="text-gray-400 text-xs mt-0.5">
                Our instant 0ms 4-Band DSP crossover is active. For high-resolution neural stems (vocals, drums, bass, instruments), install Demucs:
              </p>
              <div className="mt-2 inline-block font-mono text-xs bg-black/60 px-2.5 py-1 rounded border border-gray-700/70 text-indigo-300 select-all">
                {installCmd}
              </div>
            </div>
          </div>
          <button
            onClick={() => checkAvailability()}
            disabled={isCheckingAvailability}
            className="px-3.5 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-lg text-xs font-semibold shrink-0 transition"
          >
            {isCheckingAvailability ? 'Checking...' : 'Re-check Python'}
          </button>
        </div>
      )}

      {/* Track Source & Separation Control Card */}
      <div className="p-5 rounded-2xl bg-gray-900/90 border border-gray-800 shadow-lg">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Active Track</span>
            <div className="text-lg font-semibold text-white flex items-center gap-2 mt-0.5">
              <FileAudio className="w-4 h-4 text-indigo-400" />
              <span>{activeTrackTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {playlist.length > 0 && (
              <button
                onClick={handleSeparateCurrentTrack}
                disabled={status === 'separating'}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold shadow-lg shadow-indigo-600/30 transition flex items-center gap-2 disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" />
                Separate Current Playlist Song
              </button>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={handleFileUpload}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={status === 'separating'}
              className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700 rounded-xl text-xs font-semibold transition flex items-center gap-2 disabled:opacity-50"
            >
              <Cpu className="w-4 h-4" />
              Load Local File
            </button>
          </div>
        </div>

        {/* Progress bar during separation */}
        {status === 'separating' && (
          <div className="mt-4 pt-4 border-t border-gray-800/80">
            <div className="flex items-center justify-between text-xs text-gray-300 mb-1.5">
              <span className="flex items-center gap-2">
                <Wand2 className="w-3.5 h-3.5 text-indigo-400 animate-spin" />
                Extracting Vocals, Drums, Bass & Instruments with Demucs...
              </span>
              <span className="font-mono font-bold text-indigo-400">{progress}%</span>
            </div>
            <div className="w-full h-2.5 bg-gray-800 rounded-full overflow-hidden border border-gray-700/50">
              <div
                className="h-full bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 rounded-full transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {status === 'completed' && (
          <div className="mt-3 text-xs text-emerald-400 flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Neural stems synchronized and routed into full DSP master chain
          </div>
        )}

        {status === 'error' && error && (
          <div className="mt-3 text-xs text-rose-400 flex items-center gap-1.5 font-medium">
            <AlertCircle className="w-3.5 h-3.5" />
            <span>Separation notice: {error} (DSP Crossover fallback mode engaged)</span>
          </div>
        )}
      </div>

      {/* 1-Click Stem DJ Presets */}
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider mr-2 flex items-center gap-1.5">
          <Zap className="w-3.5 h-3.5 text-indigo-400" />
          1-Click DJ Presets:
        </span>
        {PRESETS.map((p) => (
          <button
            key={p.name}
            onClick={() => applyPreset(p.name)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
              activePreset === p.name
                ? 'bg-indigo-600 border-indigo-400 text-white shadow-md shadow-indigo-600/30'
                : 'bg-gray-800/70 border-gray-700/60 text-gray-300 hover:bg-gray-700 hover:text-white'
            }`}
            title={p.desc}
          >
            {p.name}
          </button>
        ))}
      </div>

      {/* 4-Channel DJ Mixer Console */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {(['vocals', 'drums', 'bass', 'other'] as StemType[]).map((type) => {
          const cfg = STEM_CONFIG[type];
          const ch = channels[type];
          const volumePercent = Math.round(ch.volume * 100);
          const rmsPercent = Math.min(100, Math.round(ch.rms * 120));

          return (
            <div
              key={type}
              className={`relative rounded-2xl border ${cfg.borderColor} bg-gray-900/85 p-5 flex flex-col justify-between transition-transform shadow-lg`}
            >
              {/* Channel Header */}
              <div className="flex items-center justify-between pb-3 border-b border-gray-800/80">
                <div className="flex items-center gap-2.5">
                  <div className={`p-2 rounded-xl ${cfg.bgColor} border ${cfg.borderColor}`}>
                    {cfg.icon}
                  </div>
                  <div>
                    <h3 className="font-bold text-white text-base">{cfg.label}</h3>
                    <span className="text-[11px] font-mono text-gray-400">{volumePercent}% Gain</span>
                  </div>
                </div>

                {/* Mute & Solo buttons */}
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => toggleMute(type)}
                    className={`w-7 h-7 rounded-lg text-xs font-bold border transition-all flex items-center justify-center ${
                      ch.muted
                        ? 'bg-rose-500 border-rose-400 text-white shadow-md shadow-rose-500/40'
                        : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-white'
                    }`}
                    title={ch.muted ? 'Unmute' : 'Mute'}
                  >
                    M
                  </button>
                  <button
                    onClick={() => toggleSolo(type)}
                    className={`w-7 h-7 rounded-lg text-xs font-bold border transition-all flex items-center justify-center ${
                      ch.soloed
                        ? 'bg-amber-500 border-amber-400 text-black font-extrabold shadow-md shadow-amber-500/40'
                        : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-white'
                    }`}
                    title={ch.soloed ? 'Disable Solo' : 'Solo'}
                  >
                    S
                  </button>
                </div>
              </div>

              {/* Fader & VU Meter Section */}
              <div className="py-6 flex items-center justify-center gap-8">
                {/* Vertical Slider Fader */}
                <div className="flex flex-col items-center h-56 justify-center">
                  <input
                    type="range"
                    min="0"
                    max="1.5"
                    step="0.01"
                    value={ch.volume}
                    onChange={(e) => setStemVolume(type, parseFloat(e.target.value))}
                    className="w-48 -rotate-90 origin-center cursor-pointer accent-indigo-500"
                  />
                </div>

                {/* Real-Time RMS VU Level Bar */}
                <div className="flex flex-col items-center h-56 justify-end">
                  <div className="w-4 h-48 bg-gray-950 rounded-full p-0.5 border border-gray-800 flex flex-col justify-end overflow-hidden">
                    <div
                      className={`w-full bg-gradient-to-t ${cfg.color} rounded-full transition-all duration-75`}
                      style={{ height: `${rmsPercent}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-mono text-gray-500 mt-2">VU</span>
                </div>
              </div>

              {/* Quick Level Snapshots */}
              <div className="grid grid-cols-4 gap-1 pt-3 border-t border-gray-800/80">
                {[0, 0.5, 1.0, 1.5].map((val) => (
                  <button
                    key={val}
                    onClick={() => setStemVolume(type, val)}
                    className="py-1 text-[10px] font-mono rounded bg-gray-800/50 hover:bg-gray-700 text-gray-400 hover:text-white transition"
                  >
                    {Math.round(val * 100)}%
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Transport & Master Sync Bar */}
      <div className="p-4 rounded-2xl bg-gray-900/95 border border-gray-800 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-2xl">
        <div className="flex items-center gap-3">
          <button
            onClick={() => togglePlay()}
            className="w-12 h-12 rounded-xl bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-400 hover:to-purple-500 text-white flex items-center justify-center shadow-lg shadow-indigo-500/30 transition transform active:scale-95"
          >
            {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
          </button>
          <div>
            <div className="text-xs text-gray-400 font-mono">
              {formatTime(currentTime)} / {formatTime(duration)}
            </div>
            <div className="text-[11px] text-gray-500">Sample-locked 4-stem clock sync</div>
          </div>
        </div>

        {/* Timeline Scrub */}
        <div className="w-full sm:max-w-md">
          <input
            type="range"
            min="0"
            max={duration || 100}
            step="0.5"
            value={currentTime}
            onChange={(e) => seek(parseFloat(e.target.value))}
            className="w-full accent-indigo-500 cursor-pointer"
          />
        </div>

        {/* Reset button */}
        <button
          onClick={reset}
          className="px-3.5 py-1.5 text-xs text-gray-400 hover:text-white bg-gray-800 hover:bg-gray-700 rounded-xl transition flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Stems
        </button>
      </div>
    </div>
  );
};
