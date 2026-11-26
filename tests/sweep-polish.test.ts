// @vitest-environment node
/**
 * The sweep's polish, tested where it can be wrong: the metric's direction, the probe a pruning rule
 * reads, and the sentence each of those produces.
 *
 * Three claims are load bearing and each is a test here rather than a sentence in the spec:
 *
 * - The metric a sweep ranks by comes from a catalog with a direction attached, so `loss` is ranked
 *   lower-is-better because a loss is, not because somebody typed an arrow. Coverage is one entry in
 *   that catalog and the arithmetic does not know it is special.
 * - A trial is pruned only from a probe it reported itself, at the step the definition names, against
 *   the incumbent that was winning when it was asked — and a trial with no probe is undecided.
 * - A pruned trial is never the winner, even when its final measurement came out best.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FitScore } from '../src/main/fit/score.ts';
import { metricOf, trialReport, SweepBook } from '../src/main/sweep/index.ts';
import {
  SWEEP_METRICS,
  metricChoice,
  prunedOf,
  pruneStates,
  winnerOf,
  type SweepDefinition,
  type SweepRun,
} from '../src/shared/sweep.ts';
import { metricLine, prunedLine, pruneLine } from '../src/shared/sweep-view.ts';

let workspace: string;
let book: SweepBook;

const AT = '2026-11-25T22:02:00.000Z';

const definition = (overrides: Partial<SweepDefinition> = {}): SweepDefinition => ({
  id: 'sweep-loss',
  name: 'loss over episodes',
  base: { takes: workspace, episodes: 20, epochs: 10, slug: 'lerobot/act', gpu: false },
  knobs: [{ name: 'episodes', values: [10, 20] }],
  metric: { name: 'loss', direction: 'lower' },
  stop: { kind: 'max-runs', runs: 2 },
  prune: { kind: 'below-incumbent', at: 2 },
  createdAt: AT,
  ...overrides,
});

const run = (
  attemptId: string,
  metric: number | null,
  probes: readonly { step: number; value: number }[] | null,
  extra: Partial<SweepRun> = {},
): SweepRun => ({
  attemptId,
  values: { episodes: 10 },
  state: 'exited',
  metric,
  reason: null,
  recordedAt: AT,
  gpu: false,
  probes,
  ...extra,
});

const score = (checkpoint: string): FitScore =>
  ({
    checkpoint,
    learned: {
      attemptId: 'learned',
      policy: 'checkpoint',
      config: {},
      episodes: 6,
      meanCoverage: { value: 0.61, low: 0.5, high: 0.72, confidence: 0.95, method: 't-interval' },
      meanBestCoverage: null,
      coverages: [0.7, 0.5],
    },
    baseline: { attemptId: 'baseline', policy: 'expert', config: {}, episodes: 6, meanCoverage: null, meanBestCoverage: null, coverages: [0.6, 0.5] },
    comparison: { left: null as never, right: null as never, differing: [], delta: null, resolved: false, sentence: 'policy differs' },
    attempts: ['baseline', 'learned'],
    episodes: 6,
  }) as unknown as FitScore;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-sweep-polish-'));
  book = new SweepBook(path.join(workspace, 'sweeps.db'));
});

afterEach(async () => {
  book.close();
  await rm(workspace, { recursive: true, force: true });
});

describe('the metric catalog', () => {
  it('names a direction for every metric it offers, so no sweep chooses an arrow', () => {
    expect(SWEEP_METRICS.map((choice) => [choice.name, choice.direction])).toEqual([
      ['coverage', 'higher'],
      ['loss', 'lower'],
    ]);
    expect(metricChoice('precision')).toBeNull();
  });

  it('reads the loss a fit reported about itself, from the checkpoint the fit wrote', async () => {
    const file = path.join(workspace, 'checkpoint.json');
    await writeFile(
      file,
      JSON.stringify({
        kind: 'kepler-checkpoint',
        history: [
          { epoch: 1, loss: 0.0982, valLoss: 0.11 },
          { epoch: 2, loss: 0.0811, valLoss: 0.09 },
          { epoch: 5, loss: 0.0712, valLoss: 0.08 },
        ],
      }),
    );
    const report = trialReport(file);
    expect(report.loss).toBeCloseTo(0.0712, 6);
    expect(report.probes).toEqual([
      { step: 1, value: 0.0982 },
      { step: 2, value: 0.0811 },
      { step: 5, value: 0.0712 },
    ]);
    expect(metricOf({ name: 'loss', direction: 'lower' }, score(file), report)).toBeCloseTo(0.0712, 6);
  });

  it('measures coverage by driving the checkpoint, so the two metrics read different sources', async () => {
    const file = path.join(workspace, 'flat.json');
    await writeFile(file, JSON.stringify({ kind: 'kepler-checkpoint' }));
    expect(metricOf({ name: 'coverage', direction: 'higher' }, score(file), trialReport(file))).toBeCloseTo(0.61, 6);
  });

  it('refuses a checkpoint with no history rather than reporting a loss of nothing', async () => {
    const file = path.join(workspace, 'bare.json');
    await writeFile(file, JSON.stringify({ kind: 'kepler-checkpoint' }));
    expect(trialReport(file)).toEqual({ loss: null, probes: null });
    expect(() => metricOf({ name: 'loss', direction: 'lower' }, score(file), trialReport(file))).toThrow(
      'records no training history, so loss was not reported',
    );
  });

  it('refuses a metric it cannot read, naming the ones it can', async () => {
    const file = path.join(workspace, 'bare2.json');
    await writeFile(file, JSON.stringify({ kind: 'kepler-checkpoint' }));
    expect(() => metricOf({ name: 'precision', direction: 'higher' }, score(file), trialReport(file))).toThrow(
      'this build reads coverage and loss from a run, and precision is not one of the metrics it can read',
    );
  });

  it('says which metric a sweep ranked by and which way, from the catalog', () => {
    expect(metricLine(definition())).toBe(
      'ranked by loss, lower is better \u00b7 the last training loss the fit recorded in its own checkpoint history',
    );
    expect(metricLine(definition({ metric: { name: 'coverage', direction: 'higher' } }))).toContain('higher is better');
    expect(metricLine(definition({ metric: { name: 'precision', direction: 'higher' } }))).toContain(
      'which this build cannot read',
    );
  });
});

describe('the pruning rule', () => {
  const incumbent = run('fit-a', 0.06, [
    { step: 1, value: 0.08 },
    { step: 2, value: 0.0699 },
  ]);

  it('prunes a trial whose own probe at the named step already sits below the incumbent', () => {
    const trial = run('fit-b', 0.0665, [
      { step: 1, value: 0.09 },
      { step: 2, value: 0.07 },
    ]);
    expect(prunedOf(definition(), trial, incumbent)).toEqual({
      step: 2,
      value: 0.07,
      incumbent: 'fit-a',
      incumbentValue: 0.06,
    });
    expect(prunedLine(prunedOf(definition(), trial, incumbent)!, 'loss')).toBe(
      'pruned at step 2: loss 0.0700 against 0.0600 at fit-a',
    );
  });

  it('does not prune a trial that was still ahead at that step', () => {
    const trial = run('fit-b', 0.05, [
      { step: 1, value: 0.07 },
      { step: 2, value: 0.055 },
    ]);
    expect(prunedOf(definition(), trial, incumbent)).toBeNull();
  });

  it('leaves a trial with no probe undecided rather than pruned', () => {
    const trial = run('fit-b', 0.09, null);
    expect(prunedOf(definition(), trial, incumbent)).toBeNull();
    expect(prunedOf(definition(), run('fit-c', 0.09, [{ step: 1, value: 0.2 }]), incumbent)).toBeNull();
  });

  it('refuses to prune on a metric measured once at the end, even when probes exist', () => {
    const coverage = definition({ metric: { name: 'coverage', direction: 'higher' } });
    const trial = run('fit-b', 0.3, [{ step: 2, value: 0.9 }]);
    expect(prunedOf(coverage, trial, run('fit-a', 0.5, null))).toBeNull();
    expect(pruneLine(coverage)).toBe(
      'prunes at step 2, and coverage is measured once at the end: no trial has a probe to read there, so nothing will be pruned',
    );
  });

  it('says what it does when there is no rule at all', () => {
    expect(pruneLine(definition({ prune: null }))).toBe('prunes nothing: every trial runs to its own metric');
    expect(pruneLine(definition())).toBe(
      'prunes a trial at step 2 when its loss there already sits below the incumbent',
    );
  });

  it('never promotes a pruned trial, even when its own final measurement came out best', () => {
    const runs = [
      run('fit-a', 0.06, [{ step: 2, value: 0.0699 }]),
      run('fit-b', 0.05, [{ step: 2, value: 0.07 }]),
    ];
    expect(pruneStates(definition(), runs).has('fit-b')).toBe(true);
    expect(winnerOf(definition(), runs)?.attemptId).toBe('fit-a');
  });

  it('reads each trial against the run that was winning when it was asked, never a later one', () => {
    const runs = [
      run('fit-a', 0.07, [{ step: 2, value: 0.08 }]),
      run('fit-b', 0.06, [{ step: 2, value: 0.0699 }]),
      run('fit-c', 0.05, [{ step: 2, value: 0.058 }]),
    ];
    const states = pruneStates(definition(), runs);
    expect(states.has('fit-a')).toBe(false);
    expect(states.has('fit-b')).toBe(false);
    expect(states.has('fit-c')).toBe(false);
    expect(winnerOf(definition(), runs)?.attemptId).toBe('fit-c');
  });
});

describe('the book keeps the probes a run reported', () => {
  it('round-trips them, and reads a definition saved before the rule existed as pruning nothing', () => {
    const saved = definition();
    book.save(saved);
    book.addRun(saved.id, run('fit-a', 0.06, [
      { step: 1, value: 0.08 },
      { step: 2, value: 0.0699 },
    ]));
    const record = book.read(saved.id)!;
    expect(record.runs[0]!.probes).toEqual([
      { step: 1, value: 0.08 },
      { step: 2, value: 0.0699 },
    ]);

    const older = definition({ id: 'sweep-older' });
    const withoutRule = { ...older } as Record<string, unknown>;
    delete withoutRule['prune'];
    book.save(withoutRule as unknown as SweepDefinition);
    expect(book.definition('sweep-older')?.prune).toBeNull();
  });
});
