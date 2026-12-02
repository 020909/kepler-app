#!/usr/bin/env node
/**
 * The A/B demo pair, generated rather than hand-written.
 *
 * Two documents for the Evaluate station: one honest pair and one rigged pair whose only difference
 * is the baseline's seed list. Nothing here is a number typed into a file — the interval and the p
 * value come from the statistics sidecar, eligibility and every refusal sentence come from K6's own
 * fairness gate, and the per-scene outcomes come from `declaredOutcomes` below, which is the one
 * declared input in the file and says so in the document it writes.
 *
 * The outcome set is declared, not recorded: this machine has no trained checkpoint (K10's fit is
 * blocked on the Kaggle quota), so a scripted-versus-ACT pair cannot be run tonight. The documents
 * carry `provenance: "declared"` and the station prints that, so a reader can never mistake a
 * simulated pair for a measurement of a real policy.
 *
 *   node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
 *     --disable-warning=ExperimentalWarning scripts/ab-demo.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { assessFairness } from '../src/main/evaluation/fairness.ts';
import { mcnemar, newcombe } from '../src/main/stats/index.ts';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'fixtures', 'ab-demo');
const SCENES = 30;

/**
 * The declared outcomes. The baseline is a scripted controller that lands one scene in three; the
 * candidate is the same script on a different policy pin, which lands eight more and loses none.
 */
function declaredOutcomes() {
  const pairs = Array.from({ length: SCENES }, (_, scene) => ({
    scene,
    baseline: scene % 3 === 0,
    candidate: scene % 3 === 0 || scene % 4 === 1,
  }));
  const both = pairs.filter((pair) => pair.baseline && pair.candidate).length;
  const candidateOnly = pairs.filter((pair) => !pair.baseline && pair.candidate).length;
  const baselineOnly = pairs.filter((pair) => pair.baseline && !pair.candidate).length;
  const neither = pairs.filter((pair) => !pair.baseline && !pair.candidate).length;
  return { pairs, both, candidateOnly, baselineOnly, neither };
}

const seeds = Array.from({ length: SCENES }, (_, index) => index);

async function statisticsOf({ pairs, both, candidateOnly, baselineOnly }) {
  const candidateSuccesses = both + candidateOnly;
  const baselineSuccesses = both + baselineOnly;
  const difference = await newcombe(
    { successes: candidateSuccesses, trials: pairs.length },
    { successes: baselineSuccesses, trials: pairs.length },
    0.95,
  );
  const test = await mcnemar(candidateOnly, baselineOnly);
  return {
    delta: difference.difference,
    low: difference.low,
    high: difference.high,
    confidence: difference.confidence,
    method: difference.method,
    p: test.p,
    pMethod: test.method,
  };
}

function side({ policy, seedCount = SCENES, pairs, counts, statistics }) {
  return {
    suiteId: 'panda-pick-place',
    suiteVersion: 'v1',
    referenceSetRoot: 'fixtures/datasets/pick-place-v1',
    engine: 'mujoco',
    engineVersion: '3.4.0',
    rig: 'this-laptop',
    predicate: 'cube-in-bin',
    seeds: seeds.slice(0, seedCount),
    policy,
    paired: {
      scenes: pairs.length,
      pairs,
      excluded: 0,
      ...counts,
      baseline: { successes: counts.both + counts.baselineOnly, rate: (counts.both + counts.baselineOnly) / pairs.length },
      trained: { successes: counts.both + counts.candidateOnly, rate: (counts.both + counts.candidateOnly) / pairs.length },
      difference: statistics.delta,
      low: statistics.low,
      high: statistics.high,
      confidence: statistics.confidence,
      method: statistics.method,
      p: statistics.p ?? 1,
      pMethod: statistics.pMethod,
      sentence: 'declared outcomes',
    },
  };
}

function document({ pairs, statistics, fairness, provenance = 'declared', secondsPerPair = 12.5 }) {
  return `${JSON.stringify(
    {
      schema: 'kepler.comparison.v1',
      provenance,
      generatedAt: new Date().toISOString(),
      suite: {
        id: 'panda-pick-place',
        version: 'v1',
        referenceSetRoot: 'fixtures/datasets/pick-place-v1',
        predicate: 'cube-in-bin',
        worldHash: 'sha256:0d8f1c7a',
        seeds,
        engine: 'mujoco',
        engineVersion: '3.4.0',
        rig: 'this-laptop',
      },
      arms: { baseline: 'scripted-controller', candidate: 'scripted-controller@faster' },
      pairs,
      minimumPairs: 30,
      statistics,
      eligibility: { eligible: fairness.eligible, refusals: fairness.refusals },
      secondsPerPair,
    },
    null,
    2,
  )}\n`;
}

const declared = declaredOutcomes();
const statistics = await statisticsOf(declared);
const honest = assessFairness({
  baseline: side({ policy: 'scripted-controller', pairs: declared.pairs, counts: declared, statistics }),
  candidate: side({ policy: 'scripted-controller@faster', pairs: declared.pairs, counts: declared, statistics }),
});
const rigged = assessFairness({
  baseline: side({ policy: 'scripted-controller', seedCount: 20, pairs: declared.pairs, counts: declared, statistics }),
  candidate: side({ policy: 'scripted-controller@faster', pairs: declared.pairs, counts: declared, statistics }),
});

if (!honest.eligible) {
  console.error(`ab-demo: the honest pair was refused: ${honest.refusals.map((refusal) => refusal.code).join(', ')}`);
  process.exit(1);
}
if (rigged.eligible) {
  console.error('ab-demo: the rigged pair was eligible, so the demo has nothing to refuse');
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, 'honest.json'), document({ pairs: declared.pairs, statistics, fairness: honest }));
writeFileSync(path.join(out, 'rigged.json'), document({ pairs: declared.pairs, statistics, fairness: rigged }));

console.log(`ab-demo: ${declared.pairs.length} declared pairs, delta ${(statistics.delta * 100).toFixed(1)} pp [${(statistics.low * 100).toFixed(1)}, ${(statistics.high * 100).toFixed(1)}], p ${statistics.p?.toFixed(4)}`);
console.log(`ab-demo: honest ${honest.eligible ? 'eligible' : 'REFUSED'}; rigged refused by ${rigged.refusals.map((refusal) => refusal.code).join(', ')}`);
