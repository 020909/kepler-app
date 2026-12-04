// @vitest-environment node
/**
 * The honest score (K31 Task 1.5), on folders a model-test job really writes: the job is built and
 * run here against the LeRobot stand-in, then scored. The Task 1.0 probe's real LIBERO folder is
 * the second fixture once it exists.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildEvalKernel, readKernelSources, type KernelSources, type KernelSpec } from '../src/main/model-test/kernel.ts';
import { compareModelTests, scoreRun } from '../src/main/model-test/score.ts';
import { benchmarkById } from '../src/shared/model-test.ts';

const ROOT = path.join(__dirname, '..');
const FAKE = path.join(ROOT, 'fixtures', 'model-test', 'fake-lerobot');
let sources: KernelSources;
beforeAll(async () => {
  sources = await readKernelSources(path.join(ROOT, 'sim'));
});

const spec = (overrides: Partial<KernelSpec> = {}): KernelSpec => ({
  runId: 'mt-score-0001',
  models: [{ label: 'a', id: 'lerobot/fake_a', revision: '1'.repeat(40), renameMap: {} }],
  benchmark: benchmarkById('libero-spatial')!,
  episodesPerTask: 6,
  seed: 1000,
  extras: ['evaluation', 'libero'],
  ...overrides,
});

function runJob(job: KernelSpec, env: Record<string, string> = {}): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-score-'));
  writeFileSync(path.join(folder, 'kernel.py'), buildEvalKernel(job, sources));
  const out = path.join(folder, 'out');
  const done = spawnSync('python3', [path.join(folder, 'kernel.py')], {
    env: { ...process.env, PYTHONPATH: FAKE, KEPLER_OUT: out, KEPLER_WORK: path.join(folder, 'work'), KEPLER_SKIP_INSTALL: '1', KEPLER_PYTHON: 'python3', ...env },
    encoding: 'utf8',
  });
  if (done.status !== 0) throw new Error(done.stderr);
  return out;
}

describe('scoring one model', () => {
  it('counts the rows, agrees with LeRobot, and clusters a suite by task', async () => {
    /** Five tasks of six episodes; the stand-in fails starting scenes 0 and 3, so 4 of 6 per task. */
    const folder = runJob(spec(), { FAKE_TASKS: '5', FAKE_SKILL_fake_a: '3' });
    const score = await scoreRun(folder);
    expect([score.successes, score.episodes]).toEqual([20, 30]);
    expect(score.rate).toBeCloseTo(20 / 30, 12);
    expect(score.method).toBe('cluster-robust-wilson');
    expect(score.perTask).toHaveLength(5);
    expect(score.low).toBeLessThan(score.rate);
    expect(score.high).toBeGreaterThan(score.rate);
    expect(score.line).toBe(`67% · ${(score.low * 100).toFixed(0)}%–${(score.high * 100).toFixed(0)}%`);
    expect(score.sentence).toMatch(/counting each task as one cluster/);
    expect(score.perEpisode.slice(0, 10).every((row) => !row.success)).toBe(true);
  });

  it('says it fell back to an episode-level interval when there are too few tasks to cluster', async () => {
    const score = await scoreRun(runJob(spec(), { FAKE_TASKS: '2' }));
    expect(score.method).toBe('wilson-score');
    expect(score.sentence).toMatch(/counted per episode because there are too few tasks/);
  });

  it("refuses when Kepler's rows and LeRobot's own counts disagree, showing neither", async () => {
    const folder = runJob(spec());
    const file = path.join(folder, 'kepler_episodes.json');
    const data = JSON.parse(readFileSync(file, 'utf8')) as { rows: { success: boolean }[] };
    const flipped = data.rows.find((row) => !row.success)!;
    flipped.success = true;
    writeFileSync(file, JSON.stringify(data));
    await expect(scoreRun(folder)).rejects.toThrow(/Kepler's rows say 9 of 12 and LeRobot's own eval_info.json says 8 of 12/);
  });

  it('never scores a run that did not finish', async () => {
    const folder = runJob(spec(), { FAKE_LEROBOT_VERSION: '0.6.1' });
    await expect(scoreRun(folder)).rejects.toThrow(/did not finish \(failed\)/);
  });
});

describe('comparing two models', () => {
  it('pairs a comparison job on the same episodes and reports the paired verdict and the early stop', async () => {
    const folder = runJob(
      spec({
        runId: 'mt-compare-0002',
        models: [
          { label: 'a', id: 'lerobot/fake_a', revision: '1'.repeat(40), renameMap: {} },
          { label: 'b', id: 'lerobot/fake_b', revision: '2'.repeat(40), renameMap: {} },
        ],
        episodesPerTask: 50,
      }),
      { FAKE_TASKS: '5', FAKE_SKILL_fake_a: '3', FAKE_SKILL_fake_b: '1000' },
    );
    const result = await compareModelTests({ folder }, { folder });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.aOnly).toBe(0);
    expect(result.bOnly).toBeGreaterThan(10);
    expect(result.pairs).toBe(result.first.episodes);
    expect(result.lowPoints).toBeGreaterThan(0);
    expect(result.stoppedEarly?.episodesPerTask).toBeLessThan(50);
    expect(result.line).toMatch(/^fake_b is better · stopped at \d+ per task$/);
    expect(result.sentence).toMatch(/95% paired interval/);
  });

  it('refuses two runs that started from different seeds, naming the difference', async () => {
    const first = runJob(spec());
    const second = runJob(spec({ seed: 2000 }));
    const result = await compareModelTests({ folder: first }, { folder: second });
    expect(result.ok).toBe(false);
    expect(result.sentence).toBe("These two runs can't be compared episode by episode: they started from different seeds (1000 and 2000).");
  });

  it('refuses two runs with different episode counts', async () => {
    const result = await compareModelTests({ folder: runJob(spec()) }, { folder: runJob(spec({ episodesPerTask: 4 })) });
    expect(result.ok).toBe(false);
    expect(result.sentence).toMatch(/4 episodes ran in one and not the other \(12 and 8 episodes\)/);
  });

  it('compares two single runs of different models that share everything else', async () => {
    const first = runJob(spec(), { FAKE_TASKS: '5', FAKE_SKILL_fake_a: '3' });
    const second = runJob(spec({ models: [{ label: 'a', id: 'lerobot/fake_b', revision: '2'.repeat(40), renameMap: {} }] }), {
      FAKE_TASKS: '5',
      FAKE_SKILL_fake_b: '2',
    });
    const result = await compareModelTests({ folder: first }, { folder: second });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.stoppedEarly).toBeNull();
      expect(result.first.modelId).toBe('lerobot/fake_a');
      expect(result.second.modelId).toBe('lerobot/fake_b');
    }
  });
});
