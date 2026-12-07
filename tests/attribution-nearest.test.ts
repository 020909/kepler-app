// @vitest-environment node
/**
 * Nearest training demonstration for a rollout.
 *
 * Every case is a path, not a recording: the point of the module is the distance, so each test builds
 * the smallest set of trajectories that has an unambiguous answer — one demo the query copies, one
 * set the query sits inside, and one query that sits far outside every demo. A distance that ranked
 * everything equally would fail all three, and an out-of-distribution rule that never fires would
 * fail the third.
 */
import { describe, expect, it } from 'vitest';
import { readEpisodeSignals } from '../src/main/data/quality.ts';
import type { EpisodeSignal } from '../src/main/data/quality.ts';
import { attributeRollout, nearestDemonstrations } from '../src/main/attribution/nearest.ts';

/** A signal whose state and action rows both follow `path` over normalised time. */
function signal(episode: number, frames: number, path: (t: number) => readonly number[]): EpisodeSignal {
  const states: number[][] = [];
  const actions: number[][] = [];
  const timestamps: number[] = [];
  for (let index = 0; index < frames; index += 1) {
    const t = frames === 1 ? 0 : index / (frames - 1);
    const value = [...path(t)];
    states.push([...value]);
    actions.push([...value]);
    timestamps.push(index / 10);
  }
  return { episode, timestamps, states, actions };
}

/** Six demos that are all the same task at slightly different amplitudes and phases. */
function tightTraining(): EpisodeSignal[] {
  return Array.from({ length: 6 }, (_unused, index) =>
    signal(index, 40, (t) => [Math.sin(Math.PI * t + index * 0.02) * (1 + index * 0.05), Math.cos(Math.PI * t) * (1 + index * 0.03)]),
  );
}

describe('nearestDemonstrations', () => {
  it('puts the demo the query copies first, with a per-dimension delta', () => {
    const query = signal(99, 60, (t) => [t * 2, Math.sin(Math.PI * t)]);
    const near = signal(7, 60, (t) => [t * 2.01, Math.sin(Math.PI * t)]);
    const training = [signal(0, 60, (t) => [4 - t * 3, Math.cos(Math.PI * t)]), signal(1, 60, (t) => [t * 5, -t]), near];

    const answer = nearestDemonstrations({ query, training });
    expect(answer.candidates[0]!.episode).toBe(7);
    expect(answer.candidates.slice(1).map((entry) => entry.episode).sort()).toEqual([0, 1]);
    expect(answer.closest).not.toBeNull();
    expect(answer.ood).toBe(false);
    expect(answer.sentence).toContain('demo 7');
    const best = answer.candidates[0]!;
    /** One delta per state dimension and one per action dimension. */
    expect(best.deltas).toHaveLength(4);
    expect(best.sameLength).toBe(true);
    /** The replay gets both paths aligned to the same points, in the same dimension order. */
    expect(best.queryPath).toHaveLength(64);
    expect(best.demoPath).toHaveLength(64);
    expect(best.queryPath[0]).toHaveLength(4);
    expect(best.demoPath[0]).toHaveLength(4);
    expect(best.queryFrames).toBe(60);
    expect(best.demoFrames).toBe(60);
    expect(best.querySeconds).toBeCloseTo(5.9, 5);
    /** Each recentres its own demos, so the near-copy is a long way from the other two. */
    expect(answer.candidates[1]!.distance).toBeGreaterThan(best.distance * 5);
  });

  it('says a query far outside the demos is out of distribution, by their own spacing', () => {
    const answer = nearestDemonstrations({ query: signal(99, 40, (t) => [Math.sin(Math.PI * t) * 6, t * 6]), training: tightTraining() });
    expect(answer.ood).toBe(true);
    expect(answer.sentence).toContain('out of distribution');
    expect(answer.sentence).toContain('closest to training demo');
    expect(answer.candidates[0]!.distance).toBeGreaterThan(0);
  });

  it('does not call a query out of distribution when there are too few demos to measure spread', () => {
    const training = [signal(0, 40, (t) => [t, 0]), signal(1, 40, (t) => [0, t])];
    const answer = nearestDemonstrations({ query: signal(99, 40, (t) => [t * 20, t * 20]), training });
    expect(answer.ood).toBe(false);
    expect(answer.sentence).toContain('not enough evidence');
  });

  it('withholds the claim when three demos have no spread between them', () => {
    const demo = signal(0, 40, (t) => [t, 0]);
    const answer = nearestDemonstrations({ query: signal(99, 40, (t) => [t * 30, t * 30]), training: [demo, { ...demo, episode: 1 }, { ...demo, episode: 2 }] });
    expect(answer.ood).toBe(false);
    expect(answer.sentence).toContain('not enough evidence');
  });

  it('never calls an inside query out of distribution, even in a tight set', () => {
    const training = tightTraining();
    const inside = signal(99, 40, (t) => [Math.sin(Math.PI * t + 0.04) * 1.05, Math.cos(Math.PI * t) * 1.03]);
    expect(nearestDemonstrations({ query: inside, training }).ood).toBe(false);
  });

  it('answers honestly when there is no training demonstration to compare with', () => {
    const answer = nearestDemonstrations({ query: signal(1, 20, (t) => [t]), training: [] });
    expect(answer.candidates).toEqual([]);
    expect(answer.closest).toBeNull();
    expect(answer.ood).toBe(false);
    expect(answer.sentence).toContain('nothing to place it against');
  });

  it('is deterministic: the same signals answer the same numbers', () => {
    const training = tightTraining();
    const query = signal(99, 40, (t) => [Math.sin(Math.PI * t) * 1.2, t]);
    const first = nearestDemonstrations({ query, training, top: 2 });
    const second = nearestDemonstrations({ query, training, top: 2 });
    expect(second).toEqual(first);
    expect(second.candidates[0]!.demoPath).toEqual(first.candidates[0]!.demoPath);
  });
});

describe('attributeRollout', () => {
  it('compares the query with every other episode the reader returned', async () => {
    const signals = [signal(3, 30, (t) => [t, t]), signal(4, 30, (t) => [t * 2, t]), signal(5, 30, (t) => [t * 3, -t])];
    const read: typeof readEpisodeSignals = async () => ({ signals, fps: 10, total: signals.length });
    const answer = await attributeRollout('/tmp/a-dataset', 4, { read });
    expect(answer.root).toBe('/tmp/a-dataset');
    expect(answer.query).toBe(4);
    expect(answer.compared).toBe(2);
    expect(answer.candidates.every((entry) => entry.episode !== 4)).toBe(true);
    expect(answer.candidates[0]!.episode).toBe(3);
    expect(answer.sentence).toContain('Episode 4');
  });

  it('refuses by name when the folder has no such episode', async () => {
    const signals = [signal(3, 10, (t) => [t])];
    const read: typeof readEpisodeSignals = async () => ({ signals, fps: 10, total: signals.length });
    await expect(attributeRollout('/tmp/somewhere/else', 9, { read })).rejects.toThrow(
      'There is no episode 9 in /tmp/somewhere/else: it holds 3, so there is nothing to attribute.',
    );
  });

  it('refuses an episode number that is not one', async () => {
    await expect(attributeRollout('/tmp/a-dataset', -1)).rejects.toThrow('is not an episode number');
  });
});
