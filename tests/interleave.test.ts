// @vitest-environment node
/**
 * The interleaved runner and the paired statistics it feeds.
 *
 * The recorder proves three things: even scenes run the candidate first, the state is prepared
 * before each arm (60 preparations for 30 scenes), and an arm that cannot run is excluded rather
 * than counted as a failure. The last test reuses the product's `pairedOf` over a known table.
 */
import { describe, expect, it } from 'vitest';
import { runInterleaved } from '../src/main/evaluation/interleave.ts';
import { pairedOf, newcombePaired } from '../src/main/experiment/paired.ts';

const scenes = Array.from({ length: 30 }, (_, index) => index);

describe('the interleaved runner', () => {
  it('alternates the arms and prepares the state before each of them', async () => {
    const calls: string[] = [];
    let prepared = 0;
    const result = await runInterleaved({
      scenes,
      prepare: () => { prepared += 1; },
      baseline: async (scene) => { calls.push(`baseline:${scene}`); return true; },
      candidate: async (scene) => { calls.push(`candidate:${scene}`); return scene % 2 === 0; },
    });
    expect(prepared).toBe(60);
    expect(result.prepared).toBe(60);
    expect(result.plan.filter((step) => step.candidateFirst)).toHaveLength(15);
    expect(calls[0]).toBe('candidate:0');
    expect(calls[1]).toBe('baseline:0');
    expect(calls[2]).toBe('baseline:1');
    expect(calls[3]).toBe('candidate:1');
  });

  it('excludes an arm that could not run instead of scoring it as a failure', async () => {
    const result = await runInterleaved({
      scenes: [0, 1],
      prepare: () => undefined,
      baseline: async () => true,
      candidate: async (scene) => { if (scene === 1) throw new Error('the worker died'); return true; },
    });
    expect(result.candidate[1]?.notRun).toContain('worker died');
    const paired = await pairedOf(result.baseline, result.candidate);
    expect(paired?.scenes).toBe(1);
    expect(paired?.excluded).toBe(1);
  });
});

describe('the paired interval', () => {
  it('reproduces the product table: 63 of 200 against 200 of 200', async () => {
    const baseline = Array.from({ length: 200 }, (_, scene) => ({ scene, success: true, notRun: null }));
    const trained = Array.from({ length: 200 }, (_, scene) => ({ scene, success: scene < 63, notRun: null }));
    const paired = await pairedOf(baseline, trained);
    expect(paired?.baseline.successes).toBe(200);
    expect(paired?.trained.successes).toBe(63);
    expect(Math.round((paired?.difference ?? 0) * 1000)).toBe(-685);
    expect(paired?.p).toBeLessThan(1e-30);
    const interval = newcombePaired(63, 0, 137, 0);
    expect(interval.method).toBe('newcombe-paired-score');
  });
});
describe('the runner budget', () => {
  it('runs 30 states under the twelve-minute policy', async () => {
    const started = Date.now();
    await runInterleaved({
      scenes,
      prepare: () => undefined,
      baseline: async () => true,
      candidate: async () => false,
    });
    expect(Date.now() - started).toBeLessThan(12 * 60 * 1000);
  });
});
