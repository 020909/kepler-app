/** Launch, moment 2: the wall pairs both models by start, as the paired test does. */
import { describe, expect, it } from 'vitest';
import { pairByStart } from '../src/renderer/src/stations/compare/ModelTest';

const row = (label: string, seed: number, success: boolean, task_id: number | null = null) => ({ label, task_group: null, task_id, episode: seed, seed, success, sum_reward: 0, max_reward: 0, video: null });

describe('where two models part (launch)', () => {
  it('keeps only starts one model solved, in the right column', () => {
    const first = [row('a', 1, true), row('a', 2, false), row('a', 3, true), row('a', 4, false)];
    const second = [row('b', 1, true), row('b', 2, true), row('b', 3, false), row('b', 4, false)];
    const { firstOnly, secondOnly } = pairByStart(first, second);
    expect(firstOnly.map(([a]) => a.seed)).toEqual([3]);
    expect(secondOnly.map(([a, b]) => [a.seed, b.seed])).toEqual([[2, 2]]);
  });

  it('pairs by task and seed, not by position', () => {
    const first = [row('a', 7, true, 0), row('a', 7, false, 1)];
    const second = [row('b', 7, true, 1), row('b', 7, false, 0)];
    const { firstOnly, secondOnly } = pairByStart(first, second);
    expect(firstOnly.map(([a]) => a.task_id)).toEqual([0]);
    expect(secondOnly.map(([a]) => a.task_id)).toEqual([1]);
  });
});
