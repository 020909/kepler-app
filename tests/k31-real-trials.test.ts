/**
 * K31: trials an operator scored on the real robot become a finished test with the same honest
 * range; two checkpoints scored on the same starts compare trial by trial (a start skipped on one is
 * left out, not called a tie); and a simulation run on those seeds tightens the real rate (PPI).
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { KaggleModelTests } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import { failureCounts } from '../src/main/model-test/failures.ts';
import { liveReal } from '../src/main/model-test/live.ts';
import { reportMarkdown } from '../src/main/model-test/report.ts';
import { compareModelTests, realFromSimulation, scoreRun } from '../src/main/model-test/score.ts';

const ROOT = path.join(__dirname, '..');

function store(at = new Date('2026-12-05T06:00:00Z')) {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-real-'));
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
    now: () => new Date(at.getTime() + 61_000 * tick++),
  });
}

const coin = (seed: number, salt: string): number => {
  let h = 2166136261;
  for (const c of `${salt}-${String(seed)}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 10000) / 10000;
};

const trials = (count: number, rate: number, salt: string, skip: readonly number[] = []) =>
  Array.from({ length: count }, (_, i) => ({ task: 'pick-cube', seed: 1000 + i, success: skip.includes(i) ? null : coin(1000 + i, salt) < rate }));

describe('real-robot trials', () => {
  it('saves scored trials as a finished test and leaves skipped starts out', async () => {
    const tests = store();
    const run = await tests.recordReal({ modelName: 'step 20000', taskSet: 'pick-cube', seed: 1000, trials: trials(20, 0.6, 'a', [3, 7]) });
    expect(run.id).toMatch(/^rt-/);
    expect(run.state).toBe('done');
    expect(run.request.benchmark).toBe('real:pick-cube');
    expect(run.line).toMatch(/^Real robot · \d+ of 18$/);
    expect(run.sentence).toMatch(/2 were skipped and left out/);
    const receipt = JSON.parse(readFileSync(path.join(run.folder!, 'run.json'), 'utf8')) as { config: { pin: string } };
    expect(receipt.config.pin).toBe('real');
    const score = await scoreRun(run.folder!);
    expect(score.episodes).toBe(18);
    expect(score.low).toBeLessThan(score.rate);
    expect(score.high).toBeGreaterThan(score.rate);
    expect((await tests.list()).map((one) => one.id)).toContain(run.id);
  });

  it('refuses an empty sheet, a nameless checkpoint and a bad task name', async () => {
    const tests = store();
    await expect(tests.recordReal({ modelName: 'x', taskSet: 'pick', seed: 0, trials: [{ task: 'pick', seed: 0, success: null }] })).rejects.toThrow(/No trial was scored/);
    await expect(tests.recordReal({ modelName: ' ', taskSet: 'pick', seed: 0, trials: trials(2, 0.5, 'a') })).rejects.toThrow(/Name the checkpoint/);
    await expect(tests.recordReal({ modelName: 'x', taskSet: 'pick cube', seed: 0, trials: trials(2, 0.5, 'a') })).rejects.toThrow(/Name the task set/);
  });

  it('compares two checkpoints on the starts both scored', async () => {
    const tests = store();
    const first = await tests.recordReal({ modelName: 'step 10000', taskSet: 'pick-cube', seed: 1000, trials: trials(30, 0.3, 'old', [5]) });
    const second = await tests.recordReal({ modelName: 'step 20000', taskSet: 'pick-cube', seed: 1000, trials: trials(30, 0.8, 'new', [9]) });
    const answer = await compareModelTests({ folder: first.folder! }, { folder: second.folder! });
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.pairs).toBe(28);
    expect(answer.aOnly + answer.bOnly + answer.ties).toBe(28);
    expect(answer.deltaPoints).toBeGreaterThan(0);
  });

  it('tightens the real rate with a simulation run on the same seeds', async () => {
    const sim = mkdtempSync(path.join(tmpdir(), 'kepler-real-sim-'));
    mkdirSync(path.join(sim, 'runs', 'a', 'round-0'), { recursive: true });
    const simRows = Array.from({ length: 400 }, (_, i) => ({ label: 'a', task_group: 'pick-cube', task_id: 0, episode: i, seed: 1000 + i, success: coin(1000 + i, 'start') < 0.6, sum_reward: 0, max_reward: 0, video: null }));
    writeFileSync(path.join(sim, 'run.json'), JSON.stringify({ run: 'sim', status: 'done', config: { pin: 'command', seed: 1000, episodesPerTask: 400, benchmark: { id: 'custom:pick-cube' }, models: [{ label: 'a', id: 'policy', revision: 'x' }] }, stop: null }));
    writeFileSync(path.join(sim, 'kepler_episodes.json'), JSON.stringify({ version: 1, run: 'sim', rows: simRows }));
    writeFileSync(path.join(sim, 'runs', 'a', 'round-0', 'eval_info.json'), JSON.stringify({ overall: { n_success: simRows.filter((row) => row.success).length, n_episodes: 400 } }));
    /** The robot does what simulation did on about nine starts in ten. */
    const real = simRows.slice(0, 40).map((row) => ({ task: 'pick-cube', seed: row.seed, success: coin(row.seed, 'gap') < 0.1 ? !row.success : row.success }));
    const run = await store().recordReal({ modelName: 'policy', taskSet: 'pick-cube', seed: 1000, trials: real });
    const answer = await realFromSimulation(sim, run.folder!);
    expect(answer.paired).toBe(40);
    expect(answer.high - answer.low).toBeLessThan(answer.realOnlyHigh - answer.realOnlyLow);
  });

  it('reads live while scoring: the interval alone, and says when a comparison is decided', async () => {
    const alone = await liveReal(trials(10, 0.6, 'live'), null);
    expect(alone.line).toMatch(/^\d+ of 10 · \d+%–\d+%$/);
    expect(alone.decided).toBe(false);
    expect((await liveReal([{ task: 'pick-cube', seed: 1, success: null }], null)).line).toBe('No trials scored yet');

    const tests = store();
    const old = await tests.recordReal({ modelName: 'step 10000', taskSet: 'pick-cube', seed: 1000, trials: trials(60, 0.15, 'old') });
    const earlier = { folder: old.folder!, modelId: 'step 10000' };
    /** A few trials in, a much better checkpoint is not decided yet... */
    const strong = trials(60, 0.95, 'strong');
    const early = await liveReal(strong.map((trial, i) => (i < 4 ? trial : { ...trial, success: null })), earlier);
    expect(early.decided).toBe(false);
    expect(early.line).toMatch(/not decided yet/);
    /** ...and with all of them it is, so the operator can stop. */
    const done = await liveReal(strong, earlier);
    expect(done.decided).toBe(true);
    expect(done.line).toBe('Decided: this checkpoint is better · you can stop');
    /** Starts the earlier run never had pair with nothing, and it says so. */
    const elsewhere = await liveReal([{ task: 'pick-cube', seed: 99_999, success: true }], earlier);
    expect(elsewhere.line).toMatch(/no shared starts with step 10000/);
  });

  it('records why trials failed, counts the modes, and the report compares them by checkpoint', async () => {
    const tests = store();
    const why = (list: ReturnType<typeof trials>, modes: readonly string[]) => {
      let next = 0;
      return list.map((trial) => (trial.success === false ? { ...trial, mode: modes[next++ % modes.length]! } : trial));
    };
    const old = await tests.recordReal({ modelName: 'step 10000', taskSet: 'pick-cube', seed: 1000, trials: why(trials(30, 0.3, 'm-old'), ['grasp missed', 'grasp missed', 'timed out']) });
    const counts = (await failureCounts(old.folder!))!;
    expect(counts[0]!.mode).toBe('grasp missed');
    expect(counts.reduce((sum, one) => sum + one.count, 0)).toBe(trials(30, 0.3, 'm-old').filter((trial) => trial.success === false).length);
    const next = await tests.recordReal({ modelName: 'step 20000', taskSet: 'pick-cube', seed: 1000, trials: why(trials(30, 0.8, 'm-new'), ['timed out']) });
    const markdown = await reportMarkdown(next, old);
    expect(markdown).toContain('| Failure | step 10000 | step 20000 |');
    expect(markdown).toMatch(/\| grasp missed \| \d+ \| 0 \|/);
    /** A run whose operator recorded no modes has none, not zero of each. */
    const plain = await tests.recordReal({ modelName: 'x', taskSet: 'pick-cube', seed: 1000, trials: trials(10, 0.5, 'm-plain') });
    expect(await failureCounts(plain.folder!)).toBeNull();
    await expect(tests.recordReal({ modelName: 'y', taskSet: 'pick-cube', seed: 1000, trials: [{ task: 'pick-cube', seed: 1, success: false, mode: 'a'.repeat(41) }] })).rejects.toThrow(/not a failure mode/);
  });
});
