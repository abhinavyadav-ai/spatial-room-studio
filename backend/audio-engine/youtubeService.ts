import { execFile } from 'node:child_process';
import https from 'node:https';
import http from 'node:http';
import { URL } from 'node:url';
import ytSearch from 'yt-search';

export interface YouTubeTrack {
  id: string;
  title: string;
  channel: string;
  duration: number; // in seconds
  durationStr: string; // e.g. "3:45"
  thumbnail: string;
  viewCount: number;
  url: string;
}

interface StreamCacheEntry {
  url: string;
  cachedAt: number;
}

export class YouTubeService {
  private static instance: YouTubeService | null = null;
  private audioUrlCache: Map<string, StreamCacheEntry> = new Map();
  private videoUrlCache: Map<string, StreamCacheEntry> = new Map();
  private searchCache: Map<string, { tracks: YouTubeTrack[]; cachedAt: number }> = new Map();

  private constructor() {}

  public static getInstance(): YouTubeService {
    if (!YouTubeService.instance) {
      YouTubeService.instance = new YouTubeService();
    }
    return YouTubeService.instance;
  }

  private availabilityCache: { result: { available: boolean; version?: string; error?: string }; cachedAt: number } | null = null;

  public async checkAvailability(): Promise<{ available: boolean; version?: string; error?: string }> {
    if (this.availabilityCache && Date.now() - this.availabilityCache.cachedAt < 30000) {
      return this.availabilityCache.result;
    }
    return new Promise((resolve) => {
      execFile('python', ['-m', 'yt_dlp', '--version'], { timeout: 4000, windowsHide: true }, (err, stdout) => {
        const result = err
          ? {
              available: false,
              error: 'yt-dlp is not installed in Python. Run `pip install yt-dlp` in your terminal to enable YouTube HD playback.',
            }
          : {
              available: true,
              version: stdout.trim(),
            };
        this.availabilityCache = { result, cachedAt: Date.now() };
        resolve(result);
      });
    });
  }

  private cleanTitle(title: string): string {
    return title.replace(/[^\w\s\-\.\,\'\(\)]/gi, '').slice(0, 100);
  }

  private formatDuration(seconds: number): string {
    if (!seconds || isNaN(seconds) || seconds <= 0) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }

  private parseJsonLines(rawOutput: string): YouTubeTrack[] {
    const lines = rawOutput.split('\n');
    const tracks: YouTubeTrack[] = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('{')) continue;

      try {
        const item = JSON.parse(trimmed);
        const id = item.id || item.url?.replace(/.*(?:watch\?v=|\/embed\/|\/v\/|youtu\.be\/)/, '');
        if (!id) continue;

        let thumb = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
        if (Array.isArray(item.thumbnails) && item.thumbnails.length > 0) {
          // Pick highest resolution thumbnail
          const sorted = [...item.thumbnails].sort((a, b) => (b.width || 0) - (a.width || 0));
          if (sorted[0]?.url) {
            thumb = sorted[0].url;
          }
        }

        const duration = item.duration || 0;
        const durationStr = item.duration_string || this.formatDuration(duration);

        tracks.push({
          id,
          title: item.title || 'Untitled Track',
          channel: item.channel || item.uploader || 'YouTube Artist',
          duration,
          durationStr,
          thumbnail: thumb,
          viewCount: item.view_count || 0,
          url: `https://www.youtube.com/watch?v=${id}`,
        });
      } catch {
        // Skip unparseable lines
      }
    }

    return tracks;
  }

  public async getHomeMixes(category: string = 'all'): Promise<YouTubeTrack[]> {
    const cacheKey = `home_${category.toLowerCase()}`;
    const cached = this.searchCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < 10 * 60 * 1000) {
      return cached.tracks;
    }

    let queryTerm = 'trending hits music official audio';
    const cat = category.toLowerCase();
    if (cat === 'bollywood') queryTerm = 'bollywood trending songs official music';
    else if (cat === 'hiphop') queryTerm = 'hip hop rap billboard hits official';
    else if (cat === 'edm') queryTerm = 'edm electronic dance music hits';
    else if (cat === 'lofi') queryTerm = 'lofi hip hop beats study chill music';
    else if (cat === 'bass') queryTerm = 'bass boosted car music 4k';
    else if (cat === 'acoustic') queryTerm = 'acoustic chill unplugged songs';
    else if (cat === 'gym') queryTerm = 'gym workout motivation phonk music';
    else if (cat === 'chill') queryTerm = 'chillout ambient relaxing deep house';

    // Try fast native Node yt-search first (~200ms)
    try {
      const searchFn = (ytSearch as unknown as { default?: typeof ytSearch }).default || ytSearch;
      const res = await searchFn(queryTerm);
      if (res && res.videos && res.videos.length > 0) {
        const tracks: YouTubeTrack[] = res.videos.slice(0, 24).map((v) => ({
          id: v.videoId,
          title: v.title,
          channel: v.author?.name || 'YouTube Artist',
          duration: v.seconds || 0,
          durationStr: v.timestamp || this.formatDuration(v.seconds || 0),
          thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
          viewCount: v.views || 0,
          url: v.url || `https://www.youtube.com/watch?v=${v.videoId}`,
        }));
        this.searchCache.set(cacheKey, { tracks, cachedAt: Date.now() });
        return tracks;
      }
    } catch (e) {
      console.warn('[YouTubeService] yt-search home mixes error, fallback to yt-dlp:', e);
    }

    let query = 'ytsearch20:top hits trending music official video';
    if (cat === 'bollywood') query = 'ytsearch20:bollywood trending songs official music video';
    else if (cat === 'hiphop') query = 'ytsearch20:hip hop rap billboard hits official video';
    else if (cat === 'edm') query = 'ytsearch20:edm electronic dance music hits 2026';
    else if (cat === 'lofi') query = 'ytsearch20:lofi hip hop beats study relax music';
    else if (cat === 'bass') query = 'ytsearch20:bass boosted songs car music 4k';
    else if (cat === 'acoustic') query = 'ytsearch20:acoustic chill unplugged songs session';
    else if (cat === 'gym') query = 'ytsearch20:gym workout motivation phonk edm music';
    else if (cat === 'chill') query = 'ytsearch20:chillout ambient relaxing deep house';

    const tracks = await this.executeFlatSearch(query);
    this.searchCache.set(cacheKey, { tracks, cachedAt: Date.now() });
    return tracks;
  }

  public async search(query: string, limit: number = 20): Promise<YouTubeTrack[]> {
    const clean = query.trim();
    if (!clean) return this.getHomeMixes('all');

    const cacheKey = `search_${clean.toLowerCase()}_${limit}`;
    const cached = this.searchCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < 5 * 60 * 1000) {
      return cached.tracks;
    }

    // Try fast native Node yt-search first (~200ms)
    try {
      const searchFn = (ytSearch as unknown as { default?: typeof ytSearch }).default || ytSearch;
      const res = await searchFn(clean);
      if (res && res.videos && res.videos.length > 0) {
        const tracks: YouTubeTrack[] = res.videos.slice(0, limit).map((v) => ({
          id: v.videoId,
          title: v.title,
          channel: v.author?.name || 'YouTube Artist',
          duration: v.seconds || 0,
          durationStr: v.timestamp || this.formatDuration(v.seconds || 0),
          thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
          viewCount: v.views || 0,
          url: v.url || `https://www.youtube.com/watch?v=${v.videoId}`,
        }));
        this.searchCache.set(cacheKey, { tracks, cachedAt: Date.now() });
        return tracks;
      }
    } catch (e) {
      console.warn('[YouTubeService] yt-search notice, falling back to yt-dlp:', e);
    }

    const searchQuery = `ytsearch${limit}:${clean}`;
    const tracks = await this.executeFlatSearch(searchQuery);
    this.searchCache.set(cacheKey, { tracks, cachedAt: Date.now() });
    return tracks;
  }

  public async getRelated(videoId: string, title?: string, channel?: string): Promise<YouTubeTrack[]> {
    const cacheKey = `related_${videoId}`;
    const cached = this.searchCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < 10 * 60 * 1000) {
      return cached.tracks;
    }

    let queryTerm = title ? `${this.cleanTitle(title)} ${channel || ''}` : videoId;
    try {
      const searchFn = (ytSearch as unknown as { default?: typeof ytSearch }).default || ytSearch;
      const res = await searchFn(queryTerm);
      if (res && res.videos && res.videos.length > 0) {
        const tracks: YouTubeTrack[] = res.videos
          .filter((v) => v.videoId !== videoId)
          .slice(0, 10)
          .map((v) => ({
            id: v.videoId,
            title: v.title,
            channel: v.author?.name || 'YouTube Artist',
            duration: v.seconds || 0,
            durationStr: v.timestamp || this.formatDuration(v.seconds || 0),
            thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
            viewCount: v.views || 0,
            url: v.url || `https://www.youtube.com/watch?v=${v.videoId}`,
          }));
        this.searchCache.set(cacheKey, { tracks, cachedAt: Date.now() });
        return tracks;
      }
    } catch {}

    let searchQuery = `ytsearch10:${videoId}`;
    if (title) {
      const words = this.cleanTitle(title).split(' ').slice(0, 5).join(' ');
      searchQuery = `ytsearch10:${words} ${channel || 'music'}`;
    }

    const rawTracks = await this.executeFlatSearch(searchQuery);
    const filtered = rawTracks.filter((t) => t.id !== videoId);
    this.searchCache.set(cacheKey, { tracks: filtered, cachedAt: Date.now() });
    return filtered;
  }

  private executeFlatSearch(ytSearchTerm: string): Promise<YouTubeTrack[]> {
    return new Promise((resolve) => {
      execFile(
        'python',
        ['-m', 'yt_dlp', ytSearchTerm, '--dump-json', '--flat-playlist', '--no-warnings', '--no-check-certificates'],
        { timeout: 15000, windowsHide: true, maxBuffer: 10 * 1024 * 1024 },
        (err, stdout) => {
          if (err) {
            console.warn('[YouTubeService] Search error:', err.message);
            resolve([]);
            return;
          }
          const tracks = this.parseJsonLines(stdout);
          resolve(tracks);
        }
      );
    });
  }

  public async getAudioStreamUrl(videoId: string): Promise<string> {
    const cached = this.audioUrlCache.get(videoId);
    if (cached && Date.now() - cached.cachedAt < 40 * 60 * 1000) {
      return cached.url;
    }

    return new Promise((resolve, reject) => {
      const targetUrl = `https://www.youtube.com/watch?v=${videoId}`;
      execFile(
        'python',
        [
          '-m',
          'yt_dlp',
          '-f',
          'bestaudio[acodec=opus]/bestaudio/best',
          '-g',
          '--no-warnings',
          '--no-check-certificates',
          targetUrl,
        ],
        { timeout: 15000, windowsHide: true },
        (err, stdout) => {
          if (err) {
            reject(new Error(`Failed to extract audio stream for ${videoId}: ${err.message}`));
            return;
          }
          const streamUrl = stdout.trim().split('\n')[0]?.trim();
          if (!streamUrl || !streamUrl.startsWith('http')) {
            reject(new Error(`No valid audio stream URL found for ${videoId}`));
            return;
          }
          this.audioUrlCache.set(videoId, { url: streamUrl, cachedAt: Date.now() });
          resolve(streamUrl);
        }
      );
    });
  }

  public async getVideoStreamUrl(videoId: string): Promise<string> {
    const cached = this.videoUrlCache.get(videoId);
    if (cached && Date.now() - cached.cachedAt < 40 * 60 * 1000) {
      return cached.url;
    }

    return new Promise((resolve, reject) => {
      const targetUrl = `https://www.youtube.com/watch?v=${videoId}`;
      execFile(
        'python',
        [
          '-m',
          'yt_dlp',
          '-f',
          'bestvideo[height<=720][ext=mp4]/best[height<=720]/best',
          '-g',
          '--no-warnings',
          '--no-check-certificates',
          targetUrl,
        ],
        { timeout: 15000, windowsHide: true },
        (err, stdout) => {
          if (err) {
            reject(new Error(`Failed to extract video stream for ${videoId}: ${err.message}`));
            return;
          }
          const streamUrl = stdout.trim().split('\n')[0]?.trim();
          if (!streamUrl || !streamUrl.startsWith('http')) {
            reject(new Error(`No valid video stream URL found for ${videoId}`));
            return;
          }
          this.videoUrlCache.set(videoId, { url: streamUrl, cachedAt: Date.now() });
          resolve(streamUrl);
        }
      );
    });
  }

  /**
   * Proxies audio stream with full HTTP Range request forwarding & CORS headers.
   * This gives Web Audio HTMLAudioElement instant seeking and prevents CORS lockouts.
   */
  public async proxyAudioStream(
    videoId: string,
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): Promise<void> {
    try {
      const audioUrl = await this.getAudioStreamUrl(videoId);
      const parsedUrl = new URL(audioUrl);

      const headers: Record<string, string | string[] | undefined> = {
        'User-Agent': req.headers['user-agent'] || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      };

      if (req.headers.range) {
        headers['Range'] = req.headers.range;
      }

      const proxyReq = https.request(
        {
          protocol: parsedUrl.protocol,
          hostname: parsedUrl.hostname,
          path: `${parsedUrl.pathname}${parsedUrl.search}`,
          method: 'GET',
          headers,
        },
        (proxyRes) => {
          const statusCode = proxyRes.statusCode || 200;
          const resHeaders: Record<string, string | number> = {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
            'Access-Control-Allow-Headers': 'Range, Content-Type',
            'Accept-Ranges': 'bytes',
          };

          if (proxyRes.headers['content-type']) {
            resHeaders['Content-Type'] = proxyRes.headers['content-type'];
          } else {
            resHeaders['Content-Type'] = 'audio/webm';
          }

          if (proxyRes.headers['content-length']) {
            resHeaders['Content-Length'] = proxyRes.headers['content-length'];
          }

          if (proxyRes.headers['content-range']) {
            resHeaders['Content-Range'] = proxyRes.headers['content-range'];
          }

          res.writeHead(statusCode, resHeaders);
          if (req.method === 'HEAD') {
            res.end();
            proxyReq.destroy();
          } else {
            proxyRes.pipe(res);
          }
        }
      );

      proxyReq.on('error', (err) => {
        console.warn(`[YouTubeService] Proxy streaming error for ${videoId}:`, err.message);
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*' });
          res.end(`Proxy stream failed: ${err.message}`);
        }
      });

      req.on('close', () => {
        proxyReq.destroy();
      });

      proxyReq.end();
    } catch (err) {
      console.warn(`[YouTubeService] Audio resolution error for ${videoId}:`, err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ error: String(err) }));
      }
    }
  }
}

export const youtubeService = YouTubeService.getInstance();
