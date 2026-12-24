import { useState, useEffect } from 'react';
import { useSettingsStore } from '../stores/settingsStore';

export interface VisibilityThrottleState {
  isDocumentHidden: boolean;
  isVisualsPaused: boolean;
  targetFps: number;
}

/**
 * Custom hook to throttle or pause expensive visual rendering (2D canvas / 3D Three.js)
 * when the application is minimized, occluded, or backgrounded, while keeping Web Audio
 * DSP processing at 100% full fidelity.
 */
export function useVisibilityThrottle(): VisibilityThrottleState {
  const [isDocumentHidden, setIsDocumentHidden] = useState(
    typeof document !== 'undefined' ? document.hidden : false
  );
  const { cpuSaverMode } = useSettingsStore();

  useEffect(() => {
    if (typeof document === 'undefined') return;

    const handleVisibilityChange = () => {
      setIsDocumentHidden(document.hidden);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const isVisualsPaused = isDocumentHidden;
  const targetFps = cpuSaverMode ? 30 : 60;

  return {
    isDocumentHidden,
    isVisualsPaused,
    targetFps,
  };
}
