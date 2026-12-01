// @vitest-environment node
/**
 * Counterfactual ranking on three planted cases: a clear cause, a coupled failure and a sample too
 * small to rank. The ranking must never turn the last two into a named cause.
 */
import { describe, expect, it } from 'vitest';
import { attributionReport, rankCauses } from '../src/main/attribution/counterfactual.ts';
import { firstDivergence } from '../src/main/attribution/align.ts';
import type { RuntimeFrame } from '../src/shared/invariants/runtime.ts';

function trace(jumpAt: number | null): RuntimeFrame[] {
  return Array.from({ length: 600 }, (_, index) => {
    const t = index / 100;
    return { t, qpos: [0.1 * Math.sin(t) + (jumpAt !== null && t >= jumpAt ? 0.4 : 0)], qvel: [0], ctrl: [0], contactDepth: 0, contactCount: 0 };
  });
}
const divergence = firstDivergence({ failed: trace(1.2), baseline: trace(null) });

describe('counterfactual ranking', () => {
  it('ranks a six-of-six latency ablation above a one-of-six friction one', () => {
    const { causes, verdict } = rankCauses([
      { factor: 'observation latency', trials: 6, flips: 6 },
      { factor: 'friction', trials: 6, flips: 1 },
      { factor: 'sensor noise', trials: 6, flips: 0 },
    ]);
    expect(verdict).toBe('cause');
    expect(causes[0]?.factor).toBe('observation latency');
    expect(causes[0]?.rate).toBe(1);
    expect(causes.some((cause) => cause.factor === 'sensor noise')).toBe(false);
  });


  it('ranks latency above a five-of-six action-scale ablation', () => {
    const { causes } = rankCauses([
      { factor: 'observation latency', trials: 6, flips: 6 },
      { factor: 'action scale', trials: 6, flips: 5 },
    ]);
    expect(causes[0]?.factor).toBe('observation latency');
    expect(causes[1]?.factor).toBe('action scale');
  });

  it('reports a coupled failure when nothing flips, and insufficiency when nothing has trials', () => {
    expect(rankCauses([{ factor: 'friction', trials: 6, flips: 0 }]).verdict).toBe('coupled');
    expect(rankCauses([{ factor: 'friction', trials: 1, flips: 1 }]).verdict).toBe('insufficient');
  });

  it('writes the divergence and the leading cause into one sentence, and refuses the other cases', () => {
    const caused = attributionReport(divergence, [{ factor: 'observation latency', trials: 6, flips: 6 }]);
    expect(caused.sentence).toContain('t=1.2');
    expect(caused.sentence).toContain('observation latency');
    const coupled = attributionReport(divergence, [{ factor: 'friction', trials: 6, flips: 0 }]);
    expect(coupled.sentence).toContain('coupled');
    const thin = attributionReport(divergence, [{ factor: 'friction', trials: 1, flips: 1 }]);
    expect(thin.sentence).toContain('no cause can be ranked');
  });
});