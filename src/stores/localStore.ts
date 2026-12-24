import { create } from 'zustand';
import type { TrackMetadata } from '../utils/metadata/trackMetadata';

export type FormatFilter = 'ALL' | 'FLAC' | 'WAV' | 'ALAC' | 'AIFF' | 'M4A' | 'AAC' | 'MP3' | 'OGG' | 'OPUS';

interface LocalState {
  activeTab: 'library' | 'stems' | 'mashup';
  searchQuery: string;
  formatFilter: FormatFilter;
  selectedTrackForStems: TrackMetadata | null;
  isDropZoneCollapsed: boolean;

  setActiveTab: (tab: 'library' | 'stems' | 'mashup') => void;
  setSearchQuery: (q: string) => void;
  setFormatFilter: (filter: FormatFilter) => void;
  setSelectedTrackForStems: (track: TrackMetadata | null) => void;
  toggleDropZone: () => void;
  setDropZoneCollapsed: (collapsed: boolean) => void;
}

export const useLocalStore = create<LocalState>((set) => ({
  activeTab: 'library',
  searchQuery: '',
  formatFilter: 'ALL',
  selectedTrackForStems: null,
  isDropZoneCollapsed: false,

  setActiveTab: (activeTab) => set({ activeTab }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setFormatFilter: (formatFilter) => set({ formatFilter }),
  setSelectedTrackForStems: (selectedTrackForStems) => set({ selectedTrackForStems }),
  toggleDropZone: () => set((state) => ({ isDropZoneCollapsed: !state.isDropZoneCollapsed })),
  setDropZoneCollapsed: (isDropZoneCollapsed) => set({ isDropZoneCollapsed }),
}));
