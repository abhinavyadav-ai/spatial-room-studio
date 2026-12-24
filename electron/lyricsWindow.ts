import { BrowserWindow, screen, ipcMain } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class LyricsWindowManager {
  private static instance: LyricsWindowManager | null = null;
  private lyricsWindow: BrowserWindow | null = null;
  private isLocked: boolean = false;
  private opacity: number = 0.95;

  private constructor() {}

  public static getInstance(): LyricsWindowManager {
    if (!LyricsWindowManager.instance) {
      LyricsWindowManager.instance = new LyricsWindowManager();
    }
    return LyricsWindowManager.instance;
  }

  public isOpen(): boolean {
    return this.lyricsWindow !== null && !this.lyricsWindow.isDestroyed();
  }

  public toggle(devServerUrl?: string): boolean {
    if (this.isOpen()) {
      this.close();
      return false;
    } else {
      this.create(devServerUrl);
      return true;
    }
  }

  public create(devServerUrl?: string): void {
    if (this.isOpen()) {
      this.lyricsWindow?.show();
      this.lyricsWindow?.focus();
      return;
    }

    const primaryDisplay = screen.getPrimaryDisplay();
    const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;

    const windowWidth = 640;
    const windowHeight = 105;
    const posX = Math.round((screenWidth - windowWidth) / 2);
    const posY = Math.round(screenHeight - windowHeight - 40);

    this.lyricsWindow = new BrowserWindow({
      width: windowWidth,
      height: windowHeight,
      x: posX,
      y: posY,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: true,
      hasShadow: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        backgroundThrottling: false,
      },
    });

    this.lyricsWindow.setOpacity(this.opacity);
    this.lyricsWindow.setAlwaysOnTop(true, 'screen-saver');

    const targetUrl = devServerUrl
      ? `${devServerUrl}#/floating-lyrics`
      : `file://${path.join(__dirname, '../dist/index.html')}#/floating-lyrics`;

    this.lyricsWindow.loadURL(targetUrl);

    this.lyricsWindow.on('closed', () => {
      this.lyricsWindow = null;
      this.isLocked = false;
    });
  }

  public setLocked(locked: boolean): void {
    this.isLocked = locked;
    if (this.isOpen()) {
      // Ignore mouse events on window body so clicks pass directly through to games/code editors
      this.lyricsWindow?.setIgnoreMouseEvents(locked, { forward: true });
    }
  }

  public setOpacity(opacity: number): void {
    this.opacity = Math.max(0.3, Math.min(1.0, opacity));
    if (this.isOpen()) {
      this.lyricsWindow?.setOpacity(this.opacity);
    }
  }

  public updateData(data: {
    currentLine: string;
    nextLine: string;
    trackTitle: string;
    artistName: string;
    hasLyrics: boolean;
  }): void {
    if (this.isOpen()) {
      this.lyricsWindow?.webContents.send('lyrics:sync', data);
    }
  }

  public close(): void {
    if (this.isOpen()) {
      try {
        this.lyricsWindow?.close();
      } catch {
        // ignore
      }
      this.lyricsWindow = null;
    }
  }
}

export const lyricsWindowManager = LyricsWindowManager.getInstance();
