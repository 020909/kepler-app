#!/usr/bin/env node
/**
 * The fairness bench: one honest pair and the fixture's rigged cases, counted.
 *
 * The cases live in `fixtures/fairness/cases.json` so the bench, the release gate and a reader see
 * the same list. A new impostor is a fixture row, not a code change in this script.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { assessFairness } from '../src/main/evaluation/fairness.ts';

const root = path.resolve(import.meta.dirname, '..');
const fixture = JSON.parse(readFileSync(path.join(root, 'fixtures', 'fairness', 'cases.json'), 'utf8'));
const seeds = Array.from({ length: 30 }, (_, index) => index);
function paired(count = 30) {
  const pairs = seeds.slice(0, count).map((scene) => ({ scene, baseline: true, trained: scene % 2 === 0 }));
  const both = pairs.filter((pair) => pair.trained).length;
  const baselineOnly = pairs.filter((pair) => !pair.trained).length;
  return { scenes: pairs.length, pairs, excluded: 0, both, trainedOnly: 0, baselineOnly, neither: 0, baseline: { successes: pairs.length, rate: 1 }, trained: { successes: both, rate: both / pairs.length }, difference: 0, low: -0.1, high: 0.1, confidence: 0.95, method: 'newcombe', p: 1, pMethod: 'mcnemar', sentence: 'bench' };
}
function side(overrides = {}) {
  const seedCount = overrides.seedCount ?? 30;
  const pairedCount = overrides.pairedCount ?? 30;
  return { suiteId: 'suite-a', suiteVersion: 'v1', referenceSetRoot: '/sets/a', engine: 'mujoco', engineVersion: '3.4.0', rig: 'bench-1', predicate: 'p', seeds: seeds.slice(0, seedCount), policy: 'policy-a', paired: paired(pairedCount), ...overrides };
}
const honest = assessFairness({ baseline: side(), candidate: side({ policy: 'policy-b' }) });
const rows = fixture.cases.map((entry) => {
  const report = assessFairness({ baseline: side(), candidate: side(entry.overrides) });
  return { code: entry.code, refused: report.refusals.some((refusal) => refusal.code === entry.code), reported: report.refusals.map((refusal) => refusal.code) };
});
const document = { generatedAt: new Date().toISOString(), honestEligible: honest.eligible, cases: rows.length, refused: rows.filter((row) => row.refused).length, rows };
writeFileSync(path.join(root, 'docs', 'ab.json'), `${JSON.stringify(document, null, 2)}\n`);
for (const row of rows) console.log(`${row.refused ? 'refused' : 'MISSED'} ${row.code}`);
console.log(`ab: honest ${honest.eligible ? 'eligible' : 'REFUSED'}, ${document.refused} of ${document.cases} impostors refused`);
if (!honest.eligible || document.refused !== document.cases) process.exit(1);
