import { describe, it, expect, vi } from 'vitest';
import {
  getTrackThumbnail,
  handleThumbnailError,
  DEFAULT_TRACK_THUMBNAIL,
} from '../src/utils/getTrackThumbnail';

describe('getTrackThumbnail', () => {
  it('returns DEFAULT_TRACK_THUMBNAIL when track is null or undefined', () => {
    expect(getTrackThumbnail(null)).toBe(DEFAULT_TRACK_THUMBNAIL);
    expect(getTrackThumbnail(undefined)).toBe(DEFAULT_TRACK_THUMBNAIL);
    expect(getTrackThumbnail('')).toBe(DEFAULT_TRACK_THUMBNAIL);
    expect(getTrackThumbnail('   ')).toBe(DEFAULT_TRACK_THUMBNAIL);
  });

  it('returns valid string URL when passed directly', () => {
    const url = 'https://example.com/art.jpg';
    expect(getTrackThumbnail(url)).toBe(url);
  });

  it('safely extracts thumbnail property', () => {
    expect(getTrackThumbnail({ thumbnail: 'https://i.ytimg.com/vi/abc/hqdefault.jpg' })).toBe(
      'https://i.ytimg.com/vi/abc/hqdefault.jpg'
    );
  });

  it('safely extracts artwork property', () => {
    expect(getTrackThumbnail({ artwork: 'https://example.com/artwork.jpg' })).toBe(
      'https://example.com/artwork.jpg'
    );
  });

  it('safely extracts cover property', () => {
    expect(getTrackThumbnail({ cover: 'https://example.com/cover.png' })).toBe(
      'https://example.com/cover.png'
    );
  });

  it('safely extracts image property', () => {
    expect(getTrackThumbnail({ image: 'https://example.com/image.webp' })).toBe(
      'https://example.com/image.webp'
    );
  });

  it('safely extracts coverArtUrl property', () => {
    expect(getTrackThumbnail({ coverArtUrl: 'https://example.com/local-art.jpg' })).toBe(
      'https://example.com/local-art.jpg'
    );
  });

  it('safely extracts nested thumbnails[0].url property', () => {
    expect(
      getTrackThumbnail({
        thumbnails: [{ url: 'https://i.ytimg.com/vi/123/hqdefault.jpg' }],
      })
    ).toBe('https://i.ytimg.com/vi/123/hqdefault.jpg');
  });

  it('falls back to local YouTube proxy hqdefault.jpg when videoId is present', () => {
    expect(getTrackThumbnail({ videoId: 'dQw4w9WgXcQ' })).toBe(
      'http://127.0.0.1:3005/api/yt/thumb?id=dQw4w9WgXcQ'
    );
  });

  it('falls back to local YouTube proxy hqdefault.jpg when valid YouTube id is present', () => {
    expect(getTrackThumbnail({ id: '9bZkp7q19f0' })).toBe(
      'http://127.0.0.1:3005/api/yt/thumb?id=9bZkp7q19f0'
    );
  });

  it('does not format internal default-track or local- ID into YouTube url', () => {
    expect(getTrackThumbnail({ id: 'default-track' })).toBe(DEFAULT_TRACK_THUMBNAIL);
    expect(getTrackThumbnail({ id: 'local-123' })).toBe(DEFAULT_TRACK_THUMBNAIL);
  });

  it('handleThumbnailError swaps element src to DEFAULT_TRACK_THUMBNAIL and clears onerror', () => {
    const mockImg: any = {
      src: 'https://example.com/broken-image.jpg',
      onerror: vi.fn(),
    };
    const mockEvent = {
      currentTarget: mockImg,
    } as any;

    handleThumbnailError(mockEvent);

    expect(mockImg.src).toBe(DEFAULT_TRACK_THUMBNAIL);
    expect(mockImg.onerror).toBeNull();
  });
});
