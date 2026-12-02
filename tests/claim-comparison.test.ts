// @vitest-environment node
/**
 * The comparison a claim carries, and the two ways the writer refuses one.
 *
 * Three sentences this file exists to keep true. A claim that came from two arms carries both arms'
 * outcome on every paired scene, so a stranger can recompute it. A comparison the fairness gate
 * refused writes no claim document, whatever the number looked like. And the vector has to cover the
 * rate, because a claim whose evidence is shorter than its n is not a smaller result, it is a wrong
 * one.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assessFairness, comparisonOf, type ComparisonSide } from '../src/main/evaluation/fairness.ts';
import { recomputeNumbers } from '../src/main/evaluation/reproduce.ts';
import { readClaimLedger, writeClaim } from '../src/main/claim/index.ts';
import { writeBundle } from '../src/main/bundle/index.ts';
import { newEnvelopeKey } from '../src/main/envelope/index.ts';
import { wilson } from '../src/main/stats/index.ts';
import type { ClaimNumber, ComparisonEpisode } from '../src/shared/claim.ts';
import type { PairedResult } from '../src/shared/paired.ts';

const run = promisify(execFile);
const HUMAN = { present: true, how: 'a person at this machine' } as const;
const KEY = newEnvelopeKey('somebody');

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-claim-comparison-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

/** Thirty scenes, the candidate winning the even ones: a real vector, not a table written by hand. */
const EPISODES: readonly ComparisonEpisode[] = Array.from({ length: 30 }, (_, scene) => ({
  scene,
  baseline: true,
  candidate: scene % 2 === 0,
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

async function sides(overrides: Partial<ComparisonSide> = {}): Promise<{ baseline: ComparisonSide; candidate: ComparisonSide }> {
  const paired = await pairedResult();
  const side = (policy: string, extra: Partial<ComparisonSide> = {}): ComparisonSide => ({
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
    ...extra,
  });
  return { baseline: side('policy-a'), candidate: side('policy-b', overrides) };
}

/** The single-arm number the claim also carries: the candidate's own rate and its Wilson interval. */
async function candidateNumber(): Promise<ClaimNumber> {
  const successes = EPISODES.filter((episode) => episode.candidate).length;
  const interval = await wilson(successes, EPISODES.length);
  return {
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
  };
}

async function buildClaim(overrides: Partial<ComparisonSide> = {}) {
  const { baseline, candidate } = await sides(overrides);
  const report = assessFairness({ baseline, candidate });
  return {
    report,
    input: {
      policyHash: 'blake3-policy',
      checkpointHash: 'blake3-checkpoint',
      referenceSetRoot: 'blake3-set',
      evidenceHash: 'blake3-evidence',
      number: await candidateNumber(),
      design: { pairing: 'paired' as const, stopping: 'fixed-horizon' as const, strata: 1, preregistered: true },
      rigDigest: 'blake3-rig',
      assistedBy: null,
      proposals: [],
      comparison: comparisonOf({ baseline, candidate, report }),
      into: path.join(workspace, 'claims'),
      writtenAt: '2026-12-01T00:00:00.000Z',
    },
  };
}

describe('a claim from a comparison', () => {
  it('carries the suite, the engine, the rig and every paired episode', async () => {
    const { report, input } = await buildClaim();
    expect(report.eligible).toBe(true);

    const written = await writeClaim(input);
    expect(written.refused).toBe(false);
    const comparison = written.claim.comparison;
    expect(comparison).not.toBeNull();
    expect(comparison?.suiteId).toBe('suite-a');
    expect(comparison?.engineVersion).toBe('3.4.0');
    expect(comparison?.rig).toBe('bench-1');
    expect(comparison?.episodes).toHaveLength(30);
    expect(comparison?.episodes[1]).toEqual({ scene: 1, baseline: true, candidate: false });
    expect(comparison?.eligibility).toEqual({ gate: 'fairness', eligible: true, refusals: [], pairs: 30, minimumPairs: 30 });
    expect(comparison?.difference).toBeCloseTo(-0.5, 12);
  });

  it('verifies as a bundle with bin/kepler-verify.mjs', async () => {
    const { input } = await buildClaim();
    const written = await writeClaim(input);
    const evidence = path.join(workspace, 'eval_info.json');
    await writeFile(evidence, '{"per_episode":[{"scene":0,"baseline":true,"candidate":true}]}');

    const bundle = await writeBundle({ claim: written.claim, evidence: [evidence], into: path.join(workspace, 'bundle'), key: KEY, human: HUMAN });
    const { stdout } = await run(process.execPath, ['bin/kepler-verify.mjs', bundle.directory], { cwd: path.resolve('.') });
    expect(stdout).toContain('verdict  ok');
    expect(stdout).toContain('7 of 7 pins');

    const carried = JSON.parse(await readFile(path.join(bundle.directory, 'claim.json'), 'utf8')) as { comparison: { episodes: unknown[] } };
    expect(carried.comparison.episodes).toHaveLength(30);
  });

  it('gives two claims that differ only in the comparison different identities', async () => {
    const first = await writeClaim((await buildClaim()).input);
    const built = await buildClaim();
    const second = await writeClaim({
      ...built.input,
      comparison: { ...built.input.comparison, embodiment: { id: 'panda', digest: 'blake3-other' } },
    });
    expect(first.claim.id).not.toBe(second.claim.id);
  });
});

describe('a claim from a refused comparison', () => {
  it('writes no claim document and records the refusal with the gate codes', async () => {
    const { report, input } = await buildClaim({ engineVersion: '4.0.0' });
    expect(report.eligible).toBe(false);

    const written = await writeClaim(input);
    expect(written.refused).toBe(true);
    expect(written.path).toBeNull();
    expect(written.claim.status).toBe('incomplete');
    expect(written.claim.incompleteReason).toContain('not claim-eligible');
    expect(written.claim.incompleteReason).toContain('ENGINE_DIFFERENT');

    const folder = path.join(workspace, 'claims');
    const files = await readdir(folder);
    expect(files).toEqual(['claims.jsonl']);

    const ledger = await readClaimLedger(folder);
    expect(ledger).toHaveLength(1);
    expect(ledger[0]?.status).toBe('incomplete');
  });

  it('refuses a vector that does not cover the rate it is quoted with', async () => {
    const built = await buildClaim();
    const shortened = {
      ...built.input,
      comparison: { ...built.input.comparison, episodes: built.input.comparison.episodes.slice(0, 10) },
    };
    const written = await writeClaim(shortened);
    expect(written.refused).toBe(true);
    expect(written.claim.incompleteReason).toContain('10 episode vectors');
    expect(written.claim.incompleteReason).toContain('30 trials');
  });
});
