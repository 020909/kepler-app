/**
 * K31 Task 1.0: Kepler's reader against LeRobot 0.7.0's real output from the Kaggle probe
 * (fixtures/lerobot-eval, 5 Dec 2026; see docs/probes-lerobot.md).
 */
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { scoreRun } from '../src/main/model-test/score.ts';
import { BENCHMARKS, estimateGpuMinutes } from '../src/shared/model-test.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const REAL = path.join(ROOT, 'fixtures', 'lerobot-eval');

type EvalInfo = {
  overall: { n_success: number; n_episodes: number; pc_success: number; eval_ep_s: number };
  per_task: { task_group: string; task_id: number; metrics: { successes: boolean[] } }[];
};
const read = (run: string): EvalInfo => JSON.parse(readFileSync(path.join(REAL, run, 'eval_info.json'), 'utf8')) as EvalInfo;

/** A finished model-test folder whose one round is the real LeRobot file and whose rows say what it says. */
function folderFrom(info: EvalInfo, flip = false): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-real-eval-'));
  cpSync(path.join(ROOT, 'fixtures', 'model-test', 'standin-single'), folder, { recursive: true });
  writeFileSync(path.join(folder, 'runs', 'a', 'round-0', 'eval_info.json'), JSON.stringify(info));
  const episodes = JSON.parse(readFileSync(path.join(folder, 'kepler_episodes.json'), 'utf8')) as { rows: Record<string, unknown>[] };
  const rows = info.per_task.flatMap((task) =>
    task.metrics.successes.map((success, index) => ({ ...episodes.rows[0], label: 'a', task_group: task.task_group, task_id: task.task_id, seed: 1000 + index, success, episode: index })),
  );
  if (flip) rows[0]!['success'] = !rows[0]!['success'];
  writeFileSync(path.join(folder, 'kepler_episodes.json'), JSON.stringify({ ...episodes, rows }));
  return folder;
}

describe("LeRobot 0.7.0's real eval_info.json", () => {
  it('has the shape the driver and scorer read: per_task successes and overall counts', () => {
    const libero = read('libero-smolvla');
    expect(libero.per_task).toHaveLength(10);
    expect(libero.per_task.every((task) => task.metrics.successes.length === 5)).toBe(true);
    expect([libero.overall.n_success, libero.overall.n_episodes]).toEqual([40, 50]);
    const pusht = read('pusht-diffusion');
    expect([pusht.overall.n_success, pusht.overall.n_episodes]).toEqual([4, 10]);
  });

  it('scores the real LIBERO run and agrees with LeRobot’s own count', async () => {
    const score = await scoreRun(folderFrom(read('libero-smolvla')));
    expect(score.successes).toBe(40);
    expect(score.episodes).toBe(50);
    expect(score.rate).toBeCloseTo(0.8, 9);
    /** Ten tasks: clustered by task, so the interval is not the naive 50-trial Wilson one. */
    expect(score.perTask).toHaveLength(10);
    expect(score.low).toBeLessThan(0.8);
    expect(score.high).toBeGreaterThan(0.8);
  });

  it('refuses to show a number when Kepler’s rows and LeRobot’s count disagree', async () => {
    await expect(scoreRun(folderFrom(read('libero-smolvla'), true))).rejects.toThrow(/LeRobot's own eval_info.json says 40 of 50/);
  });

  it('prices runs from the measured T4 rates', () => {
    const pusht = BENCHMARKS.find((entry) => entry.id === 'pusht')!;
    const spatial = BENCHMARKS.find((entry) => entry.id === 'libero-spatial')!;
    expect(Math.abs(pusht.secondsPerEpisodeT4! - read('pusht-diffusion').overall.eval_ep_s)).toBeLessThan(0.5);
    expect(Math.abs(spatial.secondsPerEpisodeT4! - read('libero-smolvla').overall.eval_ep_s)).toBeLessThan(0.5);
    expect(estimateGpuMinutes(pusht, 50)).toBe(14);
    expect(estimateGpuMinutes(spatial, 5)).toBe(47);
    expect(estimateGpuMinutes(BENCHMARKS.find((entry) => entry.id === 'libero-10')!, 5)).toBeNull();
  });
});
