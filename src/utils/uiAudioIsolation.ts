import React, { startTransition, useEffect, useRef, useState } from 'react';

export function formatSeekTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export interface RefSeekBarSyncOptions {
  /** Reads live `{ currentTime, duration }` directly from store state without React subscriptions. */
  getSnapshot: () => { currentTime: number; duration: number };
  /** Registers store listeners that invoke `schedulePaint` and returns an unsubscribe cleanup. */
  subscribe: (schedulePaint: () => void) => () => void;
  /** Invoked when the user interacts with the range slider. */
  onSeek: (seconds: number) => void;
  /** Optional CSS variable updated with `0%..100%` progress on the range input (e.g. `--nt-pct`). */
  cssPctVar?: string;
  /** When true, updates the range input's `title` tooltip with `current / duration`. */
  syncTitle?: boolean;
  /** Maximum DOM update frame rate (default 24 FPS). */
  fps?: number;
}

/**
 * Drives seek bar thumbs, fill bars, and time labels via direct DOM refs
 * inside a ~24 FPS requestAnimationFrame loop so playback progress ticks
 * never trigger React component re-renders.
 */
export function useRefSeekBarSync({
  getSnapshot,
  subscribe,
  onSeek,
  cssPctVar,
  syncTitle = false,
  fps = 24,
}: RefSeekBarSyncOptions) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const currentLabelRef = useRef<HTMLSpanElement | null>(null);
  const durationLabelRef = useRef<HTMLSpanElement | null>(null);
  const fillScaleRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);

  const getSnapshotRef = useRef(getSnapshot);
  const onSeekRef = useRef(onSeek);

  useEffect(() => {
    getSnapshotRef.current = getSnapshot;
  }, [getSnapshot]);

  useEffect(() => {
    onSeekRef.current = onSeek;
  }, [onSeek]);

  useEffect(() => {
    let rafId = 0;
    let lastPaintMs = 0;
    const minIntervalMs = 1000 / Math.max(1, fps);

    const paint = (timeSec: number, durationSec: number) => {
      const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
      const clampedTime =
        Number.isFinite(timeSec) && timeSec > 0 ? Math.min(timeSec, safeDur || timeSec) : 0;
      const maxAttr = String(safeDur || 100);
      const ratio = safeDur > 0 ? Math.min(1, Math.max(0, clampedTime / safeDur)) : 0;

      if (inputRef.current) {
        if (inputRef.current.max !== maxAttr) {
          inputRef.current.max = maxAttr;
        }
        if (!isDraggingRef.current) {
          inputRef.current.value = String(clampedTime);
        }
        if (cssPctVar) {
          inputRef.current.style.setProperty(cssPctVar, `${ratio * 100}%`);
        }
        if (syncTitle) {
          const titleStr = `${formatSeekTime(clampedTime)} / ${formatSeekTime(safeDur)}`;
          if (inputRef.current.title !== titleStr) {
            inputRef.current.title = titleStr;
          }
        }
      }

      if (fillScaleRef.current) {
        fillScaleRef.current.style.transform = `scaleX(${ratio})`;
      }

      if (currentLabelRef.current) {
        const formatted = formatSeekTime(clampedTime);
        if (currentLabelRef.current.textContent !== formatted) {
          currentLabelRef.current.textContent = formatted;
        }
      }

      if (durationLabelRef.current) {
        const formatted = formatSeekTime(safeDur);
        if (durationLabelRef.current.textContent !== formatted) {
          durationLabelRef.current.textContent = formatted;
        }
      }
    };

    const flushPaint = () => {
      rafId = 0;
      if (typeof document !== 'undefined' && document.hidden) return;
      lastPaintMs = performance.now();
      const { currentTime, duration } = getSnapshotRef.current();
      paint(currentTime, duration);
    };

    const schedulePaint = () => {
      if (isDraggingRef.current || rafId !== 0) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      if (typeof requestAnimationFrame !== 'function') {
        flushPaint();
        return;
      }
      const tick = () => {
        if (performance.now() - lastPaintMs >= minIntervalMs) {
          flushPaint();
        } else {
          rafId = requestAnimationFrame(tick);
        }
      };
      rafId = requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      if (!document.hidden) schedulePaint();
    };

    const initSnap = getSnapshotRef.current();
    paint(initSnap.currentTime, initSnap.duration);

    const unsub = subscribe(schedulePaint);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility, { passive: true });
    }

    return () => {
      unsub();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      if (rafId !== 0 && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
  }, [subscribe, fps, cssPctVar, syncTitle]);

  const inputProps = {
    ref: inputRef,
    defaultValue: 0,
    onPointerDown: () => {
      isDraggingRef.current = true;
    },
    onPointerUp: () => {
      isDraggingRef.current = false;
    },
    onBlur: () => {
      isDraggingRef.current = false;
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const nextSec = parseFloat(e.target.value);
      const { duration } = getSnapshotRef.current();
      const safeDur = Number.isFinite(duration) && duration > 0 ? duration : 0;
      const ratio = safeDur > 0 ? Math.min(1, Math.max(0, nextSec / safeDur)) : 0;
      if (cssPctVar && inputRef.current) {
        inputRef.current.style.setProperty(cssPctVar, `${ratio * 100}%`);
      }
      if (fillScaleRef.current) {
        fillScaleRef.current.style.transform = `scaleX(${ratio})`;
      }
      if (currentLabelRef.current) {
        currentLabelRef.current.textContent = formatSeekTime(nextSec);
      }
      onSeekRef.current(nextSec);
    },
  };

  return {
    inputProps,
    currentLabelRef,
    durationLabelRef,
    fillScaleRef,
  };
}

/**
 * Yields UI state transitions to higher-priority audio/compositor work.
 */
export function runTransitionSafe(fn: () => void): void {
  if (typeof startTransition === 'function') {
    startTransition(fn);
  } else {
    fn();
  }
}

/**
 * Schedules non-critical background/persistence work when the main thread is idle.
 */
export function runDeferredIdle(fn: () => void): () => void {
  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    const win = window as unknown as {
      requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback: (id: number) => void;
    };
    const id = win.requestIdleCallback(fn, { timeout: 250 });
    return () => win.cancelIdleCallback(id);
  }
  const timer = globalThis.setTimeout(fn, 0);
  return () => globalThis.clearTimeout(timer);
}

interface DebouncedRangeInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: number;
  onChange: (value: number) => void;
  debounceMs?: number;
}

/**
 * Creates a debounced dispatcher wrapped in React.startTransition so rapid slider
 * movements coalesce cleanly (default 60ms) with deterministic flush and cancel.
 */
export function createDebouncedTransition<T>(
  delayMs: number,
  dispatch: (value: T) => void
): {
  schedule: (next: T) => void;
  flush: () => void;
  cancel: () => void;
} {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let hasPending = false;
  let latestValue!: T;

  const schedule = (next: T) => {
    latestValue = next;
    if (delayMs <= 0) {
      hasPending = false;
      runTransitionSafe(() => dispatch(next));
      return;
    }
    hasPending = true;
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      hasPending = false;
      const v = latestValue;
      runTransitionSafe(() => dispatch(v));
    }, delayMs);
  };

  const flush = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (hasPending) {
      hasPending = false;
      const v = latestValue;
      runTransitionSafe(() => dispatch(v));
    }
  };

  const cancel = () => {
    hasPending = false;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  return { schedule, flush, cancel };
}

/**
 * Clamps playbackRate/speed safely for GPU vinyl disc rotation.
 */
export function clampVinylPlaybackRate(playbackSpeed: number): number {
  if (!Number.isFinite(playbackSpeed)) return 1;
  return Math.max(0.25, Math.min(2.5, playbackSpeed));
}

/**
 * Drop-in range input with local 60 FPS thumb feedback and 60ms debounced
 * startTransition dispatch so dragging DSP/delay sliders never starves AudioContext.
 */
export const DebouncedRangeInput: React.FC<DebouncedRangeInputProps> = ({
  value,
  onChange,
  debounceMs = 60,
  onPointerDown,
  onPointerUp,
  onBlur,
  ...rest
}) => {
  const [localValue, setLocalValue] = useState<number>(value);
  const isDraggingRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const debouncerRef = useRef<ReturnType<typeof createDebouncedTransition<number>> | null>(null);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const debouncer = createDebouncedTransition<number>(debounceMs, (v) => onChangeRef.current(v));
    debouncerRef.current = debouncer;
    return () => {
      debouncer.cancel();
      if (debouncerRef.current === debouncer) {
        debouncerRef.current = null;
      }
    };
  }, [debounceMs]);

  useEffect(() => {
    if (!isDraggingRef.current) {
      setLocalValue(value);
    }
  }, [value]);

  const flush = () => {
    debouncerRef.current?.flush();
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = parseFloat(e.target.value);
    setLocalValue(next);
    if (debouncerRef.current) {
      debouncerRef.current.schedule(next);
    } else {
      runTransitionSafe(() => onChangeRef.current(next));
    }
  };

  return React.createElement('input', {
    ...rest,
    type: 'range',
    value: localValue,
    onPointerDown: (e: React.PointerEvent<HTMLInputElement>) => {
      isDraggingRef.current = true;
      onPointerDown?.(e);
    },
    onPointerUp: (e: React.PointerEvent<HTMLInputElement>) => {
      isDraggingRef.current = false;
      flush();
      onPointerUp?.(e);
    },
    onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
      isDraggingRef.current = false;
      flush();
      onBlur?.(e);
    },
    onChange: handleChange,
  });
};
