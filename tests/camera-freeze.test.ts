/**
 * The sampled camera-freeze check (A1).
 *
 * A frozen camera is invisible in the state and action columns and expensive to prove frame by frame,
 * so the product samples and says so. These tests drive the arithmetic with a fake hasher: a run of
 * identical frames is reported with its span, a moving camera produces no run, unreadable samples do
 * not fabricate one, and every sentence carries the word "sampled".
 */
import { describe, expect, it } from 'vitest';
import { frameStep, freezeRuns, hashPixels, readFreeze, sampleTimes, type FreezeSample } from '../src/renderer/src/stations/episode/camera-freeze.ts';

const frozen = (length: number): FreezeSample[] => Array.from({ length }, (_, index) => ({ at: index, hash: 'same' }));

describe('sampling times', () => {
  it('samples one frame per second across the episode and includes both ends', () => {
    expect(sampleTimes(10, 14, 1, 60)).toEqual([10, 11, 12, 13, 14]);
    expect(sampleTimes(0, 2.5, 1, 60)).toEqual([0, 1, 2, 2.5]);
  });

  it('caps the sample count and never divides by zero', () => {
    const times = sampleTimes(0, 600, 1, 45);
    expect(times.length).toBeLessThanOrEqual(46);
    expect(times.at(-1)).toBe(600);
    expect(sampleTimes(5, 5, 1)).toEqual([]);
    expect(sampleTimes(Number.NaN, 4, 1)).toEqual([]);
  });
});

describe('reading a sampled freeze', () => {
  it('reports a run of identical frames with its own span', () => {
    const samples: FreezeSample[] = [...frozen(5), { at: 5, hash: 'moved' }, { at: 6, hash: 'moved2' }];
    const runs = freezeRuns(samples);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toEqual({ from: 0, to: 4, samples: 5 });
    const reading = readFreeze(samples);
    expect(reading.sampled).toBe(7);
    expect(reading.longest?.samples).toBe(5);
    expect(reading.sentence).toContain('from 0.0 s to 4.0 s are the same frame');
    expect(reading.sentence).toContain('Sampled, not every frame');
  });

  it('reports no run for a moving camera, and says it sampled rather than proved', () => {
    const samples: FreezeSample[] = Array.from({ length: 20 }, (_, index) => ({ at: index, hash: `h${String(index)}` }));
    const reading = readFreeze(samples);
    expect(reading.runs).toEqual([]);
    expect(reading.longest).toBeNull();
    expect(reading.sentence).toContain('no run of three identical frames');
    expect(reading.sentence).toContain('Sampled, not every frame');
  });

  it('does not let unreadable samples join a run, and counts them', () => {
    const samples: FreezeSample[] = [
      { at: 0, hash: 'a' },
      { at: 1, hash: null },
      { at: 2, hash: 'a' },
      { at: 3, hash: 'a' },
      { at: 4, hash: 'a' },
    ];
    expect(freezeRuns(samples)).toEqual([{ from: 2, to: 4, samples: 3 }]);
    const reading = readFreeze(samples);
    expect(reading.unreadable).toBe(1);
    expect(reading.sentence).toContain('1 could not be read');
  });

  it('is honest with no samples at all', () => {
    const reading = readFreeze([]);
    expect(reading.sampled).toBe(0);
    expect(reading.sentence).toContain('nothing to say');
  });
});

describe('reading a frame', () => {
  it('reads the first frame when the video already shows it, instead of waiting for a seek', () => {
    expect(frameStep(0, 0, 4)).toBe('read');
    expect(frameStep(2.5, 2.5, 2)).toBe('read');
  });

  it('seeks when the video is elsewhere, and waits when the target has no data yet', () => {
    expect(frameStep(0, 2.5, 4)).toBe('seek');
    expect(frameStep(0, 0, 1)).toBe('wait');
  });
});

describe('hashing pixels', () => {
  it('is deterministic and changes when one pixel changes', () => {
    const a = new Uint8ClampedArray([1, 2, 3, 4, 5, 6]);
    const b = new Uint8ClampedArray([1, 2, 3, 4, 5, 7]);
    expect(hashPixels(a)).toBe(hashPixels(a));
    expect(hashPixels(a)).toMatch(/^[0-9a-f]{8}$/);
    expect(hashPixels(a)).not.toBe(hashPixels(b));
  });
});
