/**
 * K31: an Isaac Lab-Arena experiment's per-episode results (episode_results*.jsonl, written by
 * Arena's EpisodeRecorderManager), scored with Kepler's statistics: each job a cluster, episodes with
 * no success term left out and counted, Arena's generated report ignored, and two checkpoints run on
 * the same seeded starts compared episode by episode.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { readArenaResults } from '../src/main/import/isaac-arena.ts';
import { KaggleModelTests } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import { compareModelTests, scoreRun } from '../src/main/model-test/score.ts';
import { benchmarkById } from '../src/shared/model-test.ts';

const ROOT = path.join(__dirname, '..');

function tests() {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-arena-'));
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
    now: () => new Date(Date.UTC(2026, 11, 5, 7, 0, 0) + 61_000 * tick++),
  });
}

const coin = (key: string): number => {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 1000) / 1000;
};

/**
 * An experiment folder as Arena lays it out: one run per job, two rebuilds, 8 parallel envs, 3
 * episodes each; the policy's skill sets the success rate. One episode per job has no success term.
 */
function experiment(name: string, skill: number): string {
  const root = path.join(mkdtempSync(path.join(tmpdir(), 'kepler-arena-exp-')), name);
  for (const job of ['lift_cube', 'open_drawer']) {
    for (const rebuild of [0, 1]) {
      const lines: string[] = [];
      for (let env = 0; env < 8; env += 1) {
        for (let episode = 0; episode < 3; episode += 1) {
          const hard = coin(`${job}-${String(rebuild)}-${String(env)}-${String(episode)}`);
          const success = env === 7 && episode === 2 && rebuild === 1 ? null : hard < skill;
          lines.push(JSON.stringify({ job_name: job, env_id: env, episode_in_env: episode, seed: 42, success, episode_length: 200, language_instruction: 'do it', timestamp: '2026-12-05T06:00:00' }));
        }
      }
      lines.push('not json');
      const dir = path.join(root, job);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, rebuild === 0 ? 'episode_results.jsonl' : 'episode_results_rebuild1.jsonl'), `${lines.join('\n')}\n`);
    }
  }
  /** Arena's generated report holds copies; they are not read twice. */
  mkdirSync(path.join(root, 'report'), { recursive: true });
  writeFileSync(path.join(root, 'report', 'episode_results.jsonl'), '{"job_name":"lift_cube","env_id":0,"episode_in_env":0,"seed":42,"success":true}\n');
  return root;
}

describe('Isaac Lab-Arena results', () => {
  it('reads every episode, leaves unscored ones out, and skips the report', async () => {
    const reading = await readArenaResults(experiment('pi0-step-20000', 0.6));
    expect(reading.jobs).toEqual(['lift_cube', 'open_drawer']);
    expect(reading.rows).toHaveLength(2 * (48 - 1));
    expect(reading.unscored).toBe(2);
    expect(reading.badLines).toBe(4);
    expect(reading.seed).toBe(42);
    expect(reading.files).toHaveLength(4);
    expect(reading.files.some((file) => file.startsWith('report'))).toBe(false);
  });

  it('refuses a folder with no results, and two experiments mixed in one', async () => {
    await expect(readArenaResults(mkdtempSync(path.join(tmpdir(), 'kepler-arena-empty-')))).rejects.toThrow(/No Isaac Lab-Arena episode results/);
    const mixed = experiment('mixed', 0.5);
    mkdirSync(path.join(mixed, 'again', 'lift_cube'), { recursive: true });
    writeFileSync(path.join(mixed, 'again', 'lift_cube', 'episode_results.jsonl'), '{"job_name":"lift_cube","env_id":0,"episode_in_env":0,"seed":42,"success":true}\n');
    await expect(readArenaResults(mixed)).rejects.toThrow(/same start/);
  });

  it('imports as a finished test, clustered by job, and compares two checkpoints on the same starts', async () => {
    const service = tests();
    const old = await service.importArena(experiment('pi0-step-10000', 0.35));
    const next = await service.importArena(experiment('pi0-step-20000', 0.75));
    expect(old.id).toMatch(/^ar-/);
    expect(old.line).toBe('Imported from Isaac Lab-Arena');
    expect(old.sentence).toMatch(/94 episodes across 2 jobs/);
    expect(old.sentence).toMatch(/2 episodes had no success term and are left out/);
    expect(old.request.modelId).toBe('pi0-step-10000');
    expect(benchmarkById(old.request.benchmark)?.title).toBe('lift_cube+open_drawer (Isaac Lab-Arena)');
    const score = await scoreRun(old.folder!);
    expect(score.episodes).toBe(94);
    expect(score.perTask.map((task) => task.task).sort()).toEqual(['lift_cube 0', 'open_drawer 0']);
    const answer = await compareModelTests({ folder: old.folder! }, { folder: next.folder! });
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.pairs).toBe(94);
    expect(answer.deltaPoints).toBeGreaterThan(0);
  });
});
