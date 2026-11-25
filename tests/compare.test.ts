// @vitest-environment node
/**
 * The comparison, and the two ways it can be honest: a difference that outgrows its noise, and a
 * pair of runs that cannot be separated. A comparison that always finds a winner is a decoration.
 */
import { describe, expect, it } from 'vitest';
import { meanDifference, meanEstimate } from '../src/shared/stats.ts';
import { compareRuns, summarise } from '../src/main/rollout/compare.ts';
import type { Take } from '../src/main/rollout/index.ts';

const take = (
  episode: number,
  coverage: number,
  params: Record<string, number> = { contact: 65, torque_gain: 40 },
  policy = 'expert',
): Take => ({
  episode,
  seed: 1000 + episode,
  env: 'gym_pusht/PushT-v0',
  policy,
  params,
  success: coverage > 0.95,
  coverage,
  bestCoverage: coverage,
  steps: 300,
  reward: coverage,
  states: [],
  actions: [],
  path: `/takes/episode-${String(episode).padStart(4, '0')}.json`,
});

describe('a mean of episodes', () => {
  it('carries the sample spread, not a normal approximation of it', () => {
    const estimate = meanEstimate([0.1, 0.2, 0.15, 0.12, 0.18]);
    expect(estimate?.method).toBe('t-interval');
    expect(estimate?.confidence).toBe(0.95);
    expect(estimate!.low).toBeLessThan(estimate!.value);
    expect(estimate!.high).toBeGreaterThan(estimate!.value);
    expect(estimate!.low).toBeGreaterThanOrEqual(0);
  });

  it('gives no interval to a run that has no spread or no episode', () => {
    expect(meanEstimate([])).toBeNull();
    expect(meanEstimate([0.4])?.method).toBe('single-episode');
  });
});

describe('a difference of two runs', () => {
  it('resolves a gap much larger than the spread', () => {
    const left = [0.10, 0.12, 0.11, 0.13, 0.10];
    const right = [0.52, 0.55, 0.51, 0.54, 0.53];
    const delta = meanDifference(left, right);
    expect(delta?.method).toBe('welch-t');
    expect(delta!.low).toBeGreaterThan(0);
  });

  it('refuses to resolve a gap inside the spread', () => {
    const left = [0.10, 0.60, 0.20, 0.55, 0.15];
    const right = [0.30, 0.35, 0.25, 0.40, 0.20];
    const delta = meanDifference(left, right);
    expect(delta!.low).toBeLessThan(0);
    expect(delta!.high).toBeGreaterThan(0);
  });
});

describe('the comparison', () => {
  it('names the parameters that differ and says the difference resolves', () => {
    const left = summarise('run-a', [0, 1, 2, 3, 4].map((episode) => take(episode, 0.1, { contact: 65, torque_gain: 40 })));
    const right = summarise('run-b', [0, 1, 2, 3, 4].map((episode) => take(episode, 0.5, { contact: 65, torque_gain: 80 })));
    const comparison = compareRuns(left, right);
    expect(comparison.differing).toEqual(['torque_gain']);
    expect(comparison.resolved).toBe(true);
    expect(comparison.sentence).toContain('torque_gain differs');
  });

  it('says so when nothing actually differed, rather than reporting a difference between aliases', () => {
    const left = summarise('run-a', [0, 1, 2].map((episode) => take(episode, 0.2)));
    const right = summarise('run-b', [0, 1, 2].map((episode) => take(episode, 0.35)));
    const comparison = compareRuns(left, right);
    expect(comparison.differing).toEqual([]);
    expect(comparison.sentence).toContain('no parameter differs');
  });

  it('names the policy when a fit is compared with a hand written controller', () => {
    const expert = summarise('run-a', [0, 1, 2].map((episode) => take(episode, 0.14, { contact: 65 }, 'expert')));
    const learned = summarise('run-b', [0, 1, 2].map((episode) => take(episode, 0.06, { contact: 65 }, 'checkpoint')));
    const comparison = compareRuns(expert, learned);
    expect(comparison.differing).toEqual(['policy']);
    expect(comparison.sentence).toContain('policy differs');
  });

  it('reports noise as noise', () => {
    const left = summarise(
      'run-a',
      [0, 1, 2, 3].map((episode) => take(episode, episode % 2 === 0 ? 0.1 : 0.6, { contact: 65, torque_gain: 40 })),
    );
    const right = summarise(
      'run-b',
      [0, 1, 2, 3].map((episode) => take(episode, episode % 2 === 0 ? 0.5 : 0.2, { contact: 65, torque_gain: 41 })),
    );
    const comparison = compareRuns(left, right);
    expect(comparison.resolved).toBe(false);
    expect(comparison.sentence).toContain('cannot separate from noise');
  });
});
