// @vitest-environment node
/**
 * The sealed result, rebuilt from its exported bundle in a folder that holds nothing else.
 *
 * The bundle is copied out of the run's folder into a fresh temporary directory before anything is
 * read, so the reproduction cannot reach the run's evidence, its logs or its project. What it has is
 * the claim, and the claim carries both arms' outcome on every paired scene — which is the whole
 * argument for putting the vector in the claim rather than only the table it folds into.
 */
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeClaim } from '../src/main/claim/index.ts';
import { writeBundle } from '../src/main/bundle/index.ts';
import { newEnvelopeKey } from '../src/main/envelope/index.ts';
import { assessFairness, comparisonOf, type ComparisonSide } from '../src/main/evaluation/fairness.ts';
import { foldVector, recomputeNumbers, reproduceBundle, reproduceComparison } from '../src/main/evaluation/reproduce.ts';
import { wilson } from '../src/main/stats/index.ts';
import type { ComparisonEpisode } from '../src/shared/claim.ts';
import type { PairedResult } from '../src/shared/paired.ts';

const HUMAN = { present: true, how: 'a person at this machine' } as const;
const KEY = newEnvelopeKey('somebody');

let workspace: string;
let clean: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-reproduce-'));
  clean = await mkdtemp(path.join(tmpdir(), 'kepler-reproduce-clean-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
  await rm(clean, { recursive: true, force: true });
});

/** Sixty scenes, the candidate winning every third one: a vector with both discordant cells. */
const EPISODES: readonly ComparisonEpisode[] = Array.from({ length: 60 }, (_, scene) => ({
  scene,
  baseline: scene % 3 !== 2,
  candidate: scene % 3 !== 0,
}));

async function pairedResult(): Promise<PairedResult> {
  const { table, difference, low, high, p } = await recomputeNumbers(EPISODES);
  return {
    scenes: table.pairs,
    pairs: EPISODES.map((episode) => ({ scene: episode.scene, baseline: episode.baseline, trained: episode.candidate })),
    excluded: 0,
    both: table.both,
    trainedOnly: table.candidateOnly,
    baselineOnly: table.baselineOnly,
    neither: table.neither,
    baseline: { successes: table.both + table.baselineOnly, rate: table.baselineRate },
    trained: { successes: table.both + table.candidateOnly, rate: table.candidateRate },
    difference,
    low,
    high,
    confidence: 0.95,
    method: 'newcombe-paired',
    p,
    pMethod: 'mcnemar-exact',
    sentence: 'test',
  };
}

/** A complete, signed bundle whose claim carries the comparison above. */
async function exportedBundle(): Promise<string> {
  const paired = await pairedResult();
  const side = (policy: string): ComparisonSide => ({
    suiteId: 'suite-a',
    suiteVersion: 'v1',
    referenceSetRoot: 'blake3-set',
    engine: 'mujoco',
    engineVersion: '3.4.0',
    rig: 'bench-1',
    predicate: 'blake3-predicate',
    seeds: EPISODES.map((episode) => episode.scene),
    policy,
    paired,
  });
  const baseline = side('policy-a');
  const candidate = side('policy-b');
  const report = assessFairness({ baseline, candidate });
  expect(report.eligible).toBe(true);

  const successes = EPISODES.filter((episode) => episode.candidate).length;
  const interval = await wilson(successes, EPISODES.length);
  const written = await writeClaim({
    policyHash: 'blake3-policy',
    checkpointHash: 'blake3-checkpoint',
    referenceSetRoot: 'blake3-set',
    evidenceHash: 'blake3-evidence',
    number: {
      metric: 'success rate',
      successes,
      trials: EPISODES.length,
      rate: successes / EPISODES.length,
      low: interval.low,
      high: interval.high,
      confidence: 0.95,
      method: interval.method,
      reported: successes / EPISODES.length,
      recomputed: successes / EPISODES.length,
    },
    design: { pairing: 'paired', stopping: 'fixed-horizon', strata: 1, preregistered: true },
    rigDigest: 'blake3-rig',
    assistedBy: null,
    proposals: [],
    comparison: comparisonOf({ baseline, candidate, report }),
    into: path.join(workspace, 'claims'),
    writtenAt: '2026-12-01T00:00:00.000Z',
  });
  expect(written.refused).toBe(false);

  const evidence = path.join(workspace, 'eval_info.json');
  await writeFile(evidence, '{"per_episode":[]}');
  const bundle = await writeBundle({
    claim: written.claim,
    evidence: [evidence],
    into: path.join(workspace, 'bundle'),
    key: KEY,
    human: HUMAN,
  });
  return bundle.directory;
}

describe('reproducing a comparison from its bundle', () => {
  it('rebuilds the same interval and p in a folder that holds only the copy', async () => {
    const original = await exportedBundle();
    await cp(original, path.join(clean, 'copy'), { recursive: true });

    const result = await reproduceBundle(path.join(clean, 'copy'));
    expect(result.ok).toBe(true);
    expect(result.disagreements).toEqual([]);
    expect(result.numbers?.table.pairs).toBe(60);
    expect(result.numbers?.table.baselineOnly).toBe(20);
    expect(result.numbers?.table.candidateOnly).toBe(20);
    expect(result.sentence).toContain('reproduced');

    const claim = JSON.parse(await readFile(path.join(clean, 'copy', 'claim.json'), 'utf8')) as {
      comparison: Parameters<typeof reproduceComparison>[0];
    };
    const again = await reproduceComparison(claim.comparison);
    expect(again.numbers?.low).toBe(result.numbers?.low);
    expect(again.numbers?.high).toBe(result.numbers?.high);
    expect(again.numbers?.p).toBe(result.numbers?.p);
  });

  it('is not vacuous: one flipped episode moves the interval and is reported', async () => {
    const directory = await exportedBundle();
    await cp(directory, path.join(clean, 'tampered'), { recursive: true });
    const file = path.join(clean, 'tampered', 'claim.json');
    const claim = JSON.parse(await readFile(file, 'utf8')) as { comparison: { episodes: ComparisonEpisode[] } };
    const flipped = claim.comparison.episodes[0];
    if (flipped !== undefined) flipped.candidate = !flipped.candidate;
    await writeFile(file, `${JSON.stringify(claim, null, 2)}\n`);

    const result = await reproduceBundle(path.join(clean, 'tampered'));
    expect(result.ok).toBe(false);
    expect(result.disagreements.join(' ')).toContain('its vector gives');
    expect(result.numbers?.table.candidateRate).toBeCloseTo(41 / 60, 12);
  });

  it('folds a vector into its 2x2 table', () => {
    expect(foldVector(EPISODES)).toEqual({
      pairs: 60,
      both: 20,
      baselineOnly: 20,
      candidateOnly: 20,
      neither: 0,
      baselineRate: 40 / 60,
      candidateRate: 40 / 60,
    });
  });

  it('says a claim with no comparison has nothing to reproduce, rather than passing it', async () => {
    await writeFile(path.join(clean, 'claim.json'), '{"version":1,"id":"x","status":"complete"}');
    const result = await reproduceBundle(clean);
    expect(result.ok).toBe(false);
    expect(result.numbers).toBeNull();
    expect(result.sentence).toContain('no comparison');
  });
});
