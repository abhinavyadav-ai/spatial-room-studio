import { create } from 'zustand';
import { youtubeClient, type YouTubeTrack, type YouTubeStatus, type OfflineTrack } from '../services/youtubeClient';
import { audioEngine } from '../audio/AudioEngine';
import type { PlaybackState } from '../audio/PlaybackManager';
import { useAudioStore } from './audioStore';
import { useUnifiedTrackStore } from './unifiedTrackStore';
import { extractYouTubeId } from '../utils/getTrackThumbnail';
import { buildBackendUrl } from '../utils/backendUrl';

export type { OfflineTrack };

export interface YouTubeChapter {
  title: string;
  start: number;
  startStr: string;
  end?: number;
}

export interface YouTubeStoreState {
  status: YouTubeStatus | null;
  checkingStatus: boolean;
  category: string;
  query: string;
  loading: boolean;
  tracks: YouTubeTrack[];
  upNext: YouTubeTrack[];
  currentTrack: YouTubeTrack | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  videoUrl: string | null;
  videoLoading: boolean;
  videoMode: 'video' | 'visualizer' | 'liquid-wave' | 'ferrofluid' | 'hidden';

  // Advanced YouTube Music & Studio Features
  suggestions: string[];
  recentSearches: string[];
  isSearchingSuggest: boolean;
  chapters: YouTubeChapter[];
  currentChapter: string | null;
  offlineTracks: OfflineTrack[];
  downloadingIds: Set<string>;
  activeMediaTab: 'song' | 'video';
  searchError: string | null;
  playbackState: PlaybackState;
  playbackError: string | null;

  // Actions
  init: () => Promise<void>;
  loadChaptersForCurrentTrack: () => Promise<void>;
  selectCategory: (cat: string) => Promise<void>;
  search: (q: string) => Promise<void>;
  clearSearch: () => void;
  playTrack: (track: YouTubeTrack) => Promise<void>;
  togglePlay: () => void;
  nextTrack: () => Promise<void>;
  nextTrackWithCrossfade: () => Promise<void>;
  prevTrack: () => Promise<void>;
  seek: (seconds: number) => void;
  setVideoMode: (mode: 'video' | 'visualizer' | 'liquid-wave' | 'ferrofluid' | 'hidden') => void;
  addToLocalPlaylist: (track: YouTubeTrack) => void;

  // New UX Actions
  fetchSuggestions: (q: string) => Promise<void>;
  addRecentSearch: (q: string) => void;
  removeRecentSearch: (q: string) => void;
  clearRecentSearches: () => void;
  importPlaylistOrUrl: (url: string) => Promise<{ title: string; tracks: YouTubeTrack[]; count: number; isPlaylist?: boolean } | null>;
  downloadTrack: (track: YouTubeTrack) => Promise<boolean>;
  fetchOfflineTracks: () => Promise<void>;
  deleteOfflineTrack: (id: string) => Promise<void>;
  playOfflineTrack: (track: OfflineTrack) => Promise<void>;
  setActiveMediaTab: (tab: 'song' | 'video') => void;
  seekToChapter: (startSecs: number) => void;
}

const CACHED_YT_TRENDING_KEY = 'yt_trending_cached_v1';
const RECENT_SEARCHES_KEY = 'yt_recent_searches_v1';
let ytPlaySelectSeq = 0;

export const DEFAULT_TRENDING_TRACKS: YouTubeTrack[] = [
  {
    id: '34Na4j8AVgA',
    title: 'Starboy (Official Audio / 96k Spatial Master)',
    channel: 'The Weeknd ft. Daft Punk',
    duration: 230,
    durationStr: '3:50',
    thumbnail: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=600&auto=format&fit=crop&q=80',
    viewCount: 2400000000,
    url: 'https://youtube.com/watch?v=34Na4j8AVgA',
  },
  {
    id: '4NRXx6U8ABQ',
    title: 'Blinding Lights (Ultra HD Spatial Studio)',
    channel: 'The Weeknd',
    duration: 200,
    durationStr: '3:20',
    thumbnail: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=600&auto=format&fit=crop&q=80',
    viewCount: 4100000000,
    url: 'https://youtube.com/watch?v=4NRXx6U8ABQ',
  },
  {
    id: 'dX3k_QDnzHE',
    title: 'Midnight City (8D Audio Experience)',
    channel: 'M83',
    duration: 243,
    durationStr: '4:03',
    thumbnail: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80',
    viewCount: 540000000,
    url: 'https://youtube.com/watch?v=dX3k_QDnzHE',
  },
  {
    id: 'MV_3Dpw-BRY',
    title: 'Nightcall (Drive Synthwave Remaster)',
    channel: 'Kavinsky',
    duration: 258,
    durationStr: '4:18',
    thumbnail: 'https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?w=600&auto=format&fit=crop&q=80',
    viewCount: 310000000,
    url: 'https://youtube.com/watch?v=MV_3Dpw-BRY',
  },
];

function loadInitialTrendingTracks(): YouTubeTrack[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(CACHED_YT_TRENDING_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const hasDummy = parsed.some((t: YouTubeTrack) => t.id && t.id.startsWith('trending-'));
          if (!hasDummy) return parsed;
        }
      }
    }
  } catch {}
  return DEFAULT_TRENDING_TRACKS;
}

function loadRecentSearches(): string[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(RECENT_SEARCHES_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed.slice(0, 6);
      }
    }
  } catch {}
  return [];
}

function saveRecentSearches(searches: string[]) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(searches.slice(0, 6)));
    }
  } catch {}
}

export const useYouTubeStore = create<YouTubeStoreState>((set, get) => {
  return {
    status: null,
    checkingStatus: true,
    category: 'all',
    query: '',
    loading: false,
    tracks: loadInitialTrendingTracks(),
    upNext: [],
    currentTrack: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    videoUrl: null,
    videoLoading: false,
    videoMode: 'hidden',

    // New Supercharged states
    suggestions: [],
    recentSearches: loadRecentSearches(),
    isSearchingSuggest: false,
    chapters: [],
    currentChapter: null,
    offlineTracks: [],
    downloadingIds: new Set<string>(),
    activeMediaTab: 'song',
    searchError: null,
    playbackState: 'IDLE',
    playbackError: null,

    init: async () => {
      if (get().status?.available && !get().checkingStatus) {
        return;
      }
      get().fetchOfflineTracks();
      const status = await youtubeClient.getStatus();
      set({ status, checkingStatus: false });

      if (status.available && get().tracks.length === 0) {
        get().selectCategory('all');
      }
    },

    loadChaptersForCurrentTrack: async () => {
      const track = get().currentTrack;
      if (!track) return;
      try {
        const chapters = await youtubeClient.getChapters(track.id);
        if (chapters && chapters.length > 0) {
          set({ chapters, currentChapter: chapters[0].title });
        }
      } catch {}
    },

    selectCategory: async (category: string) => {
      set({ category, loading: true, query: '' });
      if (category === 'offline') {
        await get().fetchOfflineTracks();
        set({ loading: false });
        return;
      }
      try {
        const tracks = await youtubeClient.getHomeMixes(category);
        if (tracks && tracks.length > 0) {
          try {
            localStorage.setItem(CACHED_YT_TRENDING_KEY, JSON.stringify(tracks.slice(0, 24)));
          } catch {}
        }
        set({ tracks, loading: false });
      } catch (err) {
        console.warn('Error loading category tracks:', err);
        set({ loading: false });
      }
    },

    search: async (q: string) => {
      const trimmed = q.trim();
      if (!trimmed) {
        get().clearSearch();
        return;
      }
      get().addRecentSearch(trimmed);
      set({ query: trimmed, loading: true, searchError: null, suggestions: [] });
      try {
        const tracks = await youtubeClient.search(trimmed, 24);
        // Discard stale response if active query changed or was cleared
        if (get().query !== trimmed) return;

        if (!tracks || tracks.length === 0) {
          set({
            tracks: [],
            loading: false,
            searchError: `No results found for "${trimmed}".`,
          });
        } else {
          set({ tracks, loading: false, searchError: null });
        }
      } catch (err: unknown) {
        if (get().query !== trimmed) return;
        console.warn('Search error:', err);
        set({
          tracks: [],
          loading: false,
          searchError: (err instanceof Error ? err.message : String(err)) || 'Search request failed. Please check network.',
        });
      }
    },

    clearSearch: () => {
      set({ query: '', searchError: null });
      const currentCat = get().category || 'all';
      if (currentCat !== 'offline') {
        get().selectCategory(currentCat);
      }
    },

    playTrack: async (track: YouTubeTrack) => {
      const seq = ++ytPlaySelectSeq;
      // Cancel any in-flight video and related requests immediately on track change
      youtubeClient.cancelActiveVideoRequest();
      youtubeClient.cancelActiveRelatedRequest();

      // 1. Instant UI update in < 16ms
      set({
        currentTrack: track,
        videoLoading: false,
        videoUrl: null,
        currentTime: 0,
        duration: track.duration,
        isPlaying: true,
        chapters: [],
        currentChapter: null,
        playbackState: 'RESOLVING',
        playbackError: null,
      });

      // Update unified track store immediately so Right Panel and Mini Player sync in real-time
      useUnifiedTrackStore.getState().setActiveTrack({
        id: track.id,
        title: track.title,
        artist: track.channel,
        duration: track.duration,
        durationStr: track.durationStr,
        thumbnail: track.thumbnail,
        source: 'youtube',
        rawTrack: track,
      });

      // Pause local audio store if playing
      const localState = useAudioStore.getState();
      if (localState.isPlaying) {
        useAudioStore.setState({ isPlaying: false });
      }

      audioEngine.setInputSource('player');

      // Configure Deck B pre-buffering callback when 15s remain
      if (audioEngine.playbackManager) {
        audioEngine.playbackManager.onPreloadNextTrack = () => {
          const { tracks, upNext } = get();
          const nextInQueue = upNext[0] || tracks[tracks.findIndex((t) => t.id === track.id) + 1];
          if (nextInQueue) {
            youtubeClient.getAudioStreamUrl(nextInQueue.id).then((nextUrl) => {
              audioEngine.playbackManager.prepareNextTrack(nextUrl);
            });
          }
        };
      }

      try {
        const cleanId = extractYouTubeId(track.videoId || track.id) || track.id;
        console.log('[YT Play] Starting stream for:', track.title, cleanId);
        audioEngine.setActiveSourceMetadata({
          title: track.title,
          codec: 'Resolving...',
          sampleRate: null,
          bitDepth: null,
          channels: 2,
          bitrateKbps: null,
          isLossless: false,
        });
        const audioUrl = buildBackendUrl(`/api/yt/stream?id=${encodeURIComponent(cleanId)}`);
        youtubeClient
          .resolveStreamMetadata(cleanId)
          .then((meta) => {
            if (seq !== ytPlaySelectSeq || !meta) return;
            const labelCodec = (meta.codec || 'opus').toUpperCase();
            audioEngine.setActiveSourceMetadata({
              title: track.title,
              formatId: meta.formatId,
              codec: labelCodec,
              sampleRate: meta.sampleRate,
              bitDepth: null,
              channels: 2,
              bitrateKbps: meta.bitrateKbps,
              ext: meta.ext,
              tier: meta.tier,
              isLossless: false,
            });
            console.log(
              `[YT Quality] ${track.title} -> fmt=${meta.formatId || '?'} ${labelCodec} ${meta.bitrateKbps ? `${meta.bitrateKbps} kbps` : ''} ${meta.sampleRate ? `${meta.sampleRate} Hz` : ''} (${meta.tier || 'stream'})`
            );
          })
          .catch(() => {});
        if (seq !== ytPlaySelectSeq) return;
        await audioEngine.loadTrackUrl(audioUrl, cleanId);
        if (seq !== ytPlaySelectSeq) return;
        audioEngine.hydrateFromStore(useAudioStore.getState());
        await audioEngine.play();
        if (seq !== ytPlaySelectSeq) return;
        set({ isPlaying: true });

        // Auto-prefetch the next 2 songs in queue immediately
        const { tracks, upNext } = get();
        const currentIndex = tracks.findIndex((t) => t.id === track.id);
        const next1 = upNext[0] || (currentIndex >= 0 ? tracks[currentIndex + 1] : null);
        const next2 = upNext[1] || (currentIndex >= 0 ? tracks[currentIndex + 2] : null);
        if (next1) {
          youtubeClient.prefetchTrack(next1.id);
        }
        if (next2) {
          youtubeClient.prefetchTrack(next2.id);
        }

        // Fetch Up Next queue in background asynchronously (only apply if this track is still active)
        const activeTrackId = track.id;
        youtubeClient.getRelated(track.id, track.title, track.channel).then((related) => {
          if (get().currentTrack?.id === activeTrackId && Array.isArray(related) && related.length > 0) {
            set({ upNext: related });
            if (related.length > 0) {
              youtubeClient.prefetchTrack(related[0].id);
            }
            if (related.length > 1) {
              youtubeClient.prefetchTrack(related[1].id);
            }
          }
        }).catch(() => {});

        // Reset chapters for new track (loaded on-demand to prevent process starvation)
        set({ chapters: [], currentChapter: null });
      } catch (err) {
        console.error('Failed to play YouTube track:', err);
        set({ isPlaying: false, videoLoading: false });
      }
    },

    togglePlay: () => {
      audioEngine.ensureContextRunning();
      const isNowPlaying = audioEngine.togglePlay();
      set({ isPlaying: isNowPlaying });
      useUnifiedTrackStore.getState().setIsPlaying(isNowPlaying);
    },

    nextTrack: async () => {
      const { upNext, tracks, currentTrack } = get();
      if (upNext.length > 0) {
        const next = upNext[0];
        set({ upNext: upNext.slice(1) });
        await get().playTrack(next);
      } else if (tracks.length > 0) {
        const currentIndex = tracks.findIndex((t) => t.id === currentTrack?.id);
        const nextIndex = (currentIndex + 1) % tracks.length;
        await get().playTrack(tracks[nextIndex]);
      }
    },

    nextTrackWithCrossfade: async () => {
      const { upNext, tracks, currentTrack, isPlaying } = get();
      const { sweetFadesEnabled, sweetFadeDurationSec } = useAudioStore.getState();
      let next: YouTubeTrack | null = null;

      if (upNext.length > 0) {
        next = upNext[0];
        set({ upNext: upNext.slice(1) });
      } else if (tracks.length > 0) {
        const currentIndex = tracks.findIndex((t) => t.id === currentTrack?.id);
        const nextIndex = (currentIndex + 1) % tracks.length;
        next = tracks[nextIndex] || null;
      }

      if (!next) return;
      if (sweetFadesEnabled && isPlaying) {
        try {
          const cleanId = extractYouTubeId(next.videoId || next.id) || next.id;
          const nextUrl = await youtubeClient.getAudioStreamUrl(cleanId);
          set({
            currentTrack: next,
            currentTime: 0,
            duration: next.duration,
            isPlaying: true,
            chapters: [],
            currentChapter: null,
          });
          useUnifiedTrackStore.getState().setActiveTrack({
            id: cleanId,
            title: next.title,
            artist: next.channel,
            duration: next.duration,
            durationStr: next.durationStr,
            thumbnail: next.thumbnail,
            source: 'youtube',
            rawTrack: next,
          });
          await audioEngine.playbackManager.triggerSweetFade(nextUrl, cleanId, sweetFadeDurationSec);
          return;
        } catch {}
      }
      await get().playTrack(next);
    },

    prevTrack: async () => {
      const { tracks, currentTrack } = get();
      if (tracks.length > 0) {
        const currentIndex = tracks.findIndex((t) => t.id === currentTrack?.id);
        const prevIndex = (currentIndex - 1 + tracks.length) % tracks.length;
        await get().playTrack(tracks[prevIndex]);
      }
    },

    seek: (seconds: number) => {
      audioEngine.seek(seconds);
      set({ currentTime: seconds });
    },

    setVideoMode: (mode: 'video' | 'visualizer' | 'liquid-wave' | 'ferrofluid' | 'hidden') => {
      set({ videoMode: mode });
      if (mode === 'video') {
        const current = get().currentTrack;
        if (current && !get().videoUrl) {
          set({ videoLoading: true });
          youtubeClient.getVideoStreamUrl(current.id).then((videoUrl) => {
            if (get().videoMode === 'video') {
              set({ videoUrl, videoLoading: false });
            }
          }).catch(() => {
            set({ videoLoading: false });
          });
        }
      } else {
        youtubeClient.cancelActiveVideoRequest();
        set({ videoLoading: false });
      }
    },

    addToLocalPlaylist: (track: YouTubeTrack) => {
      const audioUrl = `/api/yt/stream?id=${encodeURIComponent(track.id)}`;
      useAudioStore.getState().addTracksToPlaylist([
        {
          id: `yt_${track.id}`,
          title: track.title,
          artist: track.channel,
          album: 'YouTube HD Stream',
          duration: track.duration,
          coverArtUrl: track.thumbnail,
          fileName: `${track.title}.mp4`,
          fileSize: 1024 * 1024 * 5,
          fileBlob: new Blob(['yt_stream_ref'], { type: 'audio/mp4' }),
          _objectUrl: audioUrl,
        } as unknown as Parameters<ReturnType<typeof useAudioStore.getState>['addTracksToPlaylist']>[0][number],
      ]);
    },

    // ---------------------------------------------------------
    // New Supercharged Actions
    // ---------------------------------------------------------
    fetchSuggestions: async (q: string) => {
      const trimmed = q.trim();
      if (!trimmed) {
        set({ suggestions: [], isSearchingSuggest: false });
        return;
      }
      set({ isSearchingSuggest: true });
      try {
        const suggestions = await youtubeClient.getSuggestions(trimmed);
        set({ suggestions, isSearchingSuggest: false });
      } catch {
        set({ suggestions: [], isSearchingSuggest: false });
      }
    },

    addRecentSearch: (q: string) => {
      const trimmed = q.trim();
      if (!trimmed) return;
      const current = get().recentSearches.filter((item) => item.toLowerCase() !== trimmed.toLowerCase());
      const updated = [trimmed, ...current].slice(0, 6);
      saveRecentSearches(updated);
      set({ recentSearches: updated });
    },

    removeRecentSearch: (q: string) => {
      const updated = get().recentSearches.filter((item) => item !== q);
      saveRecentSearches(updated);
      set({ recentSearches: updated });
    },

    clearRecentSearches: () => {
      saveRecentSearches([]);
      set({ recentSearches: [] });
    },

    importPlaylistOrUrl: async (url: string) => {
      set({ loading: true });
      try {
        const res = await youtubeClient.getPlaylist(url);
        if (res && res.tracks && res.tracks.length > 0) {
          set({
            tracks: res.tracks,
            query: res.title,
            loading: false,
          });
          return res;
        }
      } catch (err) {
        console.warn('Import URL error:', err);
      }
      set({ loading: false });
      return null;
    },

    downloadTrack: async (track: YouTubeTrack) => {
      const downloading = new Set(get().downloadingIds);
      downloading.add(track.id);
      set({ downloadingIds: downloading });

      try {
        await youtubeClient.downloadTrack({
          videoId: track.id,
          title: track.title,
          artist: track.channel,
          thumbnail: track.thumbnail,
        });

        setTimeout(() => {
          get().fetchOfflineTracks();
          const nextSet = new Set(get().downloadingIds);
          nextSet.delete(track.id);
          set({ downloadingIds: nextSet });
        }, 3000);
        return true;
      } catch (err) {
        console.warn('Download track error:', err);
        const nextSet = new Set(get().downloadingIds);
        nextSet.delete(track.id);
        set({ downloadingIds: nextSet });
        return false;
      }
    },

    fetchOfflineTracks: async () => {
      try {
        const offlineTracks = await youtubeClient.getOfflineTracks();
        set({ offlineTracks });
      } catch (err) {
        console.warn('Fetch offline tracks error:', err);
      }
    },

    deleteOfflineTrack: async (id: string) => {
      try {
        await youtubeClient.deleteOfflineTrack(id);
        await get().fetchOfflineTracks();
      } catch (err) {
        console.warn('Delete offline track error:', err);
      }
    },

    playOfflineTrack: async (track: OfflineTrack) => {
      const ytTrack: YouTubeTrack = {
        id: track.videoId,
        title: track.title,
        channel: track.artist || track.channel,
        duration: 0,
        durationStr: 'Offline',
        thumbnail: track.thumbnail,
        viewCount: 0,
        url: `https://youtube.com/watch?v=${track.videoId}`,
      };
      set({
        currentTrack: ytTrack,
        videoLoading: false,
        videoUrl: null,
        currentTime: 0,
        duration: 0,
        isPlaying: true,
        chapters: [],
        currentChapter: null,
      });

      useUnifiedTrackStore.getState().setActiveTrack({
        id: track.videoId,
        title: track.title,
        artist: track.artist || track.channel,
        duration: 0,
        thumbnail: track.thumbnail,
        source: 'youtube',
        rawTrack: ytTrack,
      });

      const localState = useAudioStore.getState();
      if (localState.isPlaying) {
        useAudioStore.setState({ isPlaying: false });
      }

      audioEngine.setInputSource('player');
      await audioEngine.ensureRunning();

      try {
        audioEngine.setActiveSourceMetadata({
          title: track.title,
          codec: 'Offline Vault',
          sampleRate: null,
          bitDepth: null,
          channels: 2,
          bitrateKbps: null,
          isLossless: false,
        });
        const streamUrl = `/api/yt/offline-file/${track.id}`;
        await audioEngine.loadTrackUrl(streamUrl, track.videoId);
        audioEngine.hydrateFromStore(useAudioStore.getState());
        await audioEngine.play();
        set({ isPlaying: true });
      } catch (err) {
        console.error('Failed to play offline track:', err);
        set({ isPlaying: false });
      }
    },

    setActiveMediaTab: (tab: 'song' | 'video') => {
      set({ activeMediaTab: tab });
      const current = get().currentTrack;
      if (tab === 'video') {
        if (current && !get().videoUrl) {
          set({ videoLoading: true });
          youtubeClient.getVideoStreamUrl(current.id).then((videoUrl) => {
            if (get().activeMediaTab === 'video') {
              set({ videoUrl, videoLoading: false });
            }
          }).catch(() => set({ videoLoading: false }));
        }
      } else {
        youtubeClient.cancelActiveVideoRequest();
        set({ videoUrl: null, videoLoading: false });
      }
    },

    seekToChapter: (startSecs: number) => {
      get().seek(startSecs);
    },
  };
});
