import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import { WebSocketServer, WebSocket } from 'ws';
import QRCode from 'qrcode';
import { youtubeService } from '../audio-engine/youtubeService.js';
import { youTubeServer } from '../audio-engine/youtubeServer.js';
import { stemSeparationService } from '../audio-engine/stemSeparationService.js';

export interface NetworkAdapterInfo {
  name: string;
  address: string;
  isWifi: boolean;
}

export interface WifiBridgeStatus {
  running: boolean;
  lanUrl: string;
  ip: string;
  port: number;
  qrDataUrl: string;
  connectedClients: number;
  availableIps: NetworkAdapterInfo[];
}

export class WifiBridgeServer {
  private static instance: WifiBridgeServer | null = null;

  private server: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private port: number = 3015;
  private isRunning: boolean = false;
  private hostSockets: Set<WebSocket> = new Set();
  private speakerSockets: Set<WebSocket> = new Set();
  private qrDataUrl: string = '';
  private currentIp: string = '127.0.0.1';

  private constructor() {}

  public static getInstance(): WifiBridgeServer {
    if (!WifiBridgeServer.instance) {
      WifiBridgeServer.instance = new WifiBridgeServer();
    }
    return WifiBridgeServer.instance;
  }

  /**
   * Rank and filter network adapters to prioritize real Wi-Fi and physical LAN
   * while completely filtering out or de-prioritizing virtual adapters (VMware, VirtualBox, Hyper-V, WSL, Docker).
   */
  public getNetworkAdapters(): NetworkAdapterInfo[] {
    const interfaces = os.networkInterfaces();
    const candidates: { name: string; address: string; isWifi: boolean; isVirtual: boolean; isEthernet: boolean }[] = [];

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
    const ranked: { name: string; address: string; isWifi: boolean; score: number }[] = [];

    for (const c of candidates) {
      let score = 0;
      if (c.isWifi) score += 100;
      else if (c.isEthernet && !c.isVirtual) score += 60;
      else if (c.isVirtual) score -= 80;

      if (c.address.startsWith('192.168.') && !c.isVirtual) score += 40;
      else if (c.address.startsWith('10.') && !c.isVirtual) score += 30;
      else if (c.address.startsWith('172.')) {
        // Docker / WSL subnet: penalize if real physical LAN is present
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

  /**
   * Auto-detect best active LAN IPv4 address (Wi-Fi preferred)
   */
  public getLocalIPv4(): string {
    const adapters = this.getNetworkAdapters();
    return adapters.length > 0 ? adapters[0].address : '127.0.0.1';
  }

  /**
   * Check if an active bridge server is already listening on the given port (e.g. started by Vite)
   */
  private async checkExistingBridge(port: number): Promise<boolean> {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/bridge-info`, {
        signal: AbortSignal.timeout(600),
      });
      if (res.ok) {
        const data = (await res.json()) as { running?: boolean; port?: number; lanIp?: string };
        if (data && data.running) {
          this.port = data.port || port;
          this.currentIp = data.lanIp || this.getLocalIPv4();
          this.isRunning = true;
          return true;
        }
      }
    } catch {
      // Not running bridge on this port
    }
    return false;
  }

  private listenOnAvailablePort(startPort: number = 3015): Promise<number> {
    const maxPort = startPort + 5; // 3015 to 3020

    return new Promise((resolve, reject) => {
      const tryPort = (port: number) => {
        if (port > maxPort) {
          reject(new Error(`All candidate ports in range ${startPort}-${maxPort} are currently in use.`));
          return;
        }

        const onError = (err: { code?: string }) => {
          this.server?.removeListener('listening', onListening);
          if (err.code === 'EADDRINUSE') {
            console.warn(`[WifiBridgeServer] Port ${port} in use, trying port ${port + 1}...`);
            tryPort(port + 1);
          } else {
            reject(err);
          }
        };

        const onListening = () => {
          this.server?.removeListener('error', onError);
          this.port = port;
          this.isRunning = true;
          console.log(`Audio Backend Ready on http://127.0.0.1:${port}`);
          resolve(port);
        };

        this.server?.once('error', onError);
        this.server?.once('listening', onListening);
        this.server?.listen(port, '0.0.0.0');
      };

      tryPort(startPort);
    });
  }

  public async setIp(newIp: string): Promise<WifiBridgeStatus> {
    this.currentIp = newIp;
    const lanUrl = `http://${this.currentIp}:${this.port}/phone`;
    try {
      this.qrDataUrl = await QRCode.toDataURL(lanUrl, {
        margin: 1,
        width: 280,
        color: {
          dark: '#06B6D4',
          light: '#0B0F19',
        },
      });
    } catch (err) {
      console.warn('Failed to generate QR code for new IP:', err);
    }

    this.notifyHostOfClientCount();
    return this.getStatus();
  }

  public async start(): Promise<WifiBridgeStatus> {
    if (this.isRunning && this.server) {
      return this.getStatus();
    }

    // Check if unified backend already runs the bridge on port 3005
    const on3005 = await this.checkExistingBridge(3005);
    if (on3005) {
      console.log(`[WifiBridgeServer] Connected to unified backend bridge on port ${this.port}`);
      return this.getStatus();
    }

    // Check if another process already started the bridge on port 3015
    const alreadyRunning = await this.checkExistingBridge(3015);
    if (alreadyRunning) {
      console.log(`Audio Backend Ready on http://127.0.0.1:${this.port}`);
      return this.getStatus();
    }

    this.currentIp = this.getLocalIPv4();

    // 1. Create HTTP Server to serve mobile receiver app & REST APIs
    this.server = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, HEAD');
      res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Authorization, Accept');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
      res.setHeader('Accept-Ranges', 'bytes');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

      // Fast <5ms health check endpoint
      if (url.pathname === '/api/health') {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(JSON.stringify({ ok: true, timestamp: Date.now() }));
        return;
      }

      // Forward /api/yt/* directly to YouTubeServer
      if (url.pathname.startsWith('/api/yt/')) {
        youTubeServer.handleRequest(req, res).catch((err) => {
          console.warn('[WifiBridgeServer] youTubeServer error:', err);
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: String(err) }));
          }
        });
        return;
      }

      if (url.pathname === '/api/bridge-info' || url.pathname === '/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            running: true,
            port: this.port,
            lanIp: this.currentIp,
            phoneUrl: `http://${this.currentIp}:${this.port}/phone`,
            connectedClients: this.speakerSockets.size,
            availableIps: this.getNetworkAdapters(),
          })
        );
      } else if (url.pathname === '/api/yt/status') {
        youtubeService.checkAvailability().then((status: unknown) => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(status));
        }).catch((err: unknown) => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ available: false, error: String(err) }));
        });
      } else if (url.pathname === '/api/yt/home') {
        const category = url.searchParams.get('category') || 'all';
        youtubeService.getHomeMixes(category).then((tracks: unknown) => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ tracks }));
        }).catch((err: unknown) => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: String(err) }));
        });
      } else if (url.pathname === '/api/yt/search') {
        const q = url.searchParams.get('q') || '';
        const limit = parseInt(url.searchParams.get('limit') || '20', 10);
        youtubeService.search(q, limit).then((tracks: unknown) => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ tracks }));
        }).catch((err: unknown) => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: String(err) }));
        });
      } else if (url.pathname === '/api/yt/related') {
        const id = url.searchParams.get('id') || '';
        const title = url.searchParams.get('title') || '';
        const channel = url.searchParams.get('channel') || '';
        youtubeService.getRelated(id, title, channel).then((tracks: unknown) => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ tracks }));
        }).catch((err: unknown) => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: String(err) }));
        });
      } else if (url.pathname === '/api/yt/audio') {
        const id = url.searchParams.get('id') || '';
        if (!id) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Missing video id parameter' }));
          return;
        }
        youtubeService.proxyAudioStream(id, req, res);
      } else if (url.pathname === '/api/yt/video-url') {
        const id = url.searchParams.get('id') || '';
        if (!id) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Missing video id parameter' }));
          return;
        }
        youtubeService.getVideoStreamUrl(id).then((videoUrl: unknown) => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ videoUrl }));
        }).catch((err: unknown) => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: String(err) }));
        });
      } else if (url.pathname === '/api/stems/status') {
        stemSeparationService.checkAvailability().then((status) => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(status));
        }).catch((err) => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ available: false, error: String(err) }));
        });
      } else if (url.pathname === '/api/stems/separate') {
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', async () => {
          try {
            const parsed = JSON.parse(body);
            const filePath = parsed.filePath;
            const trackId = parsed.trackId || `track_${Date.now()}`;
            if (!filePath) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'Missing filePath parameter' }));
              return;
            }
            const status = await stemSeparationService.startSeparation(filePath, trackId);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(status));
          } catch (e) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: String(e) }));
          }
        });
      } else if (url.pathname === '/api/stems/progress') {
        const trackId = url.searchParams.get('trackId') || '';
        const status = stemSeparationService.getStatus(trackId);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(status));
      } else if (url.pathname === '/api/stems/audio') {
        const trackId = url.searchParams.get('trackId') || '';
        const stem = (url.searchParams.get('stem') || 'vocals') as 'vocals' | 'drums' | 'bass' | 'other';
        const stemPath = stemSeparationService.getStemPath(trackId, stem);

        if (!stemPath || !fs.existsSync(stemPath)) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Stem audio file not found or not yet separated.' }));
          return;
        }

        const stat = fs.statSync(stemPath);
        const range = req.headers.range;

        if (range) {
          const parts = range.replace(/bytes=/, '').split('-');
          const start = parseInt(parts[0], 10);
          const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
          const chunksize = end - start + 1;
          const fileStream = fs.createReadStream(stemPath, { start, end });
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunksize,
            'Content-Type': 'audio/wav',
          });
          fileStream.pipe(res);
        } else {
          res.writeHead(200, {
            'Content-Length': stat.size,
            'Content-Type': 'audio/wav',
            'Accept-Ranges': 'bytes',
          });
          fs.createReadStream(stemPath).pipe(res);
        }
      } else if (url.pathname === '/api/set-ip') {
        const queryIp = url.searchParams.get('ip');
        if (queryIp) {
          this.setIp(queryIp).then((status) => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(status));
          });
          return;
        }

        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', async () => {
          try {
            const parsed = JSON.parse(body);
            if (parsed.ip) await this.setIp(parsed.ip);
          } catch {
            // ignore
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(this.getStatus()));
        });
      } else if (url.pathname === '/phone') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(this.getMobileReceiverHtml());
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
      }
    });

    // 2. Create WebSocket Server
    this.wss = new WebSocketServer({ server: this.server });
    this.wss.on('error', (err) => {
      console.warn('[WifiBridgeServer] WebSocketServer warning:', err);
    });

    this.wss.on('connection', (ws, req) => {
      const parsedUrl = new URL(req.url || '/', `http://localhost:${this.port}`);
      const role = parsedUrl.searchParams.get('role') || 'speaker';

      if (role === 'host') {
        this.hostSockets.add(ws);

        ws.on('message', (data, isBinary) => {
          if (isBinary) {
            // Forward binary audio PCM frame directly to all connected phones
            for (const client of this.speakerSockets) {
              if (client.readyState === WebSocket.OPEN) {
                client.send(data, { binary: true });
              }
            }
          } else {
            // Forward text/JSON (e.g. metadata/config) to all phones
            for (const client of this.speakerSockets) {
              if (client.readyState === WebSocket.OPEN) {
                client.send(data);
              }
            }
          }
        });

        ws.on('close', () => {
          this.hostSockets.delete(ws);
        });
      } else {
        // Phone speaker / remote role
        this.speakerSockets.add(ws);
        this.notifyHostOfClientCount();

        // 5-second ping heartbeat to prevent mobile Wi-Fi sleep
        const heartbeatTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.ping();
          } else {
            clearInterval(heartbeatTimer);
          }
        }, 5000);

        ws.on('message', (data) => {
          // Forward mobile remote commands back to host app
          for (const host of this.hostSockets) {
            if (host.readyState === WebSocket.OPEN) {
              host.send(data);
            }
          }
        });

        ws.on('close', () => {
          clearInterval(heartbeatTimer);
          this.speakerSockets.delete(ws);
          this.notifyHostOfClientCount();
        });
      }
    });

    const activePort = await this.listenOnAvailablePort(3015);
    const lanUrl = `http://${this.currentIp}:${activePort}/phone`;

    try {
      this.qrDataUrl = await QRCode.toDataURL(lanUrl, {
        margin: 1,
        width: 280,
        color: {
          dark: '#06B6D4',
          light: '#0B0F19',
        },
      });
    } catch (err) {
      console.warn('Failed to generate QR code:', err);
      this.qrDataUrl = '';
    }

    console.log(`[WifiBridgeServer] Successfully listening on 0.0.0.0:${activePort} (LAN: ${lanUrl})`);
    return this.getStatus();
  }

  public stop(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.isRunning || !this.server) {
        this.isRunning = false;
        resolve();
        return;
      }

      for (const s of this.hostSockets) {
        try { s.close(); } catch { /* ignore */ }
      }
      for (const s of this.speakerSockets) {
        try { s.close(); } catch { /* ignore */ }
      }
      this.hostSockets.clear();
      this.speakerSockets.clear();

      if (this.wss) {
        this.wss.close();
        this.wss = null;
      }

      this.server.close(() => {
        this.isRunning = false;
        this.server = null;
        console.log('[WifiBridgeServer] Stopped cleanly');
        resolve();
      });
    });
  }

  private notifyHostOfClientCount() {
    const payload = JSON.stringify({
      type: 'client-count',
      count: this.speakerSockets.size,
    });
    for (const host of this.hostSockets) {
      if (host.readyState === WebSocket.OPEN) {
        host.send(payload);
      }
    }
  }

  public getStatus(): WifiBridgeStatus {
    const lanUrl = `http://${this.currentIp}:${this.port}/phone`;
    return {
      running: this.isRunning,
      lanUrl,
      ip: this.currentIp,
      port: this.port,
      qrDataUrl: this.qrDataUrl,
      connectedClients: this.speakerSockets.size,
      availableIps: this.getNetworkAdapters(),
    };
  }

  /**
   * Generates self-contained Mobile Receiver Web Application
   * Fully compatible with HTTP & HTTPS, Android Chrome, and iOS Safari.
   */
  private getMobileReceiverHtml(): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="theme-color" content="#0B0F19">
  <title>Spatial Room Studio — Wireless Speaker Bridge</title>
  <style>
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; margin: 0; padding: 0; }
    body {
      background-color: #0B0F19;
      color: #E2E8F0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace, sans-serif;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      user-select: none;
      overflow-x: hidden;
      padding-bottom: env(safe-area-inset-bottom);
    }
    header {
      padding: 16px;
      border-bottom: 1px solid rgba(255,255,255,0.1);
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: rgba(15, 23, 42, 0.85);
      backdrop-filter: blur(12px);
      position: sticky;
      top: 0;
      z-index: 50;
    }
    .brand { display: flex; align-items: center; gap: 10px; }
    .logo-badge {
      width: 34px; height: 34px; border-radius: 9px;
      background: #06B6D4; color: #0B0F19; font-weight: 900;
      display: flex; align-items: center; justify-content: center; font-size: 18px;
    }
    .title-group h1 { font-size: 13px; font-weight: 800; letter-spacing: 0.05em; color: #fff; }
    .title-group p { font-size: 10px; color: #94A3B8; }
    .status-pill {
      font-size: 10px; font-weight: 700; padding: 4px 10px; border-radius: 9999px;
      border: 1px solid rgba(255,255,255,0.1); text-transform: uppercase;
    }
    .status-online { background: rgba(16,185,129,0.2); color: #34D399; border-color: rgba(16,185,129,0.4); }
    .status-offline { background: rgba(239,68,68,0.2); color: #F87171; border-color: rgba(239,68,68,0.4); }

    .tabs {
      display: flex; border-bottom: 1px solid rgba(255,255,255,0.1);
      background: #0D1424;
    }
    .tab-btn {
      flex: 1; padding: 12px; font-size: 11px; font-weight: 800; text-transform: uppercase;
      letter-spacing: 0.08em; background: transparent; border: none; color: #64748B;
      cursor: pointer; text-align: center; border-bottom: 2px solid transparent;
    }
    .tab-btn.active { color: #06B6D4; border-bottom-color: #06B6D4; background: rgba(6,182,212,0.06); }

    .tab-content { padding: 18px; flex: 1; display: none; }
    .tab-content.active { display: block; }

    .card {
      background: rgba(30, 41, 59, 0.45); border: 1px solid rgba(255,255,255,0.08);
      border-radius: 16px; padding: 16px; margin-bottom: 16px;
    }

    .play-btn {
      width: 100%; padding: 18px; border-radius: 16px; border: none;
      background: #06B6D4; color: #0B0F19; font-size: 14px; font-weight: 900;
      letter-spacing: 0.05em; text-transform: uppercase; cursor: pointer;
      display: flex; align-items: center; justify-content: center; gap: 8px;
      box-shadow: 0 4px 20px rgba(6,182,212,0.35); margin-bottom: 14px;
    }
    .play-btn:active { transform: scale(0.98); }
    .play-btn.playing {
      background: rgba(239,68,68,0.2); color: #F87171; border: 1px solid rgba(239,68,68,0.4);
      box-shadow: 0 0 20px rgba(239,68,68,0.2);
    }

    .test-tone-btn {
      width: 100%; padding: 12px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.15);
      background: rgba(15,23,42,0.8); color: #E2E8F0; font-size: 12px; font-weight: 700;
      cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px;
      margin-bottom: 16px;
    }
    .test-tone-btn:active { background: rgba(6,182,212,0.15); border-color: #06B6D4; color: #06B6D4; }

    /* VU Meter */
    .meter-container { display: flex; flex-direction: column; gap: 8px; margin: 12px 0; }
    .meter-row { display: flex; align-items: center; gap: 10px; font-size: 10px; font-weight: 700; color: #94A3B8; }
    .meter-bar-bg { flex: 1; height: 10px; background: #0F172A; border-radius: 5px; overflow: hidden; }
    .meter-bar-fill { height: 100%; width: 0%; border-radius: 5px; transition: width 0.06s ease; background: #10B981; }

    /* Pocket OLED Blackout */
    #blackout-overlay {
      position: fixed; inset: 0; background: #000000; z-index: 9999;
      display: none; align-items: center; justify-content: center; flex-direction: column;
    }
    #blackout-overlay.active { display: flex; }
    .blackout-hint { color: rgba(255,255,255,0.25); font-size: 12px; font-weight: 700; text-align: center; }

    /* Remote Tab */
    .track-title { font-size: 15px; font-weight: 800; color: #fff; margin-bottom: 2px; }
    .track-artist { font-size: 12px; color: #94A3B8; margin-bottom: 12px; }
    .remote-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin-top: 10px; }
    .ctrl-btn {
      padding: 14px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.1);
      background: #0F172A; color: #fff; font-size: 12px; font-weight: 700;
      cursor: pointer; text-align: center;
    }
    .ctrl-btn:active { background: #1E293B; }
    .slider-row { margin-top: 12px; }
    .slider-row label { display: flex; justify-content: space-between; font-size: 11px; font-weight: 700; color: #94A3B8; margin-bottom: 6px; }
    input[type=range] { width: 100%; height: 6px; border-radius: 3px; accent-color: #06B6D4; }

    .preset-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
    .preset-btn {
      padding: 10px; border-radius: 10px; font-size: 10px; font-weight: 800; text-transform: uppercase;
      background: #0F172A; border: 1px solid rgba(255,255,255,0.1); color: #94A3B8; cursor: pointer;
    }
    .preset-btn.active { border-color: #06B6D4; color: #06B6D4; background: rgba(6,182,212,0.1); }

    .notice-box {
      font-size: 10.5px; color: #94A3B8; line-height: 1.45; padding: 10px;
      border-radius: 10px; background: rgba(15,23,42,0.5); border: 1px solid rgba(255,255,255,0.06);
      margin-top: 10px;
    }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="logo-badge">S</div>
      <div class="title-group">
        <h1>SPATIAL PHONE BRIDGE</h1>
        <p>Lossless Stereo Wi-Fi Speaker</p>
      </div>
    </div>
    <div id="conn-status" class="status-pill status-offline">Connecting...</div>
  </header>

  <div class="tabs">
    <button class="tab-btn active" onclick="switchTab('speaker')">Speaker Output</button>
    <button class="tab-btn" onclick="switchTab('remote')">PC Remote</button>
  </div>

  <!-- SPEAKER TAB -->
  <div id="tab-speaker" class="tab-content active">
    <button id="main-play-btn" class="play-btn" onclick="toggleAudioPlayback()">
      <span id="play-btn-icon">▶</span>
      <span id="play-btn-text">Tap to Connect & Play</span>
    </button>

    <button class="test-tone-btn" onclick="playTestTone()">
      <span>🔊</span>
      <span>Test Phone Speaker (Check Volume & Mute)</span>
    </button>

    <div class="card">
      <div style="display:flex; justify-content:space-between; font-size:11px; font-weight:700; margin-bottom:8px;">
        <span style="color:#94A3B8;">STEREO AUDIO OUTPUT</span>
        <span id="audio-spec" style="color:#06B6D4;">PCM 512 frames (~10.6ms)</span>
      </div>

      <div class="meter-container">
        <div class="meter-row">
          <span>L</span>
          <div class="meter-bar-bg"><div id="vu-l" class="meter-bar-fill"></div></div>
        </div>
        <div class="meter-row">
          <span>R</span>
          <div class="meter-bar-bg"><div id="vu-r" class="meter-bar-fill"></div></div>
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; font-size:10px; color:#64748B; margin-top:8px;">
        <span id="engine-type">Engine: Initializing...</span>
        <span id="packet-stat">Packets: 0 (0 KB)</span>
      </div>
    </div>

    <div class="card">
      <div class="slider-row">
        <label>
          <span>JITTER BUFFER DELAY</span>
          <span id="jitter-val" style="color:#06B6D4;">45 ms</span>
        </label>
        <input type="range" id="jitter-slider" min="25" max="150" value="45" step="5" oninput="updateJitter(this.value)">
      </div>
      <div class="notice-box">
        Smoothing buffer against Wi-Fi micro-jitter. Lower (25–45ms) = tightest sync with PC; higher = drop-free wireless stability.
      </div>
    </div>

    <div class="notice-box" style="margin-bottom:14px;">
      💡 <strong>iOS / iPhone Notice:</strong> Ensure the physical Silent/Vibrate switch on the side of your iPhone is set to <strong>Ring</strong>, and Media Volume is turned up.
    </div>

    <button onclick="enterBlackout()" class="ctrl-btn" style="width:100%; background:#000; border:1px solid rgba(255,255,255,0.2); color:#94A3B8;">
      🌙 Pocket OLED Blackout Mode
    </button>
  </div>

  <!-- REMOTE TAB -->
  <div id="tab-remote" class="tab-content">
    <div class="card">
      <div id="rem-title" class="track-title">Studio Master Output</div>
      <div id="rem-artist" class="track-artist">Live System Audio / Media</div>

      <div class="remote-grid">
        <button class="ctrl-btn" onclick="sendCmd('prev')">⏮ Prev</button>
        <button class="ctrl-btn" id="rem-play-btn" onclick="sendCmd('toggle')">⏯ Play/Pause</button>
        <button class="ctrl-btn" onclick="sendCmd('next')">⏭ Next</button>
      </div>

      <div class="slider-row" style="margin-top:16px;">
        <label>
          <span>PC MASTER VOLUME</span>
          <span id="rem-vol-val">100%</span>
        </label>
        <input type="range" min="0" max="1.5" step="0.02" value="1.0" oninput="sendVol(this.value)">
      </div>
    </div>

    <div class="card">
      <div style="font-size:11px; font-weight:800; color:#94A3B8; text-transform:uppercase;">Master Studio Preset</div>
      <div class="preset-btns">
        <button class="preset-btn" onclick="sendPreset('BALANCED')">Balanced</button>
        <button class="preset-btn" onclick="sendPreset('DEEP BASS')">Deep Bass</button>
        <button class="preset-btn" onclick="sendPreset('SPATIAL MUSIC')">Spatial</button>
        <button class="preset-btn" onclick="sendPreset('CINEMA')">Cinema</button>
        <button class="preset-btn" onclick="sendPreset('VOCAL')">Vocal</button>
      </div>
    </div>
  </div>

  <!-- POCKET BLACKOUT OVERLAY -->
  <div id="blackout-overlay" onclick="handleBlackoutTap()">
    <div class="blackout-hint">
      POCKET OLED BLACKOUT ACTIVE<br>
      <span style="font-size:10px; opacity:0.6;">Double tap anywhere to exit</span>
    </div>
  </div>

  <!-- Silent background keep-alive audio element for iOS Safari & Android screen-off lock -->
  <audio id="keepalive-audio" loop playsinline preload="auto"></audio>

  <script>
    let ws = null;
    let audioCtx = null;
    let isPlaying = false;
    let targetJitterMs = 45;
    let hostSampleRate = 48000;
    let lastTapTime = 0;
    let wakeLock = null;
    let totalPackets = 0;
    let totalBytes = 0;

    // Dual-Engine Audio State
    let useScriptProcessor = true; // Default to ScriptProcessorNode: 100% reliable on plain HTTP
    let scriptNode = null;
    let workletNode = null;

    // High-performance Ring Buffer for ScriptProcessor pipeline
    const RING_CAP = 192000; // ~4 seconds buffer
    const ringL = new Float32Array(RING_CAP);
    const ringR = new Float32Array(RING_CAP);
    let writePtr = 0;
    let readPtr = 0;
    let occupancy = 0;
    let targetJitterFrames = 2160;

    // 1-second silent WAV Blob to keep iOS Safari audio thread active when screen locks
    function generateSilentWavUrl() {
      const sampleRate = 8000;
      const numSamples = sampleRate;
      const buffer = new ArrayBuffer(44 + numSamples);
      const view = new DataView(buffer);

      function writeStr(offset, str) { for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i)); }
      writeStr(0, 'RIFF'); view.setUint32(4, 36 + numSamples, true); writeStr(8, 'WAVE');
      writeStr(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate, true); view.setUint16(32, 1, true);
      view.setUint16(34, 8, true); writeStr(36, 'data'); view.setUint32(40, numSamples, true);
      for (let i = 0; i < numSamples; i++) view.setUint8(44 + i, 128); // 8-bit silent center

      return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
    }

    function getOrCreateAudioContext() {
      if (!audioCtx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AudioCtx({ latencyHint: 'interactive' });
        targetJitterFrames = Math.floor((targetJitterMs / 1000) * audioCtx.sampleRate);
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
      return audioCtx;
    }

    // Instant Speaker Tone Test (Dual pleasant chime at 587Hz -> 880Hz)
    function playTestTone() {
      const ctx = getOrCreateAudioContext();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now); // D5
      osc.frequency.setValueAtTime(880.00, now + 0.14); // A5

      gain.gain.setValueAtTime(0.35, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.5);

      const statusEl = document.getElementById('engine-type');
      if (statusEl) statusEl.textContent = 'Speaker Test: Tone Generated';
    }

    async function initAudioEngine() {
      const ctx = getOrCreateAudioContext();

      if (navigator.audioSession) {
        try { navigator.audioSession.type = 'playback'; } catch(e){}
      }

      // Check if AudioWorklet is available and in secure context
      let workletSupported = false;
      if (window.isSecureContext && ctx.audioWorklet && typeof ctx.audioWorklet.addModule === 'function') {
        try {
          const workletCode = \`
            class RingBufferSpeakerProcessor extends AudioWorkletProcessor {
              constructor() {
                super();
                this.capacity = 192000;
                this.bufferL = new Float32Array(this.capacity);
                this.bufferR = new Float32Array(this.capacity);
                this.writePtr = 0;
                this.readPtr = 0;
                this.occupancy = 0;
                this.targetLatencyFrames = Math.floor((45 / 1000) * sampleRate);
                this.hostSampleRate = 48000;
                this.phoneSampleRate = sampleRate;

                this.port.onmessage = (e) => {
                  const msg = e.data;
                  if (msg.type === 'pcm') {
                    const int16 = msg.int16;
                    const numStereo = int16.length / 2;
                    const ratio = this.hostSampleRate / this.phoneSampleRate;

                    if (Math.abs(ratio - 1.0) < 0.005) {
                      for (let i = 0; i < numStereo; i++) {
                        this.bufferL[this.writePtr] = int16[i * 2] / 32768.0;
                        this.bufferR[this.writePtr] = int16[i * 2 + 1] / 32768.0;
                        this.writePtr = (this.writePtr + 1) % this.capacity;
                        this.occupancy++;
                      }
                    } else {
                      // High-precision linear interpolation resampling
                      const outFrames = Math.floor(numStereo / ratio);
                      for (let i = 0; i < outFrames; i++) {
                        const srcPos = i * ratio;
                        const idx0 = Math.floor(srcPos);
                        const idx1 = Math.min(numStereo - 1, idx0 + 1);
                        const frac = srcPos - idx0;

                        const l = (int16[idx0 * 2] * (1 - frac) + int16[idx1 * 2] * frac) / 32768.0;
                        const r = (int16[idx0 * 2 + 1] * (1 - frac) + int16[idx1 * 2 + 1] * frac) / 32768.0;

                        this.bufferL[this.writePtr] = l;
                        this.bufferR[this.writePtr] = r;
                        this.writePtr = (this.writePtr + 1) % this.capacity;
                        this.occupancy++;
                      }
                    }

                    // Smooth anti-drift: subtle catch-up without harsh clicks
                    if (this.occupancy > this.targetLatencyFrames + 1200) {
                      const excess = Math.min(64, this.occupancy - this.targetLatencyFrames);
                      this.readPtr = (this.readPtr + excess) % this.capacity;
                      this.occupancy -= excess;
                    }
                  } else if (msg.type === 'jitter') {
                    this.targetLatencyFrames = Math.floor((msg.ms / 1000) * this.phoneSampleRate);
                  } else if (msg.type === 'config') {
                    if (msg.sampleRate) this.hostSampleRate = msg.sampleRate;
                  }
                };
              }

              process(inputs, outputs) {
                const outL = outputs[0][0];
                const outR = outputs[0][1];
                if (!outL || !outR) return true;
                const blockSize = outL.length;

                if (this.occupancy < this.targetLatencyFrames) {
                  outL.fill(0); outR.fill(0);
                  return true;
                }

                let sumL = 0, sumR = 0;
                for (let i = 0; i < blockSize; i++) {
                  if (this.occupancy > 0) {
                    const l = this.bufferL[this.readPtr];
                    const r = this.bufferR[this.readPtr];
                    outL[i] = l; outR[i] = r;
                    sumL += l * l; sumR += r * r;
                    this.readPtr = (this.readPtr + 1) % this.capacity;
                    this.occupancy--;
                  } else {
                    outL[i] = 0; outR[i] = 0;
                  }
                }
                if (Math.random() < 0.05) {
                  this.port.postMessage({ type: 'vu', rmsL: Math.sqrt(sumL / blockSize), rmsR: Math.sqrt(sumR / blockSize) });
                }
                return true;
              }
            }
            registerProcessor('ring-buffer-speaker-processor', RingBufferSpeakerProcessor);
          \`;

          const blob = new Blob([workletCode], { type: 'application/javascript' });
          const blobUrl = URL.createObjectURL(blob);
          await ctx.audioWorklet.addModule(blobUrl);

          workletNode = new AudioWorkletNode(ctx, 'ring-buffer-speaker-processor', {
            numberOfInputs: 0,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          });

          workletNode.port.onmessage = (e) => {
            if (e.data.type === 'vu') {
              updateVuBars(e.data.rmsL, e.data.rmsR);
            }
          };

          workletNode.connect(ctx.destination);
          workletSupported = true;
          useScriptProcessor = false;
          document.getElementById('engine-type').textContent = 'Engine: AudioWorklet';
        } catch(e) {
          console.warn('AudioWorklet unavailable, falling back to ScriptProcessor:', e);
          workletSupported = false;
        }
      }

      // Universal ScriptProcessorNode Fallback (Works on ALL mobile browsers over plain HTTP)
      if (!workletSupported) {
        useScriptProcessor = true;
        document.getElementById('engine-type').textContent = 'Engine: ScriptProcessor (HTTP Safe)';

        if (!scriptNode) {
          scriptNode = ctx.createScriptProcessor(1024, 0, 2);
          scriptNode.onaudioprocess = (e) => {
            if (!isPlaying) {
              e.outputBuffer.getChannelData(0).fill(0);
              e.outputBuffer.getChannelData(1).fill(0);
              return;
            }

            const outL = e.outputBuffer.getChannelData(0);
            const outR = e.outputBuffer.numberOfChannels > 1 ? e.outputBuffer.getChannelData(1) : outL;
            const len = outL.length;

            if (occupancy < targetJitterFrames) {
              outL.fill(0);
              outR.fill(0);
              return;
            }

            let sumL = 0;
            let sumR = 0;

            for (let i = 0; i < len; i++) {
              if (occupancy > 0) {
                const l = ringL[readPtr];
                const r = ringR[readPtr];
                outL[i] = l;
                outR[i] = r;
                sumL += l * l;
                sumR += r * r;
                readPtr = (readPtr + 1) % RING_CAP;
                occupancy--;
              } else {
                outL[i] = 0;
                outR[i] = 0;
              }
            }

            if (Math.random() < 0.15) {
              updateVuBars(Math.sqrt(sumL / len), Math.sqrt(sumR / len));
            }
          };

          scriptNode.connect(ctx.destination);
        }
      }

      // Start looping silent keepalive audio so iOS/Android keeps audio session open
      const silentAudio = document.getElementById('keepalive-audio');
      silentAudio.src = generateSilentWavUrl();
      silentAudio.volume = 0.01;
      silentAudio.play().catch(() => {});

      // Register MediaSession lock-screen controls
      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: 'Spatial Room Studio — Phone Speaker',
          artist: 'Lossless Stereo Wi-Fi Stream',
          album: 'Room Acoustics Studio',
        });
        navigator.mediaSession.setActionHandler('play', () => sendCmd('play'));
        navigator.mediaSession.setActionHandler('pause', () => sendCmd('pause'));
        navigator.mediaSession.setActionHandler('previoustrack', () => sendCmd('prev'));
        navigator.mediaSession.setActionHandler('nexttrack', () => sendCmd('next'));
      }
    }

    function pushPcmToBuffer(int16) {
      if (!useScriptProcessor) {
        if (workletNode) {
          workletNode.port.postMessage({ type: 'pcm', int16 }, [int16.buffer]);
        }
        return;
      }

      // ScriptProcessor direct ring buffer insertion
      const numFrames = int16.length / 2;
      const ratio = hostSampleRate / (audioCtx ? audioCtx.sampleRate : 48000);

      if (Math.abs(ratio - 1.0) < 0.005) {
        for (let i = 0; i < numFrames; i++) {
          ringL[writePtr] = int16[i * 2] / 32768.0;
          ringR[writePtr] = int16[i * 2 + 1] / 32768.0;
          writePtr = (writePtr + 1) % RING_CAP;
          occupancy++;
        }
      } else {
        const outFrames = Math.floor(numFrames / ratio);
        for (let i = 0; i < outFrames; i++) {
          const srcPos = i * ratio;
          const idx0 = Math.floor(srcPos);
          const idx1 = Math.min(numFrames - 1, idx0 + 1);
          const frac = srcPos - idx0;

          const l = (int16[idx0 * 2] * (1 - frac) + int16[idx1 * 2] * frac) / 32768.0;
          const r = (int16[idx0 * 2 + 1] * (1 - frac) + int16[idx1 * 2 + 1] * frac) / 32768.0;

          ringL[writePtr] = l;
          ringR[writePtr] = r;
          writePtr = (writePtr + 1) % RING_CAP;
          occupancy++;
        }
      }

      // Anti-drift check
      if (occupancy > targetJitterFrames + 3000) {
        const excess = Math.min(256, occupancy - targetJitterFrames);
        readPtr = (readPtr + excess) % RING_CAP;
        occupancy -= excess;
      }
    }

    function connectWebSocket() {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = protocol + '//' + window.location.host + '/?role=speaker';
      ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';

      ws.onopen = () => {
        const pill = document.getElementById('conn-status');
        pill.textContent = 'ONLINE';
        pill.className = 'status-pill status-online';
      };

      ws.onmessage = (event) => {
        if (event.data instanceof ArrayBuffer) {
          totalPackets++;
          totalBytes += event.data.byteLength;
          if (totalPackets % 20 === 0) {
            const kb = Math.round(totalBytes / 1024);
            document.getElementById('packet-stat').textContent = 'Packets: ' + totalPackets.toLocaleString() + ' (' + kb + ' KB)';
          }

          const int16 = new Int16Array(event.data);
          pushPcmToBuffer(int16);
        } else {
          try {
            const data = JSON.parse(event.data);
            if (data.type === 'config') {
              hostSampleRate = data.sampleRate || 48000;
              document.getElementById('audio-spec').textContent = 'PCM ' + (hostSampleRate / 1000).toFixed(1) + 'kHz / 16-bit';
              if (workletNode) workletNode.port.postMessage(data);
            } else if (data.type === 'track-info') {
              if (data.title) document.getElementById('rem-title').textContent = data.title;
              if (data.artist) document.getElementById('rem-artist').textContent = data.artist;
            }
          } catch(e){}
        }
      };

      ws.onclose = () => {
        const pill = document.getElementById('conn-status');
        pill.textContent = 'RECONNECTING...';
        pill.className = 'status-pill status-offline';
        setTimeout(connectWebSocket, 1500);
      };
    }

    async function toggleAudioPlayback() {
      const btn = document.getElementById('main-play-btn');
      const icon = document.getElementById('play-btn-icon');
      const text = document.getElementById('play-btn-text');

      const ctx = getOrCreateAudioContext();

      if (!scriptNode && !workletNode) {
        await initAudioEngine();
      }

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      isPlaying = !isPlaying;

      if (isPlaying) {
        btn.classList.add('playing');
        icon.textContent = '■';
        text.textContent = 'Stop Speaker Playback';
      } else {
        btn.classList.remove('playing');
        icon.textContent = '▶';
        text.textContent = 'Tap to Connect & Play';
      }
    }

    function updateVuBars(l, r) {
      document.getElementById('vu-l').style.width = Math.min(100, Math.round(l * 180)) + '%';
      document.getElementById('vu-r').style.width = Math.min(100, Math.round(r * 180)) + '%';
    }

    function updateJitter(val) {
      targetJitterMs = parseInt(val, 10);
      document.getElementById('jitter-val').textContent = val + ' ms';
      if (audioCtx) {
        targetJitterFrames = Math.floor((targetJitterMs / 1000) * audioCtx.sampleRate);
      }
      if (workletNode) {
        workletNode.port.postMessage({ type: 'jitter', ms: targetJitterMs });
      }
    }

    function switchTab(name) {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));

      if (name === 'speaker') {
        document.querySelectorAll('.tab-btn')[0].classList.add('active');
        document.getElementById('tab-speaker').classList.add('active');
      } else {
        document.querySelectorAll('.tab-btn')[1].classList.add('active');
        document.getElementById('tab-remote').classList.add('active');
      }
    }

    function sendCmd(action) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'command', action }));
      }
    }

    function sendVol(val) {
      document.getElementById('rem-vol-val').textContent = Math.round(val * 100) + '%';
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'command', action: 'volume', value: parseFloat(val) }));
      }
    }

    function sendPreset(preset) {
      document.querySelectorAll('.preset-btn').forEach(b => {
        b.classList.toggle('active', b.textContent === preset);
      });
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'command', action: 'preset', value: preset }));
      }
    }

    // OLED Blackout Mode
    async function enterBlackout() {
      document.getElementById('blackout-overlay').classList.add('active');
      try {
        if ('wakeLock' in navigator) {
          wakeLock = await navigator.wakeLock.request('screen');
        }
      } catch(e){}
    }

    function handleBlackoutTap() {
      const now = Date.now();
      if (now - lastTapTime < 350) {
        document.getElementById('blackout-overlay').classList.remove('active');
        if (wakeLock) {
          wakeLock.release().catch(()=>{});
          wakeLock = null;
        }
      }
      lastTapTime = now;
    }

    // Connect immediately on load
    connectWebSocket();
  </script>
</body>
</html>`;
  }
}

export const wifiBridgeServer = WifiBridgeServer.getInstance();
