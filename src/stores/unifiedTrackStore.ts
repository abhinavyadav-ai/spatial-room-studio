import { create } from 'zustand';
import { getTrackThumbnail, DEFAULT_TRACK_THUMBNAIL } from '../utils/getTrackThumbnail';

export interface UnifiedTrack {
  id: string;
  title: string;
  artist: string;
  thumbnail: string;
  duration: number;
  durationStr?: string;
  source: 'youtube' | 'local' | 'discover';
  rawTrack?: unknown;
}

export interface UnifiedTrackStoreState {
  activeTrack: UnifiedTrack | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;

  // Actions
  setActiveTrack: (track: Partial<UnifiedTrack> & { id: string; title: string }) => void;
  setIsPlaying: (isPlaying: boolean) => void;
  syncTime: (currentTime: number, duration: number) => void;
  clearTrack: () => void;
}

export const useUnifiedTrackStore = create<UnifiedTrackStoreState>()((set, get) => ({
  activeTrack: null,
  isPlaying: false,
  currentTime: 0,
  duration: 0,

  setActiveTrack: (track) => {
    const thumb = getTrackThumbnail(track) || track.thumbnail || DEFAULT_TRACK_THUMBNAIL;
    const dur = track.duration || 0;
    set({
      activeTrack: {
        id: track.id,
        title: track.title || 'Unknown Title',
        artist: track.artist || 'Unknown Artist',
        thumbnail: thumb,
        duration: dur,
        durationStr: track.durationStr,
        source: track.source || 'youtube',
        rawTrack: track.rawTrack || track,
      },
      duration: dur,
      currentTime: 0,
      isPlaying: true,
    });
  },

  setIsPlaying: (isPlaying: boolean) => set({ isPlaying }),

  syncTime: (currentTime: number, duration: number) => {
    const curDur = get().duration;
    const resolvedDuration = duration > 0 ? duration : curDur;
    const current = get().activeTrack;
    const shouldUpdateTrack = current && current.duration !== resolvedDuration;
    set({
      currentTime,
      duration: resolvedDuration,
      ...(shouldUpdateTrack ? { activeTrack: { ...current, duration: resolvedDuration } } : {}),
    });
  },

  clearTrack: () => set({ activeTrack: null, isPlaying: false, currentTime: 0, duration: 0 }),
}));
