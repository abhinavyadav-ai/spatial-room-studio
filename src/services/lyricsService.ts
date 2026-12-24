export interface LyricLine {
  time: number; // in seconds
  text: string;
}

export interface LyricsData {
  trackId: string;
  title: string;
  artist: string;
  synced: boolean;
  lines: LyricLine[];
  plainLyrics?: string;
  rawLrc?: string;
}

const LRCLIB_BASE = 'https://lrclib.net/api';
const CACHE_PREFIX = 'lrc_v2_';

class LyricsService {
  private static instance: LyricsService | null = null;
  private memoryCache: Map<string, LyricsData> = new Map();
  private pendingFetches: Map<string, Promise<LyricsData | null>> = new Map();

  private constructor() {}

  public static getInstance(): LyricsService {
    if (!LyricsService.instance) {
      LyricsService.instance = new LyricsService();
    }
    return LyricsService.instance;
  }

  /**
   * Cleans YouTube and local audio track titles and extracts artist when embedded.
   */
  public cleanTrackMetadata(rawTitle: string, rawArtist?: string): { cleanTitle: string; cleanArtist: string } {
    let title = rawTitle || '';
    let artist = rawArtist || '';

    // 1. Remove file extensions (.mp3, .flac, .wav, etc.)
    title = title.replace(/\.(mp3|wav|flac|aac|ogg|m4a|webm|opus)$/i, '');

    // 2. Detect "Artist - Title" pattern if artist is default/unknown or empty
    if (!artist || artist === 'Unknown Artist' || artist === 'YouTube Artist') {
      const parts = title.split(/\s+[-–—]\s+/);
      if (parts.length >= 2) {
        artist = parts[0].trim();
        title = parts.slice(1).join(' - ').trim();
      }
    }

    // 3. Strip common noise like (Official Video), [4K], (Audio), (Lyrics), (feat. XYZ)
    const noiseRegex = /\s*[\(\[\{](?:official\s*(?:music\s*video|video|audio|lyric\s*video)?|4k|hd|lyrics?|visualizer|remastered?|live(?:\s+at\s+.*)?|audio|full\s*song|clean|explicit|hq|original\s*mix|prod\..*?|feat\..*?|ft\..*?)[\)\]\}]/gi;
    title = title.replace(noiseRegex, '');
    artist = artist.replace(noiseRegex, '');

    // 4. Strip pipe trailers common on YouTube (e.g. "Song Name | Movie Name | Singer Name")
    if (title.includes('|')) {
      const segments = title.split('|').map((s) => s.trim()).filter(Boolean);
      if (segments.length > 0) {
        title = segments[0];
      }
    }

    // 5. Clean extra spaces and quotes
    title = title.replace(/^["']|["']$/g, '').replace(/\s+/g, ' ').trim();
    artist = artist.replace(/^["']|["']$/g, '').replace(/\s+/g, ' ').trim();

    return { cleanTitle: title, cleanArtist: artist };
  }

  /**
   * Parses time-synced .lrc string into sorted array of LyricLine objects.
   */
  public parseLrc(rawLrc: string): LyricLine[] {
    if (!rawLrc) return [];
    const lines = rawLrc.split(/\r?\n/);
    const parsed: LyricLine[] = [];

    const timeRegex = /\[(\d{2,}):(\d{2})(?:\.(\d{2,3}))?\]/g;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      // Extract all timestamps in this line
      const timestamps: number[] = [];
      let match: RegExpExecArray | null;

      while ((match = timeRegex.exec(trimmed)) !== null) {
        const mins = parseInt(match[1], 10);
        const secs = parseInt(match[2], 10);
        const msStr = match[3] || '0';
        const ms = msStr.length === 2 ? parseInt(msStr, 10) * 10 : parseInt(msStr.padEnd(3, '0').slice(0, 3), 10);
        timestamps.push(mins * 60 + secs + ms / 1000);
      }

      // Remove timestamp tags to get plain lyric text
      const text = trimmed.replace(/\[\d{2,}:\d{2}(?:\.\d{2,3})?\]/g, '').trim();

      if (timestamps.length > 0 && text) {
        for (const t of timestamps) {
          parsed.push({ time: t, text });
        }
      }
    }

    // Sort chronologically
    return parsed.sort((a, b) => a.time - b.time);
  }

  /**
   * Fetches lyrics for a track from LRCLib with local caching.
   */
  public async fetchLyrics(track: {
    id: string;
    title: string;
    artist?: string;
    album?: string;
    duration?: number;
  }): Promise<LyricsData | null> {
    const lowerTitle = (track.title || '').toLowerCase();
    const isMixOrCompilation =
      (track.duration !== undefined && track.duration > 600) ||
      /playlist|mashup|nonstop|non-stop|trending songs|jukebox|full album|compilation|top \d+/i.test(lowerTitle);

    if (isMixOrCompilation) {
      return null;
    }

    const { cleanTitle, cleanArtist } = this.cleanTrackMetadata(track.title, track.artist);
    const cacheKey = `${CACHE_PREFIX}${cleanArtist.toLowerCase()}_${cleanTitle.toLowerCase()}`;

    // 1. Check in-memory cache
    if (this.memoryCache.has(cacheKey)) {
      return this.memoryCache.get(cacheKey)!;
    }

    // 2. Check localStorage
    try {
      const stored = localStorage.getItem(cacheKey);
      if (stored) {
        const data = JSON.parse(stored) as LyricsData;
        this.memoryCache.set(cacheKey, data);
        return data;
      }
    } catch {
      // ignore
    }

    // 3. Deduplicate in-flight requests
    if (this.pendingFetches.has(cacheKey)) {
      return this.pendingFetches.get(cacheKey)!;
    }

    const fetchPromise = (async (): Promise<LyricsData | null> => {
      try {
        let resultData: {
          syncedLyrics?: string;
          plainLyrics?: string;
          trackName?: string;
          artistName?: string;
        } | null = null;

        // Try exact match endpoint first
        if (cleanArtist && cleanTitle) {
          const params = new URLSearchParams({
            track_name: cleanTitle,
            artist_name: cleanArtist,
          });
          if (track.duration && track.duration > 0) {
            params.append('duration', Math.round(track.duration).toString());
          }
          if (track.album && track.album !== 'Local Studio Audio') {
            params.append('album_name', track.album);
          }

          try {
            const res = await fetch(`${LRCLIB_BASE}/get?${params.toString()}`, {
              signal: AbortSignal.timeout(4500),
            });
            if (res.status === 404) {
              // Exact match not found on lrclib; fall back to search silently
            } else if (res.ok) {
              resultData = await res.json();
            }
          } catch {
            // Fallback to search
          }
        }

        // Fallback: search endpoint
        if (!resultData?.syncedLyrics && !resultData?.plainLyrics) {
          const query = [cleanArtist, cleanTitle].filter(Boolean).join(' ');
          const searchUrl = `${LRCLIB_BASE}/search?q=${encodeURIComponent(query)}`;
          const searchRes = await fetch(searchUrl, {
            signal: AbortSignal.timeout(5000),
          });

          if (searchRes.status === 404) {
            // Not found on lrclib
          } else if (searchRes.ok) {
            const searchList = await searchRes.json();
            if (Array.isArray(searchList) && searchList.length > 0) {
              // Prefer search result with syncedLyrics
              const bestMatch = searchList.find((item: { syncedLyrics?: string }) => Boolean(item.syncedLyrics)) || searchList[0];
              resultData = bestMatch;
            }
          }
        }

        if (!resultData) {
          return null;
        }

        const lines = resultData.syncedLyrics ? this.parseLrc(resultData.syncedLyrics) : [];
        const isSynced = lines.length > 0;

        const lyrics: LyricsData = {
          trackId: track.id,
          title: cleanTitle,
          artist: cleanArtist || resultData.artistName || 'Unknown Artist',
          synced: isSynced,
          lines: isSynced
            ? lines
            : (resultData.plainLyrics || '')
                .split('\n')
                .map((line, idx) => ({ time: idx * 3, text: line.trim() }))
                .filter((l) => Boolean(l.text)),
          plainLyrics: resultData.plainLyrics,
          rawLrc: resultData.syncedLyrics,
        };

        // Cache result
        this.memoryCache.set(cacheKey, lyrics);
        try {
          localStorage.setItem(cacheKey, JSON.stringify(lyrics));
        } catch {
          // localStorage full / disabled
        }

        return lyrics;
      } catch {
        // Silently return null on network/parsing/timeout errors to avoid DevTools console noise
        return null;
      } finally {
        this.pendingFetches.delete(cacheKey);
      }
    })();

    this.pendingFetches.set(cacheKey, fetchPromise);
    return fetchPromise;
  }

  /**
   * Finds the currently active lyric line index based on playback seconds.
   */
  public getActiveLineIndex(lines: LyricLine[], currentTime: number): number {
    if (!lines || lines.length === 0) return -1;
    // Look up with a subtle 0.15s anticipation for natural vocal synchronization
    const targetTime = currentTime + 0.15;
    let low = 0;
    let high = lines.length - 1;
    let result = -1;

    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      if (lines[mid].time <= targetTime) {
        result = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }

    return result;
  }
}

export const lyricsService = LyricsService.getInstance();
