// @vitest-environment node
/**
 * `docs/demo-ab.md` as a test: the honest pair reports, the rigged pair is refused by name.
 *
 * The two documents are the ones `scripts/ab-demo.mjs` wrote, so the numbers here are the ones the
 * station shows. Three properties are worth more than the numbers themselves:
 *
 *  1. **The delta is the pairs.** Recomputed from the 30 outcomes it comes to the same figure the
 *     sidecar produced, so a reader can check the headline against the matrix.
 *  2. **The rigged pair carries the same numbers and is still refused.** The refusal is about the
 *     design — the baseline was declared over 20 seeds and the candidate over 30 — and not about
 *     the arithmetic, which is exactly the claim the demo makes out loud.
 *  3. **The generator is repeatable.** Its outcome set is a function of the scene index, so the
 *     reset command reproduces the same pairs rather than a new experiment each time.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { matrixRows, readComparison, verdictOf, type SealedComparison } from '../src/renderer/src/stations/compare/evaluate.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const load = (name: string): SealedComparison => {
  const result = readComparison(readFileSync(path.join(ROOT, 'fixtures', 'ab-demo', name), 'utf8'));
  expect(result.sentence).toBeNull();
  expect(result.comparison).not.toBeNull();
  return result.comparison as SealedComparison;
};

const honest = load('honest.json');
const rigged = load('rigged.json');

describe('the A/B demo', () => {
  it('reports the honest pair, and the delta on the strip is the one its pairs give', () => {
    const verdict = verdictOf(honest);
    expect(verdict.status).toBe('reported');
    expect(verdict.pairs).toBe(30);
    const rows = matrixRows(honest);
    const fixed = rows.filter((row) => row.category === 'fixed').length;
    const regressed = rows.filter((row) => row.category === 'regressed').length;
    expect(verdict.deltaPp).toBeCloseTo(((fixed - regressed) / rows.length) * 100, 6);
    expect(verdict.deltaPp).toBeCloseTo(20, 6);
    expect(verdict.p).not.toBeNull();
    expect(verdict.p as number).toBeLessThan(0.05);
    expect(verdict.interval[0]).toBeLessThan(verdict.interval[1]);
  });

  it('refuses the rigged pair by name while carrying the same outcomes', () => {
    expect(rigged.pairs).toEqual(honest.pairs);
    expect(rigged.statistics.delta).toBe(honest.statistics.delta);
    const verdict = verdictOf(rigged);
    expect(verdict.status).toBe('refused');
    expect(rigged.eligibility.refusals.map((refusal) => refusal.code)).toContain('SEEDS_DIFFERENT');
    expect(rigged.eligibility.refusals.map((refusal) => refusal.sentence).join(' ')).toContain('20 and 30');
  });

  it('declares its own provenance, so a simulated pair cannot be read as a measurement', () => {
    expect(honest.provenance).toBe('declared');
    expect(rigged.provenance).toBe('declared');
  });

  it('is repeatable: the same scene indices produce the same outcomes', () => {
    const rebuilt = honest.pairs.map((pair) => ({
      scene: pair.scene,
      baseline: pair.scene % 3 === 0,
      candidate: pair.scene % 3 === 0 || pair.scene % 4 === 1,
    }));
    expect(rebuilt).toEqual(honest.pairs.map((pair) => ({ scene: pair.scene, baseline: pair.baseline, candidate: pair.candidate })));
  });
});
