// @vitest-environment node
/**
 * The cluster-robust interval: the unit of replication, and the refusal when the corpus
 * cannot support the estimate.
 *
 * The property that matters is not "the interval is wider". It is that the same counts widen
 * when the episodes inside a cluster agree with each other and do not when they do not, because
 * that is the difference between a corpus of 96 trials and eight scenes of twelve — and printing
 * the second as the first is how a robot number inflates.
 */
import { describe, expect, it } from 'vitest';
import { clusterWilson } from '../src/main/stats/index.ts';
import { clusterSentence } from '../src/shared/cluster.ts';
import { wilson } from '../src/shared/stats.ts';

const scenes = (counts: readonly (readonly [number, number])[]) =>
  counts.map(([successes, trials], at) => ({ label: `scene ${String(at + 1)}`, successes, trials }));

describe('a clustered corpus widens by the clustering it actually has', () => {
  it('reads four scenes that all pass and four that all fail as eight clusters, not 96 trials', async () => {
    const answer = await clusterWilson({
      unit: 'episode',
      nesting: 'scene',
      clusters: scenes([
        [12, 12],
        [0, 12],
        [12, 12],
        [0, 12],
        [12, 12],
        [0, 12],
        [12, 12],
        [0, 12],
      ]),
    });
    expect(answer.refusal).toBeNull();
    expect(answer.point).toBeCloseTo(0.5, 12);
    expect(answer.clusters).toBe(8);
    expect(answer.episodes).toBe(96);
    // Every observation inside a scene agrees with its neighbours, so the design effect is the
    // scene size; the effective count is seven, not ninety-six.
    expect(answer.designEffect as number).toBeGreaterThan(10);
    expect(answer.effective as number).toBeCloseTo(7, 6);
    expect(answer.icc as number).toBeCloseTo(1, 6);

    const plain = wilson(48, 96)!;
    const robust = (answer.high as number) - (answer.low as number);
    const iid = plain.high - plain.low;
    expect(robust).toBeGreaterThan(2 * iid);
    expect(answer.low as number).toBeLessThan(0.21);
    expect(answer.high as number).toBeGreaterThan(0.79);
  });

  it('leaves a corpus whose clusters are even where the plain interval is', async () => {
    const answer = await clusterWilson({
      unit: 'episode',
      nesting: 'scene',
      clusters: scenes([
        [5, 12],
        [7, 12],
        [6, 12],
        [4, 12],
        [8, 12],
        [6, 12],
        [5, 12],
        [7, 12],
      ]),
    });
    expect(answer.designEffect as number).toBeLessThan(1);
    // A noisy variance below the independent one cannot buy more information than the corpus
    // holds, so the effective count is capped at the episodes and the interval is the plain one.
    expect(answer.effective).toBe(96);
    // The two Wilsons agree to nine places; the residual is the two normal quantiles
    // (Acklam in the sidecar, the constant in shared/stats.ts), not the interval's arithmetic.
    const plain = wilson(48, 96)!;
    expect(answer.low as number).toBeCloseTo(plain.low, 8);
    expect(answer.high as number).toBeCloseTo(plain.high, 8);
  });

  it('defaults a corpus where every observation agrees to the whole count rather than a nan', async () => {
    const answer = await clusterWilson({
      unit: 'state',
      nesting: 'rig',
      clusters: scenes([
        [4, 4],
        [4, 4],
        [4, 4],
        [4, 4],
      ]),
    });
    expect(answer.point).toBe(1);
    expect(answer.low).not.toBeNull();
    expect(answer.high as number).toBeCloseTo(1, 12);
    expect(Number.isNaN(answer.low as number)).toBe(false);
  });
});

describe('the sentence says which unit the interval was computed over', () => {
  it('names the unit, the nesting, and the cluster count', async () => {
    const answer = await clusterWilson({
      unit: 'episode',
      nesting: 'scene',
      clusters: scenes([
        [12, 12],
        [0, 12],
        [12, 12],
        [0, 12],
        [12, 12],
        [0, 12],
        [12, 12],
        [0, 12],
      ]),
    });
    const line = clusterSentence(answer);
    expect(line).toContain('50.0%');
    expect(line).toContain('cluster-robust-wilson 95');
    expect(line).toContain('96 episodes nested in 8 scenes');
    expect(line).toContain('design effect');
  });
});

describe('too few clusters is a refusal that names the count it needs', () => {
  it('refuses three clusters and says four', async () => {
    const answer = await clusterWilson({
      unit: 'episode',
      nesting: 'scene',
      clusters: scenes([
        [3, 10],
        [4, 10],
        [2, 10],
      ]),
    });
    expect(answer.refusal).not.toBeNull();
    // The floor is the sidecar's, and the refusal names it: four clusters, and this corpus has three.
    expect(answer.refusal as string).toContain('at least 4');
    expect(answer.refusal as string).toContain('has 3');
    expect(answer.needed).toBe(4);
    expect(answer.low).toBeNull();
    expect(answer.high).toBeNull();
    // The refusal is the sentence a surface prints, not an exception it hides.
    expect(clusterSentence(answer)).toBe(answer.refusal);
  });

  it('refuses a cluster that holds no episode at all', async () => {
    await expect(
      clusterWilson({
        unit: 'episode',
        nesting: 'scene',
        clusters: scenes([
          [0, 0],
          [0, 0],
          [0, 0],
          [0, 0],
        ]),
      }),
    ).rejects.toThrow(/not a count of episodes/);
  });
});
