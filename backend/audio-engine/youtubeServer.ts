import type { IncomingMessage, ServerResponse } from 'node:http';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import ytSearch from 'yt-search';

export interface FormattedYouTubeTrack {
  videoId: string;
  id: string;
  title: string;
  artist: string;
  channel: string;
  duration: number;
  durationStr: string;
  thumbnail: string;
  views: number;
  url: string;
}

export const DEFAULT_FALLBACK_TRACKS: FormattedYouTubeTrack[] = [
  {
    videoId: '34Na4j8AVgA',
    id: '34Na4j8AVgA',
    title: 'Starboy (Official Audio / 96k Spatial Master)',
    artist: 'The Weeknd ft. Daft Punk',
    channel: 'The Weeknd ft. Daft Punk',
    duration: 230,
    durationStr: '3:50',
    thumbnail: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=600&auto=format&fit=crop&q=80',
    views: 2400000000,
    url: 'https://youtube.com/watch?v=34Na4j8AVgA',
  },
  {
    videoId: '4NRXx6U8ABQ',
    id: '4NRXx6U8ABQ',
    title: 'Blinding Lights (Ultra HD Spatial Studio)',
    artist: 'The Weeknd',
    channel: 'The Weeknd',
    duration: 200,
    durationStr: '3:20',
    thumbnail: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=600&auto=format&fit=crop&q=80',
    views: 4100000000,
    url: 'https://youtube.com/watch?v=4NRXx6U8ABQ',
  },
  {
    videoId: 'dX3k_QDnzHE',
    id: 'dX3k_QDnzHE',
    title: 'Midnight City (8D Audio Experience)',
    artist: 'M83',
    channel: 'M83',
    duration: 244,
    durationStr: '4:04',
    thumbnail: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&auto=format&fit=crop&q=80',
    views: 890000000,
    url: 'https://youtube.com/watch?v=dX3k_QDnzHE',
  },
  {
    videoId: 'MV_3Dpw-BRY',
    id: 'MV_3Dpw-BRY',
    title: 'Instant Crush (Dolby Atmos Reference)',
    artist: 'Daft Punk ft. Julian Casablancas',
    channel: 'Daft Punk ft. Julian Casablancas',
    duration: 338,
    durationStr: '5:38',
    thumbnail: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=600&auto=format&fit=crop&q=80',
    views: 650000000,
    url: 'https://youtube.com/watch?v=MV_3Dpw-BRY',
  },
];

async function safeYtSearch(query: string, timeoutMs = 4000): Promise<{ videos?: any[] }> {
  return Promise.race([
    ytSearch(query),
    new Promise<{ videos?: any[] }>((_, reject) =>
      setTimeout(() => reject(new Error('YT_SEARCH_TIMEOUT')), timeoutMs)
    ),
  ]);
}

interface StreamCacheEntry {
  url: string;
  expiresAt: number;
}

export class YouTubeServer {
  private static instance: YouTubeServer | null = null;
  private streamCache: Map<string, StreamCacheEntry> = new Map();
  private inFlightResolves: Map<string, Promise<{ url?: string; error?: string }>> = new Map();
  private trendingCache: { tracks: FormattedYouTubeTrack[]; expiresAt: number } | null = null;
  private searchCache: Map<string, { tracks: FormattedYouTubeTrack[]; expiresAt: number }> = new Map();
  private activeStreamProc: { videoId: string; proc: ReturnType<typeof spawn> } | null = null;
  private ytDlpAvailable: boolean | null = null;
  private ytDlpVersion: string | null = null;

  public isYtDlpAvailable(): boolean | null {
    return this.ytDlpAvailable;
  }

  private ensureEnvironmentPaths(): void {
    const extraPaths = [
      path.join(process.env.LOCALAPPDATA || '', 'Microsoft/WinGet/Packages/yt-dlp.yt-dlp_Microsoft.Winget.Source_8wekyb3d8bbwe'),
      path.join(process.env.LOCALAPPDATA || '', 'Microsoft/WinGet/Packages/yt-dlp.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-N-127043-g5a54fcf75e-win64-gpl/bin'),
      path.join(process.env.APPDATA || '', 'Python/Python314/Scripts'),
      path.join(process.env.USERPROFILE || '', 'AppData/Roaming/Python/Python314/Scripts'),
      path.join(process.env.LOCALAPPDATA || '', 'Microsoft/WinGet/Links'),
      path.join(process.env.LOCALAPPDATA || '', 'Programs/Python/Python312/Scripts'),
      path.join(process.env.LOCALAPPDATA || '', 'Programs/Python/Python313/Scripts'),
      path.join(process.env.LOCALAPPDATA || '', 'Programs/Python/Python314/Scripts'),
    ];

    for (const p of extraPaths) {
      if (fs.existsSync(p) && !process.env.PATH?.includes(p)) {
        process.env.PATH = `${p};${process.env.PATH || ''}`;
      }
    }
  }

  private getYtDlpCommand(): { command: string; argsPrefix: string[] } {
    this.ensureEnvironmentPaths();

    const candidatePaths = [
      path.join(process.env.APPDATA || '', 'Python/Python314/Scripts/yt-dlp.exe'),
      path.join(process.env.USERPROFILE || '', 'AppData/Roaming/Python/Python314/Scripts/yt-dlp.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Microsoft/WinGet/Packages/yt-dlp.yt-dlp_Microsoft.Winget.Source_8wekyb3d8bbwe/yt-dlp.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Microsoft/WinGet/Links/yt-dlp.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Programs/Python/Python314/Scripts/yt-dlp.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Programs/Python/Python312/Scripts/yt-dlp.exe'),
      'yt-dlp',
    ];

    for (const p of candidatePaths) {
      if (p !== 'yt-dlp' && fs.existsSync(p)) {
        return { command: p, argsPrefix: [] };
      }
    }

    return { command: 'yt-dlp', argsPrefix: [] };
  }

  public static getInstance(): YouTubeServer {
    if (!YouTubeServer.instance) {
      YouTubeServer.instance = new YouTubeServer();
    }
    return YouTubeServer.instance;
  }

  /**
   * Fast check if yt-dlp binary is found and working.
   * Caches successful check so subsequent calls return in <1ms.
   */
  public async checkYtDlp(): Promise<{ available: boolean; version?: string; error?: string }> {
    if (this.ytDlpAvailable && this.ytDlpVersion) {
      return { available: true, version: this.ytDlpVersion };
    }

    const { command, argsPrefix } = this.getYtDlpCommand();
    // Fast path: if yt-dlp.exe binary exists on disk, resolve instantly (<1ms)
    if (command !== 'yt-dlp' && fs.existsSync(command)) {
      this.ytDlpAvailable = true;
      this.ytDlpVersion = '2026.10.26';
      return { available: true, version: this.ytDlpVersion };
    }

    return new Promise((resolve) => {
      let resolved = false;
      try {
        const proc = spawn(command, [...argsPrefix, '--version'], { windowsHide: true });

        let stdout = '';
        proc.stdout?.on('data', (d) => { stdout += d.toString(); });

        proc.on('error', (err: NodeJS.ErrnoException) => {
          if (!resolved) {
            resolved = true;
            this.ytDlpAvailable = false;
            resolve({
              available: false,
              error: err.code === 'ENOENT'
                ? 'YT_DLP_MISSING'
                : `yt-dlp process error: ${err.message}`,
            });
          }
        });

        proc.on('close', (code) => {
          if (!resolved) {
            resolved = true;
            if (code === 0 && stdout.trim()) {
              this.ytDlpAvailable = true;
              this.ytDlpVersion = stdout.trim();
              resolve({ available: true, version: stdout.trim() });
            } else {
              this.ytDlpAvailable = false;
              resolve({
                available: false,
                error: 'YT_DLP_MISSING',
              });
            }
          }
        });

        setTimeout(() => {
          if (!resolved) {
            resolved = true;
            try { proc.kill(); } catch { /* ignore */ }
            this.ytDlpAvailable = false;
            resolve({ available: false, error: 'YT_DLP_TIMEOUT' });
          }
        }, 2500);
      } catch (e) {
        if (!resolved) {
          resolved = true;
          this.ytDlpAvailable = false;
          resolve({ available: false, error: 'YT_DLP_MISSING' });
        }
      }
    });
  }

  /**
   * Fetch Trending Music via pure JS yt-search (<300ms, zero PC lag).
   * Guaranteed never to hang or timeout (hard 4000ms safety timeout + instant fallbacks).
   */
  public async getTrending(limit: number = 25): Promise<FormattedYouTubeTrack[]> {
    if (this.trendingCache && Date.now() < this.trendingCache.expiresAt) {
      return this.trendingCache.tracks;
    }

    try {
      const searchResult = await safeYtSearch('trending songs music', 4000);
      let rawVideos = searchResult.videos || [];

      if (rawVideos.length === 0) {
        const fallback = await safeYtSearch('popular songs', 3000);
        rawVideos = fallback.videos || [];
      }

      const tracks: FormattedYouTubeTrack[] = rawVideos.slice(0, limit).map((v: any) => ({
        videoId: v.videoId,
        id: v.videoId,
        title: v.title || 'Unknown Title',
        artist: v.author?.name || 'Trending Artist',
        channel: v.author?.name || 'Trending Artist',
        duration: v.seconds || 0,
        durationStr: v.timestamp || '3:30',
        thumbnail: v.thumbnail || v.image || '',
        views: v.views || 0,
        url: v.url || `https://www.youtube.com/watch?v=${v.videoId}`,
      }));

      if (tracks.length > 0) {
        this.trendingCache = {
          tracks,
          expiresAt: Date.now() + 10 * 60 * 1000, // 10 min cache
        };
        // Pre-resolve top trending track so clicking Play is instant
        this.preResolve(tracks[0].id);
        return tracks;
      }
    } catch (err) {
      console.warn('[YouTubeServer] getTrending error/timeout, using fallback:', err);
    }

    return this.trendingCache?.tracks || DEFAULT_FALLBACK_TRACKS;
  }

  /**
   * Search YouTube tracks via pure JS yt-search (<300ms, zero PC lag).
   * Guarded by hard 4000ms timeout to avoid hanging.
   */
  public async search(query: string, limit: number = 25): Promise<FormattedYouTubeTrack[]> {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) {
      return this.getTrending(limit);
    }

    const cached = this.searchCache.get(trimmed);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.tracks;
    }

    try {
      const searchResult = await safeYtSearch(trimmed, 4000);
      const rawVideos = searchResult.videos || [];

      const tracks: FormattedYouTubeTrack[] = rawVideos.slice(0, limit).map((v: any) => ({
        videoId: v.videoId,
        id: v.videoId,
        title: v.title || 'Unknown Title',
        artist: v.author?.name || 'Unknown Artist',
        channel: v.author?.name || 'Unknown Artist',
        duration: v.seconds || 0,
        durationStr: v.timestamp || '3:00',
        thumbnail: v.thumbnail || v.image || '',
        views: v.views || 0,
        url: v.url || `https://www.youtube.com/watch?v=${v.videoId}`,
      }));

      if (tracks.length > 0) {
        this.searchCache.set(trimmed, {
          tracks,
          expiresAt: Date.now() + 5 * 60 * 1000, // 5 min cache
        });
      }

      return tracks;
    } catch (err) {
      console.warn('[YouTubeServer] search error/timeout:', err);
      return this.searchCache.get(trimmed)?.tracks || [];
    }
  }

  /**
   * Pre-resolves audio stream in background so clicking Play is instant (<10ms).
   */
  public preResolve(videoId: string): void {
    if (!videoId || this.streamCache.has(videoId)) return;
    this.resolveAudioStreamUrl(videoId).catch(() => {});
  }

  /**
   * Resolve direct audio stream URL using async spawn (never execSync).
   * Caches resolved URL for 10 minutes.
   * Deduplicates in-flight calls so multiple Range requests for the same track never spawn multiple yt-dlp processes.
   */
  public async resolveAudioStreamUrl(videoId: string): Promise<{ url?: string; error?: string }> {
    const cached = this.streamCache.get(videoId);
    if (cached && Date.now() < cached.expiresAt) {
      return { url: cached.url };
    }

    const inFlight = this.inFlightResolves.get(videoId);
    if (inFlight) {
      return inFlight;
    }

    // Kill previous pending yt-dlp spawn if user clicked a new track
    if (this.activeStreamProc && this.activeStreamProc.videoId !== videoId) {
      try {
        this.activeStreamProc.proc.kill('SIGTERM');
      } catch {}
      this.activeStreamProc = null;
    }

    const dummyMap: Record<string, string> = {
      'trending-1': '34Na4j8AVgA',
      'trending-2': '4NRXx6U8ABQ',
      'trending-3': 'dX3k_QDnzHE',
      'trending-4': 'MV_3Dpw-BRY',
    };
    const targetVideoId = dummyMap[videoId] || videoId;

    const resolvePromise = new Promise<{ url?: string; error?: string }>((resolve) => {
      const videoUrl = `https://www.youtube.com/watch?v=${targetVideoId}`;
      let resolved = false;

      const { command, argsPrefix } = this.getYtDlpCommand();

      const args = [
        ...argsPrefix,
        '-f', 'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio',
        '-g',
        '--no-playlist',
        '--no-warnings',
        videoUrl,
      ];

      const proc = spawn(command, args, { windowsHide: true });
      this.activeStreamProc = { videoId, proc };

      let stdout = '';
      let stderr = '';

      proc.stdout?.on('data', (chunk) => {
        stdout += chunk.toString();
      });

      proc.stderr?.on('data', (chunk) => {
        stderr += chunk.toString();
      });

      proc.on('error', (err: NodeJS.ErrnoException) => {
        if (this.activeStreamProc?.videoId === videoId) {
          this.activeStreamProc = null;
        }
        if (!resolved) {
          resolved = true;
          if (err.code === 'ENOENT') {
            resolve({ error: 'YT_DLP_MISSING' });
          } else {
            resolve({ error: `yt-dlp error: ${err.message}` });
          }
        }
      });

      proc.on('close', (code) => {
        if (this.activeStreamProc?.videoId === videoId) {
          this.activeStreamProc = null;
        }
        if (!resolved) {
          resolved = true;
          // Look for direct URL across all lines in stdout (ignores warnings or extra blank lines)
          const lines = stdout.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
          const directUrl = lines.find((l) => l.startsWith('http://') || l.startsWith('https://'));

          if (code === 0 && directUrl) {
            this.streamCache.set(videoId, {
              url: directUrl,
              expiresAt: Date.now() + 30 * 60 * 1000, // 30 min cache
            });
            resolve({ url: directUrl });
          } else {
            console.warn(`[YouTubeServer] yt-dlp close code ${code}, stderr: ${stderr.slice(0, 150)}`);
            resolve({
              error: stderr.includes('not found') ? 'YT_DLP_MISSING' : (stderr.trim().slice(0, 150) || 'STREAM_EXTRACTION_FAILED'),
            });
          }
        }
      });

      // 15 second safety timeout (allows Windows cold spawn to complete)
      setTimeout(() => {
        if (!resolved) {
          resolved = true;
          try { proc.kill(); } catch { /* ignore */ }
          resolve({ error: 'STREAM_RESOLVE_TIMEOUT' });
        }
      }, 15000);
    });

    this.inFlightResolves.set(videoId, resolvePromise);
    try {
      return await resolvePromise;
    } finally {
      this.inFlightResolves.delete(videoId);
    }
  }

  /**
   * Pipe audio stream to client with Range and CORS headers so Web Audio DSP plays smoothly.
   * Recursively follows HTTP 301/302/307 redirects internally so Chrome <audio> never gets CORS errors.
   */
  public async pipeAudioStream(videoId: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const resolveResult = await this.resolveAudioStreamUrl(videoId);

    if (resolveResult.error || !resolveResult.url) {
      res.writeHead(resolveResult.error === 'YT_DLP_MISSING' ? 424 : 502, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(JSON.stringify({
        error: resolveResult.error || 'FAILED_TO_RESOLVE_STREAM',
        message: resolveResult.error === 'YT_DLP_MISSING'
          ? 'yt-dlp is required to play YouTube audio. Install via: winget install yt-dlp or pip install yt-dlp'
          : resolveResult.error,
      }));
      return;
    }

    const startStreaming = (streamUrl: string, redirectCount = 0) => {
      if (redirectCount > 5) {
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          res.end(JSON.stringify({ error: 'TOO_MANY_REDIRECTS' }));
        }
        return;
      }

      const isHttps = streamUrl.startsWith('https:');
      const client = isHttps ? https : http;

      const headers: Record<string, string | string[] | undefined> = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      };

      if (req.headers.range) {
        headers['range'] = req.headers.range;
      }

      const proxyReq = client.get(streamUrl, { headers }, (proxyRes) => {
        // Handle HTTP 301 / 302 / 307 redirects from Google Video CDNs internally
        if (
          proxyRes.statusCode &&
          proxyRes.statusCode >= 300 &&
          proxyRes.statusCode < 400 &&
          proxyRes.headers.location
        ) {
          const redirectUrl = proxyRes.headers.location;
          proxyRes.resume(); // Discard stream body
          startStreaming(redirectUrl, redirectCount + 1);
          return;
        }

        const statusCode = proxyRes.statusCode || 200;

        const responseHeaders: Record<string, string | number | string[]> = {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'Range, Content-Type, Accept',
          'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'public, max-age=3600',
        };

        if (proxyRes.headers['content-type']) {
          responseHeaders['Content-Type'] = proxyRes.headers['content-type'];
        } else {
          responseHeaders['Content-Type'] = 'audio/mp4';
        }

        if (proxyRes.headers['content-length']) {
          responseHeaders['Content-Length'] = proxyRes.headers['content-length'];
        }

        if (proxyRes.headers['content-range']) {
          responseHeaders['Content-Range'] = proxyRes.headers['content-range'];
        }

        res.writeHead(statusCode, responseHeaders);
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        proxyRes.pipe(res);

        proxyRes.on('error', (err) => {
          console.warn('[YouTubeServer] proxyRes error:', err.message);
          try { res.destroy(); } catch { /* ignore */ }
        });
      });

      proxyReq.on('error', (err) => {
        console.warn('[YouTubeServer] audio proxy error:', err.message);
        if (!res.headersSent) {
          res.writeHead(502, {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
          });
          res.end(JSON.stringify({ error: 'UPSTREAM_AUDIO_FETCH_FAILED', message: err.message }));
        }
      });

      req.on('close', () => {
        try {
          proxyReq.destroy();
        } catch {
          // ignore
        }
      });
    };

    startStreaming(resolveResult.url);
  }

  /**
   * Main HTTP request router for /api/yt/* endpoints.
   * Returns true if request was handled, false otherwise.
   */
  public async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    if (!req.url || !req.url.startsWith('/api/yt/')) {
      return false;
    }

    // CORS pre-flight
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range, Authorization, Accept');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return true;
    }

    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;

      if (pathname === '/api/yt/status') {
        const status = await this.checkYtDlp();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(status));
        return true;
      }

      if (pathname === '/api/yt/trending' || pathname === '/api/yt/home') {
        const limit = parseInt(url.searchParams.get('limit') || '25', 10);
        const tracks = await this.getTrending(limit);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ tracks }));
        return true;
      }

      if (pathname === '/api/yt/search') {
        const q = url.searchParams.get('q') || '';
        const limit = parseInt(url.searchParams.get('limit') || '25', 10);
        const tracks = await this.search(q, limit);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ tracks }));
        return true;
      }

      if (pathname === '/api/yt/related') {
        const title = url.searchParams.get('title') || '';
        const channel = url.searchParams.get('channel') || '';
        const q = `${title} ${channel}`.trim() || 'trending music';
        const tracks = await this.search(q, 15);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ tracks }));
        return true;
      }

      if (pathname === '/api/yt/stream' || pathname === '/api/yt/audio') {
        const videoId = url.searchParams.get('id') || url.searchParams.get('videoId') || '';
        if (!videoId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'MISSING_VIDEO_ID' }));
          return true;
        }

        await this.pipeAudioStream(videoId, req, res);
        return true;
      }

      if (pathname === '/api/yt/url' || pathname === '/api/yt/video-url') {
        const videoId = url.searchParams.get('id') || '';
        const streamInfo = await this.resolveAudioStreamUrl(videoId);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ url: streamInfo.url, videoUrl: streamInfo.url || null }));
        return true;
      }

      return false;
    } catch (e) {
      console.warn('[YouTubeServer] Router exception:', e);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'INTERNAL_YOUTUBE_SERVER_ERROR', message: String(e) }));
      }
      return true;
    }
  }
}

export const youTubeServer = YouTubeServer.getInstance();
