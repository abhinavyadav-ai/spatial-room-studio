import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../../audio/AudioEngine';
import { useSettingsStore } from '../../stores/settingsStore';
import { isAppFocused, subscribeAppFocus } from '../../utils/windowFocus';

interface AuroraPulseRingProps {
  active: boolean;
  isPlaying: boolean;
  compact?: boolean;
  className?: string;
}

const TARGET_INTERVAL_MS = 1000 / 20; // Strict 20 FPS direct DOM scale update

/**
 * Lightweight Pinterest-style pre-feathered Aurora Pulse Ring.
 * Uses a single radial gradient (ZERO CSS filter blur, ZERO box-shadow, ZERO React setState)
 * scaling 1.00 -> 1.07 with 30-90 Hz sub-bass at 20 FPS.
 * Strictly cancels RAF immediately when paused, unfocused (window.blur), hidden, or FX Off.
 */
export const AuroraPulseRing: React.FC<AuroraPulseRingProps> = React.memo(
  ({ active, isPlaying, compact = false, className = '' }) => {
    const ringRef = useRef<HTMLDivElement | null>(null);
    const visualFxMode = useSettingsStore((s) => s.visualFxMode);
    const directSafeMode = useSettingsStore((s) => s.directSafeMode);

    useEffect(() => {
      const el = ringRef.current;
      if (!el) return;

      const resetRing = () => {
        el.style.transform = 'translate3d(0, 0, 0) scale(1)';
        el.style.opacity = active && !directSafeMode && visualFxMode !== 'off' ? '0.42' : '0';
      };

      if (!active || !isPlaying || directSafeMode || visualFxMode === 'off') {
        resetRing();
        return;
      }

      const analyser = audioEngine.analyserNode;
      if (!analyser) {
        resetRing();
        return;
      }

      const freqBins = new Uint8Array(analyser.frequencyBinCount);
      const sampleRate = audioEngine.getSampleRate() || 48000;
      const hzPerBin = sampleRate / (analyser.fftSize || 2048);
      const startBin = Math.max(1, Math.floor(30 / hzPerBin));
      const endBin = Math.min(freqBins.length - 1, Math.ceil(90 / hzPerBin));
      const binCount = Math.max(1, endBin - startBin + 1);

      let animId = 0;
      let disposed = false;
      let lastMs = 0;
      let smoothBass = 0;

      const canRun = () =>
        !disposed &&
        active &&
        isPlaying &&
        !directSafeMode &&
        !document.hidden &&
        isAppFocused();

      const tick = (now: number) => {
        if (!canRun()) {
          animId = 0;
          resetRing();
          return;
        }
        animId = requestAnimationFrame(tick);

        if (now - lastMs < TARGET_INTERVAL_MS) return;
        lastMs = now;

        analyser.getByteFrequencyData(freqBins);
        let sum = 0;
        for (let i = startBin; i <= endBin; i++) sum += freqBins[i];
        const raw = sum / (binCount * 255);
        smoothBass += (raw - smoothBass) * 0.3;

        const scale = 1 + Math.min(0.07, smoothBass * 0.07);
        const alpha = Math.min(0.86, 0.42 + smoothBass * 0.44);
        el.style.transform = `translate3d(0, 0, 0) scale(${scale.toFixed(4)})`;
        el.style.opacity = alpha.toFixed(3);
      };

      const sync = () => {
        if (canRun() && animId === 0) {
          lastMs = 0;
          animId = requestAnimationFrame(tick);
        } else if (!canRun() && animId !== 0) {
          cancelAnimationFrame(animId);
          animId = 0;
          resetRing();
        }
      };

      const unsubFocus = subscribeAppFocus(sync);
      document.addEventListener('visibilitychange', sync, { passive: true });
      sync();

      return () => {
        disposed = true;
        unsubFocus();
        document.removeEventListener('visibilitychange', sync);
        if (animId !== 0) cancelAnimationFrame(animId);
        resetRing();
      };
    }, [active, isPlaying, visualFxMode, directSafeMode]);

    if (!active || visualFxMode === 'off' || directSafeMode) {
      return null;
    }

    return (
      <div
        ref={ringRef}
        data-testid="aurora-pulse-ring"
        aria-hidden="true"
        className={`pointer-events-none rounded-full ${className}`}
        style={{
          background: compact
            ? 'radial-gradient(circle, rgba(139, 92, 246, 0.28) 0%, rgba(46, 230, 255, 0.22) 48%, rgba(46, 230, 255, 0) 72%)'
            : 'radial-gradient(circle, rgba(139, 92, 246, 0.36) 0%, rgba(46, 230, 255, 0.24) 46%, rgba(46, 230, 255, 0) 74%)',
          transform: 'translate3d(0, 0, 0) scale(1)',
          opacity: 0.42,
          willChange: 'transform, opacity',
        }}
      />
    );
  }
);
AuroraPulseRing.displayName = 'AuroraPulseRing';
