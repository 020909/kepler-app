/**
 * K31: results from any evaluation, imported by what is there: kepler_rows.jsonl from a team's own
 * eval (a file or the folder holding it), an Isaac Lab-Arena experiment, or an Inspect Robots log;
 * and the agent tool that does the same, so two checkpoints' results compare with no clicks.
 */
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { importAny, modelTestTools } from '../src/main/ipc/model-test.ts';
import { KaggleModelTests } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import { compareModelTests } from '../src/main/model-test/score.ts';

const ROOT = path.join(__dirname, '..');

function service() {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-import-any-'));
  let tick = 0;
  return new KaggleModelTests({
    storeFile: path.join(folder, 'model-tests.json'),
    book: new AttemptBook({ file: path.join(folder, 'attempts.db') }),
    username: async () => 'nobody',
    driverFor: () => {
      throw new Error('no Kaggle here');
    },
    inspect: () => {
      throw new Error('no Hub here');
    },
    sources: () => readKernelSources(path.join(ROOT, 'sim')),
    outputRoot: () => path.join(folder, 'out'),
    now: () => new Date(Date.UTC(2026, 11, 5, 9, 0, 0) + 61_000 * tick++),
  });
}

function rowsFolder(name: string, skill: number): string {
  const folder = path.join(mkdtempSync(path.join(tmpdir(), 'kepler-rows-')), name);
  mkdirSync(folder, { recursive: true });
  const lines: string[] = [];
  for (const task of ['pick', 'place']) {
    for (let seed = 0; seed < 25; seed += 1) {
      let h = 2166136261;
      for (const c of `${task}-${String(seed)}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
      lines.push(JSON.stringify({ task, episode: seed, seed, success: ((h >>> 0) % 1000) / 1000 < skill }));
    }
  }
  writeFileSync(path.join(folder, 'kepler_rows.jsonl'), `${lines.join('\n')}\n`);
  return folder;
}

describe('import any results', () => {
  it("reads a team's rows from a folder or the file, named by folder, and compares two checkpoints", async () => {
    const tests = service();
    const old = await importAny(tests, rowsFolder('ckpt-10000', 0.4), { evalName: 'warehouse-pick' });
    const next = await importAny(tests, path.join(rowsFolder('ckpt-20000', 0.8), 'kepler_rows.jsonl'), { evalName: 'warehouse-pick' });
    expect(old.id).toMatch(/^rw-/);
    expect(old.request.modelId).toBe('ckpt-10000');
    expect(next.request.modelId).toBe('ckpt-20000');
    expect(old.request.benchmark).toBe('custom:warehouse-pick');
    expect(old.sentence).toMatch(/50 episodes across 2 tasks/);
    const answer = await compareModelTests({ folder: old.folder! }, { folder: next.folder! });
    expect(answer.ok && answer.pairs).toBe(50);
  });

  it('routes an Arena experiment and an Inspect log to their readers, and refuses a missing path', async () => {
    const tests = service();
    const arena = path.join(mkdtempSync(path.join(tmpdir(), 'kepler-arena-any-')), 'exp');
    mkdirSync(path.join(arena, 'lift'), { recursive: true });
    writeFileSync(path.join(arena, 'lift', 'episode_results.jsonl'), [0, 1, 2].map((env) => JSON.stringify({ job_name: 'lift', env_id: env, episode_in_env: 0, seed: 1, success: env > 0 })).join('\n'));
    expect((await importAny(tests, arena)).id).toMatch(/^ar-/);
    const log = path.join(ROOT, 'fixtures', 'inspect-robots', readdirSync(path.join(ROOT, 'fixtures', 'inspect-robots')).find((name) => name.endsWith('.json'))!);
    expect((await importAny(tests, log)).id).toMatch(/^ir-/);
    await expect(importAny(tests, '/no/such/results')).rejects.toThrow(/does not exist/);
  });

  it('gives agents import_results, relative to the project', async () => {
    const userData = mkdtempSync(path.join(tmpdir(), 'kepler-import-tool-'));
    const tool = modelTestTools({ userData, simRoot: ROOT, attempts: new AttemptBook({ file: path.join(userData, 'attempts.db') }) }).find((entry) => entry.spec.name === 'import_results')!;
    expect(tool.spec.input.required).toEqual(['path']);
    const folder = rowsFolder('ckpt-30000', 0.6);
    const answer = (await tool.call({ path: path.basename(folder), eval_name: 'warehouse-pick' }, { root: path.dirname(folder), signal: new AbortController().signal })) as { id: string; score: string };
    expect(answer.id).toMatch(/^rw-/);
    expect(answer.score).toMatch(/\d+ of 50/);
  });
});
