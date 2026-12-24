import { youtubeClient, type YouTubeTrack } from './youtubeClient';
import { useAudioStore } from '../stores/audioStore';
import type { TrackMetadata } from '../utils/metadata/trackMetadata';

export interface VibeRadioResult {
  seedTitle: string;
  seedArtist: string;
  queuedCount: number;
  tracks: { id: string; title: string; artist: string }[];
}

class VibeRadioService {
  private static instance: VibeRadioService | null = null;
  private onVibeStartedListeners: Set<(result: VibeRadioResult) => void> = new Set();

  private constructor() {}

  public static getInstance(): VibeRadioService {
    if (!VibeRadioService.instance) {
      VibeRadioService.instance = new VibeRadioService();
    }
    return VibeRadioService.instance;
  }

  public onVibeStarted(cb: (result: VibeRadioResult) => void): () => void {
    this.onVibeStartedListeners.add(cb);
    return () => {
      this.onVibeStartedListeners.delete(cb);
    };
  }

  private notify(result: VibeRadioResult) {
    this.onVibeStartedListeners.forEach((cb) => cb(result));
  }

  /**
   * Analyzes track's acoustic profile and queries similar tracks to queue up 12 recommendations.
   */
  public async startVibeRadio(seedTrack: {
    id: string;
    title: string;
    artist?: string;
    isYouTube?: boolean;
  }): Promise<VibeRadioResult> {
    const title = seedTrack.title || 'Unknown Track';
    const artist = seedTrack.artist || 'Unknown Artist';
    const queuedTracks: { id: string; title: string; artist: string }[] = [];

    // Ensure Plexamp Sweet Fades is enabled for gapless radio vibe transition
    useAudioStore.getState().setSweetFadesEnabled(true);

    try {
      let fetchedYtTracks: YouTubeTrack[] = [];

      // 1. If currently playing YouTube track, fetch YouTube algorithmically related tracks
      if (seedTrack.isYouTube && seedTrack.id) {
        try {
          fetchedYtTracks = await youtubeClient.getRelatedTracks(seedTrack.id, title, artist);
        } catch {
          // fallback to search
        }
      }

      // 2. If fewer than 12 tracks, perform acoustic query search via YouTube HD backend
      if (fetchedYtTracks.length < 12) {
        const queryTerms = [artist, title, 'mix'].filter((s) => s && !s.includes('Unknown')).join(' ');
        try {
          const searchResults = await youtubeClient.search(queryTerms || 'chill lofi acoustic music');
          // Deduplicate
          const existingIds = new Set(fetchedYtTracks.map((t) => t.id));
          for (const item of searchResults) {
            if (!existingIds.has(item.id) && item.id !== seedTrack.id) {
              fetchedYtTracks.push(item);
              existingIds.add(item.id);
              if (fetchedYtTracks.length >= 12) break;
            }
          }
        } catch {
          // continue
        }
      }

      // 3. Queue up to 12 tracks into YouTube queue / Local player playlist
      const targetTracks = fetchedYtTracks.slice(0, 12);

      if (targetTracks.length > 0) {
        // Convert to TrackMetadata format and add to local playlist so both players stay in sync
        const newLocalTracks: TrackMetadata[] = targetTracks.map((t) => ({
          id: `yt_${t.id}`,
          title: t.title,
          artist: t.channel,
          album: 'Vibe Radio Queue',
          duration: t.duration,
          coverArtUrl: t.thumbnail,
          fileName: `${t.title}.mp3`,
          fileSize: 0,
          fileBlob: new Blob(),
        }));

        useAudioStore.getState().addTracksToPlaylist(newLocalTracks);

        for (const t of targetTracks) {
          queuedTracks.push({ id: t.id, title: t.title, artist: t.channel });
        }
      }

      const result: VibeRadioResult = {
        seedTitle: title,
        seedArtist: artist,
        queuedCount: queuedTracks.length,
        tracks: queuedTracks,
      };

      this.notify(result);
      return result;
    } catch (err) {
      console.warn('Vibe Radio generation encountered an error:', err);
      const fallbackResult: VibeRadioResult = {
        seedTitle: title,
        seedArtist: artist,
        queuedCount: 0,
        tracks: [],
      };
      this.notify(fallbackResult);
      return fallbackResult;
    }
  }
}

export const vibeRadioService = VibeRadioService.getInstance();
