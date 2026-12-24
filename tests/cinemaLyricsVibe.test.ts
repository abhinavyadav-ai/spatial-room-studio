import './setup';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { lyricsService } from '../src/services/lyricsService';
import { useLyricsStore } from '../src/stores/lyricsStore';
import { vibeRadioService } from '../src/services/vibeRadioService';
import { useAudioStore } from '../src/stores/audioStore';

describe('Live Synced Lyrics, Floating Overlay, Ambient Cinema & Vibe Radio Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('1. Lyrics Engine & LRC Parser (lyricsService)', () => {
    it('cleans messy YouTube and local audio titles thoroughly', () => {
      const t1 = lyricsService.cleanTrackMetadata('Digital Sound - Electric Horizon (Official Video) [4K]');
      expect(t1.cleanArtist).toBe('Digital Sound');
      expect(t1.cleanTitle).toBe('Electric Horizon');

      const t2 = lyricsService.cleanTrackMetadata('Synthesized Waves - Ocean Pulse (feat. Studio Artist) [Official Music Video].mp3');
      expect(t2.cleanArtist).toBe('Synthesized Waves');
      expect(t2.cleanTitle).toBe('Ocean Pulse');

      const t3 = lyricsService.cleanTrackMetadata('Cosmic Melody | Soundtrack Edition | Audio | Studio Master');
      expect(t3.cleanTitle).toBe('Cosmic Melody');

      const t4 = lyricsService.cleanTrackMetadata('Acoustic_Strings_Remastered.flac', 'Studio Ensemble');
      expect(t4.cleanArtist).toBe('Studio Ensemble');
      expect(t4.cleanTitle).toContain('Acoustic_Strings');
    });

    it('parses multi-line and multi-timestamp .lrc lyrics format accurately', () => {
      const sampleLrc = `
[00:12.50] Echoes in the quiet night
[00:15.20] Walking underneath the neon lights
[00:20.00][00:25.50] Guiding every rhythm through the air
[00:30.80] Melodies resound everywhere
      `;

      const lines = lyricsService.parseLrc(sampleLrc);
      expect(lines).toHaveLength(5);
      expect(lines[0].time).toBe(12.5);
      expect(lines[0].text).toBe('Echoes in the quiet night');
      expect(lines[1].time).toBe(15.2);
      // Multi-timestamp test: line appears at both 20.0s and 25.5s
      expect(lines[2].time).toBe(20.0);
      expect(lines[3].time).toBe(25.5);
      expect(lines[4].time).toBe(30.8);
    });

    it('accurately resolves active lyric line with anticipation offset', () => {
      const lines = [
        { time: 10.0, text: 'First line' },
        { time: 20.0, text: 'Second line' },
        { time: 30.0, text: 'Third line' },
      ];

      expect(lyricsService.getActiveLineIndex(lines, 5.0)).toBe(-1);
      // With 0.15s anticipation, at 9.90s targetTime is 10.05s >= 10.0
      expect(lyricsService.getActiveLineIndex(lines, 9.9)).toBe(0);
      expect(lyricsService.getActiveLineIndex(lines, 15.0)).toBe(0);
      expect(lyricsService.getActiveLineIndex(lines, 20.0)).toBe(1);
      expect(lyricsService.getActiveLineIndex(lines, 35.0)).toBe(2);
    });
  });

  describe('2. Lyrics Store & Floating Desktop Overlay State', () => {
    it('manages panels and floating overlay configurations', async () => {
      const store = useLyricsStore.getState();

      store.setShowLyricsPanel(true);
      expect(useLyricsStore.getState().showLyricsPanel).toBe(true);

      store.setFloatingLyricsLocked(true);
      expect(useLyricsStore.getState().isFloatingLyricsLocked).toBe(true);

      store.setFloatingLyricsOpacity(0.75);
      expect(useLyricsStore.getState().floatingLyricsOpacity).toBe(0.75);

      store.setFloatingLyricsFontSize('lg');
      expect(useLyricsStore.getState().floatingLyricsFontSize).toBe('lg');
    });

    it('updates active time and suppresses duplicate IPC broadcasts', () => {
      const store = useLyricsStore.getState();
      useLyricsStore.setState({
        currentLyrics: {
          trackId: 't1',
          title: 'Test Song',
          artist: 'Test Artist',
          synced: true,
          lines: [
            { time: 5.0, text: 'Hello world' },
            { time: 10.0, text: 'Second lyric' },
          ],
        },
        activeLineIndex: -1,
        lastBroadcastedLine: '',
      });

      // Playback at 6.0s -> active index 0
      store.updateActiveTime(6.0);
      expect(useLyricsStore.getState().activeLineIndex).toBe(0);
      expect(useLyricsStore.getState().lastBroadcastedLine).toBe('Hello world');

      // Still in line 0 at 7.0s -> active index unchanged, no re-broadcast
      store.updateActiveTime(7.0);
      expect(useLyricsStore.getState().activeLineIndex).toBe(0);

      // Advance to line 1 at 10.5s -> line updates cleanly
      store.updateActiveTime(10.5);
      expect(useLyricsStore.getState().activeLineIndex).toBe(1);
      expect(useLyricsStore.getState().lastBroadcastedLine).toBe('Second lyric');
    });
  });

  describe('3. One-Click Vibe Radio (vibeRadioService)', () => {
    it('activates Plexamp Sweet Fades automatically on Vibe Radio start', async () => {
      useAudioStore.getState().setSweetFadesEnabled(false);
      expect(useAudioStore.getState().sweetFadesEnabled).toBe(false);

      const listener = vi.fn();
      const unsub = vibeRadioService.onVibeStarted(listener);

      await vibeRadioService.startVibeRadio({
        id: 'test_seed_1',
        title: 'Cosmic Journey',
        artist: 'Studio Wave',
        isYouTube: false,
      });

      // Verifies Sweet Fades is auto-enabled for seamless transitions
      expect(useAudioStore.getState().sweetFadesEnabled).toBe(true);
      expect(listener).toHaveBeenCalled();
      unsub();
    });
  });
});
