import { getBackendHttpBase } from '../utils/backendUrl';

export interface YouTubeTrack {
  id: string;
  videoId?: string;
  title: string;
  channel: string;
  duration: number; // in seconds
  durationStr: string; // e.g. "3:45"
  thumbnail: string;
  viewCount: number;
  url: string;
}

export interface OfflineTrack {
  id: string;
  videoId: string;
  title: string;
  artist: string;
  channel: string;
  thumbnail: string;
  filename: string;
  filePath: string;
  ext: string;
  format: string;
  sizeBytes: number;
  downloadedAt: number;
}

export interface YouTubeStatus {
  available: boolean;
  version?: string;
  error?: string;
}

export interface YouTubeResolvedTelemetry {
  ok: boolean;
  id: string;
  formatId: string | null;
  codec: string | null;
  bitrateKbps: number | null;
  sampleRate: number | null;
  ext: string | null;
  bitrate: string | null;
  contentType: string | null;
  tier: string | null;
}

const DEFAULT_CLIENT_TRACKS: YouTubeTrack[] = [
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
    duration: 244,
    durationStr: '4:04',
    thumbnail: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80',
    viewCount: 890000000,
    url: 'https://youtube.com/watch?v=dX3k_QDnzHE',
  },
  {
    id: 'MV_3Dpw-BRY',
    title: 'Instant Crush (Dolby Atmos Reference)',
    channel: 'Daft Punk ft. Julian Casablancas',
    duration: 338,
    durationStr: '5:38',
    thumbnail: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=600&auto=format&fit=crop&q=80',
    viewCount: 650000000,
    url: 'https://youtube.com/watch?v=MV_3Dpw-BRY',
  },
];

class YouTubeClient {
  private activePort: number = 3005;
  private activeVideoAbortController: AbortController | null = null;
  private activeRelatedAbortController: AbortController | null = null;

  private getBaseUrl(): string {
    return getBackendHttpBase(this.activePort);
  }

  public async getStatus(): Promise<YouTubeStatus> {
    try {
      const base = this.getBaseUrl();
      const res = await fetch(`${base}/api/yt/status`, { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        return (await res.json()) as YouTubeStatus;
      }
    } catch (e) {
      console.warn('[YouTubeClient] getStatus notice:', e);
    }
    return { available: false, error: 'Cannot connect to local YouTube API server.' };
  }

  public async getTrending(limit: number = 25): Promise<YouTubeTrack[]> {
    try {
      const base = this.getBaseUrl();
      const res = await fetch(`${base}/api/yt/trending?limit=${limit}`, {
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) {
        const raw = await res.json();
        const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.tracks) ? raw.tracks : []);
        if (list.length > 0) {
          return list;
        }
      }
    } catch (e) {
      console.warn('[YouTubeClient] getTrending notice:', e);
    }
    return DEFAULT_CLIENT_TRACKS;
  }

  public async getHomeMixes(category: string = 'all'): Promise<YouTubeTrack[]> {
    try {
      const base = this.getBaseUrl();
      const endpoint = category === 'all'
        ? `${base}/api/yt/trending`
        : `${base}/api/yt/home?category=${encodeURIComponent(category)}`;
      const res = await fetch(endpoint, {
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) {
        const raw = await res.json();
        const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.tracks) ? raw.tracks : []);
        if (list.length > 0) {
          return list;
        }
      }
    } catch (e) {
      console.warn('[YouTubeClient] getHomeMixes notice:', e);
    }
    return DEFAULT_CLIENT_TRACKS;
  }

  public async search(query: string, limit: number = 24): Promise<YouTubeTrack[]> {
    try {
      const base = this.getBaseUrl();
      const res = await fetch(`${base}/api/yt/search?q=${encodeURIComponent(query)}&limit=${limit}`, {
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const raw = await res.json();
        const list = Array.isArray(raw)
          ? raw
          : Array.isArray(raw?.tracks)
          ? raw.tracks
          : Array.isArray(raw?.results)
          ? raw.results
          : Array.isArray(raw?.items)
          ? raw.items
          : [];
        return list;
      }
      console.warn(`[YouTubeClient] search failed with status ${res.status}: ${res.statusText}`);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn('[YouTubeClient] search notice:', msg);
    }
    return [];
  }

  public cancelActiveRelatedRequest(): void {
    if (this.activeRelatedAbortController) {
      try {
        this.activeRelatedAbortController.abort();
      } catch {}
      this.activeRelatedAbortController = null;
    }
  }

  public async getRelated(videoId: string, title?: string, artist?: string): Promise<YouTubeTrack[]> {
    if (!videoId) return DEFAULT_CLIENT_TRACKS;

    // Abort prior in-flight related requests immediately
    this.cancelActiveRelatedRequest();

    const controller = new AbortController();
    this.activeRelatedAbortController = controller;

    const timeoutId = setTimeout(() => {
      try {
        controller.abort(new Error('TimeoutError'));
      } catch {}
    }, 10000);

    try {
      const base = this.getBaseUrl();
      let url = `${base}/api/yt/related?id=${encodeURIComponent(videoId)}`;
      if (title) url += `&title=${encodeURIComponent(title)}`;
      if (artist) {
        url += `&artist=${encodeURIComponent(artist)}&channel=${encodeURIComponent(artist)}`;
      }
      const res = await fetch(url, { signal: controller.signal });
      if (res.ok) {
        const raw = await res.json();
        const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.tracks) ? raw.tracks : []);
        if (list.length > 0) {
          return list;
        }
      }
    } catch (e: unknown) {
      // Cleanly ignore client-side aborts when switching tracks or on timeout
      if ((e instanceof Error && e.name === 'AbortError') || controller.signal.aborted) {
        return [];
      }
      console.warn('[YouTubeClient] getRelated notice:', e);
    } finally {
      clearTimeout(timeoutId);
      if (this.activeRelatedAbortController === controller) {
        this.activeRelatedAbortController = null;
      }
    }
    return DEFAULT_CLIENT_TRACKS;
  }

  public getRelatedTracks(videoId: string, title?: string, artist?: string): Promise<YouTubeTrack[]> {
    return this.getRelated(videoId, title, artist);
  }

  private hoverTimers: Map<string, number> = new Map();

  public prefetchTrack(videoId: string): void {
    if (!videoId) return;
    const base = this.getBaseUrl();
    fetch(`${base}/api/yt/prefetch?id=${encodeURIComponent(videoId)}`, {
      signal: AbortSignal.timeout(6000),
    }).catch(() => {});
  }

  public prefetchTrackOnHover(videoId: string, debounceMs: number = 100): void {
    if (!videoId) return;
    if (this.hoverTimers.has(videoId)) return;
    const timer = window.setTimeout(() => {
      this.prefetchTrack(videoId);
      this.hoverTimers.delete(videoId);
    }, debounceMs);
    this.hoverTimers.set(videoId, timer);
  }

  public cancelHoverPrefetch(videoId: string): void {
    if (this.hoverTimers.has(videoId)) {
      clearTimeout(this.hoverTimers.get(videoId));
      this.hoverTimers.delete(videoId);
    }
  }

  public async getAudioStreamUrl(videoId: string): Promise<string> {
    const base = this.getBaseUrl();
    return `${base}/api/yt/stream?id=${encodeURIComponent(videoId)}`;
  }

  public cancelActiveVideoRequest(): void {
    if (this.activeVideoAbortController) {
      try {
        this.activeVideoAbortController.abort();
      } catch {}
      this.activeVideoAbortController = null;
    }
  }

  public async getVideoStreamUrl(videoId: string): Promise<string | null> {
    if (!videoId) return null;
    this.cancelActiveVideoRequest();

    const controller = new AbortController();
    this.activeVideoAbortController = controller;
    const timeoutId = setTimeout(() => {
      try {
        controller.abort(new Error('TimeoutError'));
      } catch {}
    }, 15000);

    const base = this.getBaseUrl();
    try {
      const res = await fetch(`${base}/api/yt/video-url?id=${encodeURIComponent(videoId)}`, {
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = (await res.json()) as { url?: string; videoUrl?: string };
        const rawUrl = data.url || data.videoUrl;
        if (rawUrl) {
          return rawUrl.startsWith('http') ? rawUrl : `${base}${rawUrl}`;
        }
      }
    } catch (e: unknown) {
      clearTimeout(timeoutId);
      if (e instanceof Error && e.name === 'AbortError' && controller.signal.aborted) {
        return null;
      }
      console.warn('[YouTubeClient] getVideoStreamUrl notice:', e);
    } finally {
      clearTimeout(timeoutId);
      if (this.activeVideoAbortController === controller) {
        this.activeVideoAbortController = null;
      }
    }
    return `${base}/api/yt/video-stream?id=${encodeURIComponent(videoId)}`;
  }

  public async getSuggestions(query: string): Promise<string[]> {
    if (!query || !query.trim()) return [];
    try {
      const base = this.getBaseUrl();
      const res = await fetch(`${base}/api/yt/suggest?q=${encodeURIComponent(query.trim())}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = (await res.json()) as { suggestions?: string[] };
        return data.suggestions || [];
      }
    } catch (e) {
      console.warn('[YouTubeClient] getSuggestions notice:', e);
    }
    return [];
  }

  public async getPlaylist(url: string): Promise<{ title: string; tracks: YouTubeTrack[]; count: number; isPlaylist?: boolean } | null> {
    if (!url || !url.trim()) return null;
    try {
      const base = this.getBaseUrl();
      const res = await fetch(`${base}/api/yt/playlist?url=${encodeURIComponent(url.trim())}`, {
        signal: AbortSignal.timeout(25000),
      });
      if (res.ok) {
        return (await res.json()) as { title: string; tracks: YouTubeTrack[]; count: number; isPlaylist?: boolean };
      }
    } catch (e) {
      console.warn('[YouTubeClient] getPlaylist notice:', e);
    }
    return null;
  }

  public async getChapters(videoId: string): Promise<Array<{ title: string; start: number; startStr: string; end?: number }>> {
    if (!videoId) return [];
    try {
      const base = this.getBaseUrl();
      const res = await fetch(`${base}/api/yt/chapters?id=${encodeURIComponent(videoId)}`, {
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) {
        const data = (await res.json()) as { chapters?: Array<{ title: string; start: number; startStr: string; end?: number }> };
        return data.chapters || [];
      }
    } catch (e) {
      console.warn('[YouTubeClient] getChapters notice:', e);
    }
    return [];
  }

  public async downloadTrack(track: { videoId: string; title: string; artist: string; thumbnail?: string }): Promise<boolean> {
    try {
      const base = this.getBaseUrl();
      const res = await fetch(`${base}/api/yt/download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(track),
      });
      return res.ok;
    } catch (e) {
      console.warn('[YouTubeClient] downloadTrack notice:', e);
      return false;
    }
  }

  public async getOfflineTracks(): Promise<OfflineTrack[]> {
    try {
      const base = this.getBaseUrl();
      const res = await fetch(`${base}/api/yt/offline-list`);
      if (res.ok) {
        const data = (await res.json()) as { tracks?: OfflineTrack[] };
        return data.tracks || [];
      }
    } catch (e) {
      console.warn('[YouTubeClient] getOfflineTracks notice:', e);
    }
    return [];
  }

  public async deleteOfflineTrack(videoId: string): Promise<boolean> {
    try {
      const base = this.getBaseUrl();
      const res = await fetch(`${base}/api/yt/offline-file?id=${encodeURIComponent(videoId)}`, {
        method: 'DELETE',
      });
      return res.ok;
    } catch (e) {
      console.warn('[YouTubeClient] deleteOfflineTrack notice:', e);
      return false;
    }
  }

  private resolvedTelemetryCache = new Map<string, YouTubeResolvedTelemetry>();

  public async resolveStreamMetadata(videoId: string): Promise<YouTubeResolvedTelemetry | null> {
    if (!videoId) return null;
    const cached = this.resolvedTelemetryCache.get(videoId);
    if (cached) return cached;
    try {
      const base = this.getBaseUrl();
      const res = await fetch(`${base}/api/yt/resolve?id=${encodeURIComponent(videoId)}`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as YouTubeResolvedTelemetry;
      if (data && data.ok) {
        if (this.resolvedTelemetryCache.size > 80) {
          this.resolvedTelemetryCache.clear();
        }
        this.resolvedTelemetryCache.set(videoId, data);
        return data;
      }
    } catch {
      // Non-critical telemetry lookup
    }
    return null;
  }
}

export const youtubeClient = new YouTubeClient();
