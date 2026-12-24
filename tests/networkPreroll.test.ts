import { afterEach, describe, expect, it, vi } from 'vitest';
import { audioEngine } from '../src/audio/AudioEngine';

describe('network pre-roll', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
  function run(url: string, duration: number, buffered: () => number, cancelled = () => false) {
    const manager = audioEngine.playbackManager;
    vi.spyOn(manager, 'getBufferedAheadSeconds').mockImplementation(buffered);
    const media = { src: url, currentTime: 0, duration, buffered: {}, error: null };
    return (manager as unknown as {
      preRollNetworkTrack(el: typeof media, cancelled: () => boolean): Promise<void>;
    }).preRollNetworkTrack(media, cancelled);
  }
  it('releases once 2.5 seconds arrive', async () => {
    vi.useFakeTimers();
    let ahead = 1, started = false;
    const wait = run('https://example.invalid/test', 180, () => ahead).then(() => { started = true; });
    await vi.advanceTimersByTimeAsync(160);
    expect(started).toBe(false);
    ahead = 2.5;
    await vi.advanceTimersByTimeAsync(80);
    await wait;
    expect(started).toBe(true);
  });
  it('skips local blobs and accepts fully buffered short songs', async () => {
    await run('blob:test', 180, () => 0);
    await run('https://example.invalid/test', 1.5, () => 1.5);
  });
  it('releases on track change and bounds waits on stalled streams', async () => {
    vi.useFakeTimers();
    let cancelled = false;
    const wait = run('https://example.invalid/test', 180, () => 0, () => cancelled);
    cancelled = true;
    await vi.advanceTimersByTimeAsync(80);
    await wait;
    const stalled = run('https://example.invalid/test', 180, () => 0);
    await vi.advanceTimersByTimeAsync(3200);
    await stalled;
  });
});
