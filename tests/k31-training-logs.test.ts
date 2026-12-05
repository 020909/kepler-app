// @vitest-environment node
/**
 * K31: a training run's own loss beside its checkpoints' task results. TensorBoard and W&B logs
 * read without either library, against files the real tensorboardX 2.6 and wandb 0.31 wrote
 * (scripts/fixtures/make-training-log-fixtures.py), and the watch calling out a checkpoint whose
 * loss fell while the robot got worse.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { KaggleModelTests } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import { lossSeries, readTrainingLog, valueAt } from '../src/main/train/training-logs.ts';
import { CheckpointWatcher } from '../src/main/watch/checkpoints.ts';

const ROOT = path.join(__dirname, '..');
const LOGS = path.join(ROOT, 'fixtures', 'training-logs');
const SCRIPT = path.join(ROOT, 'fixtures', 'command-eval', 'team_eval.py');
const expected = JSON.parse(readFileSync(path.join(LOGS, 'expected.json'), 'utf8')) as { steps: number[]; loss: number[] };

describe('training logs', () => {
  it('reads TensorBoard scalars written by tensorboardX', async () => {
    const log = (await readTrainingLog(path.join(LOGS, 'tensorboard')))!;
    expect(log.source).toBe('tensorboard');
    expect(log.series.map((one) => one.tag)).toEqual(['train/loss', 'train/lr']);
    const loss = lossSeries(log)!;
    expect(loss.points.map((point) => point.step)).toEqual(expected.steps);
    expect(loss.points.map((point) => point.value)).toEqual(expected.loss.map((value) => Math.fround(value)));
  });

  it('reads W&B history written by wandb offline, keyed by step', async () => {
    const log = (await readTrainingLog(path.join(LOGS, 'wandb')))!;
    expect(log.source).toBe('wandb');
    expect(log.series.map((one) => one.tag)).toEqual(['train/grad_norm', 'train/loss', 'train/lr']);
    const loss = lossSeries(log)!;
    expect(loss.points.map((point) => point.step)).toEqual(expected.steps);
    expect(loss.points.map((point) => point.value)).toEqual(expected.loss);
    expect(valueAt(loss, 250)).toBe(expected.loss[2]);
    expect(valueAt(loss, -1)).toBeNull();
  });

  it('prefers W&B when a run has both, and says nothing for a run with neither', async () => {
    const run = mkdtempSync(path.join(tmpdir(), 'kepler-both-logs-'));
    cpSync(LOGS, run, { recursive: true });
    expect((await readTrainingLog(run))!.source).toBe('wandb');
    expect(await readTrainingLog(mkdtempSync(path.join(tmpdir(), 'kepler-no-logs-')))).toBeNull();
  });

  it('puts each checkpoint’s loss on its row, and calls out loss falling while success fell', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-watch-loss-'));
    const run = path.join(folder, 'train-run');
    const checkpoint = (step: number, skill: number): void => {
      mkdirSync(path.join(run, 'ckpt'), { recursive: true });
      writeFileSync(path.join(run, 'ckpt', `step_${String(step)}.json`), JSON.stringify({ skill }));
    };
    cpSync(path.join(LOGS, 'tensorboard'), path.join(run, 'tb'), { recursive: true });
    checkpoint(2000, 0.75);
    const tests = new KaggleModelTests({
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
    const watcher = new CheckpointWatcher({ storeFile: path.join(folder, 'watches.json'), tests });
    await watcher.add({
      runDir: run,
      benchmark: 'custom:warehouse-pick',
      episodes: 30,
      runner: 'local',
      host: null,
      pattern: 'ckpt/step_{step}.json',
      command: `python3 ${SCRIPT} --ckpt {checkpoint} --out {out} --episodes {episodes} --seed {seed}`,
      evalName: 'warehouse-pick',
    });
    let [state] = await watcher.tick();
    await tests.settled(state!.tested[0]!.testId);
    checkpoint(4000, 0.1);
    [state] = await watcher.tick();
    await tests.settled(state!.tested[1]!.testId);
    const [view] = await watcher.views();
    expect(view!.rows.map((row) => row.verdict)).toEqual(['baseline', 'regression']);
    expect(view!.rows[0]!.line).toMatch(/ · loss 0\.142$/);
    expect(view!.rows[1]!.line).toMatch(/^Regression · .* · loss 0\.045$/);
    expect(view!.training!.line).toBe('Loss fell, success fell · step 4000');
    expect(view!.training!.sentence).toMatch(/fell from 0\.142 to 0\.045 while task success got worse/);
  }, 120_000);
});

describe('training log cache', () => {
  it('reads a run once while its files are unchanged, and again, up to the half-written record, when one grows', async () => {
    const { appendFileSync } = await import('node:fs');
    const run = mkdtempSync(path.join(tmpdir(), 'kepler-log-cache-'));
    cpSync(path.join(LOGS, 'tensorboard'), run, { recursive: true });
    const first = await readTrainingLog(run);
    expect(await readTrainingLog(run)).toBe(first);
    /** A live writer's file mid-write: a record's length and part of its body, nothing more. */
    const file = path.join(run, 'events.out.tfevents.1796464830.fixture-host');
    const whole = readFileSync(file);
    appendFileSync(file, whole.subarray(whole.length - 60, whole.length - 30));
    const again = await readTrainingLog(run);
    expect(again).not.toBe(first);
    expect(lossSeries(again!)!.points).toEqual(lossSeries(first!)!.points);
  });
});
