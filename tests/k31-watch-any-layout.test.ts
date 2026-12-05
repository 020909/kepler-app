// @vitest-environment node
/**
 * K31: the regression watch for any training setup: checkpoints found by a pattern (on the
 * machine that holds them, over SSH), evaluated by the team's own command, judged by Kepler.
 * The stand-in ssh runs everything on this Mac; the eval script is a stand-in for a team's.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { KaggleModelTests } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import { commandRefusal, rowsFrom } from '../src/main/watch/command-eval.ts';
import { CheckpointWatcher, checkpointsIn, patternRefusal } from '../src/main/watch/checkpoints.ts';

const ROOT = path.join(__dirname, '..');
const FAKE_SSH = path.join(ROOT, 'fixtures', 'ssh', 'fake-ssh');
const SCRIPT = path.join(ROOT, 'fixtures', 'command-eval', 'team_eval.py');
const saved = process.env['FAKE_SSH_HOME'];

beforeAll(() => {
  process.env['FAKE_SSH_HOME'] = mkdtempSync(path.join(tmpdir(), 'kepler-watch-host-'));
});
afterAll(() => {
  if (saved === undefined) delete process.env['FAKE_SSH_HOME'];
  else process.env['FAKE_SSH_HOME'] = saved;
});

function store(folder: string) {
  return new KaggleModelTests({
    storeFile: path.join(folder, 'model-tests.json'),
    book: new AttemptBook({ file: path.join(folder, 'attempts.db') }),
    username: async () => 'nobody',
    driverFor: () => {
      throw new Error('no Kaggle');
    },
    inspect: () => {
      throw new Error('no Hub');
    },
    sources: () => readKernelSources(path.join(ROOT, 'sim')),
    outputRoot: () => path.join(folder, 'out'),
  });
}

function checkpoint(run: string, step: number, skill: number): void {
  mkdirSync(path.join(run, 'ckpt'), { recursive: true });
  writeFileSync(path.join(run, 'ckpt', `step_${String(step)}.json`), JSON.stringify({ skill }));
}

describe('the watch for any layout and any eval', () => {
  it('finds checkpoints by a pattern, with * for any name and {step} for the number', async () => {
    const run = mkdtempSync(path.join(tmpdir(), 'kepler-layout-'));
    for (const [seed, step] of [['s1', 500], ['s2', 1500], ['s1', 1000]] as const) {
      mkdirSync(path.join(run, 'runs', seed), { recursive: true });
      writeFileSync(path.join(run, 'runs', seed, `model_${String(step)}.pt`), 'x');
    }
    writeFileSync(path.join(run, 'runs', 's1', 'model_last.pt'), 'x');
    const found = await checkpointsIn(run, { pattern: 'runs/*/model_{step}.pt', requireConfig: false });
    expect(found.map((one) => one.step)).toEqual(['500', '1000', '1500']);
    expect(patternRefusal('ckpt/step')).toMatch(/exactly one \{step\}/);
    expect(patternRefusal('../x/{step}')).not.toBeNull();
    expect(commandRefusal({ command: 'python eval.py', host: null, name: 'x' })).toMatch(/\{checkpoint\} and \{out\}/);
    expect(() => rowsFrom('{"episode": 0}')).toThrow(/no success/);
  });

  it("runs the team's eval per checkpoint on its host and calls a worse checkpoint a regression", async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-watch-any-'));
    const run = path.join(folder, 'train-run');
    checkpoint(run, 100, 0.4);
    checkpoint(run, 200, 0.75);
    const tests = store(folder);
    const watcher = new CheckpointWatcher({ storeFile: path.join(folder, 'watches.json'), tests, ssh: FAKE_SSH });
    await watcher.add({
      runDir: run,
      benchmark: 'custom:warehouse-pick',
      episodes: 30,
      runner: 'ssh',
      host: 'train-box',
      pattern: 'ckpt/step_{step}.json',
      command: `python3 ${SCRIPT} --ckpt {checkpoint} --out {out} --episodes {episodes} --seed {seed}`,
      evalName: 'warehouse-pick',
    });
    let [state] = await watcher.tick();
    expect(state!.tested).toEqual([expect.objectContaining({ step: '200', against: null })]);
    await tests.settled(state!.tested[0]!.testId);

    checkpoint(run, 300, 0.1);
    [state] = await watcher.tick();
    expect(state!.tested[1]).toEqual(expect.objectContaining({ step: '300', against: '200' }));
    await tests.settled(state!.tested[1]!.testId);

    const [view] = await watcher.views();
    expect(view!.rows.map((row) => row.verdict)).toEqual(['baseline', 'regression']);
    expect(view!.rows[1]!.line).toMatch(/^Regression · -\d+ points vs 200$/);
    /** 2 tasks × 30 episodes, paired on (task, seed). */
    expect(view!.rows[1]!.sentence).toMatch(/same 60 episodes/);
  }, 120_000);
});
