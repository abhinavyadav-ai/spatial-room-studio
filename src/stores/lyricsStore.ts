import { create } from 'zustand';
import { lyricsService, type LyricsData } from '../services/lyricsService';

interface LyricsState {
  currentLyrics: LyricsData | null;
  activeLineIndex: number;
  isLoading: boolean;
  error: string | null;
  showLyricsPanel: boolean;
  isFloatingLyricsOpen: boolean;
  isFloatingLyricsLocked: boolean;
  floatingLyricsOpacity: number;
  floatingLyricsFontSize: 'sm' | 'md' | 'lg';

  // Last broadcasted line to prevent IPC flooding
  lastBroadcastedLine: string;

  // Actions
  setShowLyricsPanel: (show: boolean) => void;
  toggleLyricsPanel: () => void;
  setFloatingLyricsOpen: (open: boolean) => void;
  toggleFloatingLyrics: () => Promise<void>;
  setFloatingLyricsLocked: (locked: boolean) => void;
  setFloatingLyricsOpacity: (opacity: number) => void;
  setFloatingLyricsFontSize: (size: 'sm' | 'md' | 'lg') => void;
  loadLyricsForTrack: (track: {
    id: string;
    title: string;
    artist?: string;
    album?: string;
    duration?: number;
  }) => Promise<void>;
  updateActiveTime: (currentTime: number) => void;
}

export const useLyricsStore = create<LyricsState>((set, get) => ({
  currentLyrics: null,
  activeLineIndex: -1,
  isLoading: false,
  error: null,
  showLyricsPanel: false,
  isFloatingLyricsOpen: false,
  isFloatingLyricsLocked: false,
  floatingLyricsOpacity: 0.95,
  floatingLyricsFontSize: 'md',
  lastBroadcastedLine: '',

  setShowLyricsPanel: (show: boolean) => set({ showLyricsPanel: show }),
  toggleLyricsPanel: () => set((s) => ({ showLyricsPanel: !s.showLyricsPanel })),

  setFloatingLyricsOpen: (open: boolean) => set({ isFloatingLyricsOpen: open }),

  toggleFloatingLyrics: async () => {
    const nextState = !get().isFloatingLyricsOpen;
    set({ isFloatingLyricsOpen: nextState });

    if (window.electronAPI?.floatingLyrics?.toggle) {
      try {
        await window.electronAPI.floatingLyrics.toggle();
      } catch (e) {
        console.warn('Failed to toggle Electron floating lyrics window:', e);
      }
    }
  },

  setFloatingLyricsLocked: (locked: boolean) => {
    set({ isFloatingLyricsLocked: locked });
    if (window.electronAPI?.floatingLyrics?.setLocked) {
      window.electronAPI.floatingLyrics.setLocked(locked).catch(() => {});
    }
  },

  setFloatingLyricsOpacity: (opacity: number) => {
    set({ floatingLyricsOpacity: opacity });
    if (window.electronAPI?.floatingLyrics?.setOpacity) {
      window.electronAPI.floatingLyrics.setOpacity(opacity).catch(() => {});
    }
  },

  setFloatingLyricsFontSize: (size: 'sm' | 'md' | 'lg') => set({ floatingLyricsFontSize: size }),

  loadLyricsForTrack: async (track) => {
    if (!track || !track.title) {
      set({ currentLyrics: null, activeLineIndex: -1, isLoading: false });
      return;
    }

    set({ isLoading: true, error: null });
    try {
      const lyrics = await lyricsService.fetchLyrics(track);
      set({
        currentLyrics: lyrics,
        activeLineIndex: -1,
        isLoading: false,
        error: lyrics ? null : 'No synced lyrics found for this track',
      });
    } catch {
      set({
        currentLyrics: null,
        activeLineIndex: -1,
        isLoading: false,
        error: 'Unable to reach LRCLib lyrics server',
      });
    }
  },

  updateActiveTime: (currentTime: number) => {
    const { currentLyrics, activeLineIndex, lastBroadcastedLine } = get();
    if (!currentLyrics || !currentLyrics.synced || currentLyrics.lines.length === 0) return;

    const newIndex = lyricsService.getActiveLineIndex(currentLyrics.lines, currentTime);
    if (newIndex !== activeLineIndex) {
      set({ activeLineIndex: newIndex });

      // Only notify Electron floating window when the actual active line changes!
      const currentLine = newIndex >= 0 ? currentLyrics.lines[newIndex]?.text || '' : '';
      const nextLine = newIndex + 1 < currentLyrics.lines.length ? currentLyrics.lines[newIndex + 1]?.text || '' : '';

      if (currentLine !== lastBroadcastedLine) {
        set({ lastBroadcastedLine: currentLine });
        if (window.electronAPI?.floatingLyrics?.updateData) {
          window.electronAPI.floatingLyrics
            .updateData({
              currentLine,
              nextLine,
              trackTitle: currentLyrics.title,
              artistName: currentLyrics.artist,
              hasLyrics: true,
            })
            .catch(() => {});
        }
      }
    }
  },
}));
