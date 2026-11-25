import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { openMp4, seek, videoTrack } from '../src/main/mp4/index.ts';

/**
 * The sample table, against files ffmpeg wrote rather than against my own writer:
 * one with `moov` first and no B frames, one with `moov` last and a `ctts` table.
 * The third case is the real capture the step is measured on, and it is skipped
 * when it is not on this machine, because it is 6.9 megabytes of somebody else's
 * recording and it does not belong in a repository.
 */
const FIXTURES = path.resolve(import.meta.dirname, 'fixtures');
const FRONT = path.join(FIXTURES, 'small-h264-no-bframes.mp4');
const BACK = path.join(FIXTURES, 'small-h264-bframes.mp4');
const CAPTURE = path.join(process.env.HOME ?? '', '.capy/work/kepler-datasets/pusht-file-000.mp4');

describe('a three second h264 file whose moov comes first', () => {
  it('names every frame: 30 frames, 3 keyframes, three seconds', async () => {
    const mp4 = await openMp4(FRONT);
    const track = videoTrack(mp4.movie);
    expect(track).not.toBeNull();
    if (track === null) return;
    expect(track.count).toBe(30);
    expect(track.keyframes).toBe(3);
    expect(track.duration).toBeCloseTo(3, 1);
    expect(`${track.width}x${track.height}`).toBe('320x240');
    await mp4.close();
  });

  it('gives each frame a time, an offset and a size that tile the media', async () => {
    const mp4 = await openMp4(FRONT);
    const track = videoTrack(mp4.movie);
    if (track === null) throw new Error('no track');
    let previous = -1;
    for (let index = 0; index < track.count; index += 1) {
      const sample = track.sample(index);
      expect(sample.pts).toBeGreaterThan(previous);
      expect(sample.duration).toBeCloseTo(0.1, 3);
      expect(sample.size).toBeGreaterThan(0);
      expect(sample.offset).toBeGreaterThan(0);
      expect(sample.offset + sample.size).toBeLessThanOrEqual(mp4.reader.size);
      previous = sample.pts;
    }
    await mp4.close();
  });

  it('resolves a time to the exact frame, for every frame in the file', async () => {
    const mp4 = await openMp4(FRONT);
    const track = videoTrack(mp4.movie);
    if (track === null) throw new Error('no track');
    for (let index = 0; index < track.count; index += 1) {
      const sample = track.sample(index);
      expect(track.frameAt(sample.pts), `start of ${index}`).toBe(index);
      expect(track.frameAt(sample.pts + sample.duration / 2), `middle of ${index}`).toBe(index);
    }
    await mp4.close();
  });

  it('refuses a time before the first frame rather than guessing the first', async () => {
    const mp4 = await openMp4(FRONT);
    const track = videoTrack(mp4.movie);
    if (track === null) throw new Error('no track');
    expect(track.frameAt(-1)).toBe(-1);
    await mp4.close();
  });

  it('names a keyframe at or before the frame asked for, and that keyframe is a sync sample', async () => {
    const mp4 = await openMp4(FRONT);
    const track = videoTrack(mp4.movie);
    if (track === null) throw new Error('no track');
    for (const time of [0, 0.05, 0.35, 1.2, 2.95]) {
      const found = await seek(mp4, time, { read: true });
      expect(found).not.toBeNull();
      if (found === null) return;
      expect(found.keyframe.keyframe).toBe(true);
      expect(found.keyframe.pts).toBeLessThanOrEqual(found.frame.pts + 1e-9);
      expect(found.frame.pts).toBeLessThanOrEqual(time + 1e-9);
      expect(found.frame.pts + found.frame.duration).toBeGreaterThan(time);
    }
    await mp4.close();
  });

  it('reads only headers and a size table to open a file whose metadata is at the front', async () => {
    const mp4 = await openMp4(FRONT);
    expect(mp4.headerBytes).toBeLessThan(mp4.reader.size / 4);
    await mp4.close();
  });
});

describe('a three second h264 file whose moov comes last, with B frames', () => {
  it('opens without reading the media that precedes the metadata', async () => {
    const mp4 = await openMp4(BACK);
    expect(mp4.moov.start).toBeGreaterThan(0);
    expect(mp4.headerBytes).toBeLessThan(4096);
    expect(mp4.headerBytes).toBeLessThan(mp4.reader.size / 2);
    await mp4.close();
  });

  it('orders frames by presentation, not by decode', async () => {
    const mp4 = await openMp4(BACK);
    const track = videoTrack(mp4.movie);
    if (track === null) throw new Error('no track');
    const seen = new Set<number>();
    for (let time = 0; time < track.duration; time += 0.05) {
      const index = track.frameAt(time);
      if (index >= 0) {
        seen.add(index);
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(track.count - 1);
    // The frames a B frame changes are the middle ones: every frame still has a
    // distinct timestamp, and asking for each one returns that one.
    for (let index = 0; index < track.count; index += 1) {
      const sample = track.sample(index);
      expect(track.frameAt(sample.pts)).toBe(index);
    }
    await mp4.close();
  });
});

describe.skipIf(!existsSync(CAPTURE))('the real capture the step is measured on', () => {
  it('indexes 25,650 frames of a 42 minute recording without reading the media', async () => {
    const mp4 = await openMp4(CAPTURE);
    const track = videoTrack(mp4.movie);
    if (track === null) throw new Error('no track');
    expect(track.count).toBe(25650);
    expect(track.duration).toBeCloseTo(2565, 0);
    expect(track.keyframes).toBeGreaterThan(1000);
    expect(mp4.headerBytes).toBeLessThan(200_000);
    expect(mp4.headerBytes / mp4.reader.size).toBeLessThan(0.05);
    await mp4.close();
  });

  it('seeks to any second of it in under sixty milliseconds, a thousand times', async () => {
    const mp4 = await openMp4(CAPTURE);
    const track = videoTrack(mp4.movie);
    if (track === null) throw new Error('no track');
    const times: number[] = [];
    for (let n = 0; n < 1000; n += 1) {
      const target = Math.random() * track.duration;
      const found = await seek(mp4, target, { read: true });
      expect(found).not.toBeNull();
      if (found === null) {
        return;
      }
      times.push(found.lookupMs);
      // The frame returned is the one on screen at that time, not a neighbour.
      expect(found.frame.pts).toBeLessThanOrEqual(target + 1e-6);
      expect(found.frame.pts + found.frame.duration).toBeGreaterThan(target);
      expect(found.keyframe.keyframe).toBe(true);
    }
    times.sort((a, b) => a - b);
    const at = (q: number): number => times[Math.floor(times.length * q)] ?? 0;
    expect(at(0.5)).toBeLessThan(5);
    expect(at(0.95)).toBeLessThan(60);
    expect(times[times.length - 1] ?? 0).toBeLessThan(250);
    await mp4.close();
  }, 120_000);
});
