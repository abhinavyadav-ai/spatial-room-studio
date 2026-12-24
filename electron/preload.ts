import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  getAppVersion: () => ipcRenderer.invoke('app:version'),
  setStartupBehavior: (enable: boolean) => ipcRenderer.invoke('app:set-startup', enable),
  setMinimizeToTray: (enable: boolean) => ipcRenderer.invoke('app:set-minimize-to-tray', enable),
  onTrayAction: (callback: (action: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, action: string) => callback(action);
    ipcRenderer.on('tray:action', handler);
    return () => {
      ipcRenderer.removeListener('tray:action', handler);
    };
  },
  onAppClosing: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('app-closing', handler);
    return () => {
      ipcRenderer.removeListener('app-closing', handler);
    };
  },
  minimizeWindow: () => ipcRenderer.send('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.send('window:toggle-maximize'),
  maximizeWindow: () => ipcRenderer.send('window:toggle-maximize'),
  toggleFullscreenWindow: () => ipcRenderer.send('window:toggle-fullscreen'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  closeWindow: () => ipcRenderer.send('window:close'),
  setAudioPlaybackState: (isPlaying: boolean) => ipcRenderer.send('audio:playback-state', Boolean(isPlaying)),
  isElectron: true,
  systemAudio: {
    detectEnvironment: () => ipcRenderer.invoke('system-audio:detect-environment'),
    openSoundSettings: () => ipcRenderer.invoke('system-audio:open-sound-settings'),
    openAppMixer: () => ipcRenderer.invoke('system-audio:open-app-mixer'),
    openVirtualCableDownload: () => ipcRenderer.invoke('system-audio:open-virtual-cable-download'),
  },
  wifiBridge: {
    getStatus: () => ipcRenderer.invoke('wifi-bridge:get-status'),
    start: () => ipcRenderer.invoke('wifi-bridge:start'),
    stop: () => ipcRenderer.invoke('wifi-bridge:stop'),
    setIp: (ip: string) => ipcRenderer.invoke('wifi-bridge:set-ip', ip),
  },
  nativeRouter: {
    getStatus: () => ipcRenderer.invoke('native-router:get-status'),
    startProcess: () => ipcRenderer.invoke('native-router:start-process'),
    stopProcess: () => ipcRenderer.invoke('native-router:stop-process'),
  },
  nativeSync: {
    getStatus: () => ipcRenderer.invoke('native-router:get-status'),
    startProcess: () => ipcRenderer.invoke('native-router:start-process'),
    stopProcess: () => ipcRenderer.invoke('native-router:stop-process'),
    isProcessRunning: () => ipcRenderer.invoke('native-sync:is-process-running'),
  },
  floatingLyrics: {
    toggle: () => ipcRenderer.invoke('floating-lyrics:toggle'),
    isOpen: () => ipcRenderer.invoke('floating-lyrics:is-open'),
    setLocked: (locked: boolean) => ipcRenderer.invoke('floating-lyrics:set-locked', locked),
    setOpacity: (opacity: number) => ipcRenderer.invoke('floating-lyrics:set-opacity', opacity),
    close: () => ipcRenderer.invoke('floating-lyrics:close'),
    updateData: (data: unknown) => ipcRenderer.invoke('floating-lyrics:update-data', data),
    onLyricsSync: (callback: (data: unknown) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, data: unknown) => callback(data);
      ipcRenderer.on('lyrics:sync', handler);
      return () => {
        ipcRenderer.removeListener('lyrics:sync', handler);
      };
    },
  },
});
