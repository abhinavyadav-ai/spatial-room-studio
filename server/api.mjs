import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');

import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { spawn, exec, execSync, execFileSync } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import ytSearch from 'yt-search';
import QRCode from 'qrcode';
import { getMobileReceiverHtml } from './mobileReceiverHtml.mjs';
import { getRemoteMobileHtml } from './remoteMobileHtml.mjs';

const _filename = typeof __filename !== 'undefined' ? __filename : fileURLToPath(import.meta.url);
const _dirname = typeof __dirname !== 'undefined' ? __dirname : path.dirname(_filename);

// In packaged app mode, save downloads in AppData so it never fails due to Program Files permissions
const DOWNLOADS_DIR = process.env.DOWNLOADS_DIR || (
  process.env.APPDATA
    ? path.join(process.env.APPDATA, 'SpatialRoomStudio', 'downloads')
    : path.join(_dirname, '..', 'downloads')
);
const DOWNLOADS_INDEX_FILE = path.join(DOWNLOADS_DIR, 'index.json');

const OFFLINE_VAULT_DIR = process.env.OFFLINE_VAULT_DIR || (
  process.env.APPDATA
    ? path.join(process.env.APPDATA, 'SpatialRoomStudio', 'offline_vault')
    : path.join(_dirname, '..', 'offline_vault')
);
try {
  fs.mkdirSync(OFFLINE_VAULT_DIR, { recursive: true });
} catch {}

// Reusable audio stream disk cache (500 MB LRU cap) and extracted stems cache
const AUDIO_CACHE_DIR = process.env.AUDIO_CACHE_DIR || (
  process.env.APPDATA
    ? path.join(process.env.APPDATA, 'SpatialRoomStudio', 'audio_cache')
    : path.join(_dirname, '..', 'audio_cache')
);
try {
  fs.mkdirSync(AUDIO_CACHE_DIR, { recursive: true });
} catch {}

const STEMS_CACHE_DIR = process.env.STEMS_CACHE_DIR || (
  process.env.APPDATA
    ? path.join(process.env.APPDATA, 'SpatialRoomStudio', 'stems_cache')
    : path.join(_dirname, '..', 'stems_cache')
);
try {
  fs.mkdirSync(STEMS_CACHE_DIR, { recursive: true });
} catch {}

// MIME types table for rock-solid local static asset serving in packaged app
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.webm': 'audio/webm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

function serveStaticFile(res, filePath) {
  try {
    if (!fs.existsSync(filePath)) return false;
    const stat = fs.statSync(filePath);
    if (stat.isDirectory()) return false;
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    });
    fs.createReadStream(filePath).pipe(res);
    return true;
  } catch {
    return false;
  }
}

// Ensure downloads folder and index exist
if (!fs.existsSync(DOWNLOADS_DIR)) {
  try { fs.mkdirSync(DOWNLOADS_DIR, { recursive: true }); } catch {}
}
if (!fs.existsSync(DOWNLOADS_INDEX_FILE)) {
  try { fs.writeFileSync(DOWNLOADS_INDEX_FILE, JSON.stringify({ tracks: [] }, null, 2), 'utf-8'); } catch {}
}

const PORT = parseInt(process.env.PORT || '3005', 10);
const HOST = process.env.HOST || '0.0.0.0';

function getNetworkAdapters() {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const [name, nets] of Object.entries(interfaces)) {
    const lower = name.toLowerCase();
    const isVirtual = /vmware|vmnet|virtualbox|vbox|vethernet|hyper-v|wsl|docker|tap|tun|loopback|npcap|teredo/i.test(lower);
    const isWifi = /wi-?fi|wlan|wireless|802\.11/i.test(lower);
    const isEthernet = /ethernet|lan|en\d/i.test(lower);

    for (const net of nets || []) {
      if (net.family === 'IPv4' && !net.internal) {
        const ip = net.address;
        const isVboxSubnet = ip.startsWith('192.168.56.');
        const isApipa = ip.startsWith('169.254.');
        if (isApipa || ip === '127.0.0.1') continue;

        candidates.push({
          name,
          address: ip,
          isWifi,
          isVirtual: isVirtual || isVboxSubnet,
          isEthernet,
        });
      }
    }
  }

  const hasRealLan = candidates.some((c) => !c.isVirtual && (c.address.startsWith('192.168.') || c.address.startsWith('10.')));
  const ranked = [];

  for (const c of candidates) {
    let score = 0;
    if (c.isWifi) score += 100;
    else if (c.isEthernet && !c.isVirtual) score += 60;
    else if (c.isVirtual) score -= 80;

    if (c.address.startsWith('192.168.') && !c.isVirtual) score += 40;
    else if (c.address.startsWith('10.') && !c.isVirtual) score += 30;
    else if (c.address.startsWith('172.')) {
      if (hasRealLan || c.isVirtual) score -= 60;
      else score += 10;
    }

    ranked.push({
      name: c.name,
      address: c.address,
      isWifi: c.isWifi,
      score,
    });
  }

  ranked.sort((a, b) => b.score - a.score);
  return ranked.map(({ name, address, isWifi }) => ({ name, address, isWifi }));
}

let currentLanIp = '';
function getLocalIPv4() {
  if (currentLanIp) return currentLanIp;
  const adapters = getNetworkAdapters();
  currentLanIp = adapters.length > 0 ? adapters[0].address : '127.0.0.1';
  return currentLanIp;
}

const remoteSessionPin = String(Math.floor(1000 + Math.random() * 9000));
let cachedQrDataUrl = '';
let cachedRemoteQrSvg = '';
async function generateBridgeQr(ip = getLocalIPv4()) {
  try {
    const lanUrl = `http://${ip}:${PORT}/phone`;
    cachedQrDataUrl = await QRCode.toDataURL(lanUrl, {
      margin: 1,
      width: 280,
      color: {
        dark: '#ff4f6d',
        light: '#0d071d',
      },
    });
    const remoteUrl = `http://${ip}:${PORT}/remote`;
    cachedRemoteQrSvg = await QRCode.toString(remoteUrl, {
      type: 'svg',
      margin: 1,
      width: 220,
      color: {
        dark: '#2ee6ff',
        light: '#0e131b',
      },
    });
    return cachedQrDataUrl;
  } catch (e) {
    console.warn('[QR] Error generating QR code:', e);
    return '';
  }
}

// High-speed shared HTTP/HTTPS Keep-Alive agents (eliminates TCP/TLS handshake latency)
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 16 });
const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 16 });

// In-memory caches for fast responses (<120ms)
const streamCache = new Map(); // videoId -> { url, headers, contentType, contentLength, bitrate, codec, tier, expiresAt } (25 min)
const pendingResolves = new Map(); // videoId -> Promise<object>
const searchCache = new Map(); // query -> { tracks, expiresAt }
const inFlightSearchResolves = new Map(); // cacheKey -> Promise<object>
const suggestCache = new Map(); // query -> { suggestions, expiresAt } (5 min)
const inFlightSuggestResolves = new Map(); // qLower -> Promise<array>
const playlistCache = new Map(); // urlOrId -> { data, expiresAt } (15 min)
const chaptersCache = new Map(); // videoId -> { chapters, expiresAt } (30 min)
const inFlightChaptersResolves = new Map(); // videoId -> Promise<array>
const videoStreamCache = new Map(); // videoId -> { directUrl, ext, expiresAt } (15 min)
const inFlightVideoResolves = new Map(); // videoId -> Promise<object>
const relatedCache = new Map(); // videoId -> { tracks, expiresAt } (30 min)
const inFlightRelatedResolves = new Map(); // cacheKey -> Promise<array>
let trendingCache = null; // { tracks, expiresAt }

const FALLBACK_TRACKS = [
  {
    id: '34Na4j8AVgA',
    videoId: '34Na4j8AVgA',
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
    id: '4NRXx6U8ABQ',
    videoId: '4NRXx6U8ABQ',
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
    id: 'dX3k_QDnzHE',
    videoId: 'dX3k_QDnzHE',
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
    id: 'MV_3Dpw-BRY',
    videoId: 'MV_3Dpw-BRY',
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

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept, Authorization, X-Requested-With');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges, X-Audio-Codec, X-Audio-Bitrate');
}

function sendJson(res, statusCode, data) {
  setCorsHeaders(res);
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

// -------------------------------------------------------------
// Pure 11-Character YouTube Video ID Extractor & Sanitizer
// -------------------------------------------------------------
function extractYouTubeId(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let str = raw.trim();
  if (!str) return null;
  if (str.startsWith('local-') || str.startsWith('default-')) return null;

  if (str.includes('youtube.com') || str.includes('youtu.be')) {
    try {
      const urlObj = new URL(str.startsWith('http') ? str : `https://${str}`);
      if (urlObj.hostname.includes('youtu.be')) {
        const pathId = urlObj.pathname.slice(1).split('/')[0];
        if (/^[a-zA-Z0-9_-]{11}$/.test(pathId)) return pathId;
      }
      const v = urlObj.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const match = urlObj.pathname.match(/\/(embed|v|shorts)\/([a-zA-Z0-9_-]{11})/);
      if (match && match[2]) return match[2];
    } catch {}
  }

  str = str.replace(/^(yt_|yt-|youtube:)/i, '').trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(str)) {
    return str;
  }
  const vMatch = str.match(/(?:v=|\/|^)([a-zA-Z0-9_-]{11})(?:[&?]|$)/);
  if (vMatch && vMatch[1] && !vMatch[1].startsWith('local-')) {
    return vMatch[1];
  }
  return null;
}

// -------------------------------------------------------------
// High-Speed Local Thumbnail Proxy (HD maxresdefault -> sddefault -> hqdefault with 24h cache)
// -------------------------------------------------------------
const MAX_THUMB_CACHE_ENTRIES = 100;
const thumbCache = new Map(); // videoId -> { buffer: Buffer, contentType: string, expiresAt: number }

function fetchCandidateThumb(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { agent: httpsAgent, timeout: 6000 }, (upRes) => {
      if (upRes.statusCode !== 200) {
        upRes.resume();
        resolve({ ok: false, status: upRes.statusCode });
        return;
      }
      const chunks = [];
      upRes.on('data', (c) => chunks.push(c));
      upRes.on('end', () => {
        const buf = Buffer.concat(chunks);
        const contentType = upRes.headers['content-type'] || 'image/jpeg';
        resolve({ ok: true, buffer: buf, contentType });
      });
      upRes.on('error', (err) => reject(err));
    });
    req.on('timeout', () => {
      req.destroy(new Error('Timeout'));
    });
    req.on('error', (err) => reject(err));
  });
}

async function handleThumb(req, res, rawId) {
  setCorsHeaders(res);
  const cleanId = extractYouTubeId(rawId);
  if (!cleanId) {
    sendJson(res, 400, {
      error: 'INVALID_VIDEO_ID',
      message: `Invalid or missing 11-character YouTube video ID: received "${rawId || ''}"`,
    });
    return;
  }

  // 1. Check in-memory RAM cache (24 hours TTL)
  const cached = thumbCache.get(cleanId);
  if (cached && Date.now() < cached.expiresAt) {
    res.writeHead(200, {
      'Content-Type': cached.contentType || 'image/jpeg',
      'Content-Length': cached.buffer.length,
      'Cache-Control': 'public, max-age=86400',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(cached.buffer);
    return;
  }

  // 2. Cascade through resolutions: maxresdefault (1280x720) -> sddefault (640x480) -> hqdefault (480x360)
  const variants = ['maxresdefault.jpg', 'sddefault.jpg', 'hqdefault.jpg'];
  let bestResult = null;

  for (const variant of variants) {
    const thumbUrl = `https://i.ytimg.com/vi/${cleanId}/${variant}`;
    try {
      const result = await fetchCandidateThumb(thumbUrl);
      if (result && result.ok && result.buffer && result.buffer.length > 1000) {
        bestResult = result;
        break;
      }
    } catch {
      // Continue to next resolution on network error
    }
  }

  if (bestResult && bestResult.buffer) {
    if (thumbCache.size >= MAX_THUMB_CACHE_ENTRIES) {
      const oldest = thumbCache.keys().next().value;
      if (oldest) thumbCache.delete(oldest);
    }

    thumbCache.set(cleanId, {
      buffer: bestResult.buffer,
      contentType: bestResult.contentType,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    });

    res.writeHead(200, {
      'Content-Type': bestResult.contentType || 'image/jpeg',
      'Content-Length': bestResult.buffer.length,
      'Cache-Control': 'public, max-age=86400',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(bestResult.buffer);
    return;
  }

  if (!res.headersSent) {
    sendJson(res, 404, { error: 'THUMBNAIL_NOT_FOUND', videoId: cleanId });
  }
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk.toString(); });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

// =============================================================
// Phase 6: Native Dual Audio Engine Process Manager (Python WASAPI)
// =============================================================
const NATIVE_DUAL_PORT = 3008;
const NATIVE_DUAL_PCM_PORT = 3009;
const NATIVE_LOOPBACK_TCP_PORT = 3010;
const NATIVE_DUAL_HOST = '127.0.0.1';
let nativeDualProcess = null;
let nativeDualStartingPromise = null;
let nativeDualHealthyAt = 0;
let recentDualPythonStderr = [];
const trackedChildPids = new Set();
const activePcmTcpSockets = new Set();
const activePcmWsClients = new Set();
const activeLoopbackTcpSockets = new Set();
const activeLoopbackWsClients = new Set();
let isShuttingDown = false;
let teardownExecuted = false;
const NATIVE_DUAL_IDLE_TIMEOUT_MS = 90 * 1000;
let nativeDualIdleTimer = null;

function getParentPidEnvValue() {
  return process.env.ELECTRON_PARENT_PID || process.env.PARENT_PID || String(process.pid);
}

function trackChildProcess(proc) {
  if (!proc || !proc.pid) return proc;
  const pid = proc.pid;
  trackedChildPids.add(pid);
  const untrack = () => trackedChildPids.delete(pid);
  proc.once('exit', untrack);
  proc.once('close', untrack);
  proc.once('error', untrack);
  return proc;
}

function killPidSync(pid) {
  if (!pid || pid <= 0) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      process.kill(pid, 'SIGKILL');
    }
  } catch {}
}

function forceClosePcmBridgeSockets() {
  for (const wsClient of activePcmWsClients) {
    try {
      wsClient.terminate();
    } catch {}
  }
  activePcmWsClients.clear();
  for (const sock of activePcmTcpSockets) {
    try {
      sock.destroy();
    } catch {}
  }
  activePcmTcpSockets.clear();
}

function recordDualPythonStderr(line) {
  if (!line) return;
  recentDualPythonStderr.push(line);
  if (recentDualPythonStderr.length > 10) {
    recentDualPythonStderr.shift();
  }
}

let cachedWorkingPython = null;

async function findWorkingPythonAsync() {
  if (cachedWorkingPython) return cachedWorkingPython;
  const candidates = [];
  if (process.platform === 'win32') {
    // 1. High-priority exact installations verified with sounddevice + numpy + yt_dlp
    if (fs.existsSync('C:\\Python314\\python.exe')) {
      candidates.push('C:\\Python314\\python.exe');
    }
    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData) {
      const pycore314 = path.join(localAppData, 'Python', 'pythoncore-3.14-64', 'python.exe');
      if (fs.existsSync(pycore314)) candidates.push(pycore314);
    }

    // 2. Project .venv
    const venvPy = path.join(_dirname, '..', '.venv', 'Scripts', 'python.exe');
    if (fs.existsSync(venvPy)) candidates.push(venvPy);

    // 3. System where.exe python (filtering out WindowsApps store shim)
    try {
      const out = execSync('where.exe python', { encoding: 'utf-8', timeout: 2000 });
      for (const l of out.split(/\r?\n/)) {
        const c = l.trim();
        if (c && !c.includes('WindowsApps') && fs.existsSync(c) && !candidates.includes(c)) {
          candidates.push(c);
        }
      }
    } catch {}

    // 4. Exact LocalAppData Python version paths
    if (localAppData) {
      const localPyDir = path.join(localAppData, 'Programs', 'Python');
      if (fs.existsSync(localPyDir)) {
        try {
          const dirs = fs.readdirSync(localPyDir);
          for (const d of dirs) {
            const exe = path.join(localPyDir, d, 'python.exe');
            if (fs.existsSync(exe) && !candidates.includes(exe)) candidates.push(exe);
          }
        } catch {}
      }
    }

    // 5. Check C:\Python*\python.exe
    try {
      const rootDirs = fs.readdirSync('C:\\');
      for (const d of rootDirs) {
        if (/^Python\d+$/i.test(d)) {
          const exe = path.join('C:\\', d, 'python.exe');
          if (fs.existsSync(exe) && !candidates.includes(exe)) candidates.push(exe);
        }
      }
    } catch {}

    candidates.push('python', 'py -3');
  } else {
    candidates.push('python3', 'python');
  }

  for (const cmd of candidates) {
    try {
      const parts = cmd.split(' ');
      const bin = parts[0];
      const args = [...parts.slice(1), '-c', 'import sounddevice, numpy; print("READY")'];
      const ok = await new Promise((resolve) => {
        let child;
        const timer = setTimeout(() => {
          try {
            if (child?.pid) {
              killPidSync(child.pid);
            } else {
              child?.kill('SIGKILL');
            }
          } catch {}
          resolve(false);
        }, 2500);

        try {
          child = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
          let stdout = '';
          child.stdout?.on('data', (d) => { stdout += d.toString(); });
          child.on('error', () => {
            clearTimeout(timer);
            resolve(false);
          });
          child.on('exit', (code) => {
            clearTimeout(timer);
            resolve(code === 0 && stdout.includes('READY'));
          });
        } catch {
          clearTimeout(timer);
          resolve(false);
        }
      });

      if (ok) {
        cachedWorkingPython = { bin, extraArgs: parts.slice(1) };
        console.log(`[NativeDual] Detected working Python with sounddevice + numpy: ${bin}`);
        return cachedWorkingPython;
      }
    } catch {}
  }
  return null;
}

async function checkNativeDualHealth() {
  return new Promise((resolve) => {
    const checkReq = http.get(`http://${NATIVE_DUAL_HOST}:${NATIVE_DUAL_PORT}/health`, { timeout: 1000 }, (res) => {
      resolve(res.statusCode === 200);
    });
    checkReq.on('error', () => resolve(false));
    checkReq.on('timeout', () => {
      checkReq.destroy();
      resolve(false);
    });
  });
}

async function killPortHolder(port) {
  if (process.platform !== 'win32') return;
  try {
    const netstatOutput = await new Promise((resolve) => {
      exec(`netstat -ano -p tcp | findstr :${port}`, (err, stdout) => {
        resolve(stdout || '');
      });
    });
    const lines = netstatOutput.split('\n');
    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 5 && parts[1].endsWith(`:${port}`)) {
        const pid = parts[parts.length - 1];
        if (pid && pid !== '0' && pid !== process.pid.toString()) {
          console.log(`[NativeDual] Clearing stale process ${pid} on port ${port}...`);
          killPidSync(parseInt(pid, 10));
        }
      }
    }
  } catch {}
}

async function ensureNativeDualEngine() {
  if (nativeDualHealthyAt > 0 && Date.now() - nativeDualHealthyAt < 5000 && nativeDualProcess && !nativeDualProcess.killed) {
    return true;
  }
  const isAlreadyUp = await checkNativeDualHealth();
  if (isAlreadyUp) {
    nativeDualHealthyAt = Date.now();
    return true;
  }

  if (nativeDualStartingPromise) {
    return nativeDualStartingPromise;
  }

  nativeDualStartingPromise = (async () => {
    // Clear any hung or orphaned process holding port 3008 or 3009 before spawning
    await killPortHolder(NATIVE_DUAL_PORT);
    await killPortHolder(NATIVE_DUAL_PCM_PORT);

    console.log('[NativeDual] Probing working Python interpreter with sounddevice + numpy...');
    const workingPy = await findWorkingPythonAsync();
    if (!workingPy) {
      throw new Error(
        'No working Python interpreter found with sounddevice and numpy installed. Tested: python, py -3, python3.'
      );
    }

    const candidatePyDirs = [
      process.env.SERVER_RESOURCES_DIR,
      process.resourcesPath ? path.join(process.resourcesPath, 'server') : null,
      process.resourcesPath ? path.join(process.resourcesPath) : null,
      _dirname,
      path.join(_dirname, '..', 'server'),
      path.join(process.cwd(), 'server'),
    ];
    let pyScript = null;
    for (const dir of candidatePyDirs) {
      if (dir && fs.existsSync(path.join(dir, 'dual_audio_engine.py'))) {
        pyScript = path.join(dir, 'dual_audio_engine.py');
        break;
      }
    }
    if (!pyScript) {
      pyScript = path.join(_dirname, 'dual_audio_engine.py');
    }
    const spawnArgs = [...workingPy.extraArgs, pyScript];
    console.log(`[NativeDual] Spawning Python WASAPI audio engine: ${workingPy.bin} ${spawnArgs.join(' ')}`);

    recentDualPythonStderr = [];
    nativeDualProcess = trackChildProcess(spawn(workingPy.bin, spawnArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: {
        ...process.env,
        ELECTRON_PARENT_PID: getParentPidEnvValue(),
        PARENT_PID: getParentPidEnvValue(),
      },
    }));

    if (process.platform === 'win32' && nativeDualProcess?.pid) {
      try {
        os.setPriority(nativeDualProcess.pid, os.constants.priority.PRIORITY_HIGH);
      } catch {}
    }

    nativeDualProcess.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (trimmed) console.log(`[DualPython] ${trimmed}`);
      }
    });

    nativeDualProcess.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (trimmed) {
          console.error(`[DualPython] ${trimmed}`);
          recordDualPythonStderr(trimmed);
        }
      }
    });

    nativeDualProcess.on('exit', (code, signal) => {
      console.log(`[NativeDual] Python engine exited with code=${code}, signal=${signal}`);
      nativeDualProcess = null;
      nativeDualStartingPromise = null;
      nativeDualHealthyAt = 0;
    });

    // Wait up to 20 seconds for cold-start /health to respond OK
    const startTime = Date.now();
    while (Date.now() - startTime < 20000) {
      await new Promise((r) => setTimeout(r, 200));
      if (await checkNativeDualHealth()) {
        nativeDualHealthyAt = Date.now();
        console.log('[NativeDual] Python WASAPI audio engine online and ready on port 3008.');
        return true;
      }
      if (!nativeDualProcess) {
        break;
      }
    }

    const trace = recentDualPythonStderr.join('\n');
    throw new Error(
      `Timeout waiting for Native Dual Audio Engine on port 3008.${trace ? ` Python Stderr:\n${trace}` : ''}`
    );
  })();

  try {
    return await nativeDualStartingPromise;
  } finally {
    nativeDualStartingPromise = null;
  }
}

function cancelNativeDualIdleShutdown() {
  if (nativeDualIdleTimer) {
    clearTimeout(nativeDualIdleTimer);
    nativeDualIdleTimer = null;
  }
}

async function probeNativeDualBusy() {
  if (!nativeDualProcess || isShuttingDown) return false;
  if (activePcmWsClients.size > 0 || activeLoopbackWsClients.size > 0) return true;

  const checkJson = (path) =>
    new Promise((resolve) => {
      const req = http.get(
        { host: NATIVE_DUAL_HOST, port: NATIVE_DUAL_PORT, path, agent: httpAgent, timeout: 1500 },
        (res) => {
          let raw = '';
          res.on('data', (c) => { raw += c; });
          res.on('end', () => {
            try { resolve(JSON.parse(raw)); } catch { resolve(null); }
          });
        }
      );
      req.on('error', () => resolve(null));
      req.on('timeout', () => { req.destroy(); resolve(null); });
    });

  const [dualSt, fidelitySt, loopbackSt] = await Promise.all([
    checkJson('/status'),
    checkJson('/fidelity/status'),
    checkJson('/wasapi-loopback/status'),
  ]);
  return Boolean(
    dualSt?.playing ||
    dualSt?.paused ||
    dualSt?.isSyncTest ||
    fidelitySt?.active ||
    loopbackSt?.active
  );
}

function scheduleNativeDualIdleShutdown() {
  cancelNativeDualIdleShutdown();
  if (!nativeDualProcess || isShuttingDown) return;
  nativeDualIdleTimer = setTimeout(async () => {
    nativeDualIdleTimer = null;
    if (!nativeDualProcess || isShuttingDown) return;
    try {
      const busy = await probeNativeDualBusy();
      if (busy) {
        scheduleNativeDualIdleShutdown();
        return;
      }
    } catch {}
    console.log('[NativeDual] Idle for 90s in Single/inactive mode — terminating Python worker to reclaim RAM.');
    nativeDualHealthyAt = 0;
    killNativeDualProcess();
  }, NATIVE_DUAL_IDLE_TIMEOUT_MS);
  nativeDualIdleTimer.unref?.();
}

function killNativeDualProcess() {
  cancelNativeDualIdleShutdown();
  if (nativeDualProcess && nativeDualProcess.pid) {
    const pid = nativeDualProcess.pid;
    trackedChildPids.delete(pid);
    killPidSync(pid);
    nativeDualProcess = null;
  }
}

function syncTeardownAll() {
  if (teardownExecuted) return;
  teardownExecuted = true;
  isShuttingDown = true;

  forceClosePcmBridgeSockets();
  for (const sock of Array.from(activeLoopbackTcpSockets)) {
    try { sock.destroy(); } catch {}
    activeLoopbackTcpSockets.delete(sock);
  }
  for (const ws of Array.from(activeLoopbackWsClients)) {
    try { ws.close(1001, 'Shutdown'); } catch {}
    activeLoopbackWsClients.delete(ws);
  }
  killNativeDualProcess();
  killYtWorkerProcess();

  for (const pid of Array.from(trackedChildPids)) {
    killPidSync(pid);
    trackedChildPids.delete(pid);
  }

  try { wss?.close(); } catch {}
  try { server?.closeAllConnections?.(); } catch {}
  try { server?.close(); } catch {}
}

if (typeof globalThis !== 'undefined') {
  globalThis.__spatialRoomTeardownSync = syncTeardownAll;
}

if (!process.versions?.electron || process.env.ELECTRON_RUN_AS_NODE) {
  process.on('exit', () => {
    syncTeardownAll();
  });
  process.on('SIGINT', () => {
    syncTeardownAll();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    syncTeardownAll();
    process.exit(0);
  });
}

// Parent-PID Watchdog (1000ms): guarantees standalone/forked Node server exits if Electron dies
(() => {
  const rawParentPid = process.env.ELECTRON_PARENT_PID || process.env.PARENT_PID || '';
  const parentPid = parseInt(rawParentPid, 10);
  if (Number.isFinite(parentPid) && parentPid > 0 && parentPid !== process.pid) {
    const timer = setInterval(() => {
      try {
        process.kill(parentPid, 0);
      } catch {
        clearInterval(timer);
        syncTeardownAll();
        process.exit(0);
      }
    }, 1000);
    timer.unref?.();
  }
})();

async function handleNativeDualProxy(req, res, pathname) {
  setCorsHeaders(res);
  const startTime = Date.now();
  const search = req.url && req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  const subPath = (pathname.replace('/api/native-dual', '') || '/') + search;

  // Buffer any incoming body bytes so they are not lost during engine startup
  const bodyChunks = [];
  let bodyBuffer = null;
  if (req.method === 'POST' || req.method === 'PUT') {
    await new Promise((resolve) => {
      req.on('data', (c) => bodyChunks.push(c));
      req.on('end', () => {
        bodyBuffer = Buffer.concat(bodyChunks);
        resolve();
      });
      req.on('error', () => resolve());
    });
  }

  try {
    await ensureNativeDualEngine();
    if (
      subPath.startsWith('/stop') ||
      subPath.startsWith('/wasapi-loopback/stop') ||
      subPath.startsWith('/fidelity/close')
    ) {
      scheduleNativeDualIdleShutdown();
    } else if (
      subPath.startsWith('/start') ||
      subPath.startsWith('/wasapi-loopback/start') ||
      subPath.startsWith('/fidelity/open') ||
      subPath.startsWith('/stem-router') ||
      subPath.startsWith('/sync-test')
    ) {
      cancelNativeDualIdleShutdown();
    }
  } catch (err) {
    const elapsed = Date.now() - startTime;
    console.error(`[NativeDual] proxy ${req.method} ${subPath} ERROR after ${elapsed}ms: Engine startup failed:`, err.message);
    const trace = recentDualPythonStderr.join('\n');
    sendJson(res, 502, {
      error: 'NATIVE_DUAL_UNAVAILABLE',
      message: err.message || 'Failed to launch Python WASAPI engine. Ensure python, sounddevice, and numpy are installed.',
      details: trace || err.message,
    });
    return;
  }

  const headers = {
    'content-type': req.headers['content-type'] || 'application/json',
  };
  if (bodyBuffer) {
    headers['content-length'] = bodyBuffer.length;
  }

  const proxyReq = http.request(
    {
      hostname: NATIVE_DUAL_HOST,
      port: NATIVE_DUAL_PORT,
      path: subPath,
      method: req.method,
      headers,
      agent: httpAgent,
      timeout: 20000,
    },
    (proxyRes) => {
      nativeDualHealthyAt = Date.now();
      const elapsed = Date.now() - startTime;
      if (subPath !== '/status' && subPath !== '/volume') {
        console.log(`[NativeDual] proxy ${req.method} ${subPath} -> ${proxyRes.statusCode} in ${elapsed}ms`);
      }
      res.writeHead(proxyRes.statusCode || 200, {
        'Content-Type': proxyRes.headers['content-type'] || 'application/json',
        'Access-Control-Allow-Origin': '*',
      });
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('timeout', () => {
    nativeDualHealthyAt = 0;
    const elapsed = Date.now() - startTime;
    console.error(`[NativeDual] proxy ${req.method} ${subPath} ERROR after ${elapsed}ms: Request timed out (20000ms limit)`);
    proxyReq.destroy(new Error('Proxy request timed out'));
  });

  proxyReq.on('error', (err) => {
    nativeDualHealthyAt = 0;
    const elapsed = Date.now() - startTime;
    console.error(`[NativeDual] proxy ${req.method} ${subPath} ERROR after ${elapsed}ms:`, err.message);
    if (!res.headersSent) {
      sendJson(res, 502, { error: 'PROXY_ERROR', message: err.message });
    }
  });

  req.on('close', () => {
    try { proxyReq.destroy(); } catch {}
  });

  if (bodyBuffer && bodyBuffer.length > 0) {
    proxyReq.write(bodyBuffer);
  }
  proxyReq.end();
}

function formatSeconds(secs) {
  if (isNaN(secs) || secs < 0) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// Strictly pure JS yt-search with hard timeout
async function safeSearchWithTimeout(query, timeoutMs = 5000) {
  return Promise.race([
    ytSearch(query),
    new Promise((_, reject) => setTimeout(() => reject(new Error('YT_SEARCH_TIMEOUT')), timeoutMs)),
  ]);
}

// Non-blocking yt-dlp ytsearch10 fallback (<3000ms timeout)
async function searchWithYtDlp(query, limit = 10, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const args = [
      `ytsearch${limit}:${query}`,
      '--dump-json',
      '--flat-playlist',
      '--no-warnings',
      '--force-ipv4',
      '--skip-download',
    ];
    let proc;
    let timer;
    try {
      proc = trackChildProcess(spawn('yt-dlp', args, { windowsHide: true }));
    } catch {
      try {
        proc = trackChildProcess(spawn('python', ['-m', 'yt_dlp', ...args], { windowsHide: true }));
      } catch {
        return resolve([]);
      }
    }

    let stdout = '';
    proc.stdout.on('data', (d) => { stdout += d.toString(); });
    proc.on('error', () => {
      clearTimeout(timer);
      resolve([]);
    });

    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && stdout.trim()) {
        const lines = stdout.trim().split('\n');
        const tracks = [];
        for (const line of lines) {
          try {
            const data = JSON.parse(line);
            const id = data.id || data.url;
            if (id) {
              const sec = typeof data.duration === 'number' ? data.duration : 180;
              const m = Math.floor(sec / 60);
              const s = Math.floor(sec % 60);
              tracks.push({
                id,
                videoId: id,
                title: data.title || 'Untitled',
                artist: data.uploader || data.channel || data.artist || 'YouTube Music',
                channel: data.uploader || data.channel || 'YouTube Music',
                duration: sec,
                durationStr: data.duration_string || `${m}:${s.toString().padStart(2, '0')}`,
                thumbnail: data.thumbnails?.[0]?.url || data.thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
                views: data.view_count || 0,
                url: `https://youtube.com/watch?v=${id}`,
              });
            }
          } catch {}
        }
        return resolve(tracks);
      }
      resolve([]);
    });

    timer = setTimeout(() => {
      try {
        if (proc?.pid) killPidSync(proc.pid);
        else proc?.kill('SIGKILL');
      } catch {}
      resolve([]);
    }, timeoutMs);
  });
}

function formatYtTrack(v) {
  const vid = v.videoId || v.id;
  return {
    id: vid,
    videoId: vid,
    title: v.title || 'Untitled',
    artist: v.author?.name || v.artist || 'Unknown Artist',
    channel: v.author?.name || v.channel || 'Unknown Channel',
    duration: typeof v.seconds === 'number' ? v.seconds : 180,
    durationStr: v.timestamp || '3:00',
    thumbnail: v.thumbnail || v.image || (vid ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` : ''),
    views: v.views || 0,
    url: v.url || `https://youtube.com/watch?v=${vid}`,
  };
}

// =============================================================
// 2-TIER BULLETPROOF & ULTRA-FAST STREAM RESOLVER (<350ms fresh, ~0ms cached)
// =============================================================

let innertubeInstance = null;
let innertubeInitPromise = null;

async function getInnertube() {
  if (innertubeInstance) return innertubeInstance;
  if (innertubeInitPromise) return innertubeInitPromise;
  innertubeInitPromise = (async () => {
    try {
      const { Innertube, UniversalCache } = await import('youtubei.js');
      innertubeInstance = await Innertube.create({
        cache: new UniversalCache(false),
      });
      console.log('[YT Stream] Innertube instance warmed up in RAM.');
      return innertubeInstance;
    } catch (err) {
      console.warn('[YT Stream] Innertube initialization notice:', err.message);
      return null;
    } finally {
      innertubeInitPromise = null;
    }
  })();
  return innertubeInitPromise;
}

// Warm up Innertube at server boot (non-blocking)
getInnertube().catch(() => {});

// Tier 1: Instant ~200-350ms, Zero Process Spawn via Innertube
async function resolveViaTier1Innertube(videoId) {
  try {
    const yt = await getInnertube();
    if (!yt) return null;
    const info = await yt.getBasicInfo(videoId);
    const formats = info?.streaming_data?.adaptive_formats || [];
    const audioFormats = formats.filter((f) => f.has_audio && !f.has_video);
    if (!audioFormats || !audioFormats.length) return null;

    // Prefer native Opus 251 (~128-160kbps), then high-bitrate Opus >=110kbps, then highest audio bitrate (AAC 140 128kbps beats low Opus 249/250)
    audioFormats.sort((a, b) => {
      const a251 = Number(a.itag) === 251 ? 1 : 0;
      const b251 = Number(b.itag) === 251 ? 1 : 0;
      if (a251 !== b251) return b251 - a251;
      const aHighOpus = /opus|webm/i.test(a.mime_type || '') && (a.bitrate || 0) >= 110000 ? 1 : 0;
      const bHighOpus = /opus|webm/i.test(b.mime_type || '') && (b.bitrate || 0) >= 110000 ? 1 : 0;
      if (aHighOpus !== bHighOpus) return bHighOpus - aHighOpus;
      return (b.bitrate || 0) - (a.bitrate || 0);
    });

    for (const f of audioFormats) {
      let directUrl = f.url;
      if (!directUrl && typeof f.decipher === 'function' && yt.session?.player) {
        try {
          directUrl = await f.decipher(yt.session.player);
        } catch {}
      }
      if (directUrl && typeof directUrl === 'string' && directUrl.startsWith('https://')) {
        const isWebm = (f.mime_type || '').includes('webm') || (f.mime_type || '').includes('opus');
        const bitrateKbps = f.bitrate ? Math.round(f.bitrate / 1000) : null;
        const sampleRate = f.audio_sample_rate ? Number(f.audio_sample_rate) : (isWebm ? 48000 : 44100);
        return {
          url: directUrl,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36',
          },
          formatId: f.itag ? String(f.itag) : null,
          contentType: isWebm ? 'audio/webm' : 'audio/mp4',
          contentLength: f.content_length,
          bitrateKbps,
          sampleRate,
          ext: isWebm ? 'webm' : 'm4a',
          bitrate: bitrateKbps ? `${bitrateKbps}kbps` : null,
          codec: isWebm ? 'opus' : 'aac',
          tier: 'Tier 1 (Innertube)',
        };
      }
    }
  } catch {
    // Silently fall through to Tier 2 in <10ms
  }
  return null;
}

// Tier 1 / 2: 100% Reliable yt-dlp with --dump-single-json & Client Fallback
async function runYtDlpExtraction(videoId, extraArgs = []) {
  const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const baseArgs = [
    '--no-playlist',
    '--no-warnings',
    '--force-ipv4',
    '-f',
    '251/bestaudio[acodec=opus][vcodec=none]/250/140/bestaudio[ext=m4a][vcodec=none]/bestaudio[vcodec=none]/bestaudio',
    '-S',
    'abr,acodec:opus',
    '--dump-single-json',
    ...extraArgs,
    videoUrl,
  ];

  const runSpawn = (bin, args) =>
    new Promise((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      let settled = false;
      const proc = trackChildProcess(spawn(bin, args, { windowsHide: true }));
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          if (proc?.pid) killPidSync(proc.pid);
          else proc.kill('SIGKILL');
        } catch {}
        reject(new Error('YT_DLP_TIMEOUT'));
      }, 12000);

      proc.stdout?.on('data', (d) => { stdout += d.toString(); });
      proc.stderr?.on('data', (d) => { stderr += d.toString(); });
      proc.on('error', (e) => {
        clearTimeout(timeout);
        if (settled) return;
        settled = true;
        reject(e);
      });
      proc.on('close', (code) => {
        clearTimeout(timeout);
        if (settled) return;
        settled = true;
        if (code === 0 && stdout) {
          try {
            const data = JSON.parse(stdout);
            const target = data.requested_downloads?.[0] || data;
            const directUrl = target.url;
            if (directUrl && (directUrl.startsWith('http://') || directUrl.startsWith('https://'))) {
              const ext = (target.ext || 'webm').toLowerCase();
              const acodec = String(target.acodec || '').toLowerCase();
              const isWebm = ext.includes('webm') || acodec.includes('opus');
              const isM4a = ext === 'm4a' || ext === 'mp4' || acodec.includes('mp4a') || acodec.includes('aac');
              const bitrateKbps = target.abr ? Math.round(Number(target.abr)) : null;
              const sampleRate = target.asr ? Number(target.asr) : (isWebm ? 48000 : isM4a ? 44100 : null);
              const headers = target.http_headers || {};
              const userAgent =
                headers['User-Agent'] ||
                headers['user-agent'] ||
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36';

              return resolve({
                url: directUrl,
                headers: {
                  ...headers,
                  'User-Agent': userAgent,
                },
                formatId: target.format_id ? String(target.format_id) : null,
                contentType: isWebm ? 'audio/webm' : isM4a ? 'audio/mp4' : `audio/${ext}`,
                contentLength: target.filesize || target.filesize_approx,
                bitrateKbps,
                sampleRate,
                ext,
                bitrate: bitrateKbps ? `${bitrateKbps}kbps` : null,
                codec: isWebm ? 'opus' : isM4a ? 'aac' : (acodec || ext),
                tier: 'Tier 1 (yt-dlp' + (extraArgs.length ? ' client-fallback' : '') + ')',
              });
            }
          } catch (jsonErr) {
            console.error(`[YT Stream] Failed to parse yt-dlp JSON for ${videoId}:`, jsonErr.message);
          }
        }
        if (stderr) {
          console.error(`[YT Stream] yt-dlp extraction stderr for ${videoId} (code ${code}):`, stderr.slice(0, 400));
        }
        reject(new Error(`yt-dlp resolution failed (code ${code}): ${stderr.slice(0, 200)}`));
      });
    });

  try {
    return await runSpawn('yt-dlp', baseArgs);
  } catch (err1) {
    return await runSpawn('python', ['-m', 'yt_dlp', ...baseArgs]);
  }
}

async function resolveViaTier2YtDlp(videoId) {
  try {
    return await runYtDlpExtraction(videoId, []);
  } catch (err1) {
    console.warn(`[YT Stream] Initial yt-dlp dump-single-json notice for ${videoId}: ${err1.message}. Retrying with client fallback...`);
    try {
      return await runYtDlpExtraction(videoId, ['--extractor-args', 'youtube:player_client=tv,android_vr,web']);
    } catch (err2) {
      console.warn(`[YT Stream] Fallback yt-dlp dump-single-json notice for ${videoId}: ${err2.message}`);
      return null;
    }
  }
}

// -------------------------------------------------------------
// Persistent Warm Python yt-dlp Worker Resolver (<500ms)
// -------------------------------------------------------------
let ytWorkerProcess = null;
let ytWorkerReady = false;
let ytWorkerReadyResolvers = [];
let ytWorkerConsecutiveCrashes = 0;
let ytWorkerRestartTimer = null;

function resolveYtWorkerReadyWaiters(ready) {
  const list = ytWorkerReadyResolvers.splice(0, ytWorkerReadyResolvers.length);
  for (const r of list) {
    try { r(ready); } catch {}
  }
}

function waitForYtWorkerReady(maxWaitMs = 4500) {
  if (ytWorkerReady && ytWorkerProcess) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      ytWorkerReadyResolvers = ytWorkerReadyResolvers.filter((fn) => fn !== onReady);
      resolve(false);
    }, maxWaitMs);
    const onReady = (val) => {
      clearTimeout(timer);
      resolve(Boolean(val));
    };
    ytWorkerReadyResolvers.push(onReady);
  });
}
const ytWorkerPendingRequests = new Map();
let ytWorkerReqCounter = 0;

function killYtWorkerProcess() {
  if (ytWorkerProcess && ytWorkerProcess.pid) {
    const pid = ytWorkerProcess.pid;
    trackedChildPids.delete(pid);
    try {
      if (ytWorkerProcess.stdin && !ytWorkerProcess.stdin.destroyed) {
        ytWorkerProcess.stdin.destroy();
      }
      killPidSync(pid);
    } catch {}
    ytWorkerProcess = null;
    ytWorkerReady = false;
  }
}

async function spawnYtWorker() {
  if (isShuttingDown) return;
  const candidatePyDirs = [
    process.env.SERVER_RESOURCES_DIR,
    process.resourcesPath ? path.join(process.resourcesPath, 'server') : null,
    process.resourcesPath ? path.join(process.resourcesPath) : null,
    _dirname,
    path.join(_dirname, '..', 'server'),
    path.join(process.cwd(), 'server'),
  ];
  let workerScript = null;
  for (const dir of candidatePyDirs) {
    if (dir && fs.existsSync(path.join(dir, 'yt_resolver_worker.py'))) {
      workerScript = path.join(dir, 'yt_resolver_worker.py');
      break;
    }
  }
  if (!workerScript) {
    workerScript = path.join(_dirname, 'yt_resolver_worker.py');
  }
  if (!fs.existsSync(workerScript)) {
    console.warn('[WarmWorker] yt_resolver_worker.py not found at:', workerScript);
    return;
  }

  let workingPy = cachedWorkingPython;
  if (!workingPy) {
    try {
      workingPy = await findWorkingPythonAsync();
    } catch {}
  }
  const pythonBin = process.env.PYTHON_EXEC || (workingPy ? workingPy.bin : (process.platform === 'win32' && fs.existsSync('C:\\Python314\\python.exe') ? 'C:\\Python314\\python.exe' : 'python'));
  const pythonArgs = workingPy?.extraArgs || [];

  try {
    const proc = trackChildProcess(spawn(pythonBin, [...pythonArgs, workerScript], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'inherit'],
      env: {
        ...process.env,
        ELECTRON_PARENT_PID: getParentPidEnvValue(),
        PARENT_PID: getParentPidEnvValue(),
      },
    }));

    ytWorkerProcess = proc;
    let buffer = '';

    proc.stdout.on('data', (data) => {
      buffer += data.toString('utf-8');
      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const msg = JSON.parse(trimmed);
          if (msg.status === 'ready') {
            ytWorkerReady = true;
            ytWorkerConsecutiveCrashes = 0;
            resolveYtWorkerReadyWaiters(true);
            console.log(`[YT Worker] Persistent warm Python yt-dlp resolver ready (v${msg.version || 'unknown'})`);
            continue;
          }
          if (msg.reqId && ytWorkerPendingRequests.has(msg.reqId)) {
            const { resolve, timer } = ytWorkerPendingRequests.get(msg.reqId);
            clearTimeout(timer);
            ytWorkerPendingRequests.delete(msg.reqId);
            resolve(msg);
          }
        } catch {}
      }
    });

    proc.on('close', (code) => {
      console.warn(`[YT Worker] Persistent worker exited with code ${code}`);
      ytWorkerReady = false;
      ytWorkerProcess = null;
      for (const [, req] of ytWorkerPendingRequests) {
        clearTimeout(req.timer);
        req.resolve(null);
      }
      ytWorkerPendingRequests.clear();
      if (!isShuttingDown && ytWorkerConsecutiveCrashes < 5) {
        ytWorkerConsecutiveCrashes++;
        const backoffMs = Math.min(15000, 2500 * Math.pow(2, ytWorkerConsecutiveCrashes - 1));
        if (ytWorkerRestartTimer) clearTimeout(ytWorkerRestartTimer);
        ytWorkerRestartTimer = setTimeout(() => {
          ytWorkerRestartTimer = null;
          spawnYtWorker().catch(() => {});
        }, backoffMs);
      }
    });

    proc.on('error', (err) => {
      console.warn('[YT Worker] Failed to spawn warm resolver worker:', err.message);
      ytWorkerReady = false;
    });
  } catch (err) {
    console.warn('[YT Worker] Exception spawning worker:', err.message);
  }
}

let resolverStartup;
async function resolveViaWarmWorker(videoId) {
  if (!ytWorkerProcess) {
    resolverStartup ??= spawnYtWorker().finally(() => { resolverStartup = null; });
    await resolverStartup;
  }
  if (!ytWorkerReady || !ytWorkerProcess) {
    const becameReady = await waitForYtWorkerReady(4500);
    if (!becameReady || !ytWorkerProcess || !ytWorkerReady) return null;
  }
  const reqId = `req-${++ytWorkerReqCounter}`;

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      ytWorkerPendingRequests.delete(reqId);
      resolve(null);
    }, 13000);

    ytWorkerPendingRequests.set(reqId, { resolve, timer });

    try {
      ytWorkerProcess.stdin.write(JSON.stringify({ reqId, id: videoId }) + '\n');
    } catch {
      clearTimeout(timer);
      ytWorkerPendingRequests.delete(reqId);
      resolve(null);
    }
  }).then((msg) => {
    if (!msg) return null;
    if (msg.ok && msg.url) {
      return {
        url: msg.url,
        headers: msg.headers || {},
        formatId: msg.formatId || null,
        contentType: msg.contentType || 'audio/webm',
        contentLength: msg.contentLength,
        bitrateKbps: msg.bitrateKbps ?? null,
        sampleRate: msg.sampleRate ?? null,
        ext: msg.ext || null,
        bitrate: msg.bitrate || (msg.bitrateKbps ? `${msg.bitrateKbps}kbps` : null),
        codec: msg.codec || 'opus',
        tier: msg.tier || 'Tier 0 (Warm Python Worker)',
      };
    }
    return {
      ok: false,
      error: msg.error || 'Resolver failed',
      errorCode: msg.errorCode || 'RESOLVER_ERROR',
    };
  });
}

async function resolveViaNativeDualPython(videoId) {
  return new Promise((resolve) => {
    const req = http.get(
      `http://${NATIVE_DUAL_HOST}:${NATIVE_DUAL_PORT}/resolve?id=${encodeURIComponent(videoId)}`,
      { timeout: 8000 },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return resolve(null);
        }
        let body = '';
        res.on('data', (d) => { body += d; });
        res.on('end', () => {
          try {
            const data = JSON.parse(body);
            if (data && data.url) {
              resolve({
                url: data.url,
                headers: data.headers || {},
                formatId: data.formatId || null,
                contentType: data.contentType || 'audio/webm',
                contentLength: data.contentLength,
                bitrateKbps: data.bitrateKbps ?? null,
                sampleRate: data.sampleRate ?? null,
                ext: data.ext || null,
                bitrate: data.bitrate || (data.bitrateKbps ? `${data.bitrateKbps}kbps` : null),
                codec: data.codec || 'opus',
                tier: data.tier || 'Tier 1 (Warm Python Engine)',
              });
            } else {
              resolve(null);
            }
          } catch {
            resolve(null);
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
    req.on('error', () => resolve(null));
  });
}

async function runFastYtDlpGetUrl(videoId) {
  const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const args = [
    '--print',
    '%(format_id)s\t%(acodec)s\t%(abr)s\t%(asr)s\t%(ext)s\t%(filesize,filesize_approx)s\t%(url)s',
    '-f',
    '251/bestaudio[acodec=opus][vcodec=none]/250/140/bestaudio[ext=m4a][vcodec=none]/bestaudio[vcodec=none]/bestaudio',
    '-S',
    'abr,acodec:opus',
    '--no-playlist',
    '--no-warnings',
    '--force-ipv4',
    videoUrl,
  ];

  return new Promise((resolve) => {
    let stdout = '';
    let proc;
    const timeout = setTimeout(() => {
      try {
        if (proc?.pid) killPidSync(proc.pid);
        else proc?.kill('SIGKILL');
      } catch {}
      resolve(null);
    }, 7000);

    try {
      proc = trackChildProcess(spawn('yt-dlp', args, { windowsHide: true }));
    } catch {
      clearTimeout(timeout);
      return resolve(null);
    }

    proc.stdout?.on('data', (d) => { stdout += d.toString(); });
    proc.on('error', () => {
      clearTimeout(timeout);
      resolve(null);
    });
    proc.on('close', (code) => {
      clearTimeout(timeout);
      if (code === 0 && stdout.trim()) {
        const line = stdout.trim().split('\n')[0].trim();
        const parts = line.split('\t');
        const directUrl = (parts.length >= 7 ? parts.slice(6).join('\t') : line).trim();
        if (directUrl && (directUrl.startsWith('http://') || directUrl.startsWith('https://'))) {
          const formatId = parts.length >= 7 && parts[0] && parts[0] !== 'NA' ? parts[0] : null;
          const rawCodec = parts.length >= 7 && parts[1] && parts[1] !== 'NA' ? parts[1].toLowerCase() : '';
          const rawAbr = parts.length >= 7 && parts[2] && parts[2] !== 'NA' ? Number(parts[2]) : NaN;
          const rawAsr = parts.length >= 7 && parts[3] && parts[3] !== 'NA' ? Number(parts[3]) : NaN;
          const ext = (parts.length >= 7 && parts[4] && parts[4] !== 'NA' ? parts[4] : '').toLowerCase();
          const rawSize = parts.length >= 7 && parts[5] && parts[5] !== 'NA' ? Number(parts[5]) : NaN;
          const isWebm = ext.includes('webm') || rawCodec.includes('opus') || directUrl.includes('mime=audio%2Fwebm');
          const isM4a = ext === 'm4a' || ext === 'mp4' || rawCodec.includes('mp4a') || rawCodec.includes('aac');
          const bitrateKbps = Number.isFinite(rawAbr) && rawAbr > 0 ? Math.round(rawAbr) : null;
          const sampleRate = Number.isFinite(rawAsr) && rawAsr > 0 ? Math.round(rawAsr) : (isWebm ? 48000 : isM4a ? 44100 : null);
          return resolve({
            url: directUrl,
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36',
            },
            formatId,
            contentType: isWebm ? 'audio/webm' : isM4a ? 'audio/mp4' : `audio/${ext || 'webm'}`,
            contentLength: Number.isFinite(rawSize) && rawSize > 0 ? rawSize : undefined,
            bitrateKbps,
            sampleRate,
            ext: ext || (isWebm ? 'webm' : 'm4a'),
            bitrate: bitrateKbps ? `${bitrateKbps}kbps` : null,
            codec: isWebm ? 'opus' : isM4a ? 'aac' : (rawCodec || 'opus'),
            tier: 'Tier 1 (yt-dlp fast)',
          });
        }
      }
      resolve(null);
    });
  });
}

// Master Single Resolver with 30-minute RAM Cache + Deduplication
async function resolveAudioStream(videoId, options = {}) {
  if (!videoId || typeof videoId !== 'string') {
    const err = new Error('Invalid videoId');
    err.code = 'INVALID_VIDEO_ID';
    throw err;
  }

  const forceRefresh = Boolean(options && options.forceRefresh);
  if (forceRefresh) {
    streamCache.delete(videoId);
  }

  // 1. Check RAM Cache (25 min TTL)
  if (streamCache.has(videoId)) {
    const entry = streamCache.get(videoId);
    if (Date.now() < entry.expiresAt) {
      return entry;
    }
    streamCache.delete(videoId);
  }

  // 2. Deduplicate concurrent in-flight requests for the same ID
  if (pendingResolves.has(videoId)) {
    return pendingResolves.get(videoId);
  }

  const resolvePromise = (async () => {
    const startTime = Date.now();
    let result = null;
    let lastErrorCode = 'AUDIO_SOURCE_UNAVAILABLE';
    let lastErrorMsg = `Failed to resolve audio stream for video: ${videoId}`;

    // Fast Path 0: Persistent Warm in-memory Python Worker (<500ms)
    try {
      const workerRes = await resolveViaWarmWorker(videoId);
      if (workerRes && workerRes.url) {
        result = workerRes;
      } else if (workerRes && workerRes.errorCode) {
        lastErrorCode = workerRes.errorCode;
        lastErrorMsg = workerRes.error || lastErrorMsg;
      }
    } catch {}

    // If explicitly unavailable/restricted (age/private/DRM), fail fast without spawning extra processes
    if (!result && lastErrorCode !== 'AUTH_OR_RESTRICTED' && lastErrorCode !== 'AUDIO_SOURCE_UNAVAILABLE') {
      // Fast Path 1: Warm in-memory Python Audio Engine (<1.3s fresh)
      try {
        result = await resolveViaNativeDualPython(videoId);
      } catch {}

      // Fast Path 2: Fast yt-dlp -g extraction (<4s fresh)
      if (!result || !result.url) {
        try {
          result = await runFastYtDlpGetUrl(videoId);
        } catch {}
      }

      // Path 3: Comprehensive yt-dlp --dump-single-json with client fallback
      if (!result || !result.url) {
        try {
          result = await resolveViaTier2YtDlp(videoId);
        } catch {}
      }

      // Path 4: Innertube fallback
      if (!result || !result.url) {
        try {
          result = await resolveViaTier1Innertube(videoId);
        } catch {}
      }
    } else if (!result) {
      // One lightweight Innertube check if warm worker returned generic unavailable, in case client differed
      if (lastErrorCode === 'AUDIO_SOURCE_UNAVAILABLE') {
        try {
          result = await resolveViaTier1Innertube(videoId);
        } catch {}
      }
    }

    if (!result || !result.url) {
      const err = new Error(lastErrorMsg);
      err.code = lastErrorCode;
      throw err;
    }

    const elapsed = Date.now() - startTime;
    const cacheEntry = {
      ...result,
      expiresAt: Date.now() + 25 * 60 * 1000,
    };
    streamCache.set(videoId, cacheEntry);
    console.log(
      `[YT Stream] ${videoId} resolved via ${result.tier} in ${elapsed}ms | fmt=${result.formatId || '?'} codec=${result.codec || '?'} bitrate=${result.bitrateKbps ? `${result.bitrateKbps}kbps` : 'unknown'} sr=${result.sampleRate ? `${result.sampleRate}Hz` : 'unknown'}`
    );
    return cacheEntry;
  })();

  pendingResolves.set(videoId, resolvePromise);
  try {
    return await resolvePromise;
  } finally {
    pendingResolves.delete(videoId);
  }
}

// -------------------------------------------------------------
// Local Disk Replay Cache (2 GB LRU Cap, Atomic Writes Only)
// -------------------------------------------------------------
const MAX_DISK_CACHE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
const activeCacheWrites = new Set(); // Prevents concurrent writers from clobbering a cache entry

function getDiskCachePaths(videoId) {
  const safeId = videoId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const audioPath = path.join(AUDIO_CACHE_DIR, `${safeId}.audio`);
  const metaPath = path.join(AUDIO_CACHE_DIR, `${safeId}.meta.json`);
  return { audioPath, metaPath, safeId };
}

function getMimeTypeForExt(ext) {
  const e = String(ext || '').toLowerCase();
  if (e === '.flac') return 'audio/flac';
  if (e === '.wav') return 'audio/wav';
  if (e === '.aiff' || e === '.aif') return 'audio/aiff';
  if (e === '.mp3') return 'audio/mpeg';
  if (e === '.ogg') return 'audio/ogg';
  if (e === '.opus') return 'audio/opus';
  if (e === '.m4a' || e === '.mp4' || e === '.alac') return 'audio/mp4';
  if (e === '.aac') return 'audio/aac';
  if (e === '.webm') return 'audio/webm';
  return 'application/octet-stream';
}

function findOfflineVaultEntry(videoId) {
  const safeId = videoId.replace(/[^a-zA-Z0-9_-]/g, '_');

  // 1. Check %APPDATA%/SpatialRoomStudio/offline_vault first
  try {
    if (fs.existsSync(OFFLINE_VAULT_DIR)) {
      const vaultFiles = fs.readdirSync(OFFLINE_VAULT_DIR);
      const match = vaultFiles.find((f) => {
        if (f.endsWith('.part') || f.endsWith('.tmp') || f.endsWith('.json')) return false;
        const base = path.basename(f, path.extname(f));
        return base === videoId || base === safeId;
      });
      if (match) {
        const filePath = path.join(OFFLINE_VAULT_DIR, match);
        const st = fs.statSync(filePath);
        if (st.isFile() && st.size > 0) {
          const ext = path.extname(match).toLowerCase();
          return {
            filePath,
            size: st.size,
            contentType: getMimeTypeForExt(ext),
            codec: ext === '.m4a' ? 'aac' : ext.replace('.', '') || 'opus',
            bitrate: 'offline-lossless',
            tier: 'Tier 1 (Offline Vault)',
          };
        }
      }
    }
  } catch {}

  // 2. Check downloads index & DOWNLOADS_DIR
  try {
    const downloadsIndex = getDownloadsIndex();
    const offlineMatch = downloadsIndex.tracks.find(
      (t) => (t.videoId === videoId || t.id === videoId) && t.filePath && fs.existsSync(t.filePath)
    );
    if (offlineMatch) {
      const st = fs.statSync(offlineMatch.filePath);
      if (st.isFile() && st.size > 0) {
        const ext = path.extname(offlineMatch.filePath).toLowerCase();
        return {
          filePath: offlineMatch.filePath,
          size: st.size,
          contentType: getMimeTypeForExt(ext),
          codec: ext === '.m4a' ? 'aac' : ext.replace('.', '') || 'opus',
          bitrate: 'offline-lossless',
          tier: 'Tier 1 (Offline Vault)',
        };
      }
    }
  } catch {}

  return null;
}

function getDiskCacheEntry(videoId) {
  const { audioPath, metaPath } = getDiskCachePaths(videoId);
  if (!fs.existsSync(audioPath) || !fs.existsSync(metaPath)) {
    return null;
  }
  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
    const stats = fs.statSync(audioPath);
    if (!stats.isFile() || stats.size <= 0) {
      return null;
    }
    if (meta.complete === false) {
      return null;
    }
    if (!meta.totalLength || stats.size !== meta.totalLength) {
      return null; // Reject incomplete or mismatched cache files
    }
    try {
      const now = new Date();
      fs.utimesSync(audioPath, now, now);
    } catch {}
    return { audioPath, meta, size: stats.size };
  } catch {
    return null;
  }
}

function writeJsonAtomicSync(targetPath, data) {
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data), 'utf-8');
  fs.renameSync(tmpPath, targetPath);
}

function evictDiskCacheIfNeeded() {
  try {
    if (!fs.existsSync(AUDIO_CACHE_DIR)) return;
    const files = fs.readdirSync(AUDIO_CACHE_DIR);
    let totalSize = 0;
    const entries = [];

    for (const file of files) {
      if (file.endsWith('.tmp') || file.endsWith('.part')) {
        // Clean orphaned temp files older than 10 minutes
        const fullPath = path.join(AUDIO_CACHE_DIR, file);
        try {
          const st = fs.statSync(fullPath);
          if (Date.now() - st.mtimeMs > 10 * 60 * 1000) {
            fs.unlinkSync(fullPath);
          }
        } catch {}
        continue;
      }
      if (file.endsWith('.audio')) {
        const fullPath = path.join(AUDIO_CACHE_DIR, file);
        try {
          const st = fs.statSync(fullPath);
          totalSize += st.size;
          entries.push({ file, path: fullPath, size: st.size, mtime: st.mtimeMs });
        } catch {}
      }
    }

    if (totalSize > MAX_DISK_CACHE_BYTES) {
      entries.sort((a, b) => a.mtime - b.mtime);
      for (const entry of entries) {
        if (totalSize <= MAX_DISK_CACHE_BYTES * 0.8) break;
        try {
          fs.unlinkSync(entry.path);
          const metaPath = entry.path.replace(/\.audio$/, '.meta.json');
          if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
          totalSize -= entry.size;
        } catch {}
      }
    }
  } catch (e) {
    console.debug('[DiskCache] Eviction notice:', e.message);
  }
}

/**
 * Strict RFC 9110 single byte-range parser.
 * Supports:
 * - No Range header -> { type: 'full' }
 * - bytes=start-end -> { type: 'partial', start, end }
 * - bytes=start- (open-ended) -> { type: 'partial', start, end: totalLength - 1 }
 * - bytes=-suffix (suffix range) -> { type: 'partial', start: max(0, totalLength - suffix), end: totalLength - 1 }
 * - Unsatisfiable / malformed -> { type: 'unsatisfiable' }
 */
function parseByteRange(rangeHeader, totalLength) {
  if (!rangeHeader) {
    return { type: 'full' };
  }
  if (typeof rangeHeader !== 'string' || !Number.isFinite(totalLength) || totalLength <= 0) {
    return { type: 'unsatisfiable' };
  }
  const trimmed = rangeHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bytes=')) {
    return { type: 'unsatisfiable' };
  }
  const spec = trimmed.slice(6).trim();
  if (!spec || spec.includes(',') || !spec.includes('-')) {
    return { type: 'unsatisfiable' };
  }
  const dashIdx = spec.indexOf('-');
  const startStr = spec.slice(0, dashIdx).trim();
  const endStr = spec.slice(dashIdx + 1).trim();

  // Suffix byte range: bytes=-<suffixLength>
  if (startStr === '') {
    if (!/^\d+$/.test(endStr)) {
      return { type: 'unsatisfiable' };
    }
    const suffixLength = Number(endStr);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return { type: 'unsatisfiable' };
    }
    const start = Math.max(0, totalLength - suffixLength);
    const end = totalLength - 1;
    return { type: 'partial', start, end };
  }

  if (!/^\d+$/.test(startStr)) {
    return { type: 'unsatisfiable' };
  }
  const start = Number(startStr);
  if (!Number.isSafeInteger(start) || start < 0 || start >= totalLength) {
    return { type: 'unsatisfiable' };
  }

  if (endStr === '') {
    return { type: 'partial', start, end: totalLength - 1 };
  }

  if (!/^\d+$/.test(endStr)) {
    return { type: 'unsatisfiable' };
  }
  const rawEnd = Number(endStr);
  if (!Number.isSafeInteger(rawEnd) || rawEnd < start) {
    return { type: 'unsatisfiable' };
  }
  const end = Math.min(rawEnd, totalLength - 1);
  return { type: 'partial', start, end };
}

/**
 * Serves a complete local audio file using fs.createReadStream with RFC-compliant
 * 200 / 206 / 416 responses and immediate stream cleanup on client disconnect.
 */
function serveLocalAudioFile(req, res, filePath, options = {}) {
  setCorsHeaders(res);
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    sendJson(res, 404, { error: 'FILE_NOT_FOUND', message: 'Audio file not found' });
    return;
  }
  if (!stat.isFile() || stat.size <= 0) {
    sendJson(res, 404, { error: 'FILE_INVALID', message: 'Audio file is empty or invalid' });
    return;
  }

  const totalLength = stat.size;
  const ext = path.extname(filePath).toLowerCase();
  const contentType = options.contentType || getMimeTypeForExt(ext);
  const parsedRange = parseByteRange(req.headers.range, totalLength);

  if (parsedRange.type === 'unsatisfiable') {
    res.writeHead(416, {
      'Content-Range': `bytes */${totalLength}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': 0,
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges, X-Audio-Codec, X-Audio-Bitrate, X-Cache-Tier',
    });
    res.end();
    return;
  }

  const baseHeaders = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Range, Content-Type, Accept, Authorization, X-Requested-With',
    'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges, X-Audio-Codec, X-Audio-Bitrate, X-Audio-Format-Id, X-Audio-Sample-Rate, X-Cache-Tier',
  };
  if (options.tier) baseHeaders['X-Cache-Tier'] = options.tier;
  if (options.codec) baseHeaders['X-Audio-Codec'] = options.codec;
  if (options.bitrate) baseHeaders['X-Audio-Bitrate'] = options.bitrate;
  if (options.formatId) baseHeaders['X-Audio-Format-Id'] = String(options.formatId);
  if (options.sampleRate) baseHeaders['X-Audio-Sample-Rate'] = String(options.sampleRate);
  if (options.contentDisposition) baseHeaders['Content-Disposition'] = options.contentDisposition;

  res.socket?.setNoDelay?.(true);
  let statusCode = 200;
  let streamOpts = { highWaterMark: 128 * 1024 };
  if (parsedRange.type === 'partial') {
    const { start, end } = parsedRange;
    statusCode = 206;
    baseHeaders['Content-Range'] = `bytes ${start}-${end}/${totalLength}`;
    baseHeaders['Content-Length'] = end - start + 1;
    streamOpts = { ...streamOpts, start, end };
  } else {
    baseHeaders['Content-Length'] = totalLength;
  }

  res.writeHead(statusCode, baseHeaders);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const readStream = fs.createReadStream(filePath, streamOpts);
  let destroyed = false;
  const destroyReadStream = () => {
    if (destroyed) return;
    destroyed = true;
    try { readStream.destroy(); } catch {}
  };

  req.once('aborted', destroyReadStream);
  res.once('close', destroyReadStream);
  res.once('error', destroyReadStream);

  readStream.on('error', (err) => {
    console.warn('[LocalStream] Read stream error:', err.message);
    if (!res.writableEnded && !res.destroyed) {
      try { res.destroy(err); } catch {}
    }
  });

  readStream.pipe(res);
}

// Bounded concurrency queue for background URL pre-warming (resolves metadata into streamCache only)
class PrewarmQueue {
  constructor(maxConcurrent = 1) {
    this.maxConcurrent = maxConcurrent;
    this.activeCount = 0;
    this.queue = [];
  }

  enqueue(videoId) {
    if (!videoId || typeof videoId !== 'string') return;
    if (findOfflineVaultEntry(videoId) || getDiskCacheEntry(videoId) || streamCache.has(videoId)) return;
    if (this.queue.includes(videoId)) return;
    if (this.queue.length >= 20) return;
    this.queue.push(videoId);
    this.processNext();
  }

  processNext() {
    if (this.activeCount >= this.maxConcurrent || this.queue.length === 0) return;
    const videoId = this.queue.shift();
    if (!videoId) return;

    if (findOfflineVaultEntry(videoId) || getDiskCacheEntry(videoId) || streamCache.has(videoId)) {
      this.processNext();
      return;
    }

    this.activeCount++;
    resolveAudioStream(videoId)
      .catch(() => {})
      .finally(() => {
        this.activeCount--;
        this.processNext();
      });
  }
}

const prewarmQueue = new PrewarmQueue(1);

// Background pre-warmer: pre-resolves top 4 tracks politely in background
function prewarmTracks(tracks) {
  if (!Array.isArray(tracks) || tracks.length === 0) return;
  for (const t of tracks.slice(0, 4)) {
    const vid = extractYouTubeId(t.videoId || t.id);
    if (vid && !streamCache.has(vid)) {
      prewarmQueue.enqueue(vid);
    }
  }
}

const UPSTREAM_CONNECT_TIMEOUT_MS = 8000;
const UPSTREAM_INACTIVITY_TIMEOUT_MS = 10000;

function openUpstreamAudioRequest(url, headers, abortController) {
  return new Promise((resolve, reject) => {
    const isHttps = url.startsWith('https:');
    const client = isHttps ? https : http;
    let settled = false;
    let connectTimer = null;

    const cleanupConnect = () => {
      if (connectTimer) {
        clearTimeout(connectTimer);
        connectTimer = null;
      }
      abortController.signal.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      cleanupConnect();
      try { proxyReq.destroy(new Error('ABORTED')); } catch {}
      if (!settled) {
        settled = true;
        const err = new Error('Client aborted upstream request');
        err.code = 'ABORTED';
        reject(err);
      }
    };

    const proxyReq = client.get(
      url,
      {
        headers,
        agent: isHttps ? httpsAgent : httpAgent,
        signal: abortController.signal,
      },
      (upstreamRes) => {
        cleanupConnect();
        if (!settled) {
          settled = true;
          resolve(upstreamRes);
        }
      }
    );

    connectTimer = setTimeout(() => {
      cleanupConnect();
      const err = new Error('Upstream connection timed out');
      err.code = 'CONNECT_TIMEOUT';
      try { proxyReq.destroy(err); } catch {}
      if (!settled) {
        settled = true;
        reject(err);
      }
    }, UPSTREAM_CONNECT_TIMEOUT_MS);

    abortController.signal.addEventListener('abort', onAbort, { once: true });

    proxyReq.on('error', (err) => {
      cleanupConnect();
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

function isValidAudioUpstreamContentType(contentType) {
  if (!contentType) return true; // Some CDNs omit on 206; rely on resolved streamInfo.contentType
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain')) {
    return false;
  }
  return (
    ct.startsWith('audio/') ||
    ct.startsWith('video/') ||
    ct.includes('webm') ||
    ct.includes('mp4') ||
    ct.includes('ogg') ||
    ct.includes('application/octet-stream')
  );
}

/**
 * Single deduplicated background full-file cache worker.
 * Never spawns duplicate yt-dlp/ffmpeg or duplicate HTTP streams for the same track ID.
 * Ensures tracks cache completely in audio_cache even if <audio> aborts/seeks initial Range requests.
 */
async function startBackgroundFullCache(videoId, streamInfo) {
  if (!videoId || !streamInfo?.url || activeCacheWrites.has(videoId) || activeCacheWrites.size >= 2) return;
  const { audioPath, metaPath, safeId } = getDiskCachePaths(videoId);
  if (fs.existsSync(audioPath)) return;

  activeCacheWrites.add(videoId);
  const bgAbort = new AbortController();
  const tempPath = path.join(AUDIO_CACHE_DIR, `${safeId}.${process.pid}.${Date.now()}.bg.tmp`);
  let bgStream = null;
  let upstream = null;
  let timer = null;

  const cleanupBg = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (bgStream) {
      try { bgStream.destroy(); } catch {}
      bgStream = null;
    }
    if (upstream) {
      try { upstream.destroy(); } catch {}
      upstream = null;
    }
    if (fs.existsSync(tempPath)) {
      try { fs.unlinkSync(tempPath); } catch {}
    }
    activeCacheWrites.delete(videoId);
  };

  try {
    let curUrl = streamInfo.url;
    for (let depth = 0; depth <= 3; depth++) {
      const headers = {
        'User-Agent':
          streamInfo.headers?.['User-Agent'] ||
          streamInfo.headers?.['user-agent'] ||
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36',
        Accept: '*/*',
      };
      const resp = await openUpstreamAudioRequest(curUrl, headers, bgAbort);
      const sc = resp.statusCode || 200;
      if (sc >= 300 && sc < 400 && resp.headers.location) {
        resp.resume();
        curUrl = new URL(resp.headers.location, curUrl).toString();
        continue;
      }
      upstream = resp;
      break;
    }

    if (!upstream || (upstream.statusCode || 200) >= 400) {
      cleanupBg();
      return;
    }

    const upstreamCt = (upstream.headers['content-type'] || '').toLowerCase();
    if (!isValidAudioUpstreamContentType(upstreamCt)) {
      cleanupBg();
      return;
    }

    const expectedLen = parseInt(upstream.headers['content-length'] || '0', 10) || 0;
    const ct = upstreamCt || streamInfo.contentType || 'audio/webm';
    bgStream = fs.createWriteStream(tempPath);
    let bytesWritten = 0;

    const armTimer = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => bgAbort.abort(new Error('Background cache timeout')), UPSTREAM_INACTIVITY_TIMEOUT_MS);
    };
    armTimer();

    upstream.on('data', (chunk) => {
      armTimer();
      bytesWritten += chunk.length;
    });

    await pipeline(upstream, bgStream, { signal: bgAbort.signal });
    if (timer) clearTimeout(timer);

    const finalBytes = fs.existsSync(tempPath) ? fs.statSync(tempPath).size : 0;
    const isComplete = expectedLen > 0 ? finalBytes === expectedLen && bytesWritten === expectedLen : finalBytes > 16384;
    if (isComplete && !fs.existsSync(audioPath)) {
      fs.renameSync(tempPath, audioPath);
      writeJsonAtomicSync(metaPath, {
        contentType: ct,
        totalLength: finalBytes,
        formatId: streamInfo.formatId || null,
        codec: streamInfo.codec || 'opus',
        bitrateKbps: streamInfo.bitrateKbps ?? null,
        sampleRate: streamInfo.sampleRate ?? null,
        ext: streamInfo.ext || null,
        bitrate: streamInfo.bitrate || null,
        complete: true,
        cachedAt: Date.now(),
        lastAccessedAt: Date.now(),
      });
      console.log(`[DiskCache:BG] Atomically saved complete track ${videoId} (${finalBytes} bytes)`);
      evictDiskCacheIfNeeded();
      activeCacheWrites.delete(videoId);
    } else {
      cleanupBg();
    }
  } catch {
    cleanupBg();
  }
}

// Master Two-Tier Audio Stream Handler (GET /api/yt/stream?id=VIDEO_ID)
async function handleAudioStream(req, res, rawVideoId) {
  setCorsHeaders(res);
  const videoId = extractYouTubeId(rawVideoId);
  if (!videoId) {
    sendJson(res, 400, {
      error: 'INVALID_VIDEO_ID',
      code: 'INVALID_VIDEO_ID',
      message: `Invalid or missing 11-character YouTube video ID: received "${rawVideoId || ''}"`,
    });
    return;
  }

  const startTime = Date.now();

  // =========================================================================
  // TIER 1 — Complete Local Cache (offline_vault, downloads, audio_cache)
  // =========================================================================
  const offlineEntry = findOfflineVaultEntry(videoId);
  if (offlineEntry) {
    console.log(`[YT Stream] ${videoId} served from ${offlineEntry.tier} in ${Date.now() - startTime}ms`);
    serveLocalAudioFile(req, res, offlineEntry.filePath, offlineEntry);
    return;
  }

  const diskEntry = getDiskCacheEntry(videoId);
  if (diskEntry) {
    const { audioPath, meta } = diskEntry;
    console.log(`[YT Stream] ${videoId} served from Tier 1 (Disk Cache Hit) in ${Date.now() - startTime}ms`);
    serveLocalAudioFile(req, res, audioPath, {
      contentType: meta.contentType || 'audio/webm',
      formatId: meta.formatId || null,
      codec: meta.codec || 'opus',
      bitrateKbps: meta.bitrateKbps ?? null,
      sampleRate: meta.sampleRate ?? null,
      bitrate: meta.bitrate || (meta.bitrateKbps ? `${meta.bitrateKbps}kbps` : undefined),
      tier: 'Tier 1 (Disk Cache Hit)',
    });
    return;
  }

  // Validate client Range syntax early before hitting upstream
  const rawRange = req.headers.range;
  if (rawRange !== undefined) {
    const rangeStr = String(rawRange).trim();
    if (!/^bytes=(\d*-\d*|\d+-\d+)$/i.test(rangeStr) || rangeStr.toLowerCase() === 'bytes=-' || rangeStr.includes(',')) {
      res.writeHead(416, {
        'Content-Range': 'bytes */*',
        'Accept-Ranges': 'bytes',
        'Content-Length': 0,
        'Access-Control-Allow-Origin': '*',
      });
      res.end();
      return;
    }
  }

  // =========================================================================
  // TIER 2 — Backpressure-Aware Upstream Streaming with Single 403/410 Retry
  // =========================================================================
  const clientAbortController = new AbortController();
  let responseFinished = false;
  const onClientDisconnect = () => {
    if (!responseFinished && !clientAbortController.signal.aborted) {
      clientAbortController.abort();
    }
  };
  req.once('close', onClientDisconnect);
  res.once('close', onClientDisconnect);
  res.once('finish', () => {
    responseFinished = true;
    req.off('close', onClientDisconnect);
    res.off('close', onClientDisconnect);
  });

  let recoveryAttempted = false;
  let streamInfo = null;
  let upstreamRes = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    if (clientAbortController.signal.aborted) return;

    try {
      streamInfo = await resolveAudioStream(videoId, { forceRefresh: attempt > 0 });
    } catch (err) {
      const code = err?.code || 'RESOLVE_FAILED';
      console.warn(`[YT Stream] Resolution failed for ${videoId} (attempt ${attempt + 1}):`, err.message);
      if (!res.headersSent) {
        sendJson(res, 502, {
          error: code,
          code,
          message: err.message || 'Audio source unavailable.',
          recoverable: false,
        });
      }
      return;
    }

    if (!streamInfo || !streamInfo.url) {
      if (!res.headersSent) {
        sendJson(res, 502, {
          error: 'AUDIO_SOURCE_UNAVAILABLE',
          code: 'AUDIO_SOURCE_UNAVAILABLE',
          message: 'Audio source unavailable.',
          recoverable: false,
        });
      }
      return;
    }

    // Follow up to 3 redirects before committing response headers
    let currentUrl = streamInfo.url;
    let candidateRes = null;
    let redirectDepth = 0;

    while (redirectDepth <= 3) {
      if (clientAbortController.signal.aborted) return;

      const upstreamHeaders = {
        'User-Agent':
          streamInfo.headers?.['User-Agent'] ||
          streamInfo.headers?.['user-agent'] ||
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36',
        Accept: '*/*',
      };
      if (rawRange) {
        upstreamHeaders['Range'] = String(rawRange);
      }

      try {
        candidateRes = await openUpstreamAudioRequest(currentUrl, upstreamHeaders, clientAbortController);
      } catch (err) {
        if (clientAbortController.signal.aborted || err?.code === 'ABORTED') return;
        candidateRes = null;
        console.warn(`[YT Stream] Upstream request failed (${err.message}) for ${videoId}`);
        break;
      }

      const sc = candidateRes.statusCode || 200;
      if (sc >= 300 && sc < 400 && candidateRes.headers.location) {
        candidateRes.resume();
        currentUrl = new URL(candidateRes.headers.location, currentUrl).toString();
        redirectDepth++;
        continue;
      }
      break;
    }

    if (!candidateRes) {
      streamCache.delete(videoId);
      if (!recoveryAttempted) {
        recoveryAttempted = true;
        continue;
      }
      if (!res.headersSent) {
        sendJson(res, 502, {
          error: 'UPSTREAM_CONNECTION_FAILED',
          code: 'NETWORK_INTERRUPTED',
          message: 'Network connection interrupted while reaching audio stream.',
          recoverable: true,
        });
      }
      return;
    }

    const statusCode = candidateRes.statusCode || 200;
    const upstreamCt = (candidateRes.headers['content-type'] || '').toLowerCase();

    // Evict expired/forbidden URL and retry once before committing response headers
    if (statusCode === 403 || statusCode === 410 || statusCode >= 500 || !isValidAudioUpstreamContentType(upstreamCt)) {
      console.warn(`[YT Stream] Upstream returned HTTP ${statusCode} (${upstreamCt}) for ${videoId}.`);
      candidateRes.resume();
      streamCache.delete(videoId);
      if (!recoveryAttempted) {
        recoveryAttempted = true;
        continue;
      }
      if (!res.headersSent) {
        sendJson(res, statusCode === 403 || statusCode === 410 ? 410 : 502, {
          error: statusCode === 403 || statusCode === 410 ? 'STREAM_EXPIRED' : 'UPSTREAM_ERROR',
          code: statusCode === 403 || statusCode === 410 ? 'STREAM_EXPIRED' : 'AUDIO_SOURCE_UNAVAILABLE',
          upstreamStatus: statusCode,
          message: statusCode === 403 || statusCode === 410
            ? 'Stream expired and re-resolution failed.'
            : 'Audio source unavailable.',
          recoverable: false,
        });
      }
      return;
    }

    if (statusCode === 416) {
      candidateRes.resume();
      res.writeHead(416, {
        'Content-Range': candidateRes.headers['content-range'] || 'bytes */*',
        'Accept-Ranges': 'bytes',
        'Content-Length': 0,
        'Access-Control-Allow-Origin': '*',
      });
      res.end();
      return;
    }

    if (statusCode !== 200 && statusCode !== 206) {
      candidateRes.resume();
      if (!res.headersSent) {
        sendJson(res, 502, {
          error: 'UNEXPECTED_UPSTREAM_STATUS',
          code: 'AUDIO_SOURCE_UNAVAILABLE',
          upstreamStatus: statusCode,
          message: `Upstream returned HTTP ${statusCode}.`,
          recoverable: false,
        });
      }
      return;
    }

    upstreamRes = candidateRes;
    break;
  }

  if (!upstreamRes || clientAbortController.signal.aborted) {
    try { upstreamRes?.destroy(); } catch {}
    return;
  }

  const upstreamStatus = upstreamRes.statusCode || 200;
  const upstreamCt = (upstreamRes.headers['content-type'] || '').toLowerCase();
  const contentType = isValidAudioUpstreamContentType(upstreamCt) && upstreamCt
    ? upstreamCt
    : (streamInfo.contentType || 'audio/webm');

  let totalLength = 0;
  if (upstreamRes.headers['content-range']) {
    const m = String(upstreamRes.headers['content-range']).match(/\/(\d+)$/);
    if (m) totalLength = parseInt(m[1], 10);
  } else if (upstreamStatus === 200 && upstreamRes.headers['content-length']) {
    totalLength = parseInt(upstreamRes.headers['content-length'], 10) || 0;
  }

  const responseHeaders = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Range, Content-Type, Accept, Authorization, X-Requested-With',
    'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges, X-Audio-Codec, X-Audio-Bitrate, X-Audio-Format-Id, X-Audio-Sample-Rate, X-Cache-Tier',
    'X-Cache-Tier': 'Tier 2 (Upstream Stream)',
    'X-Audio-Codec': streamInfo.codec || 'opus',
  };
  if (streamInfo.bitrate) responseHeaders['X-Audio-Bitrate'] = streamInfo.bitrate;
  if (streamInfo.formatId) responseHeaders['X-Audio-Format-Id'] = String(streamInfo.formatId);
  if (streamInfo.sampleRate) responseHeaders['X-Audio-Sample-Rate'] = String(streamInfo.sampleRate);

  res.socket?.setNoDelay?.(true);

  if (upstreamStatus === 206 && upstreamRes.headers['content-range']) {
    responseHeaders['Content-Range'] = upstreamRes.headers['content-range'];
  }
  if (upstreamRes.headers['content-length']) {
    responseHeaders['Content-Length'] = upstreamRes.headers['content-length'];
  }

  console.log(`[YT Stream] ${videoId} streaming via ${streamInfo.tier} in ${Date.now() - startTime}ms | HTTP ${upstreamStatus}`);
  res.writeHead(upstreamStatus, responseHeaders);

  if (req.method === 'HEAD') {
    upstreamRes.destroy();
    res.end();
    return;
  }

  // Determine whether this full-from-byte-0 stream should be atomically cached to Tier 1 disk
  const isFullStartStream =
    upstreamStatus === 200 ||
    (upstreamStatus === 206 && String(upstreamRes.headers['content-range'] || '').startsWith('bytes 0-'));

  const { audioPath, metaPath, safeId } = getDiskCachePaths(videoId);
  let canCacheToDisk =
    isFullStartStream &&
    !fs.existsSync(audioPath) &&
    !activeCacheWrites.has(videoId) &&
    totalLength > 0;

  let tempAudioPath = null;
  let diskStream = null;
  let bytesCached = 0;

  if (canCacheToDisk) {
    activeCacheWrites.add(videoId);
    tempAudioPath = path.join(AUDIO_CACHE_DIR, `${safeId}.${process.pid}.${Date.now()}.tmp`);
    try {
      diskStream = fs.createWriteStream(tempAudioPath, { highWaterMark: 128 * 1024 });
      diskStream.on('error', () => {
        canCacheToDisk = false;
        try { diskStream?.destroy(); } catch {}
        if (tempAudioPath && fs.existsSync(tempAudioPath)) {
          try { fs.unlinkSync(tempAudioPath); } catch {}
        }
      });
    } catch {
      canCacheToDisk = false;
      activeCacheWrites.delete(videoId);
    }
  }

  // Inactivity watchdog on upstream stream
  let inactivityTimer = null;
  const clearInactivity = () => {
    if (inactivityTimer) {
      clearTimeout(inactivityTimer);
      inactivityTimer = null;
    }
  };
  const armInactivity = () => {
    clearInactivity();
    inactivityTimer = setTimeout(() => {
      if (!clientAbortController.signal.aborted) {
        const err = new Error('Upstream stream inactivity timeout');
        err.code = 'INACTIVITY_TIMEOUT';
        clientAbortController.abort(err);
        try { upstreamRes.destroy(err); } catch {}
      }
    }, UPSTREAM_INACTIVITY_TIMEOUT_MS);
  };

  armInactivity();

  // Never call upstreamRes.pause() from side-tap disk write — playback backpressure stays owned by pipeline(upstreamRes, res)
  upstreamRes.on('data', (chunk) => {
    armInactivity();
    if (canCacheToDisk && diskStream && !diskStream.destroyed && !diskStream.writableEnded) {
      bytesCached += chunk.length;
      if (diskStream.writableLength > 8 * 1024 * 1024) {
        canCacheToDisk = false;
        try { diskStream.destroy(); } catch {}
        diskStream = null;
        if (tempAudioPath && fs.existsSync(tempAudioPath)) {
          try { fs.unlinkSync(tempAudioPath); } catch {}
        }
        activeCacheWrites.delete(videoId);
        return;
      }
      diskStream.write(chunk);
    }
  });

  const cleanupTempCache = () => {
    if (diskStream) {
      try { diskStream.destroy(); } catch {}
      diskStream = null;
    }
    if (tempAudioPath && fs.existsSync(tempAudioPath)) {
      try { fs.unlinkSync(tempAudioPath); } catch {}
    }
    activeCacheWrites.delete(videoId);
  };

  try {
    await pipeline(upstreamRes, res, { signal: clientAbortController.signal });
    clearInactivity();

    if (canCacheToDisk && diskStream) {
      await new Promise((resolve) => diskStream.end(resolve));
      const actualBytes = fs.existsSync(tempAudioPath) ? fs.statSync(tempAudioPath).size : 0;
      if (actualBytes > 0 && actualBytes === totalLength && bytesCached === totalLength) {
        fs.renameSync(tempAudioPath, audioPath);
        writeJsonAtomicSync(metaPath, {
          contentType,
          totalLength,
          formatId: streamInfo.formatId || null,
          codec: streamInfo.codec || 'opus',
          bitrateKbps: streamInfo.bitrateKbps ?? null,
          sampleRate: streamInfo.sampleRate ?? null,
          ext: streamInfo.ext || null,
          bitrate: streamInfo.bitrate || null,
          complete: true,
          cachedAt: Date.now(),
          lastAccessedAt: Date.now(),
        });
        console.log(`[DiskCache] Atomically saved complete track ${videoId} (${totalLength} bytes)`);
        evictDiskCacheIfNeeded();
    } else {
      console.warn(`[DiskCache] Incomplete stream for ${videoId} (${actualBytes}/${totalLength} bytes) discarded.`);
      cleanupTempCache();
      void startBackgroundFullCache(videoId, streamInfo);
    }
    activeCacheWrites.delete(videoId);
    } else if (!canCacheToDisk && !activeCacheWrites.has(videoId) && !fs.existsSync(audioPath)) {
      void startBackgroundFullCache(videoId, streamInfo);
    }
  } catch (err) {
    clearInactivity();
    cleanupTempCache();
    try { upstreamRes.destroy(); } catch {}
    if (!fs.existsSync(audioPath) && !activeCacheWrites.has(videoId)) {
      void startBackgroundFullCache(videoId, streamInfo);
    }
    if (!clientAbortController.signal.aborted) {
      console.warn(`[YT Stream] Pipeline terminated for ${videoId}:`, err?.message || err);
    }
    if (!res.writableEnded && !res.destroyed) {
      try { res.destroy(); } catch {}
    }
  }
}

// -------------------------------------------------------------
// NEW FEATURE 1: Autocomplete Suggestions (<120ms with 5m cache)
// -------------------------------------------------------------
async function handleSuggest(req, res, query) {
  if (!query) {
    sendJson(res, 200, { suggestions: [] });
    return;
  }
  const qLower = query.toLowerCase().trim();
  if (suggestCache.has(qLower)) {
    const entry = suggestCache.get(qLower);
    if (Date.now() < entry.expiresAt) {
      sendJson(res, 200, { suggestions: entry.suggestions });
      return;
    }
    suggestCache.delete(qLower);
  }

  if (inFlightSuggestResolves.has(qLower)) {
    try {
      const suggestions = await inFlightSuggestResolves.get(qLower);
      sendJson(res, 200, { suggestions: suggestions || [] });
      return;
    } catch {
      sendJson(res, 200, { suggestions: [] });
      return;
    }
  }

  const resolvePromise = (async () => {
    try {
      const fetchUrl = `https://suggestqueries-clients6.youtube.com/complete/search?client=chrome&ds=yt&q=${encodeURIComponent(query)}`;
      const resp = await fetch(fetchUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(5000),
      });
      if (resp.ok) {
        const data = await resp.json();
        const rawList = Array.isArray(data) && Array.isArray(data[1]) ? data[1] : [];
        const suggestions = rawList.slice(0, 10).map((s) => (typeof s === 'string' ? s : s[0] || ''));
        suggestCache.set(qLower, { suggestions, expiresAt: Date.now() + 5 * 60 * 1000 });
        return suggestions;
      }
    } catch (err) {
      console.warn(`[API Suggest] Autocomplete error for "${query}":`, err.message);
    }
    return [];
  })();

  inFlightSuggestResolves.set(qLower, resolvePromise);
  try {
    const suggestions = await resolvePromise;
    sendJson(res, 200, { suggestions });
  } finally {
    inFlightSuggestResolves.delete(qLower);
  }
}

// -------------------------------------------------------------
// NEW FEATURE 2: Playlist & URL Paste Resolver
// -------------------------------------------------------------
async function handlePlaylist(req, res, inputUrl) {
  if (!inputUrl) {
    sendJson(res, 400, { error: 'MISSING_URL' });
    return;
  }

  const cacheKey = inputUrl.trim();
  if (playlistCache.has(cacheKey)) {
    const entry = playlistCache.get(cacheKey);
    if (Date.now() < entry.expiresAt) {
      sendJson(res, 200, entry.data);
      return;
    }
    playlistCache.delete(cacheKey);
  }

  const isPlaylist = inputUrl.includes('list=') || inputUrl.includes('/playlist');
  try {
    const args = isPlaylist
      ? ['--flat-playlist', '--dump-single-json', '--playlist-end', '50', inputUrl]
      : ['--dump-single-json', '--no-playlist', inputUrl];

    const proc = trackChildProcess(spawn('yt-dlp', args, { windowsHide: true }));
    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (d) => { stdout += d.toString(); });
    proc.stderr.on('data', (d) => { stderr += d.toString(); });

    const timeout = setTimeout(() => {
      try {
        if (proc?.pid) killPidSync(proc.pid);
        else proc.kill('SIGKILL');
      } catch {}
    }, 15000);

    proc.on('error', () => {
      clearTimeout(timeout);
      if (!res.headersSent) {
        sendJson(res, 502, { error: 'PROC_ERROR', message: 'Failed to launch yt-dlp' });
      }
    });

    proc.on('close', (code) => {
      clearTimeout(timeout);
      if (code === 0 && stdout) {
        try {
          const json = JSON.parse(stdout);
          const title = json.title || (isPlaylist ? 'Imported YouTube Playlist' : 'YouTube Song');
          let tracks = [];

          if (Array.isArray(json.entries)) {
            tracks = json.entries
              .filter((e) => e && (e.id || e.url))
              .map((e) => {
                const videoId = e.id || (e.url ? e.url.replace(/.*(?:v=|\/)/, '') : '');
                const duration = typeof e.duration === 'number' ? e.duration : 180;
                return {
                  id: videoId,
                  videoId: videoId,
                  title: e.title || 'Untitled',
                  artist: e.uploader || e.channel || 'YouTube Artist',
                  channel: e.uploader || e.channel || 'YouTube Artist',
                  duration,
                  durationStr: formatSeconds(duration),
                  thumbnail: (e.thumbnails && e.thumbnails[0]?.url) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
                  views: e.view_count || 0,
                  url: `https://www.youtube.com/watch?v=${videoId}`,
                };
              });
          } else if (json.id) {
            const videoId = json.id;
            const duration = typeof json.duration === 'number' ? json.duration : 180;
            tracks = [{
              id: videoId,
              videoId: videoId,
              title: json.title || 'Untitled',
              artist: json.uploader || json.channel || 'YouTube Artist',
              channel: json.uploader || json.channel || 'YouTube Artist',
              duration,
              durationStr: formatSeconds(duration),
              thumbnail: json.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
              views: json.view_count || 0,
              url: `https://www.youtube.com/watch?v=${videoId}`,
            }];
          }

          const result = { title, tracks, count: tracks.length, isPlaylist };
          playlistCache.set(cacheKey, { data: result, expiresAt: Date.now() + 15 * 60 * 1000 });
          sendJson(res, 200, result);
          return;
        } catch (parseErr) {
          console.warn('[API Playlist] JSON parse error:', parseErr.message);
        }
      }

      sendJson(res, 502, {
        error: 'PLAYLIST_EXTRACTION_FAILED',
        message: stderr.slice(0, 300) || 'yt-dlp failed to extract playlist info',
      });
    });
  } catch (err) {
    sendJson(res, 500, { error: 'PROC_ERROR', message: err.message });
  }
}

// -------------------------------------------------------------
// NEW FEATURE 3: Timestamped Chapters Extractor
// -------------------------------------------------------------
async function handleChapters(req, res, videoId) {
  if (!videoId) {
    sendJson(res, 400, { error: 'MISSING_VIDEO_ID' });
    return;
  }

  if (chaptersCache.has(videoId)) {
    const entry = chaptersCache.get(videoId);
    if (Date.now() < entry.expiresAt) {
      sendJson(res, 200, { videoId, chapters: entry.chapters });
      return;
    }
    chaptersCache.delete(videoId);
  }

  if (inFlightChaptersResolves.has(videoId)) {
    try {
      const chapters = await inFlightChaptersResolves.get(videoId);
      sendJson(res, 200, { videoId, chapters: chapters || [] });
      return;
    } catch {
      sendJson(res, 200, { videoId, chapters: [] });
      return;
    }
  }

  const resolvePromise = new Promise((resolve) => {
    const url = `https://www.youtube.com/watch?v=${videoId}`;
    const proc = trackChildProcess(spawn('yt-dlp', ['--dump-json', '--skip-download', url], { windowsHide: true }));
    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (d) => { stdout += d.toString(); });
    proc.stderr.on('data', (d) => { stderr += d.toString(); });

    const timeout = setTimeout(() => {
      try {
        if (proc?.pid) killPidSync(proc.pid);
        else proc.kill('SIGKILL');
      } catch {}
      resolve([]);
    }, 10000);

    proc.on('error', () => {
      clearTimeout(timeout);
      resolve([]);
    });

    proc.on('close', (code) => {
      clearTimeout(timeout);
      let chapters = [];

      if (code === 0 && stdout) {
        try {
          const json = JSON.parse(stdout);
          if (Array.isArray(json.chapters) && json.chapters.length > 0) {
            chapters = json.chapters.map((c) => ({
              title: c.title || 'Chapter',
              start: c.start_time || 0,
              startStr: formatSeconds(c.start_time || 0),
              end: c.end_time || undefined,
            }));
          } else if (json.description) {
            // Parse description timestamps (e.g. 0:00 Intro, 3:45 Verse, 01:23:45 Outro)
            const regex = /(?:^|\n)\s*(?:\[|\()?((?:\d{1,2}:)?\d{1,2}:\d{2})(?:\]|\))?\s*[-–:]?\s*([^\n\r]+)/g;
            let match;
            while ((match = regex.exec(json.description)) !== null) {
              const timeStr = match[1];
              const title = match[2].trim();
              const parts = timeStr.split(':').map((p) => parseInt(p, 10));
              let totalSecs = 0;
              if (parts.length === 3) {
                totalSecs = parts[0] * 3600 + parts[1] * 60 + parts[2];
              } else if (parts.length === 2) {
                totalSecs = parts[0] * 60 + parts[1];
              }
              if (title.length > 1 && title.length < 90) {
                chapters.push({
                  title,
                  start: totalSecs,
                  startStr: timeStr,
                });
              }
            }
          }
        } catch (err) {
          console.warn(`[API Chapters] Error parsing chapters for ${videoId}:`, err.message);
        }
      }

      chaptersCache.set(videoId, { chapters, expiresAt: Date.now() + 30 * 60 * 1000 });
      resolve(chapters);
    });
  });

  inFlightChaptersResolves.set(videoId, resolvePromise);
  try {
    const chapters = await resolvePromise;
    sendJson(res, 200, { videoId, chapters: chapters || [] });
  } finally {
    inFlightChaptersResolves.delete(videoId);
  }
}

// -------------------------------------------------------------
// NEW FEATURE 4: Direct Muted Video Stream Handler (Only on Video Mode)
// -------------------------------------------------------------
const videoUrlCache = videoStreamCache;

async function resolveVideoUrl(videoId) {
  if (!videoId) return null;

  // 1. Check 25-minute RAM cache first (0ms hit)
  if (videoUrlCache.has(videoId)) {
    const entry = videoUrlCache.get(videoId);
    if (Date.now() < entry.expiresAt) {
      return { ...entry, cached: true };
    }
    videoUrlCache.delete(videoId);
  }

  // Deduplicate concurrent in-flight video URL resolutions
  if (inFlightVideoResolves.has(videoId)) {
    return await inFlightVideoResolves.get(videoId);
  }

  const resolvePromise = (async () => {
    // 2. Tier 1: Try youtubei.js with strict 3500ms timeout
    try {
      const innertubePromise = (async () => {
        const yt = await getInnertube();
        if (!yt) return null;
        const info = await yt.getBasicInfo(videoId);
        const formats = info?.streaming_data?.adaptive_formats || [];
        const videoFormats = formats.filter((f) => f.has_video && (f.mime_type || '').includes('mp4'));
        if (videoFormats && videoFormats.length > 0) {
          videoFormats.sort((a, b) => {
            const hA = Math.min(a.height || 0, 720);
            const hB = Math.min(b.height || 0, 720);
            return hB - hA;
          });

          for (const f of videoFormats) {
            let directUrl = f.url;
            if (!directUrl && typeof f.decipher === 'function' && yt.session?.player) {
              try {
                directUrl = await f.decipher(yt.session.player);
              } catch {}
            }
            if (directUrl && typeof directUrl === 'string' && directUrl.startsWith('https://')) {
              return {
                url: directUrl,
                directUrl,
                ext: 'mp4',
                height: f.height || 720,
                tier: 'Tier 1 (Innertube MP4)',
              };
            }
          }
        }
        return null;
      })();

      const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(null), 3500));
      const tier1Result = await Promise.race([innertubePromise, timeoutPromise]);
      if (tier1Result && tier1Result.url) {
        const cacheEntry = {
          ...tier1Result,
          videoId,
          expiresAt: Date.now() + 25 * 60 * 1000,
        };
        videoUrlCache.set(videoId, cacheEntry);
        console.log(`[YT Video] ${videoId} resolved via ${tier1Result.tier}`);
        return cacheEntry;
      }
    } catch (err) {
      console.warn(`[YT Video] Tier 1 Innertube video resolution error for ${videoId}:`, err.message);
    }

    // 3. Tier 2: Fallback cleanly to async yt-dlp with a 10000ms timeout
    try {
      const videoPageUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const args = [
        '--no-playlist',
        '--no-warnings',
        '--force-ipv4',
        '-f',
        'bestvideo[height<=720][ext=mp4][protocol=https]/best[height<=720][ext=mp4]/bestvideo[height<=720]/best[height<=720]',
        '--get-url',
        videoPageUrl,
      ];

      const ytDlpResult = await new Promise((resolve) => {
        let stdout = '';
        let proc;
        let timer;
        try {
          proc = trackChildProcess(spawn('yt-dlp', args, { windowsHide: true }));
        } catch {
          return resolve(null);
        }

        timer = setTimeout(() => {
          try {
            if (process.platform === 'win32' && proc.pid) {
              spawn('taskkill', ['/pid', proc.pid.toString(), '/f', '/t'], { windowsHide: true });
            } else {
              proc.kill('SIGKILL');
            }
          } catch {}
          resolve(null);
        }, 10000);

        proc.stdout?.on('data', (d) => { stdout += d.toString(); });
        proc.on('error', () => {
          clearTimeout(timer);
          resolve(null);
        });
        proc.on('close', (code) => {
          clearTimeout(timer);
          if (code === 0 && stdout) {
            const lines = stdout.trim().split('\n').map((l) => l.trim());
            const directUrl = lines.find((l) => l.startsWith('http://') || l.startsWith('https://'));
            if (directUrl) {
              return resolve({
                url: directUrl,
                directUrl,
                ext: 'mp4',
                tier: 'Tier 2 (yt-dlp MP4)',
              });
            }
          }
          resolve(null);
        });
      });

      if (ytDlpResult && ytDlpResult.url) {
        const cacheEntry = {
          ...ytDlpResult,
          videoId,
          expiresAt: Date.now() + 25 * 60 * 1000,
        };
        videoUrlCache.set(videoId, cacheEntry);
        console.log(`[YT Video] ${videoId} resolved via ${ytDlpResult.tier}`);
        return cacheEntry;
      }
    } catch (err) {
      console.warn(`[YT Video] Tier 2 yt-dlp video resolution error for ${videoId}:`, err.message);
    }

    return null;
  })();

  inFlightVideoResolves.set(videoId, resolvePromise);
  try {
    return await resolvePromise;
  } finally {
    inFlightVideoResolves.delete(videoId);
  }
}

const extractDirectVideo = resolveVideoUrl;

async function handleVideoStream(req, res, videoId) {
  if (!videoId) {
    sendJson(res, 400, { error: 'MISSING_VIDEO_ID' });
    return;
  }

  let directInfo = null;
  try {
    directInfo = await resolveVideoUrl(videoId);
  } catch (err) {
    console.warn(`[API Video Stream] Direct video URL extraction failed for ${videoId}:`, err.message);
  }

  if (directInfo && directInfo.url) {
    setCorsHeaders(res);
    res.writeHead(302, {
      Location: directInfo.url,
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Range, Content-Type, Accept, Authorization, X-Requested-With',
      'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
    });
    res.end();
    return;
  }

  sendJson(res, 502, { error: 'VIDEO_UNAVAILABLE' });
}

// -------------------------------------------------------------
// NEW FEATURE 5: Offline Audio Downloads & Cache Management
// -------------------------------------------------------------
function getDownloadsIndex() {
  try {
    if (fs.existsSync(DOWNLOADS_INDEX_FILE)) {
      const content = fs.readFileSync(DOWNLOADS_INDEX_FILE, 'utf-8');
      return JSON.parse(content);
    }
  } catch {}
  return { tracks: [] };
}

function saveDownloadsIndex(index) {
  try {
    fs.writeFileSync(DOWNLOADS_INDEX_FILE, JSON.stringify(index, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[API Download] Failed to save downloads index:', err.message);
  }
}

async function handleDownload(req, res) {
  const body = await readJsonBody(req);
  const { videoId, title, artist, thumbnail } = body;

  if (!videoId) {
    sendJson(res, 400, { error: 'MISSING_VIDEO_ID' });
    return;
  }

  const index = getDownloadsIndex();
  const existing = index.tracks.find((t) => t.videoId === videoId);
  if (existing && fs.existsSync(existing.filePath)) {
    sendJson(res, 200, { success: true, message: 'Already saved offline', track: existing });
    return;
  }

  const outTemplate = path.join(DOWNLOADS_DIR, `${videoId}.%(ext)s`);
  const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const args = [
    '-f',
    '251/bestaudio[acodec=opus][vcodec=none]/250/140/bestaudio[ext=m4a][vcodec=none]/bestaudio[vcodec=none]/bestaudio',
    '-S',
    'abr,acodec:opus',
    '--no-playlist',
    '-o',
    outTemplate,
    videoUrl,
  ];

  console.log(`[API Download] Starting background offline download for "${title || videoId}" (${videoId})...`);
  const proc = trackChildProcess(spawn('yt-dlp', args, { windowsHide: true }));

  proc.on('close', (code) => {
    if (code === 0) {
      try {
        const files = fs.readdirSync(DOWNLOADS_DIR);
        const downloadedFile = files.find((f) => f.startsWith(`${videoId}.`));
        if (downloadedFile) {
          const fullPath = path.join(DOWNLOADS_DIR, downloadedFile);
          const ext = path.extname(downloadedFile).replace('.', '');
          const trackEntry = {
            id: videoId,
            videoId,
            title: title || 'Downloaded Track',
            artist: artist || 'YouTube Artist',
            channel: artist || 'YouTube Artist',
            thumbnail: thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            filename: downloadedFile,
            filePath: fullPath,
            ext,
            format: ext === 'm4a' ? 'AAC 128k (Offline Lossless)' : 'Opus HD (Offline Lossless)',
            sizeBytes: fs.statSync(fullPath).size,
            downloadedAt: Date.now(),
          };

          const updatedIndex = getDownloadsIndex();
          updatedIndex.tracks = updatedIndex.tracks.filter((t) => t.videoId !== videoId);
          updatedIndex.tracks.unshift(trackEntry);
          saveDownloadsIndex(updatedIndex);

          console.log(`[API Download] Offline download complete: ${downloadedFile} (${(trackEntry.sizeBytes / 1024 / 1024).toFixed(1)}MB)`);
        }
      } catch (err) {
        console.warn('[API Download] Error finalizing download index:', err.message);
      }
    } else {
      console.warn(`[API Download] yt-dlp download failed with code ${code}`);
    }
  });

  // Non-blocking response: returns 202 immediately
  sendJson(res, 202, {
    success: true,
    status: 'downloading',
    message: 'Offline download started',
    videoId,
  });
}

function handleOfflineList(req, res) {
  const index = getDownloadsIndex();
  const validTracks = index.tracks.filter((t) => fs.existsSync(t.filePath));
  if (validTracks.length !== index.tracks.length) {
    saveDownloadsIndex({ tracks: validTracks });
  }
  sendJson(res, 200, { tracks: validTracks });
}

function handleOfflineFile(req, res, videoId) {
  if (!videoId) {
    sendJson(res, 400, { error: 'MISSING_ID' });
    return;
  }

  const vaultMatch = findOfflineVaultEntry(videoId);
  if (vaultMatch) {
    serveLocalAudioFile(req, res, vaultMatch.filePath, vaultMatch);
    return;
  }

  let filePath = null;
  try {
    const files = fs.readdirSync(DOWNLOADS_DIR);
    const candidate = files.find((f) => f.startsWith(`${videoId}.`) && !f.endsWith('.part') && !f.endsWith('.tmp'));
    if (candidate) {
      filePath = path.join(DOWNLOADS_DIR, candidate);
    }
  } catch {}

  if (!filePath || !fs.existsSync(filePath)) {
    sendJson(res, 404, { error: 'FILE_NOT_FOUND' });
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  serveLocalAudioFile(req, res, filePath, {
    contentType: getMimeTypeForExt(ext),
    codec: ext === '.m4a' ? 'aac' : ext.replace('.', '') || 'opus',
    bitrate: 'offline-lossless',
    tier: 'Tier 1 (Offline Vault)',
  });
}

function handleDeleteOffline(req, res, videoId) {
  if (!videoId) {
    sendJson(res, 400, { error: 'MISSING_ID' });
    return;
  }

  const index = getDownloadsIndex();
  const track = index.tracks.find((t) => t.videoId === videoId || t.id === videoId);
  if (track && fs.existsSync(track.filePath)) {
    try { fs.unlinkSync(track.filePath); } catch {}
  }
  index.tracks = index.tracks.filter((t) => t.videoId !== videoId && t.id !== videoId);
  saveDownloadsIndex(index);

  sendJson(res, 200, { success: true, removed: videoId });
}

// -------------------------------------------------------------
// Demucs AI Stem Isolation System
// -------------------------------------------------------------
if (!fs.existsSync(STEMS_CACHE_DIR)) {
  try { fs.mkdirSync(STEMS_CACHE_DIR, { recursive: true }); } catch {}
}

const stemJobsMap = new Map();

let cachedFfmpegPath;
function shutilWhichFfmpeg() {
  if (cachedFfmpegPath !== undefined) return cachedFfmpegPath;
  try {
    const cmd = process.platform === 'win32' ? 'where.exe ffmpeg' : 'which ffmpeg';
    const out = execSync(cmd, { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    cachedFfmpegPath = out ? out.split(/\r?\n/)[0].trim() : null;
  } catch {
    cachedFfmpegPath = null;
  }
  return cachedFfmpegPath;
}

async function handleStemsCheck(req, res) {
  setCorsHeaders(res);
  try {
    const workingPy = await findWorkingPythonAsync();
    if (!workingPy) {
      sendJson(res, 200, {
        available: false,
        pythonPath: null,
        ffmpeg: Boolean(shutilWhichFfmpeg()),
        installCmd: 'py -3 -m pip install demucs',
        message: 'No Python interpreter found with sounddevice + numpy.'
      });
      return;
    }
    const pythonBin = workingPy.bin;
    const pythonArgs = workingPy.extraArgs || [];
    const checkScript = 'import importlib.util, json; print(json.dumps({"available": importlib.util.find_spec("demucs") is not None}))';
    const pyProc = spawn(pythonBin, [...pythonArgs, '-c', checkScript], { windowsHide: true });
    let stdout = '';
    pyProc.stdout.on('data', (d) => { stdout += d; });
    pyProc.on('close', () => {
      let isAvailable = false;
      try {
        const parsed = JSON.parse(stdout.trim());
        isAvailable = Boolean(parsed.available);
      } catch {}
      sendJson(res, 200, {
        available: isAvailable,
        pythonPath: pythonBin,
        ffmpeg: Boolean(shutilWhichFfmpeg()),
        installCmd: 'pip install demucs',
        message: isAvailable
          ? 'Demucs 4-Stem AI is ready for studio isolation.'
          : "Demucs AI not installed — Live Real-Time 4-Stem DSP is active now; run 'pip install demucs' for studio WAV separation",
      });
    });
    pyProc.on('error', () => {
      sendJson(res, 200, {
        available: false,
        pythonPath: pythonBin,
        installCmd: 'pip install demucs',
        message: "Demucs AI not installed — Live Real-Time 4-Stem DSP is active now; run 'pip install demucs' for studio WAV separation",
      });
    });
  } catch (err) {
    sendJson(res, 200, { available: false, error: err.message, installCmd: 'py -3 -m pip install demucs' });
  }
}

async function handleStemsExtract(req, res) {
  setCorsHeaders(res);
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', async () => {
    let parsed = {};
    try { parsed = JSON.parse(body); } catch {}
    const trackId = parsed.trackId || parsed.videoId || parsed.id || 'track';
    const safeTrackId = String(trackId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeDir = path.join(STEMS_CACHE_DIR, safeTrackId);

    const vocalsPath = path.join(safeDir, 'vocals.wav');
    const drumsPath = path.join(safeDir, 'drums.wav');
    const bassPath = path.join(safeDir, 'bass.wav');
    const otherPath = path.join(safeDir, 'other.wav');

    if (fs.existsSync(vocalsPath) && fs.existsSync(drumsPath) && fs.existsSync(bassPath) && fs.existsSync(otherPath)) {
      sendJson(res, 200, {
        jobId: safeTrackId,
        trackId: safeTrackId,
        status: 'ready',
        progress: 100,
        stems: {
          vocals: `/api/stems/file/${safeTrackId}/vocals`,
          drums: `/api/stems/file/${safeTrackId}/drums`,
          bass: `/api/stems/file/${safeTrackId}/bass`,
          other: `/api/stems/file/${safeTrackId}/other`,
        }
      });
      return;
    }

    if (stemJobsMap.has(safeTrackId)) {
      const existing = stemJobsMap.get(safeTrackId);
      if (existing.status === 'processing') {
        sendJson(res, 200, existing);
        return;
      }
    }

    const job = {
      jobId: safeTrackId,
      trackId: safeTrackId,
      status: 'processing',
      progress: 5,
      message: 'Preparing audio for AI separation...',
      stems: null,
    };
    stemJobsMap.set(safeTrackId, job);
    sendJson(res, 202, job);

    (async () => {
      try {
        const workingPy = await findWorkingPythonAsync();
        if (!workingPy) throw new Error('Python interpreter not available.');

        fs.mkdirSync(safeDir, { recursive: true });
        const inputWav = path.join(safeDir, 'input.wav');

        job.progress = 15;
        job.message = 'Downloading / decoding audio to 44.1kHz stereo WAV...';

        if (parsed.localFilePath && fs.existsSync(parsed.localFilePath)) {
          await new Promise((resolve, reject) => {
            const ff = trackChildProcess(spawn('ffmpeg', ['-y', '-i', parsed.localFilePath, '-ar', '44100', '-ac', '2', inputWav], { windowsHide: true }));
            ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`FFmpeg exited code ${code}`))));
            ff.on('error', reject);
          });
        } else {
          const uploadedCandidate = ['mp3', 'wav', 'flac', 'm4a', 'ogg', 'webm', 'aac', 'bin']
            .map((ext) => path.join(safeDir, `uploaded.${ext}`))
            .find((p) => fs.existsSync(p));

          if (uploadedCandidate) {
            await new Promise((resolve, reject) => {
              const ff = trackChildProcess(spawn('ffmpeg', ['-y', '-i', uploadedCandidate, '-ar', '44100', '-ac', '2', inputWav], { windowsHide: true }));
              ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`FFmpeg exited code ${code}`))));
              ff.on('error', reject);
            });
          } else {
            const vId = extractYouTubeId(parsed.videoId || trackId);
            if (!vId) throw new Error('Missing valid YouTube video ID or local file path.');

            const dIndex = getDownloadsIndex();
            const match = dIndex.tracks.find((t) => (t.videoId === vId || t.id === vId) && fs.existsSync(t.filePath));
            const diskEntry = getDiskCacheEntry(vId);
            const cachedAudioPath = match?.filePath || diskEntry?.audioPath;

            if (cachedAudioPath && fs.existsSync(cachedAudioPath)) {
              await new Promise((resolve, reject) => {
                const ff = trackChildProcess(spawn('ffmpeg', ['-y', '-i', cachedAudioPath, '-ar', '44100', '-ac', '2', inputWav], { windowsHide: true }));
                ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`FFmpeg exited code ${code}`))));
                ff.on('error', reject);
              });
            } else {
              await new Promise((resolve, reject) => {
                const streamUrl = `http://127.0.0.1:${PORT}/api/yt/stream?id=${vId}`;
                const ff = trackChildProcess(spawn('ffmpeg', ['-y', '-i', streamUrl, '-ar', '44100', '-ac', '2', inputWav], { windowsHide: true }));
                ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`FFmpeg stream capture code ${code}`))));
                ff.on('error', reject);
              });
            }
          }
        }

        if (!fs.existsSync(inputWav) || fs.statSync(inputWav).size < 1000) {
          throw new Error('Failed to create input audio file for Demucs.');
        }

        job.progress = 25;
        job.message = 'AI Neural Demucs separation running (htdemucs)...';

        const demucsOut = path.join(safeDir, 'out');
        fs.mkdirSync(demucsOut, { recursive: true });

        await new Promise((resolve, reject) => {
          const pythonBin = workingPy.bin;
          const pythonArgs = workingPy.extraArgs || [];
          const dProc = trackChildProcess(spawn(pythonBin, [...pythonArgs, '-m', 'demucs', '-n', 'htdemucs', '--out', demucsOut, inputWav], { windowsHide: true }));
          dProc.stderr.on('data', (d) => {
            const str = d.toString();
            const pctMatch = str.match(/(\d+)%\|/);
            if (pctMatch) {
              const pct = parseInt(pctMatch[1], 10);
              job.progress = 25 + Math.round(pct * 0.7);
              job.message = `AI Demucs isolation in progress: ${pct}%`;
            }
          });
          dProc.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(`Demucs process failed with exit code ${code}`));
          });
          dProc.on('error', reject);
        });

        const htdemucsDir = path.join(demucsOut, 'htdemucs', 'input');
        const candidateFiles = {
          vocals: path.join(htdemucsDir, 'vocals.wav'),
          drums: path.join(htdemucsDir, 'drums.wav'),
          bass: path.join(htdemucsDir, 'bass.wav'),
          other: path.join(htdemucsDir, 'other.wav'),
        };

        if (fs.existsSync(candidateFiles.vocals)) fs.copyFileSync(candidateFiles.vocals, vocalsPath);
        if (fs.existsSync(candidateFiles.drums)) fs.copyFileSync(candidateFiles.drums, drumsPath);
        if (fs.existsSync(candidateFiles.bass)) fs.copyFileSync(candidateFiles.bass, bassPath);
        if (fs.existsSync(candidateFiles.other)) fs.copyFileSync(candidateFiles.other, otherPath);

        try { fs.rmSync(demucsOut, { recursive: true, force: true }); } catch {}
        try { fs.unlinkSync(inputWav); } catch {}

        job.status = 'ready';
        job.progress = 100;
        job.message = '4-Stem Studio separation complete!';
        job.stems = {
          vocals: `/api/stems/file/${safeTrackId}/vocals`,
          drums: `/api/stems/file/${safeTrackId}/drums`,
          bass: `/api/stems/file/${safeTrackId}/bass`,
          other: `/api/stems/file/${safeTrackId}/other`,
        };
      } catch (err) {
        console.error('[Demucs Extract Error]', err);
        job.status = 'error';
        job.progress = 0;
        job.message = err.message || 'AI Stem separation failed';
        job.error = err.message;
      }
    })();
  });
}

function handleStemsStatus(req, res, parsedUrl) {
  setCorsHeaders(res);
  const trackId = parsedUrl.searchParams.get('jobId') || parsedUrl.searchParams.get('trackId') || '';
  const safeTrackId = String(trackId).replace(/[^a-zA-Z0-9_-]/g, '_');

  if (stemJobsMap.has(safeTrackId)) {
    sendJson(res, 200, stemJobsMap.get(safeTrackId));
    return;
  }

  const safeDir = path.join(STEMS_CACHE_DIR, safeTrackId);
  const vocalsPath = path.join(safeDir, 'vocals.wav');
  if (fs.existsSync(vocalsPath)) {
    sendJson(res, 200, {
      jobId: safeTrackId,
      trackId: safeTrackId,
      status: 'ready',
      progress: 100,
      stems: {
        vocals: `/api/stems/file/${safeTrackId}/vocals`,
        drums: `/api/stems/file/${safeTrackId}/drums`,
        bass: `/api/stems/file/${safeTrackId}/bass`,
        other: `/api/stems/file/${safeTrackId}/other`,
      }
    });
    return;
  }

  sendJson(res, 200, {
    jobId: safeTrackId,
    trackId: safeTrackId,
    status: 'idle',
    progress: 0,
    message: 'No active stem separation job for this track.'
  });
}

function handleStemsFile(req, res, pathname, parsedUrl) {
  setCorsHeaders(res);
  const parts = pathname.replace('/api/stems/file/', '').split('/');
  const rawTrackId = parts[0] || '';
  const stem = parts[1] || 'vocals';
  const safeTrackId = rawTrackId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeStem = stem.replace(/[^a-zA-Z0-9_-]/g, '');

  const filePath = path.join(STEMS_CACHE_DIR, safeTrackId, `${safeStem}.wav`);
  if (!fs.existsSync(filePath)) {
    sendJson(res, 404, { error: 'STEM_NOT_FOUND', message: `Stem ${safeStem} not found for track ${safeTrackId}` });
    return;
  }

  const isDownload = parsedUrl.searchParams.get('download') === '1';
  serveLocalAudioFile(req, res, filePath, {
    contentType: 'audio/wav',
    codec: 'pcm_s16le',
    tier: 'Tier 1 (Stems Cache)',
    contentDisposition: isDownload ? `attachment; filename="${safeTrackId}_${safeStem}.wav"` : undefined,
  });
}

// -------------------------------------------------------------
// HTTP Master Router
// -------------------------------------------------------------
const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1:3005'}`);
    let pathname = parsedUrl.pathname;
    if (pathname.startsWith('/api/youtube/')) {
      pathname = pathname.replace('/api/youtube/', '/api/yt/');
    }
    console.log(`[API ${new Date().toLocaleTimeString()}] ${req.method} ${pathname}${parsedUrl.search}`);

    if (req.method === 'OPTIONS') {
      setCorsHeaders(res);
      res.writeHead(204);
      res.end();
      return;
    }

    // 1. Fast Health & Status for Electron startup check & ping
    if (pathname === '/health' || pathname === '/api/health') {
      sendJson(res, 200, { ok: true, timestamp: Date.now() });
      return;
    }

    // 1.1. Static Frontend Serving when SERVE_STATIC_DIR is defined (Packaged Windows Desktop App)
    if (process.env.SERVE_STATIC_DIR && !pathname.startsWith('/api/') && !pathname.startsWith('/phone')) {
      const staticDir = process.env.SERVE_STATIC_DIR;
      let decodedPathname = pathname;
      try {
        decodedPathname = decodeURIComponent(pathname);
      } catch {}
      const safePath = path.normalize(decodedPathname).replace(/^(\.\.[/\\])+/, '');
      const candidateFile = path.join(staticDir, safePath);

      if (serveStaticFile(res, candidateFile)) {
        return;
      }
      // Direct match for index or root
      if (pathname === '/' || pathname === '/index.html') {
        if (serveStaticFile(res, path.join(staticDir, 'index.html'))) {
          return;
        }
      }
    }

  // 1.25. High-Speed Local Thumbnail Proxy (hqdefault.jpg with 24h cache)
  if (pathname === '/api/yt/thumb' || pathname === '/api/youtube/thumb') {
    const rawId = parsedUrl.searchParams.get('id') || parsedUrl.searchParams.get('videoId') || '';
    handleThumb(req, res, rawId);
    return;
  }

  // 1.5. Native Dual Audio WASAPI Engine (Python sounddevice + Ring-Buffer)
  if (pathname === '/api/native-dual/upload-temp' && req.method === 'POST') {
    setCorsHeaders(res);
    // Prune stale temporary audio files older than 30 minutes
    try {
      const now = Date.now();
      const files = fs.readdirSync(DOWNLOADS_DIR);
      for (const f of files) {
        if (f.startsWith('temp_native_dual_') && f.endsWith('.audio')) {
          const fp = path.join(DOWNLOADS_DIR, f);
          const st = fs.statSync(fp);
          if (now - st.mtimeMs > 30 * 60 * 1000) {
            fs.unlinkSync(fp);
          }
        }
      }
    } catch {}

    const tempFilePath = path.join(DOWNLOADS_DIR, `temp_native_dual_${Date.now()}.audio`);
    const fileStream = fs.createWriteStream(tempFilePath);
    req.pipe(fileStream);
    fileStream.on('finish', () => {
      sendJson(res, 200, { success: true, filePath: tempFilePath });
    });
    fileStream.on('error', (err) => {
      sendJson(res, 500, { error: 'UPLOAD_FAILED', message: err.message });
    });
    return;
  }

  if (pathname.startsWith('/api/native-dual/')) {
    if (pathname === '/api/native-dual/stop' && req.method === 'POST') {
      forceClosePcmBridgeSockets();
    }
    await handleNativeDualProxy(req, res, pathname);
    return;
  }

  // 1.6. Native Windows WASAPI Loopback (PyAudioWPatch)
  if (pathname.startsWith('/api/system-audio/loopback/')) {
    if (pathname === '/api/system-audio/loopback/stop' && req.method === 'POST') {
      for (const sock of Array.from(activeLoopbackTcpSockets)) {
        try { sock.destroy(); } catch {}
        activeLoopbackTcpSockets.delete(sock);
      }
      for (const ws of Array.from(activeLoopbackWsClients)) {
        try { ws.close(1000, 'Loopback stopped'); } catch {}
        activeLoopbackWsClients.delete(ws);
      }
    }
    const rewritten = pathname.replace('/api/system-audio/loopback', '/api/native-dual/wasapi-loopback');
    await handleNativeDualProxy(req, res, rewritten);
    return;
  }
  if (pathname === '/api/yt/status') {
    sendJson(res, 200, { available: true, version: 'yt-dlp', backend: 'Node standalone' });
    return;
  }

  if (pathname === '/api/yt/resolve') {
    const rawId = urlObj.searchParams.get('id');
    const videoId = extractYouTubeId(rawId);
    if (!videoId) {
      sendJson(res, 400, { ok: false, error: 'INVALID_VIDEO_ID' });
      return;
    }
    const diskEntry = getDiskCacheEntry(videoId);
    if (diskEntry) {
      const m = diskEntry.meta || {};
      const payload = {
        ok: true,
        id: videoId,
        formatId: m.formatId || null,
        codec: m.codec || 'opus',
        bitrateKbps: m.bitrateKbps ?? (m.bitrate ? parseInt(m.bitrate, 10) || null : null),
        sampleRate: m.sampleRate ?? (m.codec === 'aac' ? 44100 : 48000),
        ext: m.ext || (m.contentType?.includes('mp4') ? 'm4a' : 'webm'),
        bitrate: m.bitrate || (m.bitrateKbps ? `${m.bitrateKbps}kbps` : null),
        contentType: m.contentType || 'audio/webm',
        contentLength: m.totalLength || diskEntry.size,
        tier: 'Tier 1 (Disk Cache Hit)',
      };
      sendJson(res, 200, payload);
      return;
    }
    try {
      const info = await resolveAudioStream(videoId);
      sendJson(res, 200, {
        ok: true,
        id: videoId,
        formatId: info.formatId || null,
        codec: info.codec || 'opus',
        bitrateKbps: info.bitrateKbps ?? (info.bitrate ? parseInt(info.bitrate, 10) || null : null),
        sampleRate: info.sampleRate ?? (info.codec === 'aac' ? 44100 : 48000),
        ext: info.ext || (info.contentType?.includes('mp4') ? 'm4a' : 'webm'),
        bitrate: info.bitrate || (info.bitrateKbps ? `${info.bitrateKbps}kbps` : null),
        contentType: info.contentType || 'audio/webm',
        contentLength: info.contentLength || null,
        tier: info.tier || 'Tier 1',
      });
    } catch (err) {
      sendJson(res, 502, {
        ok: false,
        id: videoId,
        error: err?.code || 'RESOLVE_FAILED',
        message: err?.message || 'Failed to resolve stream telemetry',
      });
    }
    return;
  }

  // 2. Trending & Home Mixes
  if (pathname === '/api/yt/trending' || pathname === '/api/yt/home') {
    if (trendingCache && Date.now() < trendingCache.expiresAt) {
      prewarmTracks(trendingCache.tracks);
      sendJson(res, 200, { tracks: trendingCache.tracks });
      return;
    }

    const trendKey = '__trending_music__';
    if (inFlightSearchResolves.has(trendKey)) {
      try {
        const tracks = await inFlightSearchResolves.get(trendKey);
        prewarmTracks(tracks);
        sendJson(res, 200, { tracks: tracks?.length ? tracks : FALLBACK_TRACKS });
        return;
      } catch {
        sendJson(res, 200, { tracks: FALLBACK_TRACKS });
        return;
      }
    }

    const resolvePromise = (async () => {
      try {
        const searchResult = await safeSearchWithTimeout('trending music songs', 5000);
        const rawVideos = searchResult.videos || [];
        const tracks = rawVideos.slice(0, 30).map(formatYtTrack);
        if (tracks.length > 0) {
          trendingCache = { tracks, expiresAt: Date.now() + 20 * 60 * 1000 };
          return tracks;
        }
      } catch (err) {
        console.warn('[API] Trending search timed out or failed, serving cached fallback:', err.message);
      }
      return FALLBACK_TRACKS;
    })();

    inFlightSearchResolves.set(trendKey, resolvePromise);
    try {
      const tracks = await resolvePromise;
      prewarmTracks(tracks);
      sendJson(res, 200, { tracks });
    } finally {
      inFlightSearchResolves.delete(trendKey);
    }
    return;
  }

  // 3. Search Autocomplete (<120ms cached)
  if (pathname === '/api/yt/suggest') {
    const q = parsedUrl.searchParams.get('q') || '';
    await handleSuggest(req, res, q);
    return;
  }

  // 4. Playlist & Paste Import
  if (pathname === '/api/yt/playlist') {
    const url = parsedUrl.searchParams.get('url') || parsedUrl.searchParams.get('id') || '';
    await handlePlaylist(req, res, url);
    return;
  }

  // 5. Timestamped Chapters
  if (pathname === '/api/yt/chapters') {
    const videoId = parsedUrl.searchParams.get('id') || '';
    await handleChapters(req, res, videoId);
    return;
  }

  // 6. Direct Muted Video Stream (Only when Video Mode is active)
  if (pathname === '/api/yt/video-stream' || pathname === '/api/yt/video') {
    const videoId = parsedUrl.searchParams.get('id') || '';
    await handleVideoStream(req, res, videoId);
    return;
  }
  if (pathname === '/api/yt/video-url') {
    const videoId = parsedUrl.searchParams.get('id') || '';
    if (!videoId) {
      sendJson(res, 400, { error: 'MISSING_VIDEO_ID' });
      return;
    }
    try {
      const directInfo = await resolveVideoUrl(videoId);
      if (directInfo && directInfo.url) {
        sendJson(res, 200, {
          url: directInfo.url,
          videoUrl: directInfo.url,
          videoId,
          cached: !!directInfo.cached,
          tier: directInfo.tier,
        });
      } else {
        const fallbackStream = `/api/yt/video-stream?id=${encodeURIComponent(videoId)}`;
        sendJson(res, 200, {
          url: fallbackStream,
          videoUrl: fallbackStream,
          videoId,
          fallback: true,
        });
      }
    } catch {
      const fallbackStream = `/api/yt/video-stream?id=${encodeURIComponent(videoId)}`;
      sendJson(res, 200, {
        url: fallbackStream,
        videoUrl: fallbackStream,
        videoId,
        fallback: true,
      });
    }
    return;
  }

  // 7. Offline Downloads & File Serving
  if (pathname === '/api/yt/download' && req.method === 'POST') {
    await handleDownload(req, res);
    return;
  }
  if (pathname === '/api/yt/offline-list') {
    handleOfflineList(req, res);
    return;
  }
  if (pathname.startsWith('/api/yt/offline-file')) {
    const videoId = parsedUrl.searchParams.get('id') || pathname.replace('/api/yt/offline-file/', '').replace('/api/yt/offline-file', '');
    if (req.method === 'DELETE') {
      handleDeleteOffline(req, res, videoId);
    } else {
      handleOfflineFile(req, res, videoId);
    }
    return;
  }

  // 8. General Search
  if (pathname === '/api/yt/search') {
    const q = (parsedUrl.searchParams.get('q') || '').trim();
    const limit = parseInt(parsedUrl.searchParams.get('limit') || '25', 10);
    if (!q) {
      sendJson(res, 200, { tracks: [] });
      return;
    }

    const cacheKey = `${q.toLowerCase()}_${limit}`;
    if (searchCache.has(cacheKey)) {
      const entry = searchCache.get(cacheKey);
      if (Date.now() < entry.expiresAt) {
        prewarmTracks(entry.tracks);
        sendJson(res, 200, { tracks: entry.tracks });
        return;
      }
      searchCache.delete(cacheKey);
    }

    if (inFlightSearchResolves.has(cacheKey)) {
      try {
        const tracks = await inFlightSearchResolves.get(cacheKey);
        prewarmTracks(tracks);
        sendJson(res, 200, { tracks: tracks || [] });
        return;
      } catch {
        sendJson(res, 200, { tracks: [] });
        return;
      }
    }

    const resolvePromise = (async () => {
      // Step A: Fast pure JS yt-search (<4500ms timeout)
      try {
        const searchResult = await safeSearchWithTimeout(q, 4500);
        const rawVideos = searchResult?.videos || [];
        if (rawVideos.length > 0) {
          const tracks = rawVideos.slice(0, limit).map(formatYtTrack);
          searchCache.set(cacheKey, { tracks, expiresAt: Date.now() + 20 * 60 * 1000 });
          return tracks;
        }
      } catch (err) {
        console.warn(`[API] yt-search for "${q}" notice:`, err.message);
      }

      // Step B: Fast yt-dlp ytsearch10 fallback (<5000ms timeout)
      try {
        const ytdlpTracks = await searchWithYtDlp(q, Math.min(limit, 10), 5000);
        if (ytdlpTracks && ytdlpTracks.length > 0) {
          searchCache.set(cacheKey, { tracks: ytdlpTracks, expiresAt: Date.now() + 20 * 60 * 1000 });
          return ytdlpTracks;
        }
      } catch (err) {
        console.warn(`[API] yt-dlp fallback search for "${q}" notice:`, err.message);
      }

      // Step C: Fallback to matching local catalog tracks (or [] if no match)
      const filtered = FALLBACK_TRACKS.filter((t) =>
        t.title.toLowerCase().includes(q.toLowerCase()) ||
        t.artist.toLowerCase().includes(q.toLowerCase())
      );
      return filtered;
    })();

    inFlightSearchResolves.set(cacheKey, resolvePromise);
    try {
      const tracks = await resolvePromise;
      prewarmTracks(tracks);
      sendJson(res, 200, { tracks });
    } finally {
      inFlightSearchResolves.delete(cacheKey);
    }
    return;
  }

  // Prewarm / Prefetch Track Endpoint (<10ms instant trigger)
  if (pathname === '/api/yt/prewarm' || pathname === '/api/yt/prefetch') {
    const rawVideoId = parsedUrl.searchParams.get('id');
    const videoId = extractYouTubeId(rawVideoId) || rawVideoId;
    if (videoId) {
      const offlineEntry = findOfflineVaultEntry(videoId);
      const diskEntry = getDiskCacheEntry(videoId);
      const isStreamCached = streamCache.has(videoId);
      if (offlineEntry || diskEntry) {
        sendJson(res, 200, { ok: true, prewarmed: true, videoId, onDisk: true, cached: true });
      } else if (isStreamCached) {
        sendJson(res, 200, { ok: true, prewarmed: true, videoId, resolvedCached: true, cached: true });
      } else if (parsedUrl.searchParams.get('wait') === '1') {
        try {
          const info = await resolveAudioStream(videoId);
          sendJson(res, 200, { ok: true, prewarmed: true, videoId, resolvedCached: Boolean(info?.url), cached: true });
        } catch {
          sendJson(res, 200, { ok: false, prewarmed: false, videoId });
        }
      } else {
        prewarmQueue.enqueue(videoId);
        sendJson(res, 200, { ok: true, prewarmed: true, videoId, queued: true });
      }
    } else {
      sendJson(res, 400, { error: 'Missing video id' });
    }
    return;
  }

  // Clear temporary audio_cache (preserves user offline_vault & downloads)
  if (pathname === '/api/audio/cache/clear' && req.method === 'POST') {
    let removedFiles = 0;
    let freedBytes = 0;
    try {
      streamCache.clear();
      if (fs.existsSync(AUDIO_CACHE_DIR)) {
        for (const f of fs.readdirSync(AUDIO_CACHE_DIR)) {
          const fp = path.join(AUDIO_CACHE_DIR, f);
          try {
            const st = fs.statSync(fp);
            if (st.isFile()) {
              freedBytes += st.size;
              fs.unlinkSync(fp);
              removedFiles++;
            }
          } catch {}
        }
      }
    } catch {}
    sendJson(res, 200, { ok: true, removedFiles, freedBytes });
    return;
  }

  // 9. Related Tracks (Fast 2-Step Resolver with 30-min Cache)
  if (pathname === '/api/yt/related' || pathname === '/api/youtube/related') {
    const videoId = parsedUrl.searchParams.get('id') || '';
    const title = parsedUrl.searchParams.get('title') || '';
    const artist = parsedUrl.searchParams.get('artist') || parsedUrl.searchParams.get('channel') || '';
    const cacheKey = videoId || `${title}_${artist}`.trim().toLowerCase() || 'default';

    // 1. Instant RAM Cache hit (0ms)
    if (relatedCache.has(cacheKey)) {
      const entry = relatedCache.get(cacheKey);
      if (Date.now() < entry.expiresAt) {
        sendJson(res, 200, { tracks: entry.tracks });
        return;
      }
      relatedCache.delete(cacheKey);
    }

    // 2. In-flight deduplication
    if (inFlightRelatedResolves.has(cacheKey)) {
      try {
        const tracks = await inFlightRelatedResolves.get(cacheKey);
        sendJson(res, 200, { tracks: tracks || [] });
        return;
      } catch {
        sendJson(res, 200, { tracks: FALLBACK_TRACKS.filter((t) => t.id !== videoId) });
        return;
      }
    }

    const resolvePromise = (async () => {
      let tracks = [];

      // Step A: Innertube getInfo with strict 2500ms timeout
      if (videoId) {
        try {
          const innertubePromise = (async () => {
            const yt = await getInnertube();
            if (!yt) return [];
            const info = await yt.getInfo(videoId);
            const feed = info?.watch_next_feed || [];
            const parsed = [];
            for (const item of feed) {
              if (item?.type === 'ReelShelf') continue; // Skip shorts shelf
              const id = item?.content_id || item?.id || item?.video_id;
              if (!id || id === videoId) continue;

              const itemTitle = item.metadata?.title?.text || item.title?.text || item.title?.toString() || '';
              if (!itemTitle) continue;

              const itemArtist =
                item.metadata?.metadata?.metadata_rows?.[0]?.metadata_parts?.[0]?.text?.text ||
                item.metadata?.image?.a11y_label?.replace(/^Go to channel\s+/i, '') ||
                item.author?.name ||
                item.author?.toString() ||
                item.short_byline_text?.toString() ||
                'YouTube Artist';

              const itemThumb =
                item.content_image?.image?.[0]?.url ||
                item.thumbnails?.[0]?.url ||
                `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

              const durationStr =
                item.content_image?.overlays?.[0]?.badges?.[0]?.text ||
                item.duration?.text ||
                (typeof item.duration?.seconds === 'number' ? formatSeconds(item.duration.seconds) : '3:30');

              let durationSec = 210;
              if (typeof item.duration?.seconds === 'number') {
                durationSec = item.duration.seconds;
              } else if (durationStr && durationStr.includes(':')) {
                const parts = durationStr.split(':').map(Number);
                if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
                  durationSec = parts[0] * 60 + parts[1];
                } else if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
                  durationSec = parts[0] * 3600 + parts[1] * 60 + parts[2];
                }
              }

              // Filter out shorts (<45s) and live streams
              if (durationSec < 45 || durationStr.toLowerCase().includes('live')) continue;

              parsed.push({
                id,
                videoId: id,
                title: itemTitle,
                artist: itemArtist,
                channel: itemArtist,
                duration: durationSec,
                durationStr,
                thumbnail: itemThumb,
                views: 0,
                viewCount: 0,
                url: `https://www.youtube.com/watch?v=${id}`,
              });
              if (parsed.length >= 10) break;
            }
            return parsed;
          })();

          const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve([]), 2500));
          const stepAResult = await Promise.race([innertubePromise, timeoutPromise]);
          if (Array.isArray(stepAResult) && stepAResult.length >= 3) {
            tracks = stepAResult;
          }
        } catch (err) {
          console.warn(`[API Related] Step A (Innertube) error for ${videoId}:`, err.message);
        }
      }

      // Step B: Instant Fast Fallback via yt-search (3500ms timeout)
      if (tracks.length < 3) {
        try {
          const fallbackQuery = artist
            ? `${artist} hit songs`
            : (title ? `${title} mix` : 'trending bollywood songs');
          const searchResult = await safeSearchWithTimeout(fallbackQuery, 3500);
          const rawVideos = (searchResult.videos || []).filter((v) => (v.videoId || v.id) !== videoId);
          const fallbackTracks = rawVideos.slice(0, 15).map(formatYtTrack);
          if (fallbackTracks.length > 0) {
            tracks = fallbackTracks;
          }
        } catch (err) {
          console.warn(`[API Related] Step B (yt-search) notice for ${videoId || title}:`, err.message);
        }
      }

      // Network offline fallback
      if (tracks.length === 0) {
        tracks = FALLBACK_TRACKS.filter((t) => t.id !== videoId);
      }

      // 30-minute memory cache
      if (tracks.length > 0) {
        relatedCache.set(cacheKey, { tracks, expiresAt: Date.now() + 30 * 60 * 1000 });
      }

      return tracks;
    })();

    inFlightRelatedResolves.set(cacheKey, resolvePromise);
    try {
      const tracks = await resolvePromise;
      sendJson(res, 200, { tracks: tracks || [] });
    } catch {
      sendJson(res, 200, { tracks: FALLBACK_TRACKS.filter((t) => t.id !== videoId) });
    } finally {
      inFlightRelatedResolves.delete(cacheKey);
    }
    return;
  }

  // 10. Master Audio Stream Endpoint
  if (pathname === '/api/yt/stream' || pathname === '/api/yt/audio') {
    const videoId = parsedUrl.searchParams.get('id');
    try {
      await handleAudioStream(req, res, videoId);
    } catch (err) {
      console.error(`[API] Stream handler critical error for ${videoId}:`, err.message);
      if (!res.headersSent) {
        sendJson(res, 502, { error: 'STREAM_FAILED', message: err.message });
      }
    }
    return;
  }

  // Zero-Reencode Direct Local Audio/Video File Stream (FLAC/WAV/ALAC/MP3/M4A/AAC/OPUS with 206 Partial Content)
  if (pathname === '/api/audio/file-stream') {
    setCorsHeaders(res);
    const remoteIp = req.socket?.remoteAddress || '';
    const isLocal = remoteIp === '127.0.0.1' || remoteIp === '::1' || remoteIp === '::ffff:127.0.0.1';
    if (!isLocal) {
      sendJson(res, 403, { error: 'FORBIDDEN', message: 'Local file stream restricted to localhost' });
      return;
    }
    const targetPath = parsedUrl.searchParams.get('path') || '';
    const allowedExts = new Set([
      '.flac', '.wav', '.alac', '.aiff', '.aif', '.m4a', '.aac', '.mp3', '.ogg', '.opus',
      '.mp4', '.webm', '.m4v', '.mov',
    ]);
    const ext = path.extname(targetPath).toLowerCase();
    if (!targetPath || !allowedExts.has(ext) || !path.isAbsolute(targetPath) || !fs.existsSync(targetPath)) {
      sendJson(res, 400, { error: 'INVALID_AUDIO_PATH', message: 'Audio file path is invalid or unsupported' });
      return;
    }
    serveLocalAudioFile(req, res, targetPath, {
      contentType: getMimeTypeForExt(ext),
      codec: ext.replace('.', '') || 'audio',
      bitrate: 'source-direct',
      tier: 'Tier 1 (Zero-Reencode Direct Stream)',
    });
    return;
  }

  // Local Lossless Fallback Decoder (for ALAC/AIFF when Chromium cannot natively decode; localhost-only + audio whitelist)
  if (pathname === '/api/audio/decode-stream') {
    setCorsHeaders(res);
    const remoteIp = req.socket?.remoteAddress || '';
    const isLocal = remoteIp === '127.0.0.1' || remoteIp === '::1' || remoteIp === '::ffff:127.0.0.1';
    if (!isLocal) {
      sendJson(res, 403, { error: 'FORBIDDEN', message: 'Local decode restricted to localhost' });
      return;
    }
    const targetPath = parsedUrl.searchParams.get('path') || '';
    const allowedExts = new Set(['.alac', '.aiff', '.aif', '.m4a', '.flac', '.wav', '.aac', '.mp3', '.ogg', '.opus']);
    const ext = path.extname(targetPath).toLowerCase();
    if (!targetPath || !allowedExts.has(ext) || !path.isAbsolute(targetPath) || !fs.existsSync(targetPath)) {
      sendJson(res, 400, { error: 'INVALID_AUDIO_PATH', message: 'Audio file path is invalid or unsupported' });
      return;
    }
    const ffBin = shutilWhichFfmpeg() || 'ffmpeg';
    res.writeHead(200, {
      'Content-Type': 'audio/wav',
      'Access-Control-Allow-Origin': '*',
      'X-Audio-Codec': 'pcm_f32le',
    });
    const ff = trackChildProcess(
      spawn(ffBin, ['-v', 'error', '-i', targetPath, '-f', 'wav', '-acodec', 'pcm_f32le', 'pipe:1'], {
        windowsHide: true,
      })
    );
    const cleanup = () => {
      try { ff.kill('SIGKILL'); } catch {}
    };
    req.once('aborted', cleanup);
    res.once('close', cleanup);
    ff.stdout.pipe(res);
    ff.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    return;
  }

  // 11. Demucs Stem Isolation System
  if (pathname === '/api/stems/check') {
    handleStemsCheck(req, res);
    return;
  }
  if (pathname === '/api/stems/extract' && req.method === 'POST') {
    handleStemsExtract(req, res);
    return;
  }
  if (pathname === '/api/stems/upload-input' && req.method === 'POST') {
    setCorsHeaders(res);
    const rawTrackId = parsedUrl.searchParams.get('trackId') || 'upload';
    const rawExt = (parsedUrl.searchParams.get('ext') || 'bin').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'bin';
    const safeTrackId = String(rawTrackId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeDir = path.join(STEMS_CACHE_DIR, safeTrackId);
    fs.mkdirSync(safeDir, { recursive: true });
    const destPath = path.join(safeDir, `uploaded.${rawExt}`);
    const out = fs.createWriteStream(destPath);
    req.pipe(out);
    out.on('finish', () => {
      sendJson(res, 200, { ok: true, localFilePath: destPath, trackId: safeTrackId });
    });
    out.on('error', (err) => {
      sendJson(res, 500, { ok: false, error: err.message });
    });
    return;
  }
  if (pathname === '/api/stems/status') {
    handleStemsStatus(req, res, parsedUrl);
    return;
  }
  if (pathname.startsWith('/api/stems/file/')) {
    handleStemsFile(req, res, pathname, parsedUrl);
    return;
  }

  // 12. Wi-Fi bridge info
  if (pathname === '/api/bridge-info') {
    const lanIp = getLocalIPv4();
    sendJson(res, 200, {
      running: true,
      port: PORT,
      lanIp,
      phoneUrl: `http://${lanIp}:${PORT}/phone`,
      remoteUrl: `http://${lanIp}:${PORT}/remote`,
      pin: remoteSessionPin,
      connectedClients: speakerSockets.size,
      connectedPhones: remotePhoneSockets.size,
      availableIps: getNetworkAdapters(),
      qrDataUrl: cachedQrDataUrl,
      qrSvg: cachedRemoteQrSvg,
    });
    return;
  }

  if (pathname === '/api/remote/info') {
    const lanIp = getLocalIPv4();
    if (!cachedRemoteQrSvg) {
      await generateBridgeQr(lanIp);
    }
    sendJson(res, 200, {
      running: true,
      port: PORT,
      lanIp,
      remoteUrl: `http://${lanIp}:${PORT}/remote`,
      pin: remoteSessionPin,
      qrSvg: cachedRemoteQrSvg,
      connectedPhones: remotePhoneSockets.size,
      availableIps: getNetworkAdapters(),
    });
    return;
  }

  if (pathname === '/api/set-ip') {
    const queryIp = parsedUrl.searchParams.get('ip');
    if (queryIp) {
      currentLanIp = queryIp;
      await generateBridgeQr(currentLanIp).catch(() => {});
    }
    const lanIp = getLocalIPv4();
    sendJson(res, 200, {
      running: true,
      port: PORT,
      lanIp,
      phoneUrl: `http://${lanIp}:${PORT}/phone`,
      remoteUrl: `http://${lanIp}:${PORT}/remote`,
      pin: remoteSessionPin,
      connectedClients: speakerSockets.size,
      connectedPhones: remotePhoneSockets.size,
      availableIps: getNetworkAdapters(),
      qrDataUrl: cachedQrDataUrl,
      qrSvg: cachedRemoteQrSvg,
    });
    return;
  }

  // 12.5. Mobile Phone Bridge & Swarm Remote Web App
  if (pathname === '/phone' || pathname === '/phone/') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    });
    res.end(getMobileReceiverHtml());
    return;
  }

  if (pathname === '/remote' || pathname === '/remote/') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    });
    res.end(getRemoteMobileHtml());
    return;
  }

  // 13. Static frontend fallback for SPA client-side routes (e.g. /room, /settings, /calibration)
  if (process.env.SERVE_STATIC_DIR && !pathname.startsWith('/api/') && !pathname.startsWith('/phone') && !pathname.startsWith('/remote')) {
    const staticDir = process.env.SERVE_STATIC_DIR;
    if (serveStaticFile(res, path.join(staticDir, 'index.html'))) {
      return;
    }
  }

    // Fallback 404
    sendJson(res, 404, { error: 'NOT_FOUND', path: pathname });
  } catch (err) {
    console.error('[API Master Router] Unhandled error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'INTERNAL_SERVER_ERROR', message: err?.message || 'Unexpected error' });
    } else if (!res.writableEnded && !res.destroyed) {
      try { res.destroy(); } catch {}
    }
  }
});

server.on('error', (err) => {
  console.error('[API HTTP Server Error]:', err?.message || err);
});

server.listen(PORT, HOST, () => {
  const lanIp = getLocalIPv4();
  generateBridgeQr(lanIp).catch(() => {});
  console.log(`======================================================`);
  console.log(`Audio Backend Ready on http://${HOST}:${PORT}`);
  console.log(`Wi-Fi Phone Bridge LAN: http://${lanIp}:${PORT}/phone`);
  console.log(`YouTube Search + Audio Streaming Server Online`);
  console.log(`Wi-Fi Bridge WebSocket Online on ws://${HOST}:${PORT}`);
  console.log(`======================================================`);


});

// Phase 5.5: Integrated Wi-Fi Bridge & Live PCM Dual Audio WebSocket Server
function handleNativeDualPcmWs(ws, parsedUrl) {
  const sampleRate = parseInt(parsedUrl.searchParams.get('sr') || '48000', 10);
  console.log(`[NativeDual WS] Client connected for live PCM bridge (sampleRate=${sampleRate})`);
  activePcmWsClients.add(ws);

  const fidelity = parsedUrl.searchParams.get('fidelity') === '1';
  let tcpSocket = null;
  let isConnecting = false;
  let lastConnectAttempt = 0;
  let pendingChunks = [];

  function connectTcp() {
    if (isShuttingDown) return;
    const now = Date.now();
    if (isConnecting || (tcpSocket && !tcpSocket.destroyed) || now - lastConnectAttempt < 500) {
      return;
    }
    isConnecting = true;
    lastConnectAttempt = now;

    // Ensure Python dual engine is running & keep it alive while PCM bridge is active
    cancelNativeDualIdleShutdown();
    ensureNativeDualEngine().catch(() => {});

    const socket = net.createConnection({ host: NATIVE_DUAL_HOST, port: fidelity ? 3011 : NATIVE_DUAL_PCM_PORT }, () => {
      if (isShuttingDown || ws.readyState !== WebSocket.OPEN) {
        socket.destroy();
        return;
      }
      console.log(`[NativeDual WS] Piped live PCM to Python TCP port ${NATIVE_DUAL_PCM_PORT}`);
      isConnecting = false;
      tcpSocket = socket;
      activePcmTcpSockets.add(socket);
      for (const chunk of pendingChunks) {
        socket.write(chunk);
      }
      pendingChunks = [];
    });

    if (fidelity) {
      let ack = '';
      socket.on('data', chunk => {
        if (ack === 'READY\n') return;
        ack += chunk.toString('ascii');
        if (ack === 'READY\n' && ws.readyState === WebSocket.OPEN) ws.send('ready');
        else if (ack.length >= 6) socket.destroy();
      });
    }
    socket.on('error', () => {
      activePcmTcpSockets.delete(socket);
      socket.destroy();
      tcpSocket = null;
      isConnecting = false;
    });

    socket.on('close', () => {
      if (fidelity && ws.readyState === WebSocket.OPEN) ws.close(1011, 'Native endpoint disconnected');
      activePcmTcpSockets.delete(socket);
      tcpSocket = null;
      isConnecting = false;
    });
  }

  connectTcp();

  ws.on('message', (data, isBinary) => {
    if (!isBinary) {
      try {
        const text = Buffer.isBuffer(data) ? data.toString('utf-8') : String(data);
        const msg = JSON.parse(text);
        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
          return;
        }
      } catch {}
      return; // NEVER forward text control packets to PCM TCP socket
    }

    if (tcpSocket && !tcpSocket.destroyed) {
      if (tcpSocket.writableLength > 262144) {
        if (fidelity) {
          ws.close(1013, 'Audio output stalled');
        }
        return;
      }
      tcpSocket.write(data);
    } else {
      pendingChunks.push(data);
      if (pendingChunks.length > 6) {
        pendingChunks.shift();
      }
      connectTcp();
    }
  });

  ws.on('close', () => {
    console.log('[NativeDual WS] Client disconnected');
    activePcmWsClients.delete(ws);
    if (tcpSocket) {
      activePcmTcpSockets.delete(tcpSocket);
      try { tcpSocket.destroy(); } catch {}
      tcpSocket = null;
    }
    if (activePcmWsClients.size === 0 && activeLoopbackWsClients.size === 0) {
      scheduleNativeDualIdleShutdown();
    }
  });

  ws.on('error', (err) => {
    console.warn('[NativeDual WS] WebSocket error:', err.message);
    activePcmWsClients.delete(ws);
    if (tcpSocket) {
      activePcmTcpSockets.delete(tcpSocket);
      try { tcpSocket.destroy(); } catch {}
      tcpSocket = null;
    }
    if (activePcmWsClients.size === 0 && activeLoopbackWsClients.size === 0) {
      scheduleNativeDualIdleShutdown();
    }
  });
}

function handleWasapiLoopbackWs(ws) {
  console.log('[WASAPI Loopback WS] Frontend connected to loopback PCM stream');
  activeLoopbackWsClients.add(ws);
  let tcpSocket = null;
  let closed = false;

  const cleanup = () => {
    closed = true;
    activeLoopbackWsClients.delete(ws);
    if (tcpSocket) {
      activeLoopbackTcpSockets.delete(tcpSocket);
      try { tcpSocket.destroy(); } catch {}
      tcpSocket = null;
    }
    if (activePcmWsClients.size === 0 && activeLoopbackWsClients.size === 0) {
      scheduleNativeDualIdleShutdown();
    }
  };

  cancelNativeDualIdleShutdown();
  ensureNativeDualEngine()
    .then(() => {
      if (closed || isShuttingDown) return;
      const sock = net.createConnection({ host: NATIVE_DUAL_HOST, port: NATIVE_LOOPBACK_TCP_PORT }, () => {
        if (closed || isShuttingDown) {
          sock.destroy();
          return;
        }
        try { sock.setNoDelay(true); } catch {}
        tcpSocket = sock;
        activeLoopbackTcpSockets.add(sock);
      });

      sock.on('data', (chunk) => {
        if (!closed && ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 262144 && chunk.length > 0) {
          ws.send(chunk, { binary: true });
        }
      });

      sock.on('error', () => {
        cleanup();
        if (ws.readyState === WebSocket.OPEN) {
          try { ws.close(1011, 'Loopback TCP closed'); } catch {}
        }
      });

      sock.on('close', () => {
        if (!closed && ws.readyState === WebSocket.OPEN) {
          try { ws.close(1000, 'Loopback stream ended'); } catch {}
        }
        cleanup();
      });
    })
    .catch(() => {
      cleanup();
      if (ws.readyState === WebSocket.OPEN) {
        try { ws.close(1011, 'Engine unavailable'); } catch {}
      }
    });

  ws.on('close', cleanup);
  ws.on('error', cleanup);
}

const wss = new WebSocketServer({ server });
wss.on('error', (err) => {
  console.warn('[WS Server Error]:', err?.message || err);
});
const hostSockets = new Set();
const speakerSockets = new Set();
const remoteHostSockets = new Set();
const remotePhoneSockets = new Set();
let lastWifiBridgeConfig = { type: 'config', sampleRate: 48000, channels: 2 };

function handlePhoneSwarmWs(ws, req, parsedUrl) {
  const role = parsedUrl.searchParams.get('role') || 'phone';
  const broadcastPhoneCount = () => {
    const msg = JSON.stringify({ type: 'phone-count', count: remotePhoneSockets.size });
    for (const h of remoteHostSockets) {
      if (h.readyState === WebSocket.OPEN) h.send(msg);
    }
  };

  if (role === 'host') {
    const remoteIp = req.socket?.remoteAddress || '';
    const isLocalHost = remoteIp === '127.0.0.1' || remoteIp === '::1' || remoteIp === '::ffff:127.0.0.1';
    if (!isLocalHost) {
      ws.close(4003, 'Host role restricted to localhost');
      return;
    }
    remoteHostSockets.add(ws);
    ws.send(JSON.stringify({ type: 'phone-count', count: remotePhoneSockets.size }));

    ws.on('message', (data, isBinary) => {
      for (const phone of remotePhoneSockets) {
        if (phone.readyState === WebSocket.OPEN && phone.bufferedAmount < 131072) {
          phone.send(data, { binary: isBinary });
        }
      }
    });
    ws.on('close', () => remoteHostSockets.delete(ws));
    ws.on('error', () => remoteHostSockets.delete(ws));
    return;
  }

  const pin = parsedUrl.searchParams.get('pin') || '';
  if (pin !== remoteSessionPin) {
    try {
      ws.send(JSON.stringify({ type: 'auth-error', message: 'Invalid 4-digit session PIN' }));
    } catch {}
    ws.close(4001, 'Invalid PIN');
    return;
  }

  remotePhoneSockets.add(ws);
  ws.send(JSON.stringify({ type: 'auth-ok', sampleRate: 24000 }));
  broadcastPhoneCount();

  const pingTimer = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) ws.ping();
    else clearInterval(pingTimer);
  }, 5000);

  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    const text = Buffer.isBuffer(data) ? data.toString('utf-8') : String(data);
    for (const h of remoteHostSockets) {
      if (h.readyState === WebSocket.OPEN) h.send(text);
    }
  });

  ws.on('close', () => {
    clearInterval(pingTimer);
    remotePhoneSockets.delete(ws);
    broadcastPhoneCount();
  });

  ws.on('error', () => {
    clearInterval(pingTimer);
    remotePhoneSockets.delete(ws);
    broadcastPhoneCount();
  });
}

wss.on('connection', (ws, req) => {
  let parsedUrl;
  try {
    parsedUrl = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);
  } catch {
    try { ws.close(1008, 'Malformed URL'); } catch {}
    return;
  }

  // Route to Live Native Dual Audio PCM Bridge
  if (parsedUrl.pathname === '/api/native-dual/pcm-ws') {
    handleNativeDualPcmWs(ws, parsedUrl);
    return;
  }

  // Route to Genuine PyAudioWPatch WASAPI Loopback PCM Stream
  if (parsedUrl.pathname === '/api/system-audio/loopback-ws') {
    handleWasapiLoopbackWs(ws);
    return;
  }

  // Route to Wi-Fi Phone Swarm Remote & 3rd Wireless Speaker
  if (parsedUrl.pathname === '/api/remote/ws') {
    handlePhoneSwarmWs(ws, req, parsedUrl);
    return;
  }

  const role = parsedUrl.searchParams.get('role') || 'speaker';

  if (role === 'host') {
    hostSockets.add(ws);
    console.log('[WS Bridge] Audio Engine host connected');

    // Notify host immediately of connected mobile speakers
    ws.send(JSON.stringify({ type: 'client-count', count: speakerSockets.size }));

    ws.on('message', (data, isBinary) => {
      if (!isBinary) {
        try {
          const text = Buffer.isBuffer(data) ? data.toString('utf-8') : String(data);
          const parsed = JSON.parse(text);
          if (parsed?.type === 'config' && Number.isFinite(parsed.sampleRate)) {
            lastWifiBridgeConfig = {
              type: 'config',
              sampleRate: parsed.sampleRate,
              channels: parsed.channels || 2,
            };
          }
        } catch {}
      }
      // Forward audio PCM frame directly to non-backpressured phones
      for (const client of speakerSockets) {
        if (client.readyState === WebSocket.OPEN && (!isBinary || client.bufferedAmount < 131072)) {
          client.send(data, { binary: isBinary });
        }
      }
    });

    ws.on('close', () => {
      hostSockets.delete(ws);
      console.log('[WS Bridge] Audio Engine host disconnected');
    });

    ws.on('error', (err) => {
      console.warn('[WS Bridge] Host socket notice:', err.message);
    });
  } else {
    speakerSockets.add(ws);
    console.log(`[WS Bridge] Mobile speaker connected (Total speakers: ${speakerSockets.size})`);

    // Send initial config to newly connected phone (using live host sampleRate)
    ws.send(JSON.stringify(lastWifiBridgeConfig));

    // Notify all host sockets that a phone connected
    const notifyMsg = JSON.stringify({ type: 'client-count', count: speakerSockets.size });
    for (const h of hostSockets) {
      if (h.readyState === WebSocket.OPEN) {
        h.send(notifyMsg);
      }
    }

    // 5-second ping heartbeat to prevent mobile Wi-Fi sleep
    const heartbeatTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
      } else {
        clearInterval(heartbeatTimer);
      }
    }, 5000);

    ws.on('message', (data) => {
      for (const h of hostSockets) {
        if (h.readyState === WebSocket.OPEN) {
          h.send(data);
        }
      }
    });

    ws.on('close', () => {
      clearInterval(heartbeatTimer);
      speakerSockets.delete(ws);
      console.log(`[WS Bridge] Mobile speaker disconnected (Remaining: ${speakerSockets.size})`);
      const updateMsg = JSON.stringify({ type: 'client-count', count: speakerSockets.size });
      for (const h of hostSockets) {
        if (h.readyState === WebSocket.OPEN) {
          h.send(updateMsg);
        }
      }
    });

    ws.on('error', (err) => {
      console.warn('[WS Bridge] Mobile socket notice:', err.message);
    });
  }
});
