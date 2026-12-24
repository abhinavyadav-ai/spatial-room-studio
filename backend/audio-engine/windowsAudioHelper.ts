import { execFile } from 'node:child_process';
import { shell } from 'electron';

export interface WindowsAudioEnvironment {
  isWindows: boolean;
  hasVirtualCable: boolean;
  detectedDrivers: string[];
  devices: string[];
  error?: string;
}

export class WindowsAudioHelper {
  /**
   * Queries Windows audio endpoints via safe PowerShell CIM/WMI Win32_SoundDevice
   * without crashing if execution policy or permissions are restricted.
   */
  public static async detectAudioEnvironment(): Promise<WindowsAudioEnvironment> {
    if (process.platform !== 'win32') {
      return {
        isWindows: false,
        hasVirtualCable: false,
        detectedDrivers: [],
        devices: [],
        error: 'Host operating system is not Windows.',
      };
    }

    return new Promise((resolve) => {
      // Safe, read-only PowerShell CIM query
      const psCommand = `
        try {
          $devices = Get-CimInstance Win32_SoundDevice -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name
          if ($devices) {
            $devices | Out-String -Stream
          }
        } catch {
          exit 0
        }
      `;

      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psCommand],
        { timeout: 4000, windowsHide: true },
        (error, stdout) => {
          if (error) {
            // Graceful fallback if PowerShell is blocked
            resolve({
              isWindows: true,
              hasVirtualCable: false,
              detectedDrivers: [],
              devices: [],
              error: error.message,
            });
            return;
          }

          const rawDevices = (stdout || '')
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter((line) => line.length > 0);

          const detectedDrivers: string[] = [];

          rawDevices.forEach((device) => {
            const lower = device.toLowerCase();
            if (lower.includes('cable') || lower.includes('vb-audio')) {
              if (!detectedDrivers.includes('VB-Audio Virtual Cable')) {
                detectedDrivers.push('VB-Audio Virtual Cable');
              }
            } else if (lower.includes('voicemeeter')) {
              if (!detectedDrivers.includes('VoiceMeeter')) {
                detectedDrivers.push('VoiceMeeter');
              }
            } else if (lower.includes('virtual audio cable') || lower.includes('vac')) {
              if (!detectedDrivers.includes('Virtual Audio Cable (VAC)')) {
                detectedDrivers.push('Virtual Audio Cable (VAC)');
              }
            }
          });

          resolve({
            isWindows: true,
            hasVirtualCable: detectedDrivers.length > 0,
            detectedDrivers,
            devices: rawDevices,
          });
        }
      );
    });
  }

  /**
   * Opens Windows Sound Settings (ms-settings:sound) in 1 click
   */
  public static async openWindowsSoundSettings(): Promise<boolean> {
    try {
      await shell.openExternal('ms-settings:sound');
      return true;
    } catch (err) {
      console.warn('Failed to open ms-settings:sound', err);
      return false;
    }
  }

  /**
   * Opens Windows App Volume & Device Preferences (ms-settings:apps-volume) in 1 click
   */
  public static async openWindowsAppMixer(): Promise<boolean> {
    try {
      await shell.openExternal('ms-settings:apps-volume');
      return true;
    } catch (err) {
      console.warn('Failed to open ms-settings:apps-volume', err);
      return false;
    }
  }

  /**
   * Opens official VB-Audio VB-Cable download page
   */
  public static async openVirtualCableDownload(): Promise<boolean> {
    try {
      await shell.openExternal('https://vb-audio.com/Cable/');
      return true;
    } catch (err) {
      console.warn('Failed to open VB-Audio download page', err);
      return false;
    }
  }
}
