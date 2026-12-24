import React, { useRef, useEffect } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import type { ParametricBandConfig } from '../audio/modules/ParametricEQModule';
import { useAudioStore } from '../stores/audioStore';
import { isAppFocused, subscribeAppFocus } from '../utils/windowFocus';

interface ParametricEQCanvasProps {
  bands: ParametricBandConfig[];
  isEnabled: boolean;
  selectedBandIndex?: number;
  onSelectBand?: (index: number) => void;
  className?: string;
}

const MIN_FREQ = 20;
const MAX_FREQ = 20000;
const MIN_DB = -15;
const MAX_DB = 15;
const NUM_POINTS = 256;

// Precompute log-spaced frequencies
const FREQUENCIES = new Float32Array(NUM_POINTS);
for (let i = 0; i < NUM_POINTS; i++) {
  FREQUENCIES[i] = MIN_FREQ * Math.pow(MAX_FREQ / MIN_FREQ, i / (NUM_POINTS - 1));
}

export const ParametricEQCanvas: React.FC<ParametricEQCanvasProps> = ({
  bands,
  isEnabled,
  selectedBandIndex,
  onSelectBand,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let animId = 0;

    const render = () => {
      animId = 0;
      if (!isAppFocused() || useAudioStore.getState().isCinemaOpen) {
        return;
      }

      const canvas = canvasRef.current;
      if (!canvas) return;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const width = canvas.width;
      const height = canvas.height;

      // Clear background
      ctx.fillStyle = '#060a12';
      ctx.fillRect(0, 0, width, height);

      // Helper coordinate mapping
      const freqToX = (f: number) => {
        const clampedF = Math.max(MIN_FREQ, Math.min(MAX_FREQ, f));
        return (Math.log10(clampedF / MIN_FREQ) / Math.log10(MAX_FREQ / MIN_FREQ)) * width;
      };

      const dbToY = (db: number) => {
        const clampedDb = Math.max(MIN_DB, Math.min(MAX_DB, db));
        return height / 2 - (clampedDb / (MAX_DB - MIN_DB)) * height;
      };

      // 1. Draw Grid Lines
      ctx.lineWidth = 1;

      // Vertical Frequency Grid Lines
      const gridFreqs = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
      gridFreqs.forEach((freq) => {
        const x = freqToX(freq);
        ctx.strokeStyle = freq === 1000 ? 'rgba(255, 255, 255, 0.15)' : 'rgba(255, 255, 255, 0.05)';
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();

        // Frequency Label
        ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';
        ctx.font = '9px monospace';
        const label = freq >= 1000 ? `${freq / 1000}k` : `${freq}`;
        ctx.fillText(label, x + 2, height - 4);
      });

      // Horizontal dB Grid Lines
      const gridDbs = [-12, -6, 0, 6, 12];
      gridDbs.forEach((db) => {
        const y = dbToY(db);
        if (db === 0) {
          ctx.strokeStyle = 'rgba(6, 182, 212, 0.3)';
          ctx.setLineDash([4, 4]);
        } else {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
          ctx.setLineDash([]);
        }
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
        ctx.setLineDash([]);

        // dB Label
        ctx.fillStyle = db === 0 ? 'rgba(6, 182, 212, 0.7)' : 'rgba(148, 163, 184, 0.5)';
        ctx.font = '9px monospace';
        const label = db > 0 ? `+${db}dB` : `${db}dB`;
        ctx.fillText(label, 4, y - 2);
      });

      // 2. Fetch Frequency Response
      const responseDb = audioEngine.parametricEq.getCombinedFrequencyResponse(FREQUENCIES);

      // 3. Draw Fill under Curve
      ctx.beginPath();
      ctx.moveTo(0, dbToY(0));
      for (let i = 0; i < NUM_POINTS; i++) {
        const x = freqToX(FREQUENCIES[i]);
        const y = dbToY(isEnabled ? responseDb[i] : 0);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(width, dbToY(0));
      ctx.closePath();

      const gradient = ctx.createLinearGradient(0, 0, 0, height);
      if (isEnabled) {
        gradient.addColorStop(0, 'rgba(6, 182, 212, 0.25)');
        gradient.addColorStop(0.5, 'rgba(14, 165, 233, 0.08)');
        gradient.addColorStop(1, 'rgba(2, 132, 199, 0.0)');
      } else {
        gradient.addColorStop(0, 'rgba(100, 116, 139, 0.08)');
        gradient.addColorStop(1, 'rgba(100, 116, 139, 0.0)');
      }
      ctx.fillStyle = gradient;
      ctx.fill();

      // 4. Draw Main Curve
      ctx.beginPath();
      for (let i = 0; i < NUM_POINTS; i++) {
        const x = freqToX(FREQUENCIES[i]);
        const y = dbToY(isEnabled ? responseDb[i] : 0);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = isEnabled ? '#06b6d4' : '#64748b';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // 5. Draw Band Nodes (Bands 1 to 8)
      bands.forEach((band, index) => {
        if (!band.enabled) return;
        const x = freqToX(band.frequency);
        const y = dbToY(band.gain);
        const isSelected = selectedBandIndex === index;

        // Outer glow on selected band
        if (isSelected) {
          ctx.beginPath();
          ctx.arc(x, y, 12, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(6, 182, 212, 0.25)';
          ctx.fill();
          ctx.strokeStyle = '#22d3ee';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        // Inner circle
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, Math.PI * 2);
        ctx.fillStyle = isSelected ? '#06b6d4' : '#0e7490';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Band number text
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 8px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${band.id}`, x, y);
      });
    };

    const scheduleDraw = () => {
      if (animId === 0 && !document.hidden && isAppFocused() && !useAudioStore.getState().isCinemaOpen) {
        animId = requestAnimationFrame(render);
      } else if ((document.hidden || !isAppFocused()) && animId !== 0) {
        cancelAnimationFrame(animId);
        animId = 0;
      }
    };

    scheduleDraw();
    const unsubFocus = subscribeAppFocus(() => scheduleDraw());
    document.addEventListener('visibilitychange', scheduleDraw);

    return () => {
      unsubFocus();
      document.removeEventListener('visibilitychange', scheduleDraw);
      if (animId !== 0) cancelAnimationFrame(animId);
    };
  }, [bands, isEnabled, selectedBandIndex]);

  useEffect(() => {
    const canvas = canvasRef.current;
    return () => {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
  }, []);

  // Handle clicking on canvas to select closest band
  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onSelectBand || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const clickX = ((e.clientX - rect.left) / rect.width) * canvasRef.current.width;
    const clickY = ((e.clientY - rect.top) / rect.height) * canvasRef.current.height;

    const width = canvasRef.current.width;
    const height = canvasRef.current.height;

    let closestIdx = -1;
    let minDist = 30; // 30px detection radius

    bands.forEach((band, idx) => {
      const bx = (Math.log10(Math.max(MIN_FREQ, band.frequency) / MIN_FREQ) / Math.log10(MAX_FREQ / MIN_FREQ)) * width;
      const by = height / 2 - (band.gain / (MAX_DB - MIN_DB)) * height;
      const dist = Math.hypot(clickX - bx, clickY - by);
      if (dist < minDist) {
        minDist = dist;
        closestIdx = idx;
      }
    });

    if (closestIdx !== -1) {
      onSelectBand(closestIdx);
    }
  };

  return (
    <div className={`relative rounded-xl overflow-hidden border border-white/10 ${className}`}>
      <canvas
        ref={canvasRef}
        width={720}
        height={200}
        onClick={handleCanvasClick}
        className="w-full h-48 block cursor-crosshair"
      />
    </div>
  );
};
