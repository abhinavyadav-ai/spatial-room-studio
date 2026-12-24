/**
 * Dormant stub preserved for backwards-compatible controller imports.
 * Heavy viewport edge-glow RAF loops have been removed to guarantee zero idle GPU/CPU load.
 */
class BassEdgeGlowController {
  private static instance: BassEdgeGlowController | null = null;

  private constructor() {}

  public static getInstance(): BassEdgeGlowController {
    if (!BassEdgeGlowController.instance) {
      BassEdgeGlowController.instance = new BassEdgeGlowController();
    }
    return BassEdgeGlowController.instance;
  }

  public attachAnalyser(_analyser: AnalyserNode, _sampleRate: number): void {}

  public setState(_partial: {
    enabledInApp?: boolean;
    enabledInCinema?: boolean;
    bassPulseEnabled?: boolean;
    isCinemaOpen?: boolean;
    isPlaying?: boolean;
  }): void {
    if (typeof document !== 'undefined') {
      document.documentElement.style.setProperty('--bass-glow', '0');
      document.documentElement.style.setProperty('--bass-pulse', '1');
    }
  }

  public isActiveForCurrentView(): boolean {
    return false;
  }

  public isRafRunning(): boolean {
    return false;
  }

  public triggerDropPulse(): void {}
}

export const bassEdgeGlowController = BassEdgeGlowController.getInstance();
