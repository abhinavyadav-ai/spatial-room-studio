import React, { useEffect, useRef, useState } from 'react';
import { handleThumbnailError } from '../../utils/getTrackThumbnail';
import type { VisualFxMode } from '../../types/settings';
import { AuroraPulseRing } from '../cinema/AuroraPulseRing';
import { useAudioStore } from '../../stores/audioStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { isAppFocused, subscribeAppFocus } from '../../utils/windowFocus';
import { clampVinylPlaybackRate } from '../../utils/uiAudioIsolation';

interface VinylArtworkDeckProps {
  thumbnail: string;
  title: string;
  isPlaying: boolean;
  visualFxMode: VisualFxMode;
  compact?: boolean;
  className?: string;
  playbackSpeed?: number;
  directSafe?: boolean;
}

const VINYL_DECEL_DURATION_MS = 450;
const BASE_ROTATION_DURATION_MS = 3800;

/**
 * GPU-composited Album Artwork + Rotating Vinyl Record Deck.
 * - Uses Web Animations API `transform: rotate(...)` (`will-change: transform`)
 *   whose angular velocity scales dynamically with `audio.playbackRate` (`playbackSpeed`).
 * - Smoothly decelerates vinyl rotation to a halt over 450ms when paused without angle snaps.
 * - Immediately freezes GPU animations when `window.blur` / `document.hidden` fires or Direct Safe Mode is active.
 * - Zero `backdrop-blur`, zero layout thrash, zero React state per-frame updates.
 */
export const VinylArtworkDeck: React.FC<VinylArtworkDeckProps> = React.memo(
  ({
    thumbnail,
    title,
    isPlaying,
    visualFxMode,
    compact = false,
    className = '',
    playbackSpeed: playbackSpeedProp,
    directSafe: directSafeProp,
  }) => {
    const storePlaybackSpeed = useAudioStore((s) => s.playbackSpeed);
    const storeDirectSafeMode = useSettingsStore((s) => s.directSafeMode);
    const playbackSpeed = playbackSpeedProp ?? storePlaybackSpeed;
    const directSafeMode = directSafeProp ?? storeDirectSafeMode;
    const [appFocused, setAppFocused] = useState<boolean>(() => isAppFocused());

    const vinylSpinRef = useRef<HTMLDivElement | null>(null);
    const animRef = useRef<Animation | null>(null);
    const decelRafRef = useRef<number>(0);

    const fxEnabled = visualFxMode !== 'off' && !directSafeMode;
    const shouldSpin = fxEnabled && isPlaying && appFocused;
    const targetRate = clampVinylPlaybackRate(playbackSpeed);
    const targetRateRef = useRef(targetRate);

    useEffect(() => {
      targetRateRef.current = targetRate;
    }, [targetRate]);

    const jacketSize = compact ? 'w-[88px] h-[88px]' : 'w-28 h-28';
    const discSize = compact ? 'w-[82px] h-[82px]' : 'w-[104px] h-[104px]';
    const labelSize = compact ? 'w-7 h-7' : 'w-9 h-9';
    const supportsWaapi =
      typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.animate === 'function';

    useEffect(() => {
      return subscribeAppFocus(setAppFocused);
    }, []);

    // Create ONE persistent WAAPI rotation animation while FX is enabled so angle never jumps on rate/pause changes
    useEffect(() => {
      const el = vinylSpinRef.current;
      if (!el || !fxEnabled || typeof el.animate !== 'function') {
        if (decelRafRef.current) {
          cancelAnimationFrame(decelRafRef.current);
          decelRafRef.current = 0;
        }
        if (animRef.current) {
          try {
            animRef.current.cancel();
          } catch {}
          animRef.current = null;
        }
        return;
      }

      const anim = el.animate(
        [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
        {
          duration: BASE_ROTATION_DURATION_MS,
          iterations: Infinity,
          easing: 'linear',
        }
      );
      anim.pause();
      anim.playbackRate = targetRateRef.current;
      animRef.current = anim;

      return () => {
        if (decelRafRef.current) {
          cancelAnimationFrame(decelRafRef.current);
          decelRafRef.current = 0;
        }
        try {
          anim.cancel();
        } catch {}
        if (animRef.current === anim) {
          animRef.current = null;
        }
      };
    }, [fxEnabled]);

    // Sync play/pause, playbackSpeed scaling, smooth 450ms deceleration on pause, and instant focus-loss freeze
    useEffect(() => {
      const anim = animRef.current;
      if (!anim) return;

      const cancelDecel = () => {
        if (decelRafRef.current) {
          cancelAnimationFrame(decelRafRef.current);
          decelRafRef.current = 0;
        }
      };

      if (shouldSpin) {
        cancelDecel();
        try {
          anim.playbackRate = targetRate;
          if (anim.playState !== 'running') {
            anim.play();
          }
        } catch {}
        return;
      }

      // Freeze immediately without spin-down burn when app is backgrounded or FX disabled
      if (!fxEnabled || !appFocused) {
        cancelDecel();
        try {
          anim.pause();
        } catch {}
        return;
      }

      // Playing -> Paused transition while visible & focused: smooth vinyl coast-down over 450ms
      cancelDecel();
      if (anim.playState !== 'running') {
        try {
          anim.pause();
        } catch {}
        return;
      }

      const startRate = Math.max(0.05, anim.playbackRate || targetRate);
      const startMs = performance.now();

      const decelStep = (now: number) => {
        const progress = Math.min(1, (now - startMs) / VINYL_DECEL_DURATION_MS);
        const easedOut = 1 - (1 - progress) * (1 - progress);
        const nextRate = Math.max(0, startRate * (1 - easedOut));

        try {
          anim.playbackRate = nextRate;
        } catch {}

        if (progress < 1) {
          decelRafRef.current = requestAnimationFrame(decelStep);
        } else {
          decelRafRef.current = 0;
          try {
            anim.pause();
          } catch {}
        }
      };

      decelRafRef.current = requestAnimationFrame(decelStep);
      return cancelDecel;
    }, [shouldSpin, isPlaying, fxEnabled, appFocused, targetRate]);

    return (
      <div
        className={`relative flex items-center justify-center select-none ${className}`}
        data-testid="vinyl-artwork-deck"
        data-vinyl-spinning={shouldSpin ? 'true' : 'false'}
        data-playback-rate={targetRate.toFixed(2)}
      >
        {/* Pre-feathered Aurora Pulse Ring behind active cover */}
        {fxEnabled && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute rounded-full"
            style={{
              width: compact ? 124 : 156,
              height: compact ? 124 : 156,
            }}
          >
            <AuroraPulseRing
              active={fxEnabled}
              isPlaying={isPlaying}
              compact={compact}
              className="w-full h-full"
            />
          </div>
        )}

        {/* Synchronized Jacket + Peeking Rotating Vinyl Disc */}
        <div
          className={`relative flex items-center justify-center ${
            fxEnabled ? 'cinema-levitate' : ''
          }`}
          style={
            fxEnabled
              ? {
                  animationPlayState: shouldSpin ? 'running' : 'paused',
                  willChange: 'transform',
                }
              : undefined
          }
        >
          {/* Peeking Circular Vinyl Record (GPU translate3d reveal + compositor rotation) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-0 transition-transform duration-500 ease-out"
            style={{
              transform: fxEnabled
                ? `translate3d(${isPlaying ? '38%' : '14%'}, 0, 0)`
                : 'translate3d(0, 0, 0)',
              opacity: fxEnabled ? (isPlaying ? 1 : 0.8) : 0,
              willChange: 'transform, opacity',
            }}
          >
            <div
              ref={vinylSpinRef}
              className={`${discSize} rounded-full relative flex items-center justify-center border border-white/15 bg-[#090612] ${
                !supportsWaapi && fxEnabled ? 'vinyl-disc-spin' : ''
              }`}
              style={{
                willChange: 'transform',
                animationPlayState:
                  !supportsWaapi && shouldSpin ? 'running' : !supportsWaapi ? 'paused' : undefined,
                backgroundImage:
                  'conic-gradient(from 35deg, rgba(255,255,255,0.16) 0deg, transparent 52deg, transparent 180deg, rgba(255,255,255,0.10) 212deg, transparent 272deg), repeating-radial-gradient(circle at center, rgba(255,255,255,0.065) 0px, rgba(255,255,255,0.065) 1px, rgba(8,5,18,0.95) 2px, rgba(8,5,18,0.95) 4px)',
              }}
            >
              {/* Center Accented Label */}
              <div
                className={`${labelSize} rounded-full flex items-center justify-center border border-white/25`}
                style={{
                  background:
                    'radial-gradient(circle at 35% 35%, var(--track-accent-1, #ff4f6d), var(--track-accent-2, #8b5cf6) 78%, #140a33 100%)',
                }}
              >
                <div className="w-2 h-2 rounded-full bg-[#0d071d] border border-white/30" />
              </div>
            </div>
          </div>

          {/* Active Album Artwork Jacket */}
          <div
            className={`relative z-10 ${jacketSize} rounded-xl overflow-hidden border border-white/20 bg-[#140a33] transition-transform duration-500 ease-out`}
            style={{
              transform: fxEnabled && isPlaying ? 'translate3d(-14%, 0, 0)' : 'translate3d(0, 0, 0)',
              willChange: 'transform',
            }}
          >
            <img
              src={thumbnail}
              alt={title}
              className="w-full h-full object-cover"
              onError={handleThumbnailError}
            />
          </div>
        </div>
      </div>
    );
  }
);
