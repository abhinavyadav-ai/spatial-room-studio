import { useAudioStore } from '../stores/audioStore';
import { useAmbientMixerStore } from '../stores/ambientMixerStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useYouTubeStore } from '../stores/youtubeStore';
import { youtubeClient } from './youtubeClient';

export type AutoDjMoodId =
  | 'gym-hard-bass'
  | 'late-night-drive'
  | 'deep-study-focus'
  | 'party-dual-bass'
  | 'cinema-8d-chill';

export interface AutoDjMoodPreset {
  id: AutoDjMoodId;
  label: string;
  subtitle: string;
  query: string;
}

export const AUTO_DJ_MOODS: AutoDjMoodPreset[] = [
  {
    id: 'gym-hard-bass',
    label: 'Gym Hard Bass',
    subtitle: 'Bass EQ + Phonk 1.0x',
    query: 'phonk gym workout hard bass music',
  },
  {
    id: 'late-night-drive',
    label: 'Late Night Drive',
    subtitle: '0.88x Slowed + 15% Rain',
    query: 'lofi chill late night drive music',
  },
  {
    id: 'deep-study-focus',
    label: 'Deep Study Focus',
    subtitle: '25% Rain + 40Hz Binaural',
    query: 'instrumental lofi study beats focus',
  },
  {
    id: 'party-dual-bass',
    label: 'Party Dual Bass',
    subtitle: 'Club EQ + Wide + 5s Fade',
    query: 'party hits club dance bass mix',
  },
  {
    id: 'cinema-8d-chill',
    label: 'Cinema 8D Chill',
    subtitle: '8D Orbit + Hall + Glow',
    query: 'chill 8d spatial electronic ambient',
  },
];

type MoodListener = (state: { activeMoodId: AutoDjMoodId | null; loadingMoodId: AutoDjMoodId | null }) => void;

class VibeAutoDjService {
  private static instance: VibeAutoDjService | null = null;
  private activeMoodId: AutoDjMoodId | null = null;
  private loadingMoodId: AutoDjMoodId | null = null;
  private listeners: Set<MoodListener> = new Set();
  private requestSeq = 0;

  public static getInstance(): VibeAutoDjService {
    if (!VibeAutoDjService.instance) {
      VibeAutoDjService.instance = new VibeAutoDjService();
    }
    return VibeAutoDjService.instance;
  }

  public getState(): { activeMoodId: AutoDjMoodId | null; loadingMoodId: AutoDjMoodId | null } {
    return { activeMoodId: this.activeMoodId, loadingMoodId: this.loadingMoodId };
  }

  public subscribe(listener: MoodListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const snap = this.getState();
    for (const cb of this.listeners) {
      try {
        cb(snap);
      } catch {}
    }
  }

  public applyAcousticSnapshot(moodId: AutoDjMoodId): void {
    const audio = useAudioStore.getState();
    const ambient = useAmbientMixerStore.getState();
    const settings = useSettingsStore.getState();

    // Reset ambient layers cleanly before applying mood target layers
    ambient.setMuted(false);
    ambient.resetAll();

    switch (moodId) {
      case 'gym-hard-bass':
        audio.applyEqPreset('Bass Boost');
        audio.setSmartBassEnabled(true);
        audio.setSmartBass({ intensity: 0.42, subBass: 0.35, midBass: 0.25, punch: 0.38 });
        audio.applyVibePreset('Normal (1.0x)');
        audio.setEightDParams({ enabled: false });
        break;

      case 'late-night-drive':
        audio.applyEqPreset('Vocal');
        audio.setSmartBassEnabled(true);
        audio.setSmartBass({ intensity: 0.24, subBass: 0.22, warmth: 0.35 });
        audio.setPlaybackSpeed(0.88);
        audio.setPreservePitch(false);
        audio.setReverbEnabled(true);
        audio.setReverbParams({ roomType: 'medium', wetLevel: 0.14 });
        ambient.setLayerVolume('rain', 0.15);
        break;

      case 'deep-study-focus':
        audio.applyEqPreset('Flat');
        audio.setSmartBassEnabled(false);
        audio.applyVibePreset('Normal (1.0x)');
        audio.setEightDParams({ enabled: false });
        ambient.setLayerVolume('rain', 0.25);
        ambient.setLayerVolume('binaural40', 0.18);
        break;

      case 'party-dual-bass':
        audio.applyEqPreset('Deep Bass');
        audio.setSmartBassEnabled(true);
        audio.setSmartBass({ intensity: 0.38, subBass: 0.32, punch: 0.32 });
        audio.applyVibePreset('Normal (1.0x)');
        audio.setStereoEnabled(true);
        audio.setStereoWidth(1.5);
        audio.setSweetFadesEnabled(true);
        audio.setSweetFadeDurationSec(5);
        break;

      case 'cinema-8d-chill':
        audio.setSpatialMode('8D Audio');
        audio.setEightDParams({ enabled: true });
        audio.setReverbEnabled(true);
        audio.setReverbParams({ roomType: 'hall', wetLevel: 0.22 });
        audio.applyVibePreset('Normal (1.0x)');
        settings.setAmbientEdgeGlow(true);
        settings.setCinemaEdgeGlow(true);
        break;
    }
  }

  public async activateMood(moodId: AutoDjMoodId): Promise<void> {
    const preset = AUTO_DJ_MOODS.find((m) => m.id === moodId);
    if (!preset) return;

    const seq = ++this.requestSeq;
    this.activeMoodId = moodId;
    this.loadingMoodId = moodId;
    this.notify();

    this.applyAcousticSnapshot(moodId);

    try {
      const results = await youtubeClient.search(preset.query, 18);
      if (seq !== this.requestSeq) return;

      if (Array.isArray(results) && results.length > 0) {
        useYouTubeStore.setState({
          query: preset.query,
          tracks: results,
          upNext: results.slice(1),
          searchError: null,
        });
        await useYouTubeStore.getState().playTrack(results[0]);
      }
    } catch (err) {
      console.warn('[VibeAutoDjService] Search/playback error:', err);
    } finally {
      if (seq === this.requestSeq) {
        this.loadingMoodId = null;
        this.notify();
      }
    }
  }
}

export const vibeAutoDjService = VibeAutoDjService.getInstance();
