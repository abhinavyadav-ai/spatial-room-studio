import { describe, it, expect, vi, beforeEach } from 'vitest';
import { youtubeClient } from '../src/services/youtubeClient';
import { useYouTubeStore } from '../src/stores/youtubeStore';

describe('Music Search Flow', () => {
  beforeEach(() => {
    useYouTubeStore.setState({
      query: '',
      loading: false,
      tracks: [],
      searchError: null,
    });
    vi.restoreAllMocks();
  });

  it('youtubeClient.search parses tracks array safely from response', async () => {
    const mockTracks = [
      {
        id: 'track1',
        title: 'Kesariya',
        channel: 'Arijit Singh',
        duration: 268,
        durationStr: '4:28',
        thumbnail: 'https://i.ytimg.com/vi/track1/hqdefault.jpg',
        viewCount: 1000000,
        url: 'https://youtube.com/watch?v=track1',
      },
    ];

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ tracks: mockTracks }),
    } as any);

    const results = await youtubeClient.search('arijit', 10);
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('Kesariya');
    expect(results[0].channel).toBe('Arijit Singh');
  });

  it('youtubeStore.search sets query and tracks on successful search', async () => {
    const mockTracks = [
      {
        id: 'track2',
        title: 'Channa Mereya',
        channel: 'Arijit Singh',
        duration: 290,
        durationStr: '4:50',
        thumbnail: 'https://i.ytimg.com/vi/track2/hqdefault.jpg',
        viewCount: 500000,
        url: 'https://youtube.com/watch?v=track2',
      },
    ];

    vi.spyOn(youtubeClient, 'search').mockResolvedValue(mockTracks);

    await useYouTubeStore.getState().search('channa mereya');

    const state = useYouTubeStore.getState();
    expect(state.query).toBe('channa mereya');
    expect(state.loading).toBe(false);
    expect(state.tracks).toHaveLength(1);
    expect(state.tracks[0].title).toBe('Channa Mereya');
    expect(state.searchError).toBeNull();
  });

  it('youtubeStore.search handles empty results gracefully with readable message', async () => {
    vi.spyOn(youtubeClient, 'search').mockResolvedValue([]);

    await useYouTubeStore.getState().search('unknown_random_query_xyz');

    const state = useYouTubeStore.getState();
    expect(state.query).toBe('unknown_random_query_xyz');
    expect(state.tracks).toHaveLength(0);
    expect(state.loading).toBe(false);
    expect(state.searchError).toContain('No results found');
  });

  it('youtubeStore.clearSearch resets query and searchError', () => {
    useYouTubeStore.setState({
      query: 'arijit',
      searchError: 'some error',
    });

    useYouTubeStore.getState().clearSearch();

    const state = useYouTubeStore.getState();
    expect(state.query).toBe('');
    expect(state.searchError).toBeNull();
  });
});
