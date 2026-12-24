import { StemDSPMatrix } from './StemDSPMatrix';
import { MultiTrackStemPlayer } from './MultiTrackStemPlayer';

export type StemType = 'vocals' | 'drums' | 'bass' | 'other';

export type StemPresetName =
  | 'Original (Reset)'
  | 'Voice Extract (Vocals Only)'
  | 'Drum Extract (Drums Only)'
  | 'Karaoke (Remove Vocals)'
  | 'Vocal Mix (Studio Boost)'
  | 'Full Mix'
  | 'Acapella'
  | 'Karaoke'
  | 'Drums & Bass Club'
  | 'Bass Isolation';

export interface StemChannelState {
  type: StemType;
  label: string;
  volume: number; // 0.0 to 1.5
  muted: boolean;
  soloed: boolean;
  rms: number; // 0.0 to 1.0
}

export class StemMixerEngine {
  private static instance: StemMixerEngine | null = null;
  public ctx: AudioContext;
  public output: GainNode;

  // Mode A: Instant Live 4-Stem DSP Matrix (0ms, real-time on YouTube & local audio)
  public liveMatrix: StemDSPMatrix;

  // Mode B: True Studio AI 4-Stem Synchronized Multi-Track Player (Demucs)
  public studioPlayer: MultiTrackStemPlayer;

  // Current active mode
  public activeMode: 'live' | 'studio' = 'live';
  public isDspFallbackMode: boolean = false;

  public get dspInput(): GainNode {
    return this.liveMatrix.input;
  }

  public channelStates: Record<StemType, StemChannelState> = {
    vocals: { type: 'vocals', label: 'Vocals', volume: 1.0, muted: false, soloed: false, rms: 0 },
    drums: { type: 'drums', label: 'Drums', volume: 1.0, muted: false, soloed: false, rms: 0 },
    bass: { type: 'bass', label: 'Bass', volume: 1.0, muted: false, soloed: false, rms: 0 },
    other: { type: 'other', label: 'Instruments', volume: 1.0, muted: false, soloed: false, rms: 0 },
  };

  private constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.output = ctx.createGain();
    this.output.gain.value = 1.0;

    // Initialize Mode A and Mode B engines
    this.liveMatrix = new StemDSPMatrix(ctx);
    this.studioPlayer = new MultiTrackStemPlayer(ctx);

    // Route studio multi-track player output to this.output (which connects to AudioEngine.inputBus)
    this.studioPlayer.output.connect(this.output);
  }

  public static getInstance(ctx?: AudioContext): StemMixerEngine {
    if (!StemMixerEngine.instance && ctx) {
      StemMixerEngine.instance = new StemMixerEngine(ctx);
    }
    return StemMixerEngine.instance!;
  }

  public setMode(mode: 'live' | 'studio'): void {
    this.activeMode = mode;
    this.isDspFallbackMode = mode === 'live';
    if (mode === 'live') {
      this.studioPlayer.pause();
    } else {
      import('./PlaybackManager')
        .then(({ PlaybackManager }) => {
          PlaybackManager.getInstance(this.ctx).pause();
        })
        .catch(() => {});
    }
    this.syncChannels();
    import('../stores/nativeDualStore')
      .then(({ useNativeDualStore }) => useNativeDualStore.getState().syncStemRoutingTransport())
      .catch(() => {});
  }

  public async loadStems(urls: Record<StemType, string>): Promise<void> {
    await this.studioPlayer.loadStems(urls);
    this.setMode('studio');
  }

  public play(offsetSec = 0): void {
    this.studioPlayer.play(offsetSec);
  }

  public pause(): void {
    this.studioPlayer.pause();
  }

  public togglePlay(): void {
    if (this.studioPlayer.getIsPlaying()) {
      this.studioPlayer.pause();
    } else {
      this.studioPlayer.play();
    }
  }

  public seek(seconds: number): void {
    this.studioPlayer.seek(seconds);
  }

  public getCurrentTime(): number {
    return this.studioPlayer.getCurrentTime();
  }

  public getDuration(): number {
    return this.studioPlayer.getDuration();
  }

  public setStemVolume(type: StemType, volume: number): void {
    const clamped = Math.max(0.0, Math.min(1.5, volume));
    this.channelStates[type].volume = clamped;
    this.syncChannels();
  }

  public toggleMute(type: StemType): void {
    this.channelStates[type].muted = !this.channelStates[type].muted;
    this.syncChannels();
  }

  public toggleSolo(type: StemType): void {
    this.channelStates[type].soloed = !this.channelStates[type].soloed;
    this.syncChannels();
  }

  public applyPreset(name: StemPresetName | string): void {
    switch (name) {
      case 'Original (Reset)':
      case 'Full Mix':
      case 'Original':
        this.setAllVolumes(1.0, 1.0, 1.0, 1.0);
        this.clearMutesAndSolos();
        break;
      case 'Voice Extract (Vocals Only)':
      case 'Acapella':
      case 'Voice Extract':
        this.setAllVolumes(1.2, 0.0, 0.0, 0.0);
        this.clearMutesAndSolos();
        break;
      case 'Drum Extract (Drums Only)':
      case 'Drum Extract':
        this.setAllVolumes(0.0, 1.25, 0.2, 0.0);
        this.clearMutesAndSolos();
        break;
      case 'Karaoke (Remove Vocals)':
      case 'Karaoke':
        this.setAllVolumes(0.0, 1.0, 1.0, 1.0);
        this.clearMutesAndSolos();
        break;
      case 'Vocal Mix (Studio Boost)':
      case 'Vocal Mix':
        this.setAllVolumes(1.3, 0.85, 0.9, 0.75);
        this.clearMutesAndSolos();
        break;
      case 'Drums & Bass Club':
        this.setAllVolumes(0.0, 1.25, 1.35, 0.35);
        this.clearMutesAndSolos();
        break;
      case 'Bass Isolation':
        this.setAllVolumes(0.0, 0.0, 1.4, 0.0);
        this.clearMutesAndSolos();
        break;
    }
  }

  private setAllVolumes(vocals: number, drums: number, bass: number, other: number): void {
    this.channelStates.vocals.volume = vocals;
    this.channelStates.drums.volume = drums;
    this.channelStates.bass.volume = bass;
    this.channelStates.other.volume = other;
  }

  private clearMutesAndSolos(): void {
    for (const st of Object.values(this.channelStates)) {
      st.muted = false;
      st.soloed = false;
    }
    this.syncChannels();
  }

  private syncChannels(): void {
    const anySoloed = Object.values(this.channelStates).some((s) => s.soloed);
    const types: StemType[] = ['vocals', 'drums', 'bass', 'other'];

    let allDefault = true;

    for (const type of types) {
      const state = this.channelStates[type];
      let effectiveGain = state.volume;

      if (anySoloed) {
        effectiveGain = state.soloed ? state.volume : 0.0;
      } else if (state.muted) {
        effectiveGain = 0.0;
      }

      if (effectiveGain !== 1.0) {
        allDefault = false;
      }

      // Update Mode A: Live Matrix
      this.liveMatrix.setStemGain(type, effectiveGain);

      // Update Mode B: Studio Player
      this.studioPlayer.setStemGain(type, effectiveGain);
    }

    // Set Live Matrix bypass: if all stems are at 1.0 and no solo/mute, pass bit-perfect dry audio!
    this.liveMatrix.setBypass(allDefault);
  }

  public getChannelStates(): Record<StemType, StemChannelState> {
    const types: StemType[] = ['vocals', 'drums', 'bass', 'other'];
    for (const t of types) {
      if (this.activeMode === 'studio') {
        this.channelStates[t].rms = this.studioPlayer.getStemRms(t);
      } else {
        this.channelStates[t].rms = this.liveMatrix.getStemRms(t);
      }
    }
    return { ...this.channelStates };
  }
}
