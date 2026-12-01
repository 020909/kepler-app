// @vitest-environment node
/**
 * The fixtures the bench and the release gate consume, and the statistics attached to a report.
 *
 * The fixture is the list: a case that is edited out of the file is a case the bench stops proving,
 * which is why the test reads the same file rather than a copy.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { assessWithStats } from '../src/main/evaluation/fairness-stats.ts';
import { assessFairness, type ComparisonSide } from '../src/main/evaluation/fairness.ts';
import type { PairedResult } from '../src/shared/paired.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const seeds = Array.from({ length: 30 }, (_, index) => index);
function paired(): PairedResult {
  const pairs = seeds.map((scene) => ({ scene, baseline: true, trained: scene % 2 === 0 }));
  const both = pairs.filter((pair) => pair.trained).length;
  return { scenes: 30, pairs, excluded: 0, both, trainedOnly: 0, baselineOnly: 30 - both, neither: 0, baseline: { successes: 30, rate: 1 }, trained: { successes: both, rate: both / 30 }, difference: 0, low: -0.1, high: 0.1, confidence: 0.95, method: 'newcombe', p: 1, pMethod: 'mcnemar', sentence: 'x' };
}
const side = (overrides: Partial<ComparisonSide> = {}): ComparisonSide => ({ suiteId: 's', suiteVersion: 'v1', referenceSetRoot: '/r', engine: 'mujoco', engineVersion: '3.4.0', rig: 'bench', predicate: 'p', seeds, policy: 'policy-a', paired: paired(), ...overrides });

describe('the fairness fixture', () => {
  it('has one case per refusal code and the bench refuses every one', () => {
    const fixture = JSON.parse(readFileSync(path.join(ROOT, 'fixtures', 'fairness', 'cases.json'), 'utf8')) as { cases: { code: string; overrides: Record<string, unknown> }[] };
    expect(fixture.cases.length).toBeGreaterThanOrEqual(8);
    const codes = new Set(fixture.cases.map((entry) => entry.code));
    for (const code of ['UNSEALED', 'SUITE_DIFFERENT', 'SEEDS_DIFFERENT', 'ENGINE_DIFFERENT', 'RIG_DIFFERENT', 'PREDICATE_CHANGED', 'SAME_POLICY', 'INSUFFICIENT_TRIALS']) {
      expect(codes.has(code), code).toBe(true);
    }
    for (const entry of fixture.cases) {
      const overrides = { ...entry.overrides } as Partial<ComparisonSide> & { seedCount?: number; pairedCount?: number };
      const candidate = side({
        ...overrides,
        seeds: overrides.seedCount === undefined ? seeds : seeds.slice(0, overrides.seedCount),
        paired: overrides.pairedCount === undefined ? paired() : { ...paired(), pairs: paired().pairs.slice(0, overrides.pairedCount), scenes: overrides.pairedCount },
      });
      const report = assessFairness({ baseline: side(), candidate });
      expect(report.refusals.map((refusal) => refusal.code), entry.code).toContain(entry.code);
    }
  });
});

describe('fairness with statistics', () => {
  it('attaches a cluster interval and a sequential answer to an eligible report', async () => {
    const report = await assessWithStats({
      baseline: side(),
      candidate: side({ policy: 'policy-b' }),
      clusters: { unit: 'episode', nesting: 'scene', groups: [{ label: 'g', seeds }] },
      sequentialBudget: 30,
    });
    expect(report.eligible).toBe(true);
    expect(report.cluster).not.toBeNull();
    expect(report.sequential).not.toBeNull();
  });
});
