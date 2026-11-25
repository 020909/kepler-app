// @vitest-environment node
/**
 * The thumbnail cache, tested against a decoder that can be made to fail on purpose.
 *
 * The rules that matter are not about pixels: one decode per frame in flight, a failure that
 * is never remembered as a success, and a bound so a sample of a thousand states does not keep
 * a thousand pictures.
 */
import { describe, expect, it, vi } from 'vitest';
import { ThumbnailCache } from '../src/renderer/src/state/thumbnails.ts';
import type { FrameRequest } from '../src/renderer/src/state/thumbnails.ts';

const frame = (timeSec: number, video = 'file:///dataset/videos/chunk-000/observation.images.top/episode_000000.mp4'): FrameRequest => ({
  video,
  timeSec,
});

const bytes = (request: FrameRequest): string => `data:image/jpeg;base64,${`${request.timeSec}`.padStart(600, 'x')}`;

describe('one decode per frame', () => {
  it('serves the second request from the cache rather than decoding again', async () => {
    const decode = vi.fn(async (request: FrameRequest) => bytes(request));
    const cache = new ThumbnailCache({ decode });

    const first = await cache.get(frame(1.5));
    const second = await cache.get(frame(1.5));
    expect(second).toBe(first);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(cache.state.served).toBe(1);
    expect(cache.state.decoded).toBe(1);
  });

  it('coalesces twenty requests for the same frame into one decode in flight', async () => {
    let release: (value: string) => void = () => undefined;
    const decode = vi.fn(
      (request: FrameRequest) =>
        new Promise<string>((resolve) => {
          release = () => resolve(bytes(request));
        }),
    );
    const cache = new ThumbnailCache({ decode });

    const waiting = Array.from({ length: 20 }, () => cache.get(frame(2)));
    expect(decode).toHaveBeenCalledTimes(1);
    release(bytes(frame(2)));
    const answers = await Promise.all(waiting);
    expect(new Set(answers).size).toBe(1);
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it('keys by video as well as time, so two cameras at one moment are two frames', async () => {
    const decode = vi.fn(async (request: FrameRequest) => bytes(request));
    const cache = new ThumbnailCache({ decode });
    await cache.get(frame(1, 'file:///top.mp4'));
    await cache.get(frame(1, 'file:///wrist.mp4'));
    expect(decode).toHaveBeenCalledTimes(2);
  });
});

describe('a failure is never cached as a success', () => {
  it('returns null, remembers nothing, and tries again on the next request', async () => {
    let attempt = 0;
    const decode = vi.fn(async (request: FrameRequest) => {
      attempt += 1;
      if (attempt === 1) throw new Error('the frame decoded to an empty canvas');
      return bytes(request);
    });
    const cache = new ThumbnailCache({ decode });

    expect(await cache.get(frame(3))).toBeNull();
    expect(cache.has(frame(3))).toBe(false);
    expect(cache.state.failed).toBe(1);

    const second = await cache.get(frame(3));
    expect(second).not.toBeNull();
    expect(decode).toHaveBeenCalledTimes(2);
    expect(cache.has(frame(3))).toBe(true);
  });

  it('does not hold a decoder that never settles against the cache', async () => {
    let calls = 0;
    const decode = vi.fn((request: FrameRequest) => {
      calls += 1;
      return calls === 1 ? Promise.reject(new Error('no frame')) : Promise.resolve(bytes(request));
    });
    const cache = new ThumbnailCache({ decode });
    await cache.get(frame(4));
    expect(cache.state.size).toBe(0);
    await cache.get(frame(4));
    expect(cache.state.size).toBe(1);
  });
});

describe('the bound', () => {
  it('evicts the least recently used frame and keeps the newest', async () => {
    const decode = vi.fn(async (request: FrameRequest) => bytes(request));
    const cache = new ThumbnailCache({ decode, capacity: 2 });
    await cache.get(frame(1));
    await cache.get(frame(2));
    /** Touching frame 1 makes frame 2 the oldest. */
    await cache.get(frame(1));
    await cache.get(frame(3));

    expect(cache.has(frame(1))).toBe(true);
    expect(cache.has(frame(2))).toBe(false);
    expect(cache.has(frame(3))).toBe(true);
    expect(cache.state.size).toBe(2);
    expect(cache.state.decoded).toBe(3);
  });
});
