import React, { useState, useEffect, useRef } from 'react';
import { Search, X, Sparkles, ListMusic, Loader2, History } from 'lucide-react';
import { useYouTubeStore } from '../../stores/youtubeStore';

interface TopSearchBarProps {
  onNavigate: (page: string) => void;
}

function extractDirectYouTubeId(input: string): string | null {
  const trimmed = input.trim();
  // Only extract from confirmed YouTube URLs
  const shortMatch = trimmed.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/i);
  if (shortMatch) return shortMatch[1];
  const longMatch = trimmed.match(/(?:v=|shorts\/)([a-zA-Z0-9_-]{11})/i);
  if (longMatch) return longMatch[1];
  return null;
}

export const TopSearchBar: React.FC<TopSearchBarProps> = React.memo(({ onNavigate }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  const storeQuery = useYouTubeStore((s) => s.query);
  const isSearching = useYouTubeStore((s) => s.loading);
  const searchYt = useYouTubeStore((s) => s.search);
  const clearSearch = useYouTubeStore((s) => s.clearSearch);
  const playTrack = useYouTubeStore((s) => s.playTrack);
  const suggestions = useYouTubeStore((s) => s.suggestions);
  const recentSearches = useYouTubeStore((s) => s.recentSearches);
  const fetchSuggestions = useYouTubeStore((s) => s.fetchSuggestions);
  const removeRecentSearch = useYouTubeStore((s) => s.removeRecentSearch);
  const clearRecentSearches = useYouTubeStore((s) => s.clearRecentSearches);
  const importPlaylistOrUrl = useYouTubeStore((s) => s.importPlaylistOrUrl);

  // Sync external clear or query change to input
  useEffect(() => {
    if (storeQuery !== searchQuery && !isSearchFocused) {
      setSearchQuery(storeQuery);
    }
  }, [storeQuery, isSearchFocused, searchQuery]);

  // Close dropdown on outside click or Escape key
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setIsSearchFocused(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // 1. Debounced live search at 400ms when query.trim().length >= 2
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      if (storeQuery) clearSearch();
      return;
    }

    // Skip if already matching current active store query
    if (trimmed === storeQuery) return;

    // Skip debounced text search if it's a URL
    if (/(?:https?:\/\/)?(?:www\.)?(?:youtube\.com|youtu\.be)/i.test(trimmed)) {
      return;
    }

    if (trimmed.length < 2) return;

    const timer = setTimeout(() => {
      searchYt(trimmed);
    }, 400);

    return () => clearTimeout(timer);
  }, [searchQuery, searchYt, clearSearch, storeQuery]);

  // 2. Debounced suggestions lookup
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed || /(?:https?:\/\/)?(?:www\.)?(?:youtube\.com|youtu\.be)/i.test(trimmed)) {
      return;
    }
    const timer = setTimeout(() => {
      fetchSuggestions(trimmed);
    }, 140);
    return () => clearTimeout(timer);
  }, [searchQuery, fetchSuggestions]);

  const isYtUrl = /(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/(?:watch\?|playlist\?|shorts\/)|youtu\.be\/)/i.test(searchQuery.trim());
  const isPlaylist = /[?&]list=([a-zA-Z0-9_-]+)/i.test(searchQuery.trim());

  const handleImportUrl = async (url: string) => {
    setIsImporting(true);
    try {
      await importPlaylistOrUrl(url);
      setIsImporting(false);
      setIsSearchFocused(false);
      setSearchQuery('');
      onNavigate('discover');
    } catch {
      setIsImporting(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) return;

    // Check for YouTube direct playlist link
    if (isPlaylist) {
      handleImportUrl(trimmed);
      return;
    }

    // Check for YouTube direct video link or 11-char ID
    const directVideoId = extractDirectYouTubeId(trimmed);
    if (directVideoId) {
      setIsSearchFocused(false);
      playTrack({
        id: directVideoId,
        title: 'Playing YouTube Direct Stream',
        channel: 'YouTube Video',
        duration: 180,
        durationStr: '3:00',
        thumbnail: `https://i.ytimg.com/vi/${directVideoId}/hqdefault.jpg`,
        viewCount: 0,
        url: `https://youtube.com/watch?v=${directVideoId}`,
      });
      return;
    }

    searchYt(trimmed);
    setIsSearchFocused(false);
  };

  const handleClear = () => {
    setSearchQuery('');
    clearSearch();
    setIsSearchFocused(false);
  };

  return (
    <div ref={searchContainerRef} className="relative w-[240px] sm:w-[280px]">
      <form onSubmit={handleSearchSubmit}>
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-[#a89ac8] absolute left-3 pointer-events-none" />
          <input
            type="text"
            placeholder="Type here to search..."
            value={searchQuery}
            onFocus={() => setIsSearchFocused(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (!isSearchFocused) setIsSearchFocused(true);
            }}
            className="w-full pl-9 pr-14 py-1.5 rounded-full bg-[#1e123c] border border-white/10 hover:border-white/20 focus:border-[#ff4f6d] focus:outline-none text-xs text-white placeholder-[#a89ac8] font-medium transition shadow-sm"
          />

          {/* Subtle Loading Spinner while searching */}
          {isSearching && (
            <Loader2 className="w-3.5 h-3.5 text-[#ff4f6d] animate-spin absolute right-8 pointer-events-none" />
          )}

          {/* Clear Button */}
          {searchQuery && (
            <button
              type="button"
              onClick={handleClear}
              className="absolute right-2.5 text-[#a89ac8] hover:text-white p-0.5 rounded cursor-pointer transition hover:scale-110 active:scale-95"
              title="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </form>

      {/* Glass Dropdown Overlay */}
      {isSearchFocused && (
        <div className="absolute top-full right-0 mt-1.5 w-[300px] rounded-2xl bg-[#1c1038]/98 border border-white/15 shadow-2xl z-50 p-2 text-xs space-y-1.5 max-h-72 overflow-y-auto custom-scrollbar">
          {/* 1. YouTube Link Detected Card */}
          {isYtUrl ? (
            <div className="p-2.5 rounded-xl bg-red-950/60 border border-red-500/30 space-y-2">
              <div className="flex items-center gap-1.5 text-red-300 font-bold text-[11px]">
                <Sparkles className="w-3.5 h-3.5 text-red-400" />
                <span>{isPlaylist ? 'YouTube Playlist Detected' : 'YouTube Link Detected'}</span>
              </div>
              <p className="text-[10px] text-slate-300 leading-tight">
                {isPlaylist
                  ? 'Import the full playlist directly into your studio library.'
                  : 'Play or import this track directly.'}
              </p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => handleImportUrl(searchQuery.trim())}
                  className="flex-1 py-1.5 px-2 rounded-lg bg-[#ff4f6d] hover:bg-[#ff5a6e] text-white font-bold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer shadow-md disabled:opacity-50"
                >
                  {isImporting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ListMusic className="w-3.5 h-3.5" />
                  )}
                  <span>{isPlaylist ? 'Import Playlist' : 'Import & Play'}</span>
                </button>
              </div>
            </div>
          ) : searchQuery.trim().length > 0 ? (
            /* 2. Autocomplete Suggestions */
            <div>
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#a89ac8] px-2 py-1">
                Suggestions
              </div>
              {suggestions.length > 0 ? (
                <div className="space-y-0.5">
                  {suggestions.map((item, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setSearchQuery(item);
                        searchYt(item);
                        setIsSearchFocused(false);
                      }}
                      className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-white/10 text-slate-200 hover:text-white flex items-center gap-2 transition cursor-pointer group"
                    >
                      <Search className="w-3 h-3 text-[#a89ac8] group-hover:text-[#ff4f6d] shrink-0" />
                      <span className="truncate">{item}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="px-2 py-1.5 text-[11px] text-[#a89ac8]">
                  Press Enter to search music
                </div>
              )}
            </div>
          ) : (
            /* 3. Recent Searches */
            <div>
              <div className="flex items-center justify-between text-[9.5px] font-bold uppercase tracking-wider text-[#a89ac8] px-2 py-1">
                <span className="flex items-center gap-1">
                  <History className="w-3 h-3" /> Recent Searches
                </span>
                {recentSearches.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      clearRecentSearches();
                    }}
                    className="text-[#a89ac8] hover:text-[#ff4f6d] cursor-pointer lowercase text-[10px]"
                  >
                    clear
                  </button>
                )}
              </div>
              {recentSearches.length > 0 ? (
                <div className="space-y-0.5">
                  {recentSearches.map((item, idx) => (
                    <div
                      key={idx}
                      onClick={() => {
                        setSearchQuery(item);
                        searchYt(item);
                        setIsSearchFocused(false);
                      }}
                      className="flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-white/10 text-slate-200 hover:text-white transition cursor-pointer group"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <History className="w-3 h-3 text-[#a89ac8] shrink-0" />
                        <span className="truncate">{item}</span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeRecentSearch(item);
                        }}
                        className="p-1 text-[#a89ac8] hover:text-[#ff4f6d] rounded transition opacity-60 group-hover:opacity-100 cursor-pointer"
                        title="Remove from history"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="px-2 py-1.5 text-[11px] text-[#a89ac8]">
                  No recent searches
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

TopSearchBar.displayName = 'TopSearchBar';
