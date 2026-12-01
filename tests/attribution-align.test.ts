// @vitest-environment node
/**
 * The first-divergence check on a planted failure.
 *
 * The trace is the same run until 4.12 s, where one joint steps out of the band. The check must
 * report that time, that joint and that signal, and must not invent a divergence on the healthy
 * pair or on a pair with no overlap.
 */
import { describe, expect, it } from 'vitest';
import { firstDivergence } from '../src/main/attribution/align.ts';
import type { RuntimeFrame } from '../src/shared/invariants/runtime.ts';

function trace(jumpAt: number | null): RuntimeFrame[] {
  return Array.from({ length: 600 }, (_, index) => {
    const t = index / 100;
    const jump = jumpAt !== null && t >= jumpAt ? 0.4 : 0;
    return { t, qpos: [0.1 * Math.sin(t) + jump], qvel: [0.1 * Math.cos(t)], ctrl: [0], contactDepth: 0, contactCount: 0 };
  });
}

describe('first divergence', () => {
  it('names the time, the joint and the signal of a planted jump', () => {
    const result = firstDivergence({ failed: trace(4.12), baseline: trace(null) });
    expect(result.signal).toBe('qpos');
    expect(result.t).toBeGreaterThanOrEqual(4.12);
    expect(result.t).toBeLessThan(4.2);
    expect(result.sentence).toContain('t=4.12');
  });

  it('says no divergence for the same run, and cannot compare with no overlap', () => {
    expect(firstDivergence({ failed: trace(null), baseline: trace(null) }).t).toBeNull();
    const empty = firstDivergence({ failed: [], baseline: trace(null) });
    expect(empty.t).toBeNull();
    expect(empty.sentence).toContain('no overlapping frames');
  });
});
