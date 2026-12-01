#!/usr/bin/env node
/**
 * The fairness bench: one honest pair and nine rigged ones, counted.
 *
 * Plain JavaScript on purpose: this script is run by Node with type stripping, and an inline
 * `type` import in an .mjs file is a syntax error on this runtime.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { assessFairness } from '../src/main/evaluation/fairness.ts';

const root = path.resolve(import.meta.dirname, '..');
const seeds = Array.from({ length: 30 }, (_, index) => index);
function paired() {
  const pairs = seeds.map((scene) => ({ scene, baseline: true, trained: scene % 2 === 0 }));
  const both = pairs.filter((pair) => pair.baseline && pair.trained).length;
  const baselineOnly = pairs.filter((pair) => pair.baseline && !pair.trained).length;
  const trainedOnly = pairs.filter((pair) => !pair.baseline && pair.trained).length;
  const neither = pairs.filter((pair) => !pair.baseline && !pair.trained).length;
  return { scenes: pairs.length, pairs, excluded: 0, both, trainedOnly, baselineOnly, neither, baseline: { successes: both + baselineOnly, rate: 1 }, trained: { successes: both + trainedOnly, rate: 0.5 }, difference: 0, low: -0.1, high: 0.1, confidence: 0.95, method: 'newcombe', p: 1, pMethod: 'mcnemar', sentence: 'bench' };
}
function side(overrides = {}) {
  return { suiteId: 'suite-a', suiteVersion: 'v1', referenceSetRoot: '/sets/a', engine: 'mujoco', engineVersion: '3.4.0', rig: 'bench-1', predicate: 'p', seeds, policy: 'policy-a', paired: paired(), ...overrides };
}
const cases = [
  ['SUITE_DIFFERENT', side({ suiteId: 'suite-b' })],
  ['SUITE_DIFFERENT', side({ suiteVersion: 'v2' })],
  ['SEEDS_DIFFERENT', side({ seeds: seeds.slice(0, 20) })],
  ['ENGINE_DIFFERENT', side({ engine: 'genesis' })],
  ['RIG_DIFFERENT', side({ rig: 'bench-2' })],
  ['PREDICATE_CHANGED', side({ predicate: 'q' })],
  ['SAME_POLICY', side({ policy: 'policy-a' })],
  ['INSUFFICIENT_TRIALS', side({ paired: { ...paired(), pairs: paired().pairs.slice(0, 8), scenes: 8 } })],
  ['UNSEALED', side({ referenceSetRoot: null })],
];
const honest = assessFairness({ baseline: side(), candidate: side({ policy: 'policy-b' }) });
const rows = cases.map(([code, candidate]) => {
  const report = assessFairness({ baseline: side(), candidate });
  return { code, refused: report.refusals.some((refusal) => refusal.code === code), reported: report.refusals.map((refusal) => refusal.code) };
});
const document = { generatedAt: new Date().toISOString(), honestEligible: honest.eligible, cases: rows.length, refused: rows.filter((row) => row.refused).length, rows };
writeFileSync(path.join(root, 'docs', 'ab.json'), `${JSON.stringify(document, null, 2)}\n`);
for (const row of rows) console.log(`${row.refused ? 'refused' : 'MISSED'} ${row.code}`);
console.log(`ab: honest ${honest.eligible ? 'eligible' : 'REFUSED'}, ${document.refused} of ${document.cases} impostors refused`);
if (!honest.eligible || document.refused !== document.cases) process.exit(1);
