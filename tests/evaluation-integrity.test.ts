// @vitest-environment node
/**
 * Evaluation integrity: the suite seal, reset determinism, paired result, physics and preflight.
 *
 * The negative fixture is a suite that changed after it was sealed: the same result cannot be
 * measured on a different sample, so the gate refuses it. The other checks reuse the project's own
 * result types rather than re-deriving a second interval.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  checkIntegrity,
  checkReset,
  sealSuite,
  verifyDesign,
  verifyPaired,
  verifyPhysics,
  verifyPreflight,
  verifySuite,
} from '../src/main/evaluation/integrity.ts';
import type { PairedResult } from '../src/shared/paired.ts';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kepler-integrity-'));
  await writeFile(path.join(root, 'tasks.jsonl'), 'pick up the cup\n', 'utf8');
  await writeFile(path.join(root, 'seeds.json'), '{"seed":7}\n', 'utf8');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const PAIRS = [
  { scene: 0, baseline: true, trained: true },
  { scene: 1, baseline: true, trained: false },
  { scene: 2, baseline: false, trained: true },
  { scene: 3, baseline: false, trained: false },
];

const PAIRED: PairedResult = {
  scenes: 4,
  pairs: PAIRS,
  excluded: 0,
  both: 1,
  trainedOnly: 1,
  baselineOnly: 1,
  neither: 1,
  baseline: { successes: 1, rate: 0.25 },
  trained: { successes: 1, rate: 0.25 },
  difference: 0,
  low: -0.2,
  high: 0.2,
  confidence: 0.95,
  method: 'newcombe-hybrid-score',
  p: 1,
  pMethod: 'mcnemar-exact',
  sentence: 'the arms are indistinguishable on these four scenes',
};

describe('the evaluation integrity gate', () => {
  it('seals the suite and refuses when a file changed after the seal', async () => {
    const seal = await sealSuite({ root, files: ['tasks.jsonl', 'seeds.json'] });
    expect(seal.files).toHaveLength(2);
    expect(await verifySuite(seal, root)).toEqual([]);

    await writeFile(path.join(root, 'tasks.jsonl'), 'pick up the blue cup\n', 'utf8');
    const changed = await verifySuite(seal, root);
    expect(changed.map((one) => one.code)).toEqual(['SUITE_CHANGED']);
    expect(changed[0]?.sentence).toContain('tasks.jsonl');
  });

  it('refuses a suite file that disappeared', async () => {
    const seal = await sealSuite({ root, files: ['tasks.jsonl', 'seeds.json'] });
    await rm(path.join(root, 'seeds.json'));
    expect((await verifySuite(seal, root)).map((one) => one.code)).toEqual(['SUITE_CHANGED']);
  });

  it('reads the design seal through the evaluator and refuses a missing design', async () => {
    const refused = await verifyDesign({ file: path.join(root, 'missing.json'), expectedDigest: null, planHash: 'abc' });
    expect(refused.map((one) => one.code)).toEqual(['DESIGN_REFUSED']);
    expect(refused[0]?.sentence).toContain('not readable');
  });

  it('requires the same seed to produce the same reset state', () => {
    expect(checkReset([[0, 1, 2], [0, 1, 2]])).toEqual([]);
    expect(checkReset([[0, 1, 2], [0, 1, 3]]).map((one) => one.code)).toEqual(['RESET_NOT_DETERMINISTIC']);
  });

  it('checks the paired interval and p value without recomputing them', () => {
    expect(verifyPaired(PAIRED)).toEqual([]);
    expect(verifyPaired({ ...PAIRED, p: 1.5 }).map((one) => one.code)).toEqual(['PAIRED_RESULT_INVALID']);
    expect(verifyPaired({ ...PAIRED, low: 0.1, high: 0.2 }).map((one) => one.code)).toEqual(['PAIRED_RESULT_INVALID']);
  });

  it('names physics flags and a dirty preflight rather than calling them clean', () => {
    expect(verifyPhysics({ checked: 1, flags: [], sentence: 'clean' })).toEqual([]);
    expect(
      verifyPhysics({
        checked: 1,
        flags: [{ check: 'solver-ejection', phase: 'evaluation-trained', episode: 3, frame: 8, detail: 'the cup left the drawer', evidence: {} }],
        sentence: 'one flag',
      }).map((one) => one.code),
    ).toEqual(['PHYSICS_FLAGS']);
    expect(
      verifyPreflight({ root, rows: [{ id: 'dataset', state: 'fail', sentence: 'missing' }], elapsedMs: 1, budgetMs: 40000, complete: true }),
    ).toHaveLength(1);
    expect(
      verifyPreflight({ root, rows: [{ id: 'dataset', state: 'pass', sentence: 'read' }], elapsedMs: 1, budgetMs: 40000, complete: true }),
    ).toEqual([]);
  });

  it('runs every check and reports the changed suite among the refusals', async () => {
    const seal = await sealSuite({ root, files: ['tasks.jsonl', 'seeds.json'] });
    const clean = await checkIntegrity({
      suite: seal,
      suiteRoot: root,
      resets: [[0, 1], [0, 1]],
      paired: PAIRED,
      physics: { checked: 1, flags: [], sentence: 'clean' },
      preflight: { root, rows: [{ id: 'dataset', state: 'pass', sentence: 'read' }], elapsedMs: 1, budgetMs: 40000, complete: true },
    });
    expect(clean).toEqual({ ok: true, refusals: [] });

    await writeFile(path.join(root, 'tasks.jsonl'), 'pick up the blue cup\n', 'utf8');
    const dirty = await checkIntegrity({ suite: seal, suiteRoot: root, resets: [[0, 1], [0, 2]] });
    expect(dirty.ok).toBe(false);
    expect(dirty.refusals.map((one) => one.code)).toEqual(['SUITE_CHANGED', 'RESET_NOT_DETERMINISTIC']);
  });
});
