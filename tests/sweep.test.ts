// @vitest-environment node
/**
 * A sweep is a definition, and its honesty rules are arithmetic rather than a surface's manners.
 *
 * Three of them are asserted here because they are the ones a sweep can get quietly wrong: a metric
 * with no direction cannot be compared, a run that failed is a row rather than a gap, and the record
 * says how many GPU sessions it spent — which is the one number a person paid and did not ask for.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  comparisonRefusal,
  expand,
  gpuSessions,
  runLimit,
  stopReason,
  sweepSentence,
  winnerOf,
  type SweepDefinition,
  type SweepRun,
} from '../src/shared/sweep.ts';
import { SweepBook, metricOf, runSweep, type SweepRunner } from '../src/main/sweep/index.ts';
import type { AttemptRecord } from '../src/shared/attempt.ts';
import type { FitScore } from '../src/main/fit/score.ts';

let workspace: string;
let book: SweepBook;

const definition = (overrides: Partial<SweepDefinition> = {}): SweepDefinition => ({
  id: 'sweep-1',
  name: 'coverage against epochs',
  base: { takes: workspace, episodes: 6, epochs: 40, slug: 'somebody/kepler-fit-live', gpu: true },
  knobs: [{ name: 'epochs', values: [20, 40] }],
  metric: { name: 'coverage', direction: 'higher' },
  stop: { kind: 'all' },
  createdAt: '2026-11-25T20:00:00.000Z',
  ...overrides,
});

const run = (attemptId: string, metric: number | null, extra: Partial<SweepRun> = {}): SweepRun => ({
  attemptId,
  values: { epochs: 40 },
  state: 'exited',
  metric,
  reason: null,
  recordedAt: '2026-11-25T20:10:00.000Z',
  gpu: true,
  probes: null,
  ...extra,
});

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-sweep-'));
  book = new SweepBook(path.join(workspace, 'sweeps.db'));
});

afterEach(async () => {
  book.close();
  await rm(workspace, { recursive: true, force: true });
});

describe('the definition', () => {
  it('expands to one plan per combination, in the order the knobs are listed', () => {
    const plans = expand(definition({ knobs: [{ name: 'episodes', values: [6, 10] }, { name: 'epochs', values: [20, 40] }] }));
    expect(plans).toEqual([
      { episodes: 6, epochs: 20 },
      { episodes: 6, epochs: 40 },
      { episodes: 10, epochs: 20 },
      { episodes: 10, epochs: 40 },
    ]);
  });

  it('refuses a definition whose knobs would ask more runs than a sweep may', () => {
    const wide = definition({ knobs: [{ name: 'epochs', values: Array.from({ length: 30 }, (_, index) => index + 1) }] });
    expect(() => expand(wide)).toThrow('expand to 30 runs and a sweep asks at most 24');
  });

  it('refuses a metric with no direction, by naming what would fix it', () => {
    const refusal = comparisonRefusal(definition({ metric: { name: 'coverage', direction: 'none' } }));
    expect(refusal).toContain('coverage has no direction');
    expect(refusal).toContain('say whether coverage is better higher or lower');
  });

  it('refuses a sweep that moves no knob', () => {
    expect(comparisonRefusal(definition({ knobs: [] }))).toContain('moves no knob');
  });
});

describe('the winner', () => {
  it('takes the higher number when the metric is better high', () => {
    const winner = winnerOf(definition(), [run('a', 0.05), run('b', 0.12), run('c', 0.08)]);
    expect(winner?.attemptId).toBe('b');
  });

  it('takes the lower number when the metric is better low', () => {
    const winner = winnerOf(definition({ metric: { name: 'coverage', direction: 'lower' } }), [run('a', 0.05), run('b', 0.12)]);
    expect(winner?.attemptId).toBe('a');
  });

  it('names no winner when the metric has no direction, rather than picking a side', () => {
    expect(winnerOf(definition({ metric: { name: 'coverage', direction: 'none' } }), [run('a', 0.05)])).toBeNull();
  });

  it('names no winner when nothing measured anything', () => {
    expect(winnerOf(definition(), [run('a', null, { reason: 'the run ended refused' })])).toBeNull();
  });
});

describe('the stopping rule', () => {
  it('says the cap it stopped at', () => {
    const capped = definition({ stop: { kind: 'max-runs', runs: 2 }, knobs: [{ name: 'epochs', values: [10, 20, 30] }] });
    expect(runLimit(capped, 3)).toBe(2);
    expect(stopReason(capped, [run('a', 0.1)], 2, 2)).toBe('the cap of 2 runs');
  });

  it('says how far past the best the last run came in, not just that it stopped', () => {
    const stopping = definition({ stop: { kind: 'until-worse-than-best', by: 0.05 } });
    const runs = [run('a', 0.20), run('b', 0.12)];
    expect(stopReason(stopping, runs, 2, 3)).toBe(
      'the last run came in 0.0800 worse than the best, past the 0.0500 this sweep allows',
    );
  });
});

describe('the sentence the record owes', () => {
  it('states the winner, the failures and the GPU sessions spent', () => {
    const record = {
      definition: definition(),
      runs: [
        run('a', 0.0506, { values: { epochs: 20 } }),
        run('b', null, { state: 'refused', reason: 'the service refused the push: quota', values: { epochs: 40 } }),
      ],
      stoppedEarly: null,
    };
    const sentence = sweepSentence(record);
    expect(sentence).toContain('2 of 2 runs');
    expect(sentence).toContain('best 0.0506 at epochs 20');
    expect(sentence).toContain('1 failed and are rows rather than gaps');
    expect(sentence).toContain('2 GPU sessions');
    expect(gpuSessions(record.runs)).toBe(2);
  });

  it('says why there is no winner rather than printing a winner-shaped blank', () => {
    const record = {
      definition: definition(),
      runs: [run('a', null, { reason: 'the run ended unknown', gpu: false })],
      stoppedEarly: 'the cap of 1 runs',
    };
    expect(sweepSentence(record)).toContain('no winner: 1 of 1 runs reported no coverage');
    expect(sweepSentence(record)).toContain('stopped early: the cap of 1 runs');
    expect(sweepSentence(record)).toContain('0 GPU sessions');
  });
});

describe('running one', () => {
  const score = (value: number, episodes = 6): FitScore =>
    ({
      checkpoint: '/tmp/checkpoint.json',
      learned: {
        attemptId: 'score-learned',
        policy: 'checkpoint',
        config: {},
        episodes,
        meanCoverage: { value, low: value, high: value, confidence: 0.95, method: 't-interval' },
        meanBestCoverage: null,
        coverages: [value],
      },
      baseline: { attemptId: 'score-baseline', policy: 'expert', config: {}, episodes, meanCoverage: null, meanBestCoverage: null, coverages: [] },
      comparison: { left: null as never, right: null as never, differing: [], delta: null, resolved: false, sentence: 'policy differs' },
      attempts: ['score-baseline', 'score-learned'],
      episodes,
    }) as unknown as FitScore;

  const runner = (behaviour: { readonly metric: (index: number) => number; readonly state?: (index: number) => string }): SweepRunner & { asked: string[] } => {
    const asked: string[] = [];
    let index = 0;
    return {
      asked,
      submit: async (attemptId) => {
        asked.push(attemptId);
        index += 1;
        return { id: attemptId, state: 'starting', note: null } as unknown as AttemptRecord;
      },
      poll: async (attemptId) =>
        ({ id: attemptId, state: behaviour.state?.(index - 1) ?? 'exited', note: behaviour.state?.(index - 1) === 'refused' ? 'the service refused the push: quota' : null }) as unknown as AttemptRecord,
      score: async (attemptId) => {
        void attemptId;
        return score(behaviour.metric(index - 1));
      },
    };
  };

  it('asks every plan, through the runner, and records what each one measured', async () => {
    const fake = runner({ metric: (index) => (index === 0 ? 0.05 : 0.11) });
    book.save(definition());
    const record = await runSweep({
      book,
      runner: fake,
      definition: definition(),
      attemptId: (plan, index) => `sweep-run-${index}-${plan['epochs']}`,
      pollMs: 1,
      maxPolls: 2,
    });

    expect(fake.asked).toEqual(['sweep-run-0-20', 'sweep-run-1-40']);
    expect(record.runs.map((entry) => entry.metric)).toEqual([0.05, 0.11]);
    expect(winnerOf(record.definition, record.runs)?.attemptId).toBe('sweep-run-1-40');
    expect(record.stoppedEarly).toBeNull();
    expect(record.runs.every((entry) => entry.gpu)).toBe(true);
  });

  it('keeps a failed run as a row with its sentence instead of losing it', async () => {
    const fake = runner({ metric: () => 0.08, state: (index) => (index === 0 ? 'refused' : 'exited') });
    book.save(definition());
    const record = await runSweep({
      book,
      runner: fake,
      definition: definition(),
      attemptId: (_plan, index) => `sweep-fail-${index}`,
      pollMs: 1,
      maxPolls: 2,
    });

    expect(record.runs).toHaveLength(2);
    expect(record.runs[0]!.metric).toBeNull();
    expect(record.runs[0]!.reason).toContain('the run ended refused');
    expect(record.runs[1]!.metric).toBe(0.08);
  });

  it('refuses to run at all when the metric has no direction', async () => {
    const fake = runner({ metric: () => 0.1 });
    const aimless = definition({ metric: { name: 'coverage', direction: 'none' } });
    book.save(aimless);
    await expect(runSweep({ book, runner: fake, definition: aimless, attemptId: () => 'x', pollMs: 1, maxPolls: 1 })).rejects.toThrow(
      'has no direction',
    );
    expect(fake.asked).toEqual([]);
  });

  it('promotes a winner in one action, and refuses a run that is not one of its own', async () => {
    const fake = runner({ metric: (index) => (index === 0 ? 0.05 : 0.11) });
    book.save(definition());
    const record = await runSweep({ book, runner: fake, definition: definition(), attemptId: (_plan, index) => `sweep-p-${index}`, pollMs: 1, maxPolls: 2 });
    const winner = winnerOf(record.definition, record.runs)!;
    book.promote('sweep-1', winner.attemptId);
    expect(book.promoted('sweep-1')).toBe(winner.attemptId);
    expect(() => book.promote('sweep-1', 'somebody-elses-run')).toThrow('is not a run of this sweep');
  });

  it('refuses a metric this build cannot read off a run', () => {
    expect(() =>
      metricOf({ name: 'precision', direction: 'higher' }, score(0.1), { loss: null, probes: null }),
    ).toThrow('this build reads coverage and loss from a run, and precision is not one of the metrics it can read');
  });
});
