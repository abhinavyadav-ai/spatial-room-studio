import React, { useRef, useEffect } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import type { VisualizerType } from '../stores/audioStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useAudioStore } from '../stores/audioStore';
import { useYouTubeStore } from '../stores/youtubeStore';
import { isAppFocused, subscribeAppFocus } from '../utils/windowFocus';

interface AudioVisualizerProps {
  type: VisualizerType;
  className?: string;
  allowInCinema?: boolean;
}

export const AudioVisualizer: React.FC<AudioVisualizerProps> = ({
  type,
  className = 'w-full h-full',
  allowInCinema = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { gpuVisualEffects, cpuSaverMode, visualFxMode, directSafeMode } = useSettingsStore();
  const isLocalPlaying = useAudioStore((s) => s.isPlaying);
  const isYtPlaying = useYouTubeStore((s) => s.isPlaying);
  const isPlaying = isLocalPlaying || isYtPlaying;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = 720;
    canvas.height = 320;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!isPlaying || visualFxMode === 'off' || directSafeMode || allowInCinema || type === 'ferrofluid' || type === 'particles') {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let animId = 0;
    let disposed = false;
    let onScreen = true;
    const fftSize = 1024;
    const freqData = new Uint8Array(fftSize / 2);
    const timeData = new Uint8Array(fftSize);

    // Cache gradients once per canvas lifecycle instead of allocating 64x per frame
    const cachedWidth = canvas.width;
    const cachedHeight = canvas.height;
    const waveformGrad = ctx.createLinearGradient(0, 0, cachedWidth, 0);
    waveformGrad.addColorStop(0, '#38BDF8');
    waveformGrad.addColorStop(0.5, '#818CF8');
    waveformGrad.addColorStop(1, '#C084FC');

    const spectrumGrad = ctx.createLinearGradient(0, cachedHeight, 0, 0);
    spectrumGrad.addColorStop(0, '#06B6D4');
    spectrumGrad.addColorStop(0.6, '#38BDF8');
    spectrumGrad.addColorStop(1, '#A855F7');

    // Peak holding for spectrum visualizer
    const peakCaps = new Float32Array(128).fill(0);

    // Bass reactive shockwave rings
    let shockwaveRadius = 0;

    let lastFrameTime = performance.now();

    const canRenderVisuals = () =>
      !disposed && onScreen &&
      !document.hidden &&
      isAppFocused() &&
      !useAudioStore.getState().isCinemaOpen;

    const render = (now: number) => {
      if (!canRenderVisuals()) {
        animId = 0;
        return;
      }
      animId = requestAnimationFrame(render);

      // Liquid Wave throttled at 28 FPS; 30 FPS when CPU Saver or GPU effects disabled; 60 FPS active cap
      const minFrameMs =
        type === 'liquid-wave' ? 35.7 : cpuSaverMode || !gpuVisualEffects ? 32 : 15;
      if (now - lastFrameTime < minFrameMs) {
        return;
      }
      lastFrameTime = now;

      audioEngine.getAnalyserData(freqData, timeData);

      const width = canvas.width;
      const height = canvas.height;

      // Clear Canvas
      ctx.clearRect(0, 0, width, height);

      // Compute average bass energy (bins 1 to 8: ~20Hz to 160Hz)
      let bassEnergy = 0;
      for (let i = 1; i <= 8; i++) {
        bassEnergy += freqData[i];
      }
      bassEnergy = bassEnergy / 8 / 255;

      // 1. WAVEFORM RIBBON
      if (type === 'waveform') {
        ctx.lineWidth = gpuVisualEffects ? 2.5 : 1.8;
        ctx.strokeStyle = waveformGrad;
        ctx.beginPath();

        const sliceWidth = width / timeData.length;
        let x = 0;

        for (let i = 0; i < timeData.length; i++) {
          const v = timeData[i] / 128.0;
          const y = (v * height) / 2;

          if (i === 0) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
          x += sliceWidth;
        }

        ctx.stroke();

        // Subtle glow reflection
        if (gpuVisualEffects) {
          ctx.lineWidth = 1.0;
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
          ctx.stroke();
        }
      }

      // 2. SPECTRUM WITH FALLING PEAK CAPS
      else if (type === 'spectrum') {
        const barCount = 64;
        const barWidth = (width / barCount) * 0.75;
        const gap = (width / barCount) * 0.25;

        for (let i = 0; i < barCount; i++) {
          // Bin scaling with logarithmic emphasis
          const binIndex = Math.floor(Math.pow(i / barCount, 1.4) * (freqData.length * 0.65));
          const val = freqData[binIndex] || 0;
          const barHeight = (val / 255) * (height * 0.85);

          // Update peak falling caps
          if (barHeight > peakCaps[i]) {
            peakCaps[i] = barHeight;
          } else {
            peakCaps[i] = Math.max(0, peakCaps[i] - 1.2);
          }

          const x = i * (barWidth + gap) + gap / 2;
          const y = height - barHeight;

          ctx.fillStyle = spectrumGrad;
          ctx.fillRect(x, y, barWidth, barHeight);

          // Falling Peak Cap
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(x, height - peakCaps[i] - 3, barWidth, 2);
        }
      }

      // 3. CIRCULAR RADIAL VISUALIZER
      else if (type === 'circular') {
        const centerX = width / 2;
        const centerY = height / 2;
        const baseRadius = Math.min(centerX, centerY) * 0.45;
        const totalBars = 80;

        ctx.save();
        ctx.translate(centerX, centerY);

        // Center album glow core
        const coreRadius = baseRadius * (1 + bassEnergy * 0.15);
        ctx.beginPath();
        ctx.arc(0, 0, coreRadius, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = `rgba(56, 189, 248, ${0.4 + bassEnergy * 0.6})`;
        ctx.stroke();

        for (let i = 0; i < totalBars; i++) {
          const angle = (i / totalBars) * Math.PI * 2;
          const binIdx = Math.floor((i / totalBars) * (freqData.length * 0.45));
          const val = freqData[binIdx] / 255;
          const barLen = val * (baseRadius * 0.7);

          const x1 = Math.cos(angle) * (coreRadius + 4);
          const y1 = Math.sin(angle) * (coreRadius + 4);
          const x2 = Math.cos(angle) * (coreRadius + 4 + barLen);
          const y2 = Math.sin(angle) * (coreRadius + 4 + barLen);

          ctx.strokeStyle = `hsl(${190 + (i / totalBars) * 80}, 90%, 65%)`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }

        ctx.restore();
      }

      // 4. SPECTRUM BARS FALLBACK (replaces removed liquid-wave multi-ribbon shader)
      else if (type === 'liquid-wave') {
        const barCount = 48;
        const barWidth = (width / barCount) * 0.72;
        let bx = 0;
        ctx.fillStyle = spectrumGrad;
        for (let i = 0; i < barCount; i++) {
          const amp = freqData[i * 2] / 255;
          const barH = Math.max(2, amp * height * 0.85);
          ctx.fillRect(bx, height - barH, barWidth, barH);
          bx += width / barCount;
        }
      }

      // 5. BASS-REACTIVE KINETIC CORE & SHOCKWAVES
      else if (type === 'bass') {
        const centerX = width / 2;
        const centerY = height / 2;
        const maxRadius = Math.min(centerX, centerY) * 0.85;

        // Animate expanding shockwave
        shockwaveRadius += 3.5 + bassEnergy * 10;
        if (shockwaveRadius > maxRadius) {
          shockwaveRadius = 25;
        }

        // Concentric expanding shockwaves
        for (let ring = 0; ring < 3; ring++) {
          const r = (shockwaveRadius + ring * (maxRadius / 3)) % maxRadius;
          const alpha = (1 - r / maxRadius) * (0.2 + bassEnergy * 0.8);
          ctx.beginPath();
          ctx.arc(centerX, centerY, r, 0, Math.PI * 2);
          ctx.lineWidth = 2 + bassEnergy * 3;
          ctx.strokeStyle = `rgba(244, 63, 94, ${alpha})`;
          ctx.stroke();
        }

        // Pulsing bass heart
        const coreSize = 35 + bassEnergy * 55;
        const grad = ctx.createRadialGradient(centerX, centerY, 5, centerX, centerY, coreSize);
        grad.addColorStop(0, '#FDA4AF');
        grad.addColorStop(0.5, '#F43F5E');
        grad.addColorStop(1, 'rgba(225, 29, 72, 0)');

        ctx.beginPath();
        ctx.arc(centerX, centerY, coreSize, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        // Real-time Bass Sub-dB Readout
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`SUB ENERGY: ${Math.round(bassEnergy * 100)}%`, centerX, centerY + 5);
      }
    };

    if (canRenderVisuals()) {
      animId = requestAnimationFrame(render);
    }

    const syncLoopState = () => {
      if (canRenderVisuals() && animId === 0) {
        lastFrameTime = performance.now();
        animId = requestAnimationFrame(render);
      } else if (!canRenderVisuals() && animId !== 0) {
        cancelAnimationFrame(animId);
        animId = 0;
      }
    };

    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      syncLoopState();
    });
    observer.observe(canvas);
    const unsubCinema = useAudioStore.subscribe((next, prev) => {
      if (next.isCinemaOpen !== prev.isCinemaOpen) syncLoopState();
    });
    const unsubFocus = subscribeAppFocus(() => syncLoopState());
    document.addEventListener('visibilitychange', syncLoopState);

    return () => {
      disposed = true;
      canvas.width = canvas.height = 0;
      observer.disconnect();
      unsubCinema();
      unsubFocus();
      document.removeEventListener('visibilitychange', syncLoopState);
      if (animId !== 0) cancelAnimationFrame(animId);
    };
  }, [type, gpuVisualEffects, cpuSaverMode, visualFxMode, directSafeMode, allowInCinema, isPlaying]);

  return (
    <div className={`relative overflow-hidden rounded-2xl ${className}`}>
      <canvas
        ref={canvasRef}
        width={720}
        height={320}
        className="w-full h-full block"
      />
    </div>
  );
};
