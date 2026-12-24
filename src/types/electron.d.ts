export interface WindowsAudioEnvironment {
  isWindows: boolean;
  hasVirtualCable: boolean;
  detectedDrivers: string[];
  devices: string[];
  error?: string;
}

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
  availableIps?: NetworkAdapterInfo[];
}

export interface NativeRouterStatus {
  running: boolean;
  engineListening: boolean;
  pythonInstalled: boolean;
  pyaudioInstalled: boolean;
  port: number;
  error?: string;
}

export interface ElectronAPI {
  getAppVersion: () => Promise<string>;
  setStartupBehavior: (enable: boolean) => Promise<boolean>;
  setMinimizeToTray: (enable: boolean) => Promise<boolean>;
  onTrayAction: (callback: (action: string) => void) => () => void;
  onAppClosing?: (callback: () => void) => () => void;
  minimizeWindow: () => void;
  toggleMaximizeWindow?: () => void;
  maximizeWindow: () => void;
  toggleFullscreenWindow?: () => void;
  isMaximized?: () => Promise<boolean>;
  closeWindow: () => void;
  setAudioPlaybackState?: (isPlaying: boolean) => void;
  isElectron: boolean;
  systemAudio: {
    detectEnvironment: () => Promise<WindowsAudioEnvironment>;
    openSoundSettings: () => Promise<boolean>;
    openAppMixer: () => Promise<boolean>;
    openVirtualCableDownload: () => Promise<boolean>;
  };
  wifiBridge: {
    getStatus: () => Promise<WifiBridgeStatus>;
    start: () => Promise<WifiBridgeStatus>;
    stop: () => Promise<WifiBridgeStatus>;
    setIp: (ip: string) => Promise<WifiBridgeStatus>;
  };
  nativeRouter?: {
    getStatus: () => Promise<NativeRouterStatus>;
    startProcess: () => Promise<boolean>;
    stopProcess: () => Promise<boolean>;
  };
  nativeSync?: {
    getStatus: () => Promise<NativeRouterStatus>;
    startProcess: () => Promise<boolean>;
    stopProcess: () => Promise<boolean>;
    isProcessRunning: () => Promise<boolean>;
  };
  floatingLyrics?: {
    toggle: () => Promise<boolean>;
    isOpen: () => Promise<boolean>;
    setLocked: (locked: boolean) => Promise<boolean>;
    setOpacity: (opacity: number) => Promise<boolean>;
    close: () => Promise<boolean>;
    updateData: (data: {
      currentLine: string;
      nextLine: string;
      trackTitle: string;
      artistName: string;
      hasLyrics: boolean;
    }) => Promise<boolean>;
    onLyricsSync: (callback: (data: {
      currentLine: string;
      nextLine: string;
      trackTitle: string;
      artistName: string;
      hasLyrics: boolean;
    }) => void) => () => void;
  };
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
