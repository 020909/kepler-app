/**
 * K31 (DX-D3): Kepler ships a real model test, and a run recorded before its pair was verified
 * reads as verified once it is.
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readExamples, isExample } from '../src/main/model-test/examples.ts';
import { reverified, type ModelTestRecord } from '../src/main/model-test/kaggle-eval.ts';
import { scoreRun } from '../src/main/model-test/score.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

describe('the shipped example', () => {
  it('is the real diffusion_pusht run: 27 of 50, verified, with no Kaggle account in it', async () => {
    const [example] = await readExamples(ROOT);
    expect(example).toBeDefined();
    expect(isExample(example!.id)).toBe(true);
    expect(example!.kaggle).toBeNull();
    expect(example!.verified).toBe(true);
    expect(example!.request.modelId).toBe('lerobot/diffusion_pusht');
    const score = await scoreRun(example!.folder!);
    expect([score.successes, score.episodes]).toEqual([27, 50]);
    expect(score.low).toBeLessThan(0.654);
    expect(score.high).toBeGreaterThan(0.654);
  });

  it('ships the real comparison too, labelled unverified, with the simulator faults it found', async () => {
    const comparison = (await readExamples(ROOT)).find((one) => one.compareWith !== null);
    expect(comparison?.compareWith).toBe('lerobot/vqbet_pusht');
    expect(comparison?.verified).toBe(false);
    const a = await scoreRun(comparison!.folder!, 'a');
    const b = await scoreRun(comparison!.folder!, 'b');
    expect([a.successes, b.successes, a.episodes, b.episodes]).toEqual([30, 26, 50, 50]);
  });

  it('reads nothing from a folder without examples', async () => {
    expect(await readExamples(path.join(ROOT, 'fixtures'))).toEqual([]);
  });
});

describe('verified at read time', () => {
  const base = {
    id: 'mt-x',
    request: { modelId: 'lerobot/diffusion_pusht', revision: null, benchmark: 'pusht', episodes: 50, seed: 1000, runner: 'kaggle' },
    compareWith: null,
    verified: false,
    revisions: ['046fc281b07dcb97b191aaf3d48b457347f3dabe'],
  } as unknown as ModelTestRecord;

  it('marks a run verified when its pair joined the list at the commit it ran', () => {
    expect(reverified(base).verified).toBe(true);
  });

  it('leaves another commit, or a pair still unverified, as it was', () => {
    expect(reverified({ ...base, revisions: ['0000000000000000000000000000000000000000'] }).verified).toBe(false);
    expect(reverified({ ...base, compareWith: 'lerobot/vqbet_pusht', revisions: [...base.revisions, '7ce0176df21f24097fec4f1d3ffbb95573eaffc3'] }).verified).toBe(false);
  });
});
