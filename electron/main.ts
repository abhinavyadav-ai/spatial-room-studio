import { app, BrowserWindow, ipcMain, session, desktopCapturer, Tray, Menu, nativeImage, powerSaveBlocker, globalShortcut } from 'electron';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import net from 'node:net';
import { spawn, execFile, execFileSync, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WindowsAudioHelper } from '../backend/audio-engine/windowsAudioHelper';
import { wifiBridgeServer } from '../backend/device-manager/wifiBridgeServer';
import { lyricsWindowManager } from './lyricsWindow';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Single Instance Lock: Prevent multiple background instances from clashing over audio ports
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  console.warn('Another instance of Spatial Room Studio is already running. Exiting...');
  app.quit();
  process.exit(0);
}

// Global process error handlers to prevent abrupt fatal modal dialogs on background socket aborts
process.on('uncaughtException', (err) => {
  console.error('[Electron Main UncaughtException]', err);
});
process.on('unhandledRejection', (reason) => {
  console.warn('[Electron Main UnhandledRejection]', reason);
});

// Audio and zero background throttling switches (keep WASAPI shared mode standard without experimental audio flags)
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,IntensiveWakeUpThrottling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

// Boost Electron main process priority cleanly on Windows so audio timers are never starved
if (process.platform === 'win32') {
  try {
    os.setPriority(process.pid, os.constants.priority.PRIORITY_HIGH);
  } catch {}
}

let audioPowerBlockerId: number | null = null;

function updateAudioPowerBlocker(isPlaying: boolean) {
  try {
    if (isPlaying) {
      if (audioPowerBlockerId === null || !powerSaveBlocker.isStarted(audioPowerBlockerId)) {
        audioPowerBlockerId = powerSaveBlocker.start('prevent-app-suspension');
      }
    } else if (audioPowerBlockerId !== null) {
      if (powerSaveBlocker.isStarted(audioPowerBlockerId)) {
        powerSaveBlocker.stop(audioPowerBlockerId);
      }
      audioPowerBlockerId = null;
    }
  } catch (err) {
    console.warn('[Electron] powerSaveBlocker notice:', err);
  }
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let backendProcess: ChildProcess | null = null;
let backendsKilled = false;
let backendUtilityProcess: Electron.UtilityProcess | null = null;

function getBackendScriptPath(): string | null {
  const candidates = [
    path.join(app.getAppPath(), 'build-server', 'api.cjs'),
    path.join(process.resourcesPath, 'app.asar', 'build-server', 'api.cjs'),
    path.join(process.resourcesPath, 'build-server', 'api.cjs'),
    path.join(process.resourcesPath, 'app.asar.unpacked', 'build-server', 'api.cjs'),
    path.join(__dirname, '..', 'build-server', 'api.cjs'),
    path.join(process.cwd(), 'build-server', 'api.cjs'),
    path.join(__dirname, '..', 'server', 'api.mjs'),
    path.join(process.cwd(), 'server', 'api.mjs'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function getStaticDir(): string {
  const candidates = [
    path.join(process.resourcesPath, 'dist'),
    path.join(process.resourcesPath, 'app.asar.unpacked', 'dist'),
    path.join(app.getAppPath(), 'dist'),
    path.join(__dirname, '..', 'dist'),
    path.join(process.cwd(), 'dist'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.existsSync(path.join(c, 'index.html'))) return c;
  }
  return path.join(app.getAppPath(), 'dist');
}

function getServerResourcesDir(): string {
  const candidates = [
    path.join(process.resourcesPath, 'server'),
    path.join(process.resourcesPath),
    path.join(app.getAppPath(), 'server'),
    path.join(__dirname, '..', 'server'),
    path.join(process.cwd(), 'server'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'dual_audio_engine.py'))) return c;
  }
  return path.join(process.resourcesPath, 'server');
}

function waitForBackendHealth(port = 3005, maxRetries = 40): Promise<boolean> {
  return new Promise((resolve) => {
    let retries = 0;
    const check = () => {
      checkPortListening(port).then((isListening) => {
        if (isListening) {
          resolve(true);
        } else if (++retries >= maxRetries) {
          console.warn(`[Electron] Backend did not respond on port ${port} within timeout.`);
          resolve(false);
        } else {
          setTimeout(check, 250);
        }
      }).catch(() => {
        if (++retries >= maxRetries) resolve(false);
        else setTimeout(check, 250);
      });
    };
    check();
  });
}

async function startInternalBackend(): Promise<void> {
  const alreadyRunning = await checkPortListening(3005);
  if (alreadyRunning) {
    console.log('[Electron] Port 3005 is already active. Connected to existing backend.');
    return;
  }

  const backendScript = getBackendScriptPath();
  if (!backendScript) {
    console.warn('[Electron] Backend script not found; running without internal backend.');
    return;
  }

  const staticDir = getStaticDir();
  const serverResourcesDir = getServerResourcesDir();

  process.env.PORT = '3005';
  process.env.HOST = '0.0.0.0';
  process.env.SERVE_STATIC_DIR = staticDir;
  process.env.SERVER_RESOURCES_DIR = serverResourcesDir;
  process.env.ELECTRON_PARENT_PID = String(process.pid);
  process.env.PARENT_PID = String(process.pid);

  console.log('[Electron] Initializing standalone Node backend in main process from:', backendScript);
  console.log('[Electron] Serving static UI from:', staticDir);
  console.log('[Electron] Server resources directory:', serverResourcesDir);

  try {
    const { createRequire } = await import('node:module');
    const customRequire = createRequire(import.meta.url);
    customRequire(backendScript);
    await waitForBackendHealth(3005, 30);
    console.log('[Electron] Internal backend online and healthy on http://127.0.0.1:3005');
  } catch (err) {
    console.warn('[Electron] Failed to load backend via customRequire, attempting utilityProcess fallback:', err);
    try {
      const { utilityProcess } = await import('electron');
      const child = utilityProcess.fork(backendScript, [], {
        env: {
          ...process.env,
          PORT: '3005',
          HOST: '0.0.0.0',
          SERVE_STATIC_DIR: staticDir,
          SERVER_RESOURCES_DIR: serverResourcesDir,
          ELECTRON_PARENT_PID: String(process.pid),
          PARENT_PID: String(process.pid),
        },
      });
      backendUtilityProcess = child;
      if (process.platform === 'win32' && child.pid) {
        try {
          os.setPriority(child.pid, os.constants.priority.PRIORITY_HIGH);
        } catch {}
      }
      child.on('exit', (code) => {
        console.log(`[Backend utilityProcess] exited with code ${code}`);
        if (backendUtilityProcess === child) {
          backendUtilityProcess = null;
        }
      });
      await waitForBackendHealth(3005, 30);
    } catch (fallbackErr) {
      console.error('[Electron] Failed to start backend via utilityProcess:', fallbackErr);
    }
  }
}

function killPidTreeSync(pid?: number) {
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

function killAllBackendsSync() {
  if (backendsKilled) return;
  backendsKilled = true;

  updateAudioPowerBlocker(false);

  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app-closing');
    }
  } catch {}

  try {
    lyricsWindowManager.close();
  } catch {}

  try {
    wifiBridgeServer.stop().catch(() => {});
  } catch {}

  // Synchronously kill all Python/FFmpeg workers spawned by in-process Node backend
  try {
    (globalThis as { __spatialRoomTeardownSync?: () => void }).__spatialRoomTeardownSync?.();
  } catch {}

  if (backendProcess?.pid) {
    killPidTreeSync(backendProcess.pid);
    backendProcess = null;
  }

  if (backendUtilityProcess?.pid) {
    killPidTreeSync(backendUtilityProcess.pid);
    try { backendUtilityProcess.kill(); } catch {}
    backendUtilityProcess = null;
  }

  if (pythonSyncProcess?.pid) {
    killPidTreeSync(pythonSyncProcess.pid);
    pythonSyncProcess = null;
  }

  if (tray) {
    try { tray.destroy(); } catch {}
    tray = null;
  }
}

function createTray() {
  if (tray) return;

  const candidates = [
    path.join(__dirname, 'tray-icon.png'),
    path.join(__dirname, '../public/tray-icon.png'),
    path.join(__dirname, '../build/icon.png'),
    path.join(app.getAppPath(), 'build/icon.png'),
    path.join(process.resourcesPath, 'build/icon.png'),
  ];
  let iconPath = candidates.find((p) => fs.existsSync(p));

  if (!iconPath) {
    console.warn('[Electron] No icon found for system tray; skipping tray creation.');
    return;
  }

  try {
    const icon = nativeImage.createFromPath(iconPath);
    tray = new Tray(icon);
    tray.setToolTip('Spatial Room Studio (3D DSP Engine)');
  } catch (err) {
    console.warn('[Electron] Failed to create tray:', err);
    return;
  }

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open Spatial Room Studio',
      click: () => {
        if (mainWindow) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: 'Hide to System Tray',
      click: () => {
        mainWindow?.hide();
      },
    },
    { type: 'separator' },
    {
      label: 'Play / Pause',
      click: () => {
        mainWindow?.webContents.send('tray:action', 'toggle-play');
      },
    },
    {
      label: 'Toggle Virtual Spatial Audio',
      click: () => {
        mainWindow?.webContents.send('tray:action', 'toggle-spatial');
      },
    },
    {
      label: 'Toggle 8D Orbit Mode',
      click: () => {
        mainWindow?.webContents.send('tray:action', 'toggle-8d');
      },
    },
    {
      label: 'Toggle Wi-Fi Phone Bridge',
      click: () => {
        mainWindow?.webContents.send('tray:action', 'toggle-wifi');
      },
    },
    { type: 'separator' },
    {
      label: 'Acoustic Presets',
      submenu: [
        {
          label: 'Balanced Studio',
          click: () => mainWindow?.webContents.send('tray:action', 'preset:balanced'),
        },
        {
          label: 'Deep Bass Punch',
          click: () => mainWindow?.webContents.send('tray:action', 'preset:bass'),
        },
        {
          label: 'Immersive Spatial Music',
          click: () => mainWindow?.webContents.send('tray:action', 'preset:spatial'),
        },
        {
          label: 'Cinema & Surround',
          click: () => mainWindow?.webContents.send('tray:action', 'preset:cinema'),
        },
        {
          label: 'Vocal & Podcast Clarity',
          click: () => mainWindow?.webContents.send('tray:action', 'preset:vocal'),
        },
      ],
    },
    { type: 'separator' },
    {
      label: 'Quit Completely',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);

  tray.on('double-click', () => {
    if (mainWindow?.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow?.show();
      mainWindow?.focus();
    }
  });

  tray.on('click', () => {
    if (mainWindow?.isVisible()) {
      mainWindow.focus();
    } else {
      mainWindow?.show();
      mainWindow?.focus();
    }
  });
}

function createWindow() {
  let iconPath = path.join(__dirname, 'tray-icon.png');
  if (!fs.existsSync(iconPath)) {
    iconPath = path.join(__dirname, '../public/tray-icon.png');
  }
  if (!fs.existsSync(iconPath)) {
    iconPath = path.join(__dirname, '../build/icon.png');
  }

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1280,
    minHeight: 800,
    backgroundColor: '#0d071d',
    show: false,
    title: 'Spatial Room Studio',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    frame: false,
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
      zoomFactor: 1.0,
    },
  });

  // Explicit allowlist for media & speaker-selection permissions; deny all unexpected capabilities
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowed =
      permission === 'media' ||
      permission === 'speaker-selection' ||
      permission === 'mediaKeySystem' ||
      permission === 'notifications';
    callback(allowed);
  });

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return (
      permission === 'media' ||
      permission === 'speaker-selection' ||
      permission === 'notifications'
    );
  });

  // Set up display media request handler for native Windows WASAPI loopback capture
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    desktopCapturer
      .getSources({ types: ['screen'] })
      .then((sources) => {
        if (sources.length > 0) {
          callback({ video: sources[0], audio: 'loopback' });
        } else {
          callback({ audio: 'loopback' });
        }
      })
      .catch((err) => {
        console.warn('setDisplayMediaRequestHandler error:', err);
        callback({});
      });
  });

  mainWindow.webContents.on('did-finish-load', () => {
    try {
      mainWindow?.webContents.setVisualZoomLevelLimits(1, 1);
      mainWindow?.webContents.setZoomFactor(1.0);
    } catch {}
  });

  mainWindow.once('ready-to-show', () => {
    try {
      mainWindow?.webContents.setVisualZoomLevelLimits(1, 1);
      mainWindow?.webContents.setZoomFactor(1.0);
    } catch {}
    mainWindow?.show();
    mainWindow?.focus();
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL
    ? process.env.VITE_DEV_SERVER_URL.replace('localhost', '127.0.0.1')
    : undefined;

  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    // Load directly from local Node server on http://127.0.0.1:3005 for 100% CORS & Web Audio compatibility
    mainWindow.loadURL('http://127.0.0.1:3005');
  }

  mainWindow.webContents.on('did-fail-load', () => {
    if (!devServerUrl && mainWindow) {
      console.warn('[Electron] Failed to load http://127.0.0.1:3005, falling back to local file index.html');
      mainWindow.loadFile(path.join(getStaticDir(), 'index.html'));
    }
  });

  // Always notify renderer & fully quit when clicking X (never hide to tray on close)
  mainWindow.on('close', () => {
    console.log('[Electron] mainWindow close event -> tearing down all audio/backend processes');
    try {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('app-closing');
      }
    } catch {}
    killAllBackendsSync();
  });

  mainWindow.on('closed', () => {
    console.log('[Electron] mainWindow closed event');
    killAllBackendsSync();
    mainWindow = null;
    app.quit();
    setTimeout(() => {
      app.exit(0);
    }, 250);
  });

  createTray();
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  }
});

// IPC Handlers
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.on('audio:playback-state', (_event, isPlaying: boolean) => {
  updateAudioPowerBlocker(Boolean(isPlaying));
});

// Phase 4: System Audio & Windows Environment Helpers
ipcMain.handle('system-audio:detect-environment', async () => {
  return await WindowsAudioHelper.detectAudioEnvironment();
});

ipcMain.handle('system-audio:open-sound-settings', async () => {
  return await WindowsAudioHelper.openWindowsSoundSettings();
});

ipcMain.handle('system-audio:open-app-mixer', async () => {
  return await WindowsAudioHelper.openWindowsAppMixer();
});

ipcMain.handle('system-audio:open-virtual-cable-download', async () => {
  return await WindowsAudioHelper.openVirtualCableDownload();
});

// Phase 5.5: Wi-Fi Phone Bridge Server IPC
ipcMain.handle('wifi-bridge:get-status', () => {
  return wifiBridgeServer.getStatus();
});

ipcMain.handle('wifi-bridge:start', async () => {
  return await wifiBridgeServer.start();
});

ipcMain.handle('wifi-bridge:stop', async () => {
  await wifiBridgeServer.stop();
  return wifiBridgeServer.getStatus();
});

ipcMain.handle('wifi-bridge:set-ip', async (_event, ip: string) => {
  return await wifiBridgeServer.setIp(ip);
});

// Phase 5.6: Native WASAPI PyAudioWPatch Sync Subprocess Management
let pythonSyncProcess: ChildProcess | null = null;

function getNativeSyncScriptPath(): string {
  const candidatePaths = [
    path.join(__dirname, '../backend/audio-engine/native_sync_router.py'),
    path.join(process.cwd(), 'backend/audio-engine/native_sync_router.py'),
    path.join(app.getAppPath(), 'backend/audio-engine/native_sync_router.py'),
  ];
  for (const p of candidatePaths) {
    if (fs.existsSync(p)) return p;
  }
  return candidatePaths[0];
}

function checkPortListening(port: number, host: string = '127.0.0.1', timeoutMs: number = 400): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });

    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });

    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });

    socket.connect(port, host);
  });
}

function findPythonBinary(): string {
  if (process.platform !== 'win32') return 'python3';
  const candidates = [
    process.env.PYTHON_EXEC || '',
    'C:\\Python314\\python.exe',
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'Python', 'pythoncore-3.14-64', 'python.exe')
      : '',
    path.join(process.cwd(), '.venv', 'Scripts', 'python.exe'),
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return 'python';
}

function checkPythonDependencies(): Promise<{ pythonInstalled: boolean; pyaudioInstalled: boolean; error?: string }> {
  const pythonBin = findPythonBinary();
  return new Promise((resolve) => {
    execFile(
      pythonBin,
      ['-c', 'import pyaudiowpatch, numpy, websockets; print("OK")'],
      { timeout: 3000, windowsHide: true },
      (error, stdout) => {
        if (error) {
          execFile(pythonBin, ['--version'], { timeout: 1500, windowsHide: true }, (pyErr) => {
            if (pyErr) {
              resolve({
                pythonInstalled: false,
                pyaudioInstalled: false,
                error: 'Python is not installed or not found on system PATH.',
              });
            } else {
              resolve({
                pythonInstalled: true,
                pyaudioInstalled: false,
                error: 'Missing required Python packages: pyaudiowpatch, numpy, or websockets.',
              });
            }
          });
          return;
        }

        if (stdout && stdout.includes('OK')) {
          resolve({
            pythonInstalled: true,
            pyaudioInstalled: true,
          });
        } else {
          resolve({
            pythonInstalled: true,
            pyaudioInstalled: false,
            error: 'Python dependency check returned unexpected output.',
          });
        }
      }
    );
  });
}

const NATIVE_SYNC_PORT = 3012;

async function getNativeRouterStatus() {
  const engineListening = await checkPortListening(NATIVE_SYNC_PORT);
  const childRunning = !!pythonSyncProcess && !pythonSyncProcess.killed;
  const deps = await checkPythonDependencies();

  return {
    running: engineListening || childRunning,
    engineListening,
    pythonInstalled: deps.pythonInstalled,
    pyaudioInstalled: deps.pyaudioInstalled,
    port: NATIVE_SYNC_PORT,
    error: deps.error,
  };
}

async function startNativeSyncProcess(): Promise<boolean> {
  // Dedicated port 3012 avoids colliding with Dual Audio PCM bridge on TCP 3009
  const isListening = await checkPortListening(NATIVE_SYNC_PORT);
  if (isListening) {
    return true;
  }

  if (pythonSyncProcess && !pythonSyncProcess.killed) {
    return true;
  }

  const scriptPath = getNativeSyncScriptPath();
  if (!fs.existsSync(scriptPath)) {
    console.warn('[NativeSync] Script not found:', scriptPath);
    return false;
  }

  try {
    pythonSyncProcess = spawn(findPythonBinary(), ['-u', scriptPath], {
      detached: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: {
        ...process.env,
        ELECTRON_PARENT_PID: String(process.pid),
        PARENT_PID: String(process.pid),
      },
    });

    if (process.platform === 'win32' && pythonSyncProcess.pid) {
      try {
        os.setPriority(pythonSyncProcess.pid, os.constants.priority.PRIORITY_HIGH);
      } catch {}
    }

    pythonSyncProcess.stdout?.on('data', (d) => {
      console.log('[NativeSync:stdout]', d.toString().trim());
    });

    pythonSyncProcess.stderr?.on('data', (d) => {
      console.warn('[NativeSync:stderr]', d.toString().trim());
    });

    pythonSyncProcess.on('exit', (code) => {
      console.log('[NativeSync] Python process exited with code', code);
      pythonSyncProcess = null;
    });

    return true;
  } catch (err) {
    console.error('[NativeSync] Failed to spawn python:', err);
    return false;
  }
}

function stopNativeSyncProcess(): boolean {
  if (pythonSyncProcess?.pid) {
    killPidTreeSync(pythonSyncProcess.pid);
    pythonSyncProcess = null;
    return true;
  }
  return false;
}

// IPC Handlers for Native Router
ipcMain.handle('native-router:get-status', async () => {
  return await getNativeRouterStatus();
});

ipcMain.handle('native-router:start-process', async () => {
  return await startNativeSyncProcess();
});

ipcMain.handle('native-router:stop-process', () => {
  return stopNativeSyncProcess();
});

// Aliases for native-sync
ipcMain.handle('native-sync:get-status', async () => {
  return await getNativeRouterStatus();
});

ipcMain.handle('native-sync:start-process', async () => {
  return await startNativeSyncProcess();
});

ipcMain.handle('native-sync:stop-process', () => {
  return stopNativeSyncProcess();
});

ipcMain.handle('native-sync:is-process-running', async () => {
  const status = await getNativeRouterStatus();
  return status.running;
});

// Floating Always-on-Top Desktop Lyrics Overlay IPC
ipcMain.handle('floating-lyrics:toggle', () => {
  const devUrl = process.env.VITE_DEV_SERVER_URL
    ? process.env.VITE_DEV_SERVER_URL.replace('localhost', '127.0.0.1')
    : undefined;
  return lyricsWindowManager.toggle(devUrl);
});

ipcMain.handle('floating-lyrics:is-open', () => {
  return lyricsWindowManager.isOpen();
});

ipcMain.handle('floating-lyrics:set-locked', (_event, locked: boolean) => {
  lyricsWindowManager.setLocked(locked);
  return true;
});

ipcMain.handle('floating-lyrics:set-opacity', (_event, opacity: number) => {
  lyricsWindowManager.setOpacity(opacity);
  return true;
});

ipcMain.handle('floating-lyrics:update-data', (_event, data: {
  currentLine: string;
  nextLine: string;
  trackTitle: string;
  artistName: string;
  hasLyrics: boolean;
}) => {
  lyricsWindowManager.updateData(data);
  return true;
});

ipcMain.handle('floating-lyrics:close', () => {
  lyricsWindowManager.close();
  return true;
});

ipcMain.handle('app:set-startup', (_event, enable: boolean) => {
  try {
    app.setLoginItemSettings({
      openAtLogin: enable,
      openAsHidden: true,
    });
    return true;
  } catch (err) {
    console.warn('Failed to configure login item settings:', err);
    return false;
  }
});

ipcMain.handle('app:set-minimize-to-tray', (_event, _enable: boolean) => {
  // Always exit cleanly on Close (X) to guarantee zero background audio leaks
  return true;
});

ipcMain.on('window:minimize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  if (win && !win.isDestroyed()) {
    win.minimize();
  }
});

const handleToggleMaximize = (event: Electron.IpcMainEvent) => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  if (!win || win.isDestroyed()) return;
  if (win.isFullScreen()) {
    win.setFullScreen(false);
  } else if (win.isMaximized()) {
    win.unmaximize();
  } else {
    win.maximize();
  }
};

ipcMain.on('window:toggle-maximize', handleToggleMaximize);
ipcMain.on('window:maximize', handleToggleMaximize);

ipcMain.on('window:toggle-fullscreen', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  if (!win || win.isDestroyed()) return;
  win.setFullScreen(!win.isFullScreen());
});

ipcMain.handle('window:is-maximized', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  if (!win || win.isDestroyed()) return false;
  return win.isMaximized() || win.isFullScreen();
});

ipcMain.on('window:close', (event) => {
  console.log('[Electron] IPC window:close -> tearing down & quitting');
  killAllBackendsSync();
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  try {
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send('app-closing');
      } catch {}
      win.destroy();
    }
  } catch {}
  mainWindow = null;
  app.quit();
  setTimeout(() => app.exit(0), 150);
});

app.whenReady().then(async () => {
  await startInternalBackend();
  createWindow();

  // Register global Windows hardware Media Keys so playback works across apps & games
  try {
    globalShortcut.register('MediaPlayPause', () => {
      mainWindow?.webContents.send('tray:action', 'toggle-play');
    });
    globalShortcut.register('MediaNextTrack', () => {
      mainWindow?.webContents.send('tray:action', 'next-track');
    });
    globalShortcut.register('MediaPreviousTrack', () => {
      mainWindow?.webContents.send('tray:action', 'prev-track');
    });
  } catch (err) {
    console.warn('[Electron] Global media shortcut registration notice:', err);
  }
  // Note: Wi-Fi Phone Bridge server is managed via IPC wifi-bridge:start / wifi-bridge:stop
  // Note: Native Sync Python helper is spawned on-demand when the user enables Native Sync
});

app.on('will-quit', () => {
  updateAudioPowerBlocker(false);
  try {
    globalShortcut.unregisterAll();
  } catch {}
  killAllBackendsSync();
});

app.on('before-quit', () => {
  updateAudioPowerBlocker(false);
  killAllBackendsSync();
});

app.on('window-all-closed', () => {
  killAllBackendsSync();
  app.quit();
  setTimeout(() => {
    app.exit(0);
  }, 300);
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  } else {
    mainWindow?.show();
  }
});
