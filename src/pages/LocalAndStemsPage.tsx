import { useShallow } from 'zustand/react/shallow';
import React, { useRef, useState, useMemo, useEffect } from 'react';
import {
  Upload,
  Play,
  Pause,
  Trash2,
  Music2,
  Disc3,
  Search,
  X,
  FileAudio,
  ChevronDown,
  ChevronUp,
  Cpu,
  Layers,
  Wand2,
  Mic2,
  Drum,
  CheckCircle2,
  Loader2,
  Tv,
} from 'lucide-react';
import { useAudioStore } from '../stores/audioStore';
import { useYouTubeStore } from '../stores/youtubeStore';
import { useUnifiedTrackStore } from '../stores/unifiedTrackStore';
import { useLocalStore, type FormatFilter } from '../stores/localStore';
import { useStemMixerStore } from '../stores/stemMixerStore';
import { formatSourceQualityBadge, parseAudioMetadata, type TrackMetadata } from '../utils/metadata/trackMetadata';
import { extractYouTubeId } from '../utils/getTrackThumbnail';
import { isAppFocused } from '../utils/windowFocus';
import { audioEngine } from '../audio/AudioEngine';
import { NeoSlider, NeoDottedLoader } from '../components/common/NeoTactileControls';
import { MashupDeckView } from '../components/MashupDeckView';
import type { StemType, StemPresetName } from '../audio/StemMixerEngine';

interface LocalAndStemsPageProps {
  onOpenCinema?: () => void;
}

const STEM_CONFIG: Record<
  StemType,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    accentColor: string;
    glowBorder: string;
    badgeBg: string;
    badgeText: string;
    sliderAccent: string;
  }
> = {
  vocals: {
    label: 'Vocals',
    icon: Mic2,
    accentColor: 'from-sky-500 to-blue-600',
    glowBorder: 'border-sky-500/30 hover:border-sky-500/60',
    badgeBg: 'bg-sky-500/15',
    badgeText: 'text-sky-300',
    sliderAccent: 'accent-sky-400',
  },
  drums: {
    label: 'Drums',
    icon: Drum,
    accentColor: 'from-amber-500 to-orange-600',
    glowBorder: 'border-amber-500/30 hover:border-amber-500/60',
    badgeBg: 'bg-amber-500/15',
    badgeText: 'text-amber-300',
    sliderAccent: 'accent-amber-400',
  },
  bass: {
    label: 'Bass',
    icon: Disc3,
    accentColor: 'from-purple-500 to-pink-600',
    glowBorder: 'border-purple-500/30 hover:border-purple-500/60',
    badgeBg: 'bg-purple-500/15',
    badgeText: 'text-purple-300',
    sliderAccent: 'accent-purple-400',
  },
  other: {
    label: 'Instruments',
    icon: Layers,
    accentColor: 'from-emerald-500 to-teal-600',
    glowBorder: 'border-emerald-500/30 hover:border-emerald-500/60',
    badgeBg: 'bg-emerald-500/15',
    badgeText: 'text-emerald-300',
    sliderAccent: 'accent-emerald-400',
  },
};

const PRESETS: { name: StemPresetName; desc: string }[] = [
  { name: 'Full Mix', desc: 'Balanced master mix' },
  { name: 'Acapella', desc: 'Lead & backing vocals only' },
  { name: 'Karaoke', desc: 'Instrumental only, vocals cut' },
  { name: 'Drums & Bass Club', desc: 'Pure rhythm section' },
  { name: 'Bass Isolation', desc: 'Sub & basslines' },
];

export const LocalAndStemsPage: React.FC<LocalAndStemsPageProps> = ({ onOpenCinema }) => {
  // =========================================================================
  // HOOKS: All Zustand stores and React hooks called unconditionally at top
  // =========================================================================
  const {
    playlist,
    currentTrackIndex,
    isPlaying,
    addTracksToPlaylist,
    removeTrack,
    playTrackAtIndex,
    togglePlay
  } = useAudioStore(useShallow(s => ({
    playlist: s.playlist,
    currentTrackIndex: s.currentTrackIndex,
    isPlaying: s.isPlaying,
    addTracksToPlaylist: s.addTracksToPlaylist,
    removeTrack: s.removeTrack,
    playTrackAtIndex: s.playTrackAtIndex,
    togglePlay: s.togglePlay
  })));

  const ytCurrentTrack = useYouTubeStore((s) => s.currentTrack);
  const isYtPlaying = useYouTubeStore((s) => s.isPlaying);
  const unifiedActiveTrack = useUnifiedTrackStore((s) => s.activeTrack);
  const isUnifiedPlaying = useUnifiedTrackStore((s) => s.isPlaying);
  const anyPlaying = isPlaying || isYtPlaying || isUnifiedPlaying;

  const {
    activeTab,
    searchQuery,
    formatFilter,
    selectedTrackForStems,
    isDropZoneCollapsed,
    setActiveTab,
    setSearchQuery,
    setFormatFilter,
    setSelectedTrackForStems,
    toggleDropZone,
  } = useLocalStore(
    useShallow((s) => ({
      activeTab: s.activeTab,
      searchQuery: s.searchQuery,
      formatFilter: s.formatFilter,
      selectedTrackForStems: s.selectedTrackForStems,
      isDropZoneCollapsed: s.isDropZoneCollapsed,
      setActiveTab: s.setActiveTab,
      setSearchQuery: s.setSearchQuery,
      setFormatFilter: s.setFormatFilter,
      setSelectedTrackForStems: s.setSelectedTrackForStems,
      toggleDropZone: s.toggleDropZone,
    }))
  );

  const {
    demucsAvailable,
    demucsVersion,
    installCmd,
    statusMessage,
    isCheckingAvailability,
    availabilityChecked,
    status: stemStatus,
    progress: stemProgress,
    error: stemError,
    activeMode: stemActiveMode,
    channels,
    activePreset,
    checkAvailability,
    startSeparation,
    setMode: setStemMode,
    setStemVolume,
    toggleMute,
    toggleSolo,
    applyPreset,
    reset: resetStems,
  } = useStemMixerStore(
    useShallow((s) => ({
      demucsAvailable: s.demucsAvailable,
      demucsVersion: s.demucsVersion,
      installCmd: s.installCmd,
      statusMessage: s.statusMessage,
      isCheckingAvailability: s.isCheckingAvailability,
      availabilityChecked: s.availabilityChecked,
      status: s.status,
      progress: s.progress,
      error: s.error,
      activeMode: s.activeMode,
      channels: s.channels,
      activePreset: s.activePreset,
      checkAvailability: s.checkAvailability,
      startSeparation: s.startSeparation,
      setMode: s.setMode,
      setStemVolume: s.setStemVolume,
      toggleMute: s.toggleMute,
      toggleSolo: s.toggleSolo,
      applyPreset: s.applyPreset,
      reset: s.reset,
    }))
  );

  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [stemChannelLevels, setStemChannelLevels] = useState<Record<StemType, number>>({
    vocals: 0,
    drums: 0,
    bass: 0,
    other: 0,
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Unified stem targets: Currently Playing (YouTube or Local) + all Local Library tracks
  const stemTargetOptions = useMemo(() => {
    const options: Array<{
      id: string;
      title: string;
      artist: string;
      source: 'youtube' | 'local';
      videoId?: string;
      formatBadge: string;
      rawLocalTrack?: TrackMetadata;
      isCurrentlyPlaying: boolean;
    }> = [];

    const activeLocal = playlist[currentTrackIndex] || null;
    if (ytCurrentTrack) {
      const cleanYtId = extractYouTubeId(ytCurrentTrack.videoId || ytCurrentTrack.id) || ytCurrentTrack.id;
      options.push({
        id: `yt_${cleanYtId}`,
        title: ytCurrentTrack.title,
        artist: ytCurrentTrack.channel,
        source: 'youtube',
        videoId: cleanYtId,
        formatBadge: 'YouTube Live',
        isCurrentlyPlaying: true,
      });
    } else if (unifiedActiveTrack?.source === 'youtube') {
      const cleanYtId = extractYouTubeId(unifiedActiveTrack.id) || unifiedActiveTrack.id;
      options.push({
        id: `yt_${cleanYtId}`,
        title: unifiedActiveTrack.title,
        artist: unifiedActiveTrack.artist,
        source: 'youtube',
        videoId: cleanYtId,
        formatBadge: 'YouTube Live',
        isCurrentlyPlaying: true,
      });
    } else if (activeLocal) {
      options.push({
        id: activeLocal.id,
        title: activeLocal.title,
        artist: activeLocal.artist,
        source: 'local',
        formatBadge: activeLocal.formatBadge || 'AUDIO',
        rawLocalTrack: activeLocal,
        isCurrentlyPlaying: true,
      });
    }

    for (const t of playlist) {
      if (!options.some((o) => o.id === t.id)) {
        const ytId = t.id.startsWith('yt_') ? extractYouTubeId(t.id.replace('yt_', '')) : undefined;
        options.push({
          id: t.id,
          title: t.title,
          artist: t.artist,
          source: ytId ? 'youtube' : 'local',
          videoId: ytId || undefined,
          formatBadge: t.formatBadge || (ytId ? 'YouTube HD' : 'AUDIO'),
          rawLocalTrack: t,
          isCurrentlyPlaying: false,
        });
      }
    }

    return options;
  }, [ytCurrentTrack, unifiedActiveTrack, playlist, currentTrackIndex]);

  const [selectedStemTargetId, setSelectedStemTargetId] = useState<string>('');

  // Auto-select currently playing track when entering Stems or when track changes
  useEffect(() => {
    if (selectedTrackForStems) {
      setSelectedStemTargetId(selectedTrackForStems.id);
      return;
    }
    if (stemTargetOptions.length > 0) {
      const playingItem = stemTargetOptions.find((o) => o.isCurrentlyPlaying);
      if (playingItem) {
        setSelectedStemTargetId(playingItem.id);
      } else if (!selectedStemTargetId || !stemTargetOptions.some((o) => o.id === selectedStemTargetId)) {
        setSelectedStemTargetId(stemTargetOptions[0].id);
      }
    }
  }, [stemTargetOptions, selectedTrackForStems, selectedStemTargetId]);

  const activeStemTarget = useMemo(
    () => stemTargetOptions.find((o) => o.id === selectedStemTargetId) || stemTargetOptions[0] || null,
    [stemTargetOptions, selectedStemTargetId]
  );

  // Check Demucs on demand only when Tab 2 is actively opened
  useEffect(() => {
    if (activeTab === 'stems' && !availabilityChecked) {
      checkAvailability();
    }
  }, [activeTab, availabilityChecked, checkAvailability]);

  // Telemetry loop for stem VU meters when Tab 2 is active and playing (paused when unfocused)
  useEffect(() => {
    if (activeTab !== 'stems' || !anyPlaying) return;
    const interval = setInterval(() => {
      if (!isAppFocused() || useAudioStore.getState().isCinemaOpen) return;
      if (audioEngine.stemMixer) {
        const states = audioEngine.stemMixer.getChannelStates();
        setStemChannelLevels({
          vocals: states.vocals.rms,
          drums: states.drums.rms,
          bass: states.bass.rms,
          other: states.other.rms,
        });
      }
    }, 100);
    return () => clearInterval(interval);
  }, [activeTab, anyPlaying]);

  // Track processing helpers
  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsLoadingFiles(true);
    try {
      const parsedTracks: TrackMetadata[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (file.type.startsWith('audio/') || /\.(mp3|wav|flac|aac|ogg|m4a|alac|aiff|aif|opus)$/i.test(file.name)) {
          const track = await parseAudioMetadata(file);
          parsedTracks.push(track);
        }
      }
      if (parsedTracks.length > 0) {
        addTracksToPlaylist(parsedTracks);
        // Default stem selection to first added track if none selected
        if (!selectedTrackForStems) {
          setSelectedTrackForStems(parsedTracks[0]);
        }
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

  const formatDuration = (secs: number) => {
    if (isNaN(secs) || secs < 0) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  // Filtered tracks based on search query and format badge
  const filteredPlaylist = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return playlist.filter((track) => {
      const matchesSearch =
        !q ||
        track.title.toLowerCase().includes(q) ||
        track.artist.toLowerCase().includes(q) ||
        track.album.toLowerCase().includes(q) ||
        track.fileName.toLowerCase().includes(q);

      if (!matchesSearch) return false;

      if (formatFilter === 'ALL') return true;
      const trackExt = track.formatBadge || track.fileName.split('.').pop()?.toUpperCase() || '';
      return trackExt === formatFilter;
    });
  }, [playlist, searchQuery, formatFilter]);

  const [libraryTop, setLibraryTop] = useState(0);
  const virtualLibrary = filteredPlaylist.length > 80;
  const rowHeight = 60;
  const windowRows = 24;
  const firstRow = virtualLibrary ? Math.min(filteredPlaylist.length - windowRows,
    Math.max(0, libraryTop - 4)) : 0;
  const lastRow = virtualLibrary ? Math.min(filteredPlaylist.length, firstRow + windowRows) : filteredPlaylist.length;
  const currentTrack = playlist[currentTrackIndex];

  const handleSendToStemMixer = (track: TrackMetadata) => {
    setSelectedTrackForStems(track);
    setSelectedStemTargetId(track.id);
    setActiveTab('stems');
  };

  const handleStartStemSeparation = () => {
    if (!activeStemTarget) return;
    startSeparation({
      trackId: activeStemTarget.id,
      videoId: activeStemTarget.videoId,
      filePath: activeStemTarget.rawLocalTrack?.filePath,
      fileBlob: activeStemTarget.rawLocalTrack?.fileBlob,
      fileName: activeStemTarget.rawLocalTrack?.fileName,
      title: activeStemTarget.title,
    });
  };

  const formatBadgeColors: Record<string, { bg: string; text: string; border: string }> = {
    FLAC: { bg: 'bg-cyan-500/15', text: 'text-cyan-300', border: 'border-cyan-500/30' },
    WAV: { bg: 'bg-violet-500/15', text: 'text-violet-300', border: 'border-violet-500/30' },
    ALAC: { bg: 'bg-sky-500/15', text: 'text-sky-300', border: 'border-sky-500/30' },
    AIFF: { bg: 'bg-indigo-500/15', text: 'text-indigo-300', border: 'border-indigo-500/30' },
    MP3: { bg: 'bg-amber-500/15', text: 'text-amber-300', border: 'border-amber-500/30' },
    M4A: { bg: 'bg-emerald-500/15', text: 'text-emerald-300', border: 'border-emerald-500/30' },
    AAC: { bg: 'bg-blue-500/15', text: 'text-blue-300', border: 'border-blue-500/30' },
    OGG: { bg: 'bg-rose-500/15', text: 'text-rose-300', border: 'border-rose-500/30' },
    OPUS: { bg: 'bg-teal-500/15', text: 'text-teal-300', border: 'border-teal-500/30' },
  };

  return (
    <div
      className="neo-tactile-page flex-1 flex flex-col h-full overflow-y-auto custom-scrollbar select-none text-white px-5 sm:px-8 pt-5 pb-28"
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
        accept="audio/*,.mp3,.wav,.flac,.aac,.ogg,.m4a,.alac,.aiff,.aif,.opus"
        onChange={(e) => handleFiles(e.target.files)}
        className="hidden"
      />

      {/* =========================================================================
          1. CLEAN TOP HEADER & 2-TAB SEGMENTED NAVIGATION
          ========================================================================= */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5 shrink-0">
        {/* Left: Title + Live Status Badge */}
        <div className="flex items-center gap-3.5 flex-wrap">
          <h1 className="font-extrabold text-2xl tracking-tight text-white">
            Local & Stems
          </h1>

          {/* Status Badge */}
          {anyPlaying && (ytCurrentTrack || unifiedActiveTrack || currentTrack) ? (
            <div className="flex items-center gap-2 px-3.5 py-1 rounded-full text-xs font-semibold bg-cyan-500/20 text-cyan-200 border border-cyan-400/40">
              <span className="w-2 h-2 rounded-full bg-[#2ee6ff] animate-pulse shrink-0" />
              <span className="truncate max-w-[220px]">
                Playing: {ytCurrentTrack?.title || unifiedActiveTrack?.title || currentTrack?.title}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-semibold nt-recessed text-slate-200 tabular-nums">
              <Music2 className="w-3.5 h-3.5 text-[#2ee6ff] shrink-0" />
              <span>{playlist.length} Tracks in Library</span>
            </div>
          )}
        </div>

        {/* Right: Segmented Mode Pill & Cinema */}
        <div className="flex items-center gap-2.5">
          {onOpenCinema && (
            <button
              onClick={onOpenCinema}
              className="px-3.5 py-2 rounded-full nt-pill flex items-center gap-1.5 text-xs font-bold cursor-pointer"
              title="Open Ambient Cinema Lounge"
              aria-label="Open Ambient Cinema Lounge"
            >
              <Tv className="w-3.5 h-3.5 text-[#315efb]" />
              <span className="hidden sm:inline">Cinema</span>
            </button>
          )}

          <div className="flex items-center gap-1 nt-recessed p-1.5 rounded-full">
            <button
              onClick={() => setActiveTab('library')}
              className={`px-4 py-1.5 rounded-full text-xs font-bold flex items-center gap-2 cursor-pointer ${
                activeTab === 'library'
                  ? 'nt-pill-active'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Music2 className="w-3.5 h-3.5" />
              <span>Local Library</span>
            </button>

            <button
              onClick={() => setActiveTab('stems')}
              className={`px-4 py-1.5 rounded-full text-xs font-bold flex items-center gap-2 cursor-pointer ${
                activeTab === 'stems'
                  ? 'nt-pill-active nt-cyan-ring'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Disc3 className="w-3.5 h-3.5" />
              <span>AI 4-Stem Mixer</span>
            </button>

            <button
              onClick={() => setActiveTab('mashup')}
              className={`px-4 py-1.5 rounded-full text-xs font-bold flex items-center gap-2 cursor-pointer ${
                activeTab === 'mashup'
                  ? 'nt-pill-active nt-cyan-ring'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Live Mashup Deck</span>
            </button>
          </div>
        </div>
      </div>

      {/* =========================================================================
          TAB 1: LOCAL LIBRARY WORKSPACE
          ========================================================================= */}
      {activeTab === 'library' && (
        <div className="space-y-4">
          {/* Collapsible Drop Zone Card */}
          <div className="nt-shell-hero overflow-hidden">
            <div className="px-5 py-3.5 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Upload className="w-4 h-4 text-[#2ee6ff]" />
                <span>Lossless Import Hub (FLAC, WAV, ALAC, AIFF, MP3, M4A, OGG, OPUS)</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isLoadingFiles}
                  className="px-3.5 py-1.5 rounded-full nt-pill-active text-xs font-bold cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isLoadingFiles ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  <span>Select Files</span>
                </button>
                <button
                  onClick={toggleDropZone}
                  className="p-1.5 rounded-full nt-pill cursor-pointer"
                  title={isDropZoneCollapsed ? 'Expand Drop Zone' : 'Collapse Drop Zone'}
                >
                  {isDropZoneCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {!isDropZoneCollapsed && (
              <div
                onClick={() => fileInputRef.current?.click()}
                className={`p-6 m-4 border-2 border-dashed rounded-2xl flex flex-col items-center justify-center gap-2 cursor-pointer transition-all duration-200 ${
                  isDraggingOver
                    ? 'border-[#2ee6ff] bg-cyan-500/15 scale-[0.99]'
                    : 'border-white/25 hover:border-[#2ee6ff]/60 nt-recessed'
                }`}
              >
                <div className="w-12 h-12 rounded-2xl nt-pill flex items-center justify-center">
                  <FileAudio className="w-6 h-6 text-[#315efb]" />
                </div>
                <div className="text-center">
                  <p className="text-sm font-bold text-white">
                    Drop audio files here or click to browse
                  </p>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Genuine header metadata inspection &amp; direct local decoding without full-file buffering
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Filter, Search & Count Bar */}
          <div className="nt-shell p-4 flex flex-wrap items-center justify-between gap-3">
            {/* Search Input */}
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tracks, artists, albums..."
                className="w-full nt-input-recessed rounded-full pl-10 pr-8 py-2 text-xs focus:outline-none"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Format Filter Pills */}
            <div className="flex items-center gap-2 flex-wrap">
              {(['ALL', 'FLAC', 'WAV', 'ALAC', 'AIFF', 'MP3', 'M4A', 'OGG', 'OPUS'] as FormatFilter[]).map((fmt) => (
                <button
                  key={fmt}
                  onClick={() => setFormatFilter(fmt)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                    formatFilter === fmt
                      ? 'nt-pill-active'
                      : 'nt-pill'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>

            {/* Track Count */}
            <div className="text-xs font-medium text-slate-300 tabular-nums">
              Showing <span className="text-white font-bold">{filteredPlaylist.length}</span> of{' '}
              <span className="text-white font-bold">{playlist.length}</span> tracks
            </div>
          </div>

          {/* Genuine Sample Rate Distinction Strip */}
          {currentTrack && (
            <div className="nt-shell px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[11px]">
              <div className="flex items-center gap-2 text-slate-200 font-semibold">
                <FileAudio className="w-3.5 h-3.5 text-[#2ee6ff]" />
                <span>Active Source:</span>
                <span className="text-white font-bold">
                  {currentTrack.sourceLabel || formatSourceQualityBadge(currentTrack)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-4 tabular-nums text-slate-300">
                <span>
                  Source Rate:{' '}
                  <strong className="text-cyan-300">
                    {currentTrack.sampleRate ? `${(currentTrack.sampleRate / 1000).toFixed(1)} kHz` : 'Unavailable'}
                  </strong>
                </span>
                <span>
                  Processing Rate:{' '}
                  <strong className="text-white">{(audioEngine.ctx.sampleRate / 1000).toFixed(1)} kHz</strong>
                </span>
                <span>
                  Output Device:{' '}
                  <strong className="text-slate-200">OS-Managed Shared</strong>
                </span>
              </div>
            </div>
          )}

          {/* High-Density Track Table */}
          <div className="nt-shell overflow-hidden">
            {filteredPlaylist.length === 0 ? (
              <div className="py-16 px-4 flex flex-col items-center justify-center text-center">
                <Music2 className="w-12 h-12 text-cyan-300/60 mb-3" />
                <h3 className="text-base font-bold text-white">
                  {playlist.length === 0 ? 'No local tracks loaded yet' : 'No tracks match your filter'}
                </h3>
                <p className="text-xs text-slate-300 mt-1 max-w-sm">
                  {playlist.length === 0
                    ? 'Drag and drop your audio files above or click Select Files to begin playback.'
                    : 'Try clearing your search query or switching the format filter to ALL.'}
                </p>
                {playlist.length > 0 && searchQuery && (
                  <button
                    onClick={() => {
                      setSearchQuery('');
                      setFormatFilter('ALL');
                    }}
                    className="mt-4 px-5 py-2 rounded-full nt-pill-active text-xs font-bold cursor-pointer"
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            ) : (
              <div className={virtualLibrary ? 'max-h-[720px] overflow-auto' : 'overflow-x-auto'}
                onScroll={e => { if (virtualLibrary) setLibraryTop(Math.floor(e.currentTarget.scrollTop / rowHeight)); }}>
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/10 bg-slate-950/35 text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                      <th className="py-3 px-4 w-12 text-center">#</th>
                      <th className="py-3 px-4">Title & Artist</th>
                      <th className="py-3 px-4 hidden md:table-cell">Album</th>
                      <th className="py-3 px-4 w-24 text-center">Format</th>
                      <th className="py-3 px-4 w-20 text-right">Duration</th>
                      <th className="py-3 px-4 w-32 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] text-xs">
                    {firstRow > 0 && <tr aria-hidden="true"><td colSpan={6} style={{height:firstRow*rowHeight}} /></tr>}
                    {filteredPlaylist.slice(firstRow,lastRow).map((track, offset) => {
                      const idx = firstRow + offset;
                      const isCurrent = currentTrack?.id === track.id;
                      const rawExt = track.formatBadge || track.fileName.split('.').pop()?.toUpperCase() || 'AUDIO';
                      const badgeStyle = formatBadgeColors[rawExt] || {
                        bg: 'bg-slate-500/15',
                        text: 'text-slate-300',
                        border: 'border-slate-500/30',
                      };

                      return (
                        <tr
                          key={track.id}
                          style={virtualLibrary ? {height:rowHeight} : undefined}
                          className={`transition-colors group track-row-contain ${
                            isCurrent
                              ? 'bg-cyan-500/10 border-l-4 border-l-[#2ee6ff]'
                              : 'hover:bg-white/[0.04]'
                          }`}
                        >
                          {/* Index / Play Indicator */}
                          <td className="py-3 px-4 text-center text-slate-400">
                            {isCurrent && isPlaying ? (
                              <div className="flex items-center justify-center gap-0.5 h-3">
                                <span className="w-1 bg-[#2ee6ff] animate-pulse h-full rounded-full" />
                                <span className="w-1 bg-[#2ee6ff] animate-pulse h-2/3 rounded-full delay-75" />
                                <span className="w-1 bg-[#2ee6ff] animate-pulse h-4/5 rounded-full delay-150" />
                              </div>
                            ) : (
                              <span className="tabular-nums font-medium group-hover:hidden">{idx + 1}</span>
                            )}
                            <button
                              onClick={() => {
                                const realIdx = playlist.findIndex((t) => t.id === track.id);
                                if (isCurrent) {
                                  togglePlay();
                                } else if (realIdx !== -1) {
                                  playTrackAtIndex(realIdx);
                                }
                              }}
                              className={`cursor-pointer ${isCurrent ? 'block' : 'hidden group-hover:block'} mx-auto text-[#2ee6ff] hover:text-white`}
                            >
                              {isCurrent && isPlaying ? (
                                <Pause className="w-3.5 h-3.5 fill-current" />
                              ) : (
                                <Play className="w-3.5 h-3.5 fill-current" />
                              )}
                            </button>
                          </td>

                          {/* Title & Artist */}
                          <td className="py-3 px-4">
                            <div className="font-bold text-white text-xs truncate max-w-xs md:max-w-md">
                              {track.title}
                            </div>
                            <div className="text-[11px] text-slate-300 truncate max-w-xs md:max-w-md mt-0.5">
                              {track.artist}
                              {track.sourceLabel && (
                                <span className="ml-2 text-[10px] text-cyan-300/90 font-medium">
                                  • {track.sourceLabel}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Album */}
                          <td className="py-3 px-4 hidden md:table-cell text-slate-300 truncate max-w-[200px]">
                            {track.album || 'Local Studio Audio'}
                          </td>

                          {/* Format Badge */}
                          <td className="py-3 px-4 text-center">
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${badgeStyle.bg} ${badgeStyle.text} ${badgeStyle.border}`}
                            >
                              {rawExt}
                            </span>
                          </td>

                          {/* Duration */}
                          <td className="py-3 px-4 text-right tabular-nums text-slate-200">
                            {formatDuration(track.duration)}
                          </td>

                          {/* Actions */}
                          <td className="py-3 px-4 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              {/* Separate Stems */}
                              <button
                                onClick={() => handleSendToStemMixer(track)}
                                className="p-1.5 rounded-full nt-pill cursor-pointer"
                                title="Open in AI 4-Stem Mixer"
                              >
                                <Disc3 className="w-3.5 h-3.5 text-[#315efb]" />
                              </button>

                              {/* Remove Track */}
                              <button
                                onClick={() => removeTrack(track.id)}
                                className="p-1.5 rounded-full nt-chip-dark text-rose-300 hover:text-rose-200 cursor-pointer"
                                title="Remove from Playlist"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {lastRow < filteredPlaylist.length && <tr aria-hidden="true"><td colSpan={6} style={{height:(filteredPlaylist.length-lastRow)*rowHeight}} /></tr>}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 2: AI 4-STEM MIXER WORKSPACE
          ========================================================================= */}
      {activeTab === 'stems' && (
        <div className="space-y-5">
          {/* Top Mode Pill Switch + Target Song Picker + Action Card */}
          <div className="nt-shell-hero p-5 space-y-4">
            {/* 2-Mode Switch */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                  Stem Engine Mode:
                </span>
                <div className="flex items-center gap-1 nt-recessed p-1 rounded-full">
                  <button
                    onClick={() => setStemMode('dsp-fallback')}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                      stemActiveMode === 'dsp-fallback'
                        ? 'nt-pill-active nt-cyan-ring'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    ⚡ Live Real-Time 4-Stem DSP
                  </button>
                  <button
                    onClick={() => setStemMode('demucs')}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                      stemActiveMode === 'demucs'
                        ? 'nt-pill-active nt-cyan-ring'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    🧠 Studio AI Separation
                  </button>
                </div>
              </div>

              <span className="text-[11px] text-cyan-200 font-semibold">
                {stemActiveMode === 'dsp-fallback'
                  ? 'Active on any playing YouTube or Local song (Single & Dual Speaker)'
                  : 'Synchronized 4-WAV Neural Stem Mode'}
              </span>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3">
              {/* Track Selector + Quick Local Upload */}
              <div className="flex-1 min-w-[240px]">
                <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  Target Song (YouTube Live or Local File)
                </label>
                <div className="flex items-center gap-2 min-w-0">
                  <select
                    value={activeStemTarget?.id || ''}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedStemTargetId(nextId);
                      const foundLocal = playlist.find((t) => t.id === nextId) || null;
                      setSelectedTrackForStems(foundLocal);
                    }}
                    className="flex-1 min-w-0 truncate nt-select-pearl px-3.5 py-2.5 text-xs font-bold cursor-pointer"
                  >
                    {stemTargetOptions.length === 0 ? (
                      <option value="">Play any YouTube track or add local audio...</option>
                    ) : (
                      stemTargetOptions.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.isCurrentlyPlaying ? '▶ Playing: ' : ''}
                          {item.title} — {item.artist} ({item.formatBadge})
                        </option>
                      ))
                    )}
                  </select>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isLoadingFiles}
                    className="px-3.5 py-2.5 rounded-2xl nt-pill text-xs font-bold shrink-0 cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                    title="Add Local Audio (.mp3 / .wav / .flac)"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#315efb]" />
                    <span className="hidden sm:inline">Add Local Audio</span>
                  </button>
                </div>
              </div>

              {/* Separate 4 Stems + Reset Buttons */}
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  onClick={handleStartStemSeparation}
                  disabled={!activeStemTarget || stemStatus === 'separating'}
                  className="px-5 py-2.5 rounded-full nt-pill-active font-bold text-xs cursor-pointer disabled:opacity-50 flex items-center gap-2 whitespace-nowrap"
                >
                  {stemStatus === 'separating' ? (
                    <>
                      <NeoDottedLoader size={18} />
                      <span className="tabular-nums">Separating ({stemProgress}%)...</span>
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-4 h-4 text-[#2ee6ff]" />
                      <span>Separate 4 Stems</span>
                    </>
                  )}
                </button>

                <button
                  onClick={resetStems}
                  className="px-4 py-2.5 rounded-full nt-pill text-xs font-bold cursor-pointer"
                  title="Reset Mixer Channels"
                >
                  Reset
                </button>
              </div>
            </div>

            {stemStatus === 'error' && stemError && (
              <div className="nt-recessed px-3.5 py-2.5 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
                <span>{stemError}</span>
                <button
                  type="button"
                  onClick={() => checkAvailability(true)}
                  disabled={isCheckingAvailability}
                  className="px-3 py-1 rounded-full nt-pill text-[11px] font-bold cursor-pointer"
                >
                  {isCheckingAvailability ? 'Checking...' : 'Re-check Demucs'}
                </button>
              </div>
            )}
          </div>

          {/* Preset Buttons */}
          <div className="nt-shell p-4 flex items-center gap-2.5 overflow-x-auto">
            <span className="text-[11px] font-bold text-slate-300 uppercase tracking-wider shrink-0 mr-1">
              Presets:
            </span>
            {PRESETS.map((p) => (
              <button
                key={p.name}
                onClick={() => applyPreset(p.name)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold shrink-0 cursor-pointer ${
                  activePreset === p.name
                    ? 'nt-pill-active nt-cyan-ring'
                    : 'nt-pill'
                }`}
                title={p.desc}
              >
                {p.name}
              </button>
            ))}
          </div>

          {/* 4 Channel Strips Grid (Zero Overflow / Clean S & M Alignment at 100% Zoom) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {(['vocals', 'drums', 'bass', 'other'] as StemType[]).map((type) => {
              const cfg = STEM_CONFIG[type];
              const Icon = cfg.icon;
              const ch = channels[type];
              const level = stemChannelLevels[type] || 0;

              return (
                <div
                  key={type}
                  className={`nt-shell p-4 flex flex-col justify-between gap-3.5 overflow-hidden min-w-0 transition-transform ${
                    ch.soloed ? 'nt-cyan-ring' : ''
                  }`}
                >
                  {/* Row 1: Icon + Stem Title + Gain % Badge */}
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-2 rounded-xl nt-recessed text-[#2ee6ff] shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <h4 className="font-bold text-sm text-white truncate">
                        {cfg.label}
                      </h4>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums shrink-0 ${
                        ch.muted
                          ? 'bg-rose-500/20 text-rose-200 border border-rose-400/40'
                          : ch.soloed
                          ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
                          : 'bg-cyan-500/15 text-cyan-200 border border-cyan-400/30'
                      }`}
                    >
                      {Math.round(ch.volume * 100)}%
                    </span>
                  </div>

                  {/* Row 2: Status + Solo (S) & Mute (M) Buttons Neatly Inside Card */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                    <span className={`text-[10.5px] font-bold uppercase tracking-wider truncate ${
                      ch.muted ? 'text-rose-300' : ch.soloed ? 'text-emerald-300' : 'text-slate-300'
                    }`}>
                      {ch.muted ? 'MUTED' : ch.soloed ? 'SOLO' : 'ACTIVE'}
                    </span>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => toggleSolo(type)}
                        className={`w-8 h-8 rounded-full text-[11px] font-black cursor-pointer shrink-0 flex items-center justify-center ${
                          ch.soloed
                            ? 'nt-pill-emerald'
                            : 'nt-pill'
                        }`}
                        title="Solo (S)"
                        aria-label={`Solo ${cfg.label}`}
                      >
                        S
                      </button>
                      <button
                        onClick={() => toggleMute(type)}
                        className={`w-8 h-8 rounded-full text-[11px] font-black cursor-pointer shrink-0 flex items-center justify-center ${
                          ch.muted
                            ? 'nt-pill-danger'
                            : 'nt-pill'
                        }`}
                        title="Mute (M)"
                        aria-label={`Mute ${cfg.label}`}
                      >
                        M
                      </button>
                    </div>
                  </div>

                  {/* Volume Slider & Level Meter Inside Recessed Bay */}
                  <div className="nt-recessed p-3 space-y-2.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-300 tabular-nums">
                      <span>Volume</span>
                      <span className="font-bold text-cyan-200">{Math.round(ch.volume * 100)}%</span>
                    </div>
                    <NeoSlider
                      min={0}
                      max={1.5}
                      step={0.01}
                      value={ch.volume}
                      showTicks
                      ariaLabel={`${cfg.label} Volume`}
                      onChange={(val) => setStemVolume(type, val)}
                    />

                    {/* VU Level Meter Bar */}
                    <div className="h-2 w-full bg-slate-950/90 rounded-full overflow-hidden border border-white/10">
                      <div
                        className="h-full bg-gradient-to-r from-[#315efb] to-[#2ee6ff] transition-all duration-75"
                        style={{ width: `${Math.min(100, Math.round(level * 100))}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Demucs Status Card */}
          <div className="nt-shell p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              {demucsAvailable ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
              ) : (
                <Cpu className="w-4 h-4 text-[#2ee6ff] shrink-0" />
              )}
              <div className="min-w-0">
                <span className="font-bold text-white">
                  {demucsAvailable ? `Meta Demucs Active (${demucsVersion})` : 'Live Real-Time 4-Stem DSP Active'}
                </span>
                <span className="text-slate-300 ml-2">
                  {demucsAvailable ? 'Neural 4-stem model ready' : statusMessage || `Install: ${installCmd}`}
                </span>
              </div>
            </div>

            <button
              onClick={() => checkAvailability(true)}
              disabled={isCheckingAvailability}
              className="px-4 py-1.5 rounded-full nt-pill text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0"
            >
              {isCheckingAvailability ? 'Checking...' : 'Check Again'}
            </button>
          </div>
        </div>
      )}
      {/* =========================================================================
          TAB 3: LIVE AI MASHUP DECK (SONG A VOCALS + SONG B BEAT + AUTO-BPM)
          ========================================================================= */}
      {activeTab === 'mashup' && <MashupDeckView />}
    </div>
  );
};
