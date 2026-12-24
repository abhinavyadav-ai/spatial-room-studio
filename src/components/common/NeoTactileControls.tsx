import React, { useEffect, useRef, useState } from 'react';
import { createDebouncedTransition, runTransitionSafe } from '../../utils/uiAudioIsolation';

interface NeoToggleProps {
  checked: boolean;
  onChange: () => void;
  label?: string;
  disabled?: boolean;
  className?: string;
}

export const NeoToggle: React.FC<NeoToggleProps> = ({
  checked,
  onChange,
  label,
  disabled = false,
  className = '',
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => runTransitionSafe(onChange)}
      data-checked={checked ? 'true' : 'false'}
      className={`nt-toggle disabled:opacity-45 disabled:cursor-not-allowed ${className}`}
    >
      <span className="nt-toggle-thumb" />
    </button>
  );
};

interface NeoSliderProps {
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  debounceMs?: number;
  disabled?: boolean;
  showTicks?: boolean;
  ariaLabel?: string;
  className?: string;
}

export const NeoSlider: React.FC<NeoSliderProps> = ({
  min,
  max,
  step = 0.01,
  value,
  onChange,
  debounceMs = 50,
  disabled = false,
  showTicks = false,
  ariaLabel,
  className = '',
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

  const span = max - min || 1;
  const pct = Math.max(0, Math.min(100, ((localValue - min) / span) * 100));

  return (
    <div className={`w-full ${className}`}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={localValue}
        disabled={disabled}
        aria-label={ariaLabel}
        onPointerDown={() => {
          isDraggingRef.current = true;
        }}
        onPointerUp={() => {
          isDraggingRef.current = false;
          flush();
        }}
        onBlur={() => {
          isDraggingRef.current = false;
          flush();
        }}
        onChange={handleChange}
        style={{ ['--nt-pct' as string]: `${pct}%` }}
        className="w-full"
      />
      {showTicks && (
        <div className="flex justify-between px-1 mt-1 pointer-events-none" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <span key={i} className="w-px h-1.5 bg-slate-400/35 rounded-full" />
          ))}
        </div>
      )}
    </div>
  );
};

interface NeoDottedLoaderProps {
  size?: number;
  label?: string;
  className?: string;
}

export const NeoDottedLoader: React.FC<NeoDottedLoaderProps> = ({
  size = 28,
  label,
  className = '',
}) => {
  const dots = Array.from({ length: 12 }, (_, idx) => {
    const angle = (idx / 12) * Math.PI * 2;
    const cx = 16 + Math.cos(angle) * 11.5;
    const cy = 16 + Math.sin(angle) * 11.5;
    const isCyan = idx % 2 === 0;
    const opacity = 0.3 + ((idx + 1) / 12) * 0.7;
    return { cx, cy, isCyan, opacity };
  });

  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        className="nt-dotted-spinner shrink-0"
        aria-hidden="true"
      >
        {dots.map((d, idx) => (
          <circle
            key={idx}
            cx={d.cx}
            cy={d.cy}
            r={idx >= 9 ? 2.2 : 1.7}
            fill={d.isCyan ? '#2ee6ff' : '#f4f7fc'}
            opacity={d.opacity}
          />
        ))}
      </svg>
      {label && <span className="text-xs font-semibold text-cyan-200">{label}</span>}
    </span>
  );
};
