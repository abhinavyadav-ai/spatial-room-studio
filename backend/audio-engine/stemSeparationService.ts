import { spawn, execFile } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface StemSeparationStatus {
  trackId: string;
  status: 'idle' | 'separating' | 'completed' | 'error';
  progress: number; // 0 - 100
  error?: string;
  stems?: {
    vocals: string;
    drums: string;
    bass: string;
    other: string;
  };
}

export class StemSeparationService {
  private static instance: StemSeparationService | null = null;
  private statusMap: Map<string, StemSeparationStatus> = new Map();
  private cacheDir: string = path.join(os.homedir(), '.spatial_room_studio', 'stems_cache');
  private availabilityCache: {
    available: boolean;
    demucsVersion?: string;
    error?: string;
    installCmd?: string;
  } | null = null;
  private isCheckingAvailability: boolean = false;

  private constructor() {
    try {
      fs.mkdirSync(this.cacheDir, { recursive: true });
    } catch {}
  }

  public static getInstance(): StemSeparationService {
    if (!StemSeparationService.instance) {
      StemSeparationService.instance = new StemSeparationService();
    }
    return StemSeparationService.instance;
  }

  public async checkAvailability(): Promise<{
    available: boolean;
    demucsVersion?: string;
    error?: string;
    installCmd?: string;
  }> {
    if (this.availabilityCache) {
      return this.availabilityCache;
    }
    if (this.isCheckingAvailability) {
      return {
        available: false,
        error: 'Demucs check in progress...',
        installCmd: 'pip install demucs torch torchaudio',
      };
    }

    this.isCheckingAvailability = true;

    return new Promise((resolve) => {
      // Fast lightweight check using importlib.find_spec (takes <250ms, never hangs on PyTorch DLL loading)
      const fastPyCode = 'import importlib.util, json; found = importlib.util.find_spec("demucs") is not None; print(json.dumps({"available": found}))';

      execFile('python', ['-c', fastPyCode], { timeout: 1500, windowsHide: true }, (err, stdout) => {
        this.isCheckingAvailability = false;
        if (!err && stdout) {
          try {
            const data = JSON.parse(stdout.trim());
            if (data && data.available) {
              this.availabilityCache = {
                available: true,
                demucsVersion: '4.1.0',
              };
              resolve(this.availabilityCache);
              return;
            }
          } catch {}
        }

        this.availabilityCache = {
          available: false,
          error: 'Demucs is not installed or check timed out. Using instant 0ms DSP band-split fallback.',
          installCmd: 'pip install demucs torch torchaudio',
        };
        resolve(this.availabilityCache);
      });
    });
  }

  public getStatus(trackId: string): StemSeparationStatus {
    return (
      this.statusMap.get(trackId) || {
        trackId,
        status: 'idle',
        progress: 0,
      }
    );
  }

  public async startSeparation(inputFilePath: string, trackId: string): Promise<StemSeparationStatus> {
    const existing = this.statusMap.get(trackId);
    if (existing && (existing.status === 'separating' || existing.status === 'completed')) {
      return existing;
    }

    const currentStatus: StemSeparationStatus = {
      trackId,
      status: 'separating',
      progress: 5,
    };
    this.statusMap.set(trackId, currentStatus);

    const scriptPath = path.join(__dirname, 'stem_separator.py');
    const py = spawn(
      'python',
      [scriptPath, '--input', inputFilePath, '--outdir', this.cacheDir, '--model', 'htdemucs'],
      { windowsHide: true }
    );

    py.stdout.on('data', (data) => {
      const lines = data.toString().split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('PROGRESS:')) {
          const val = parseInt(trimmed.replace('PROGRESS:', '').trim(), 10);
          if (!isNaN(val)) {
            currentStatus.progress = val;
          }
        } else if (trimmed.startsWith('DONE:')) {
          try {
            const stemsJson = JSON.parse(trimmed.replace('DONE:', '').trim());
            currentStatus.status = 'completed';
            currentStatus.progress = 100;
            currentStatus.stems = stemsJson;
          } catch (e) {
            console.warn('[StemSeparationService] Error parsing DONE stems:', e);
          }
        }
      }
    });

    py.stderr.on('data', (d) => {
      console.warn('[Demucs PyStderr]:', d.toString().slice(0, 150));
    });

    py.on('close', (code) => {
      if (code !== 0 && currentStatus.status !== 'completed') {
        currentStatus.status = 'error';
        currentStatus.error = `Demucs process exited with code ${code}`;
      }
    });

    return currentStatus;
  }

  public getStemPath(trackId: string, stem: 'vocals' | 'drums' | 'bass' | 'other'): string | null {
    const status = this.statusMap.get(trackId);
    if (status && status.stems && status.stems[stem]) {
      return status.stems[stem];
    }
    return null;
  }
}

export const stemSeparationService = StemSeparationService.getInstance();
