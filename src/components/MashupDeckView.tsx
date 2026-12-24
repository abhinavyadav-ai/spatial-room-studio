import React, { useEffect, useState, useRef } from 'react';
import {
  Disc3,
  Mic2,
  Play,
  Pause,
  Link2,
  Hand,
  Trash2,
  Upload,
  CheckCircle2,
  Loader2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { mashupDeckEngine, type MashupStatus } from '../audio/MashupDeckEngine';
import { useAudioStore } from '../stores/audioStore';
import { useYouTubeStore } from '../stores/youtubeStore';
import { NeoSlider } from './common/NeoTactileControls';
import { buildBackendUrl } from '../utils/backendUrl';

export const MashupDeckView: React.FC = React.memo(() => {
  const [status, setStatus] = useState<MashupStatus>(() => mashupDeckEngine.getStatus());
  const playlist = useAudioStore((s) => s.playlist);
  const ytTracks = useYouTubeStore((s) => s.tracks);
  const offlineTracks = useYouTubeStore((s) => s.offlineTracks);

  const fileARef = useRef<HTMLInputElement | null>(null);
  const fileBRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const unsub = mashupDeckEngine.subscribe(setStatus);
    return () => {
      unsub();
      // Zero idle memory/CPU when leaving Mashup tab
      mashupDeckEngine.unloadOnExit(false);
    };
  }, []);

  const combinedTrackOptions = [
    ...offlineTracks.map((o) => ({
      key: `off:${o.videoId || o.id}`,
      trackId: o.videoId || o.id,
      title: `${o.title} [Offline]`,
      artist: o.artist || o.channel || 'Offline Vault',
      sourceKind: 'offline' as const,
      url: buildBackendUrl(`/api/yt/stream?id=${encodeURIComponent(o.videoId || o.id)}`),
    })),
    ...ytTracks.slice(0, 12).map((y) => ({
      key: `yt:${y.id}`,
      trackId: y.id,
      title: `${y.title} [YouTube]`,
      artist: y.channel || 'YouTube HD',
      sourceKind: 'youtube' as const,
      url: undefined,
    })),
    ...playlist.map((p) => ({
      key: `loc:${p.id}`,
      trackId: p.id,
      title: `${p.title} [Local]`,
      artist: p.artist || 'Local Audio',
      sourceKind: 'local' as const,
      file: p.fileBlob,
    })),
  ];

  const handleSelectTrack = (deck: 'A' | 'B', key: string) => {
    const item = combinedTrackOptions.find((o) => o.key === key);
    if (!item) return;
    mashupDeckEngine.loadDeck(deck, item);
  };

  const renderDeck = (deck: 'A' | 'B') => {
    const d = deck === 'A' ? status.deckA : status.deckB;
    const isVocals = deck === 'A';
    const fileRef = isVocals ? fileARef : fileBRef;
    const effectiveBpm = d.bpm ? Math.round(d.bpm * d.playbackRate * 10) / 10 : null;

    return (
      <div className="p-5 nt-shell space-y-4">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl nt-recessed text-[#2ee6ff] flex items-center justify-center shrink-0">
              {isVocals ? <Mic2 className="w-4 h-4" /> : <Disc3 className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold uppercase tracking-wider text-white">
                Deck {deck} • {isVocals ? 'Vocal Source (Acapella)' : 'Beat / Instrumental'}
              </div>
              <div className="text-[11px] text-slate-300 truncate">{d.title}</div>
            </div>
          </div>

          <span
            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
              d.usingDemucsStems
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                : 'bg-cyan-500/15 text-cyan-200 border-cyan-400/35'
            }`}
          >
            {d.usingDemucsStems
              ? 'Demucs Stem'
              : isVocals
              ? 'Live Vocal DSP'
              : 'Live Beat DSP'}
          </span>
        </div>

        {/* Source Selector + File Upload */}
        <div className="flex items-center gap-2">
          <select
            aria-label={`Select Deck ${deck} Track`}
            defaultValue=""
            onChange={(e) => handleSelectTrack(deck, e.target.value)}
            className="flex-1 min-w-0 nt-input-recessed rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
          >
            <option value="" disabled>
              Load YouTube, Offline Vault, or Playlist Track...
            </option>
            {combinedTrackOptions.map((opt) => (
              <option key={opt.key} value={opt.key} className="bg-[#121a26] text-white">
                {opt.title}
              </option>
            ))}
          </select>

          <input
            ref={fileRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                mashupDeckEngine.loadDeck(deck, {
                  trackId: `file_${file.name}`,
                  title: file.name,
                  artist: 'Local Audio File',
                  sourceKind: 'local',
                  file,
                });
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="px-3 py-2 rounded-xl nt-pill text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Upload className="w-3.5 h-3.5 text-[#315efb]" />
            <span>File</span>
          </button>
        </div>

        {/* BPM Estimator + Tap + Nudge */}
        <div className="p-3.5 nt-recessed flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              Tempo & Pitch-Lock ({d.playbackRate.toFixed(2)}x)
            </div>
            <div className="text-base font-black text-cyan-200 tabular-nums flex items-center gap-2">
              {d.detectingBpm ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Analyzing BPM...</span>
                </>
              ) : (
                <span>{effectiveBpm ? `${effectiveBpm} BPM` : '— BPM'}</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => mashupDeckEngine.tapBpm(deck)}
              className="px-2.5 py-1.5 rounded-full nt-pill text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Hand className="w-3 h-3 text-[#315efb]" />
              <span>Tap</span>
            </button>
            <button
              type="button"
              onClick={() => mashupDeckEngine.nudgeDeckRate(deck, -0.01)}
              className="px-2.5 py-1.5 rounded-full nt-pill text-[11px] font-bold cursor-pointer tabular-nums"
            >
              -0.01
            </button>
            <button
              type="button"
              onClick={() => mashupDeckEngine.nudgeDeckRate(deck, 0.01)}
              className="px-2.5 py-1.5 rounded-full nt-pill text-[11px] font-bold cursor-pointer tabular-nums"
            >
              +0.01
            </button>
          </div>
        </div>

        {/* Deck Gain + Mute */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => mashupDeckEngine.toggleDeckMute(deck)}
            aria-label={`Mute Deck ${deck}`}
            className={`p-2 rounded-full cursor-pointer ${
              d.muted ? 'nt-pill-danger' : 'nt-pill'
            }`}
          >
            {d.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5 text-[#315efb]" />}
          </button>
          <div className="flex-1">
            <NeoSlider
              min={0}
              max={1.2}
              step={0.02}
              value={d.volume}
              ariaLabel={`Deck ${deck} Gain`}
              onChange={(val) => mashupDeckEngine.setDeckVolume(deck, val)}
            />
          </div>
          <span className="text-xs font-bold text-cyan-200 w-10 text-right tabular-nums">
            {Math.round(d.volume * 100)}%
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {renderDeck('A')}
        {renderDeck('B')}
      </div>

      {/* Center Master Mashup Crossfader & BPM Sync Strip */}
      <div className="p-5 nt-shell space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#2ee6ff]" />
              <span>Live AI Mashup Master Console</span>
            </h3>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Blends Deck A Vocals + Deck B Instrumental straight through EQ, Spatial 8D, and Dual Audio PCM Bridge
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => mashupDeckEngine.syncBpmAtoB()}
              disabled={!status.deckA.bpm || !status.deckB.bpm}
              className="px-4 py-2 rounded-full nt-pill-active nt-cyan-ring text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Link2 className="w-3.5 h-3.5 text-[#2ee6ff]" />
              <span>Sync BPM (A → B)</span>
            </button>

            <button
              type="button"
              onClick={() => mashupDeckEngine.togglePlay()}
              disabled={!status.isLoaded}
              className={`px-5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                status.isPlaying ? 'nt-pill-danger' : 'nt-pill-emerald'
              }`}
            >
              {status.isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              <span>{status.isPlaying ? 'Pause Mashup' : 'Play Mashup'}</span>
            </button>

            <button
              type="button"
              onClick={() => mashupDeckEngine.unloadOnExit(false)}
              disabled={!status.isLoaded}
              className="px-3.5 py-2 rounded-full nt-pill text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Trash2 className="w-3.5 h-3.5 text-[#315efb]" />
              <span>Unload Decks</span>
            </button>
          </div>
        </div>

        {/* Crossfader */}
        <div className="p-4 nt-recessed space-y-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-sky-300">Deck A Vocals ({Math.round((1 - status.crossfader) * 100)}%)</span>
            <span className="text-cyan-200 uppercase tracking-wider text-[10px]">Equal-Power Crossfader</span>
            <span className="text-emerald-300">Deck B Beat ({Math.round(status.crossfader * 100)}%)</span>
          </div>
          <NeoSlider
            min={0}
            max={1}
            step={0.01}
            value={status.crossfader}
            showTicks
            ariaLabel="Mashup Crossfader"
            onChange={(val) => mashupDeckEngine.setCrossfader(val)}
          />
        </div>
      </div>
    </div>
  );
});

MashupDeckView.displayName = 'MashupDeckView';
