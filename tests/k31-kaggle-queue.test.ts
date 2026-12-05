/**
 * K31: a Kaggle job the GPU queue holds for hours says so, with the likely reasons and what else
 * can run it, instead of waiting without a word.
 */
import { describe, expect, it } from 'vitest';
import { queuedFor } from '../src/main/model-test/kaggle-eval.ts';

describe('a long Kaggle queue', () => {
  it('says how long, and after half an hour why and what else can run it', () => {
    const start = '2026-12-05T05:00:00Z';
    expect(queuedFor(start, new Date('2026-12-05T05:12:00Z')).line).toBe('Waiting for a Kaggle GPU · 12 min');
    expect(queuedFor(start, new Date('2026-12-05T05:12:00Z')).sentence).toMatch(/usually within minutes/);
    const long = queuedFor(start, new Date('2026-12-05T09:05:00Z'));
    expect(long.line).toBe('Waiting for a Kaggle GPU · 4 h 5 min');
    expect(long.sentence).toMatch(/weekly GPU quota was spent in notebooks outside Kepler/);
    expect(long.sentence).toMatch(/choose Your machine \(SSH or Slurm\)/);
  });
});
