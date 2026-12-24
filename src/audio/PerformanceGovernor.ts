import { audioEngine } from './AudioEngine';
import { isAppFocused } from '../utils/windowFocus';

export type GovernorLevel = 0 | 1 | 2 | 3 | 4 | 5;

export interface GovernorSnapshot {
  autoEnabled: boolean;
  level: GovernorLevel;
  label: string;
  reason: string | null;
  activeMitigations: string[];
  avgLoopJitterMs: number;
  maxLoopJitterMs: number;
  underrunDelta: number;
  jsHeapUsedMb: number | null;
  jsHeapLimitMb: number | null;
  lastEvaluatedAt: number;
}

const LEVEL_LABELS: Record<GovernorLevel, string> = {
  0: 'Normal (Unthrottled)',
  1: 'Level 1: 30 FPS Visualizers',
  2: 'Level 2: Reduced Visualizer & 3D Detail',
  3: 'Level 3: Decorative Effects Paused',
  4: 'Level 4: Background Analysis Paused (User EQ/DSP Kept)',
  5: 'Level 5: Maximum Stability Buffer Protection',
};

/**
 * Intelligent Audio Performance Governor (Phase 7).
 * Progressively trims non-essential UI & analysis load under genuine stress
 * without silently disabling the user's requested EQ/DSP chain.
 */
export class PerformanceGovernor {
  private static instance: PerformanceGovernor | null = null;

  private autoEnabled = true;
  private level: GovernorLevel = 0;
  private reason: string | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTickWall = 0;
  private lastUnderrunCount = 0;
  private stressStreak = 0;
  private recoveryStreak = 0;
  private avgJitterMs = 0;
  private maxJitterMs = 0;
  private lastUnderrunDelta = 0;
  private lastEvaluatedAt = 0;
  private listeners = new Set<(snap: GovernorSnapshot) => void>();

  // Saved original flags so clean recovery restores user preferences accurately
  private savedCpuSaver: boolean | null = null;
  private savedGpuEffects: boolean | null = null;
  private savedAmbientGlow: boolean | null = null;

  public static getInstance(): PerformanceGovernor {
    if (!PerformanceGovernor.instance) {
      PerformanceGovernor.instance = new PerformanceGovernor();
    }
    return PerformanceGovernor.instance;
  }

  public start(): void {
    if (typeof window === 'undefined' || this.timer !== null) return;
    this.lastTickWall = performance.now();
    this.lastUnderrunCount = audioEngine.getAudioEngineHealth().underrunCount;

    this.timer = setInterval(() => {
      this.evaluateWindow();
    }, 2500);
  }

  public stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public setAutoEnabled(enabled: boolean): void {
    this.autoEnabled = Boolean(enabled);
    if (!this.autoEnabled && this.level > 0) {
      this.applyLevel(0, null);
    } else {
      this.notify();
    }
  }

  public subscribe(listener: (snap: GovernorSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): GovernorSnapshot {
    const perfMem = typeof performance !== 'undefined'
      ? (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory
      : undefined;

    return {
      autoEnabled: this.autoEnabled,
      level: this.level,
      label: LEVEL_LABELS[this.level],
      reason: this.reason,
      activeMitigations: this.getMitigationsForLevel(this.level),
      avgLoopJitterMs: Number(this.avgJitterMs.toFixed(1)),
      maxLoopJitterMs: Number(this.maxJitterMs.toFixed(1)),
      underrunDelta: this.lastUnderrunDelta,
      jsHeapUsedMb: perfMem ? Number((perfMem.usedJSHeapSize / (1024 * 1024)).toFixed(1)) : null,
      jsHeapLimitMb: perfMem ? Number((perfMem.jsHeapSizeLimit / (1024 * 1024)).toFixed(1)) : null,
      lastEvaluatedAt: this.lastEvaluatedAt,
    };
  }

  private getMitigationsForLevel(lvl: GovernorLevel): string[] {
    const out: string[] = [];
    if (lvl >= 1) out.push('Cap visualizers to 30 FPS');
    if (lvl >= 2) out.push('Lower 3D/GPU visualizer resolution');
    if (lvl >= 3) out.push('Pause decorative edge-glow animations');
    if (lvl >= 4) out.push('Pause background DropDetector analysis (EQ/DSP intact)');
    if (lvl >= 5) out.push('Lock Maximum Stability audio buffer profile');
    return out;
  }

  private notify(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => {
      try {
        fn(snap);
      } catch {}
    });
  }

  private evaluateWindow(): void {
    const now = performance.now();
    const expectedMs = 2500;
    const rawDelta = this.lastTickWall > 0 ? now - this.lastTickWall : expectedMs;
    this.lastTickWall = now;

    // Ignore sleep/background suspend spikes when window was hidden
    if (typeof document !== 'undefined' && document.hidden) {
      return;
    }

    const jitterMs = Math.max(0, rawDelta - expectedMs);
    this.avgJitterMs = this.avgJitterMs * 0.65 + jitterMs * 0.35;
    if (jitterMs > this.maxJitterMs) {
      this.maxJitterMs = jitterMs;
    }

    const health = audioEngine.getAudioEngineHealth();
    const underrunDelta = Math.max(0, health.underrunCount - this.lastUnderrunCount);
    this.lastUnderrunCount = health.underrunCount;
    this.lastUnderrunDelta = underrunDelta;
    this.lastEvaluatedAt = Date.now();

    if (!this.autoEnabled) {
      this.notify();
      return;
    }

    const perfMem = (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
    const heapRatio = perfMem && perfMem.jsHeapSizeLimit > 0
      ? perfMem.usedJSHeapSize / perfMem.jsHeapSizeLimit
      : 0;

    let stressReason: string | null = null;
    if (underrunDelta >= 2) {
      stressReason = `${underrunDelta} audio buffer underruns detected`;
    } else if (jitterMs > 260 && isAppFocused()) {
      stressReason = `Renderer event-loop stall (${Math.round(jitterMs)}ms jitter)`;
    } else if (heapRatio > 0.85) {
      stressReason = `High JS heap pressure (${Math.round(heapRatio * 100)}%)`;
    }

    if (stressReason) {
      this.stressStreak++;
      this.recoveryStreak = 0;
      if (this.stressStreak >= 2 && this.level < 5) {
        const nextLevel = (this.level + 1) as GovernorLevel;
        this.applyLevel(nextLevel, stressReason);
        this.stressStreak = 0;
        return;
      }
    } else if (this.level > 0 && jitterMs < 80 && underrunDelta === 0) {
      this.stressStreak = 0;
      this.recoveryStreak++;
      if (this.recoveryStreak >= 4) {
        const nextLevel = (this.level - 1) as GovernorLevel;
        this.applyLevel(nextLevel, nextLevel === 0 ? null : 'Gradual recovery');
        this.recoveryStreak = 0;
        return;
      }
    }

    this.notify();
  }

  public applyLevel(nextLevel: GovernorLevel, reason: string | null): void {
    const prevLevel = this.level;
    this.level = nextLevel;
    this.reason = reason;

    import('../stores/settingsStore')
      .then(({ useSettingsStore }) => {
        const st = useSettingsStore.getState();

        // Capture baseline flags once when leaving Level 0
        if (prevLevel === 0 && nextLevel > 0) {
          this.savedCpuSaver = st.cpuSaverMode;
          this.savedGpuEffects = st.gpuVisualEffects;
          this.savedAmbientGlow = st.ambientEdgeGlow;
        }

        if (nextLevel >= 1) {
          if (!st.cpuSaverMode) st.setCpuSaverMode(true);
        } else if (this.savedCpuSaver !== null) {
          st.setCpuSaverMode(this.savedCpuSaver);
          this.savedCpuSaver = null;
        }

        if (nextLevel >= 2) {
          if (st.gpuVisualEffects) st.setGpuVisualEffects(false);
        } else if (this.savedGpuEffects !== null) {
          st.setGpuVisualEffects(this.savedGpuEffects);
          this.savedGpuEffects = null;
        }

        if (nextLevel >= 3) {
          if (st.ambientEdgeGlow) st.setAmbientEdgeGlow(false);
        } else if (this.savedAmbientGlow !== null) {
          st.setAmbientEdgeGlow(this.savedAmbientGlow);
          this.savedAmbientGlow = null;
        }

        if (nextLevel >= 4) {
          audioEngine.dropDetector.dispose();
        }

        if (nextLevel >= 5) {
          st.setBufferProfile('maximum-stability');
        }
      })
      .catch(() => {});

    this.notify();
  }
}

export const performanceGovernor = PerformanceGovernor.getInstance();
