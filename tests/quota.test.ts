// @vitest-environment node
/**
 * The budget, in hours, against the week Kaggle actually resets.
 *
 * The assertion that matters is the last one: a sweep that would spend more than the week has left is
 * refused **before it submits anything**, with the sentence a person reads. A guard that fires after
 * the first run has already spent a session, and a session is what the week is made of.
 *
 * The arithmetic is checked against fixed instants rather than against the machine's clock and its
 * locale: a reset date formatted from the ambient timezone reads differently in New York and on a CI
 * runner, and that family of bug has already cost this build a night.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_RUN_HOURS,
  formatHours,
  hoursSpent,
  kaggleWeek,
  measuredHoursPerRun,
  quotaLine,
  quotaRefusal,
  quotaWindow,
  resetPhrase,
  sessionsOf,
  type QuotaSession,
} from '../src/shared/quota.ts';
import { SweepBook, runSweep, type SweepRunner } from '../src/main/sweep/index.ts';
import type { SweepDefinition } from '../src/shared/sweep.ts';
import type { AttemptRecord } from '../src/shared/attempt.ts';
import type { FitScore } from '../src/main/fit/score.ts';

const HOUR = 3_600_000;

/** Wednesday 2 December 2026, 12:00 UTC: the week began on Saturday 28 November. */
const NOW = new Date('2026-12-02T12:00:00.000Z');

let workspace: string;
let book: SweepBook;

const definition = (overrides: Partial<SweepDefinition> = {}): SweepDefinition => ({
  id: 'sweep-quota',
  name: 'epochs against coverage',
  base: { takes: workspace, episodes: 6, epochs: 40, slug: 'somebody/kepler-fit-live', gpu: true },
  knobs: [{ name: 'epochs', values: [20, 40, 60] }],
  metric: { name: 'coverage', direction: 'higher' },
  stop: { kind: 'all' },
  createdAt: '2026-11-25T20:00:00.000Z',
  ...overrides,
});

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-quota-'));
  book = new SweepBook(path.join(workspace, 'sweeps.db'));
});

afterEach(async () => {
  book.close();
  await rm(workspace, { recursive: true, force: true });
});

describe('the week', () => {
  it('starts on the most recent Saturday 00:00 UTC and resets seven days later', () => {
    const week = kaggleWeek(NOW);
    expect(week.startsAt).toBe('2026-11-28T00:00:00.000Z');
    expect(week.resetsAt).toBe('2026-12-05T00:00:00.000Z');
  });

  it('is the week that just began when asked on a Saturday', () => {
    const week = kaggleWeek(new Date('2026-12-05T00:00:01.000Z'));
    expect(week.startsAt).toBe('2026-12-05T00:00:00.000Z');
  });
});

describe('the hours', () => {
  const session = (startedAt: number, endedAt: number | null, gpu = true): QuotaSession => ({ startedAt, endedAt, gpu });

  it('counts a session that is still open up to now, because that is what burns the quota', () => {
    const opened = NOW.getTime() - 4 * HOUR;
    expect(hoursSpent([session(opened, null)], Date.parse(kaggleWeek(NOW).startsAt), NOW.getTime())).toBeCloseTo(4, 6);
  });

  it('clips a session that began before the week instead of charging it twice', () => {
    const start = Date.parse(kaggleWeek(NOW).startsAt);
    const spent = hoursSpent([session(start - 5 * HOUR, start + 2 * HOUR)], start, NOW.getTime());
    expect(spent).toBeCloseTo(2, 6);
  });

  it('ignores a session that took no card', () => {
    expect(hoursSpent([session(NOW.getTime() - 6 * HOUR, NOW.getTime(), false)], 0, NOW.getTime())).toBe(0);
  });

  it('measures a run from the finished sessions, and says nothing when there are none', () => {
    expect(measuredHoursPerRun([])).toBeNull();
    const measured = measuredHoursPerRun([
      session(NOW.getTime() - 10 * HOUR, NOW.getTime() - 8 * HOUR),
      session(NOW.getTime() - 6 * HOUR, NOW.getTime() - 3 * HOUR),
      session(NOW.getTime() - 2 * HOUR, NOW.getTime() - 1 * HOUR),
    ]);
    expect(measured).toBeCloseTo(2, 6);
  });

  it('reads a record the way the attempt book writes one, including one that has not ended', () => {
    const sessions = sessionsOf([
      { startedAt: NOW.getTime() - 3 * HOUR, endedAt: null, recordedAt: '2026-12-02T09:00:00.000Z', gpu: true },
      { startedAt: NOW.getTime() - 9 * HOUR, endedAt: '2026-12-02T04:00:00.000Z', recordedAt: '2026-12-02T02:00:00.000Z', gpu: true },
      { startedAt: NOW.getTime() - 9 * HOUR, endedAt: null, recordedAt: '2026-12-02T02:00:00.000Z', gpu: false },
    ]);
    expect(sessions).toHaveLength(2);
    expect(sessions[0]!.endedAt).toBeNull();
  });
});

describe('the budget', () => {
  it('states the hours left and when they come back', () => {
    const window = quotaWindow([], NOW);
    expect(window.spentHours).toBe(0);
    expect(window.remainingHours).toBe(30);
    expect(quotaLine(window)).toBe('30.0 of 30.0 h left this week on kaggle \u00b7 resets Sat 5 Dec 2026 00:00 UTC');
  });

  it('subtracts what the week has already spent', () => {
    const window = quotaWindow([{ startedAt: NOW.getTime() - 25 * HOUR, endedAt: NOW.getTime() - 3 * HOUR, gpu: true }], NOW);
    expect(window.spentHours).toBeCloseTo(22, 6);
    expect(window.remainingHours).toBeCloseTo(8, 6);
    expect(quotaLine(window)).toContain('8.0 of 30.0 h left');
  });

  it('declares the default estimate rather than passing it off as a measurement', () => {
    const window = quotaWindow([], NOW);
    expect(window.measuredHoursPerRun).toBe(false);
    expect(window.hoursPerRun).toBe(DEFAULT_RUN_HOURS);
  });

  it('refuses a run that needs more than is left, and names the reset', () => {
    const window = quotaWindow([{ startedAt: NOW.getTime() - 25 * HOUR, endedAt: NOW.getTime() - 3 * HOUR, gpu: true }], NOW);
    const refusal = quotaRefusal(window, 12, "this sweep's 4 runs");
    expect(refusal).not.toBeNull();
    expect(refusal).toContain("this sweep's 4 runs needs 12.0 h");
    expect(refusal).toContain('8.0 h are left');
    expect(refusal).toContain('the week resets Sat 5 Dec 2026 00:00 UTC');
    expect(refusal).toContain('Nothing was submitted');
  });

  it('says the week is spent when it is, rather than quoting a fraction of nothing', () => {
    const window = quotaWindow([{ startedAt: NOW.getTime() - 30 * HOUR, endedAt: null, gpu: true }], NOW);
    expect(window.remainingHours).toBe(0);
    const refusal = quotaRefusal(window, 3, "this sweep's 1 run");
    expect(refusal).toContain('none of it is left');
    expect(refusal).toContain('Sat 5 Dec 2026 00:00 UTC');
  });

  it('lets a run through when the week can afford it', () => {
    expect(quotaRefusal(quotaWindow([], NOW), 12, "this sweep's 4 runs")).toBeNull();
  });

  it('formats hours from the number, not from the machine', () => {
    expect(formatHours(4.25)).toBe('4.3');
    expect(resetPhrase('2026-12-05T00:00:00.000Z')).toBe('Sat 5 Dec 2026 00:00 UTC');
  });
});

describe('the sentence beside the button', () => {
  it('states the hours the sweep would spend and the week it spends them from', async () => {
    const { spendLine } = await import('../src/shared/sweep-view.ts');
    /** An open session 22 hours old: it has spent the week, and no finished run exists to measure from. */
    const window = quotaWindow([{ startedAt: NOW.getTime() - 22 * HOUR, endedAt: null, gpu: true }], NOW);
    const line = spendLine(definition(), window);
    expect(line).toContain('3 runs');
    expect(line).toContain('9.0 h');
    expect(line).toContain('8.0 of 30.0 h left this week on kaggle');
    expect(line).toContain('resets Sat 5 Dec 2026 00:00 UTC');
  });

  it('says no GPU sessions are spent when the base fit asks for none', async () => {
    const { spendLine } = await import('../src/shared/sweep-view.ts');
    const cpu = definition({ base: { takes: workspace, episodes: 6, epochs: 40, slug: 'somebody/kepler-fit-live', gpu: false } });
    expect(spendLine(cpu, quotaWindow([], NOW))).toContain('no GPU sessions');
  });
});

describe('a sweep against the week', () => {
  const record = (attemptId: string): AttemptRecord =>
    ({ id: attemptId, gpu: true, state: 'exited', startedAt: 0, endedAt: null }) as unknown as AttemptRecord;

  const runner = (asked: string[]): SweepRunner => ({
    async submit(attemptId: string): Promise<AttemptRecord> {
      asked.push(attemptId);
      return record(attemptId);
    },
    async poll(attemptId: string): Promise<AttemptRecord> {
      return record(attemptId);
    },
    async score(): Promise<FitScore> {
      return { coverage: 0.1 } as unknown as FitScore;
    },
  });

  it('refuses before the first submit when the sweep would spend more than the week has left', async () => {
    const asked: string[] = [];
    const window = quotaWindow([{ startedAt: NOW.getTime() - 27 * HOUR, endedAt: NOW.getTime() - 3 * HOUR, gpu: true }], NOW);
    book.save(definition());

    await expect(
      runSweep({
        book,
        runner: runner(asked),
        definition: definition(),
        attemptId: (_plan, index) => `quota-${index}`,
        pollMs: 1,
        maxPolls: 1,
        quota: window,
      }),
    ).rejects.toThrow('6.0 h are left');

    /** The refusal is worth nothing if the first run went out anyway. */
    expect(asked).toEqual([]);
    expect(book.read('sweep-quota')?.runs ?? []).toEqual([]);
  });

  it('runs a sweep the week can afford', async () => {
    const asked: string[] = [];
    book.save(definition({ knobs: [{ name: 'epochs', values: [20] }] }));
    const result = await runSweep({
      book,
      runner: runner(asked),
      definition: definition({ knobs: [{ name: 'epochs', values: [20] }] }),
      attemptId: (_plan, index) => `afford-${index}`,
      pollMs: 1,
      maxPolls: 1,
      quota: quotaWindow([], NOW),
    });
    expect(asked).toEqual(['afford-0']);
    expect(result.runs).toHaveLength(1);
  });

  it('does not spend a GPU budget on a CPU sweep', async () => {
    const asked: string[] = [];
    const cpu = definition({ base: { takes: workspace, episodes: 6, epochs: 40, slug: 'somebody/kepler-fit-live', gpu: false }, knobs: [{ name: 'epochs', values: [20] }] });
    book.save(cpu);
    const spent = quotaWindow([{ startedAt: NOW.getTime() - 40 * HOUR, endedAt: null, gpu: true }], NOW);
    await runSweep({
      book,
      runner: runner(asked),
      definition: cpu,
      attemptId: (_plan, index) => `cpu-${index}`,
      pollMs: 1,
      maxPolls: 1,
      quota: spent,
    });
    expect(asked).toEqual(['cpu-0']);
  });
});

describe('a session that never opened', () => {
  it('is not counted, and does not become the estimate for the next run', () => {
    /**
     * A refused submission has no start: the record stamps one when a job first says `running`. Before
     * this, such a row was dated from when it was written, so three refusals gave a median run of
     * three seconds and every estimate printed `0.0 h a run` — a budget that lets everything through.
     */
    const never = { startedAt: null, endedAt: '2026-11-30T11:30:00.000Z', recordedAt: '2026-11-30T11:29:57.000Z', gpu: true };
    expect(sessionsOf([never])).toEqual([]);
    const window = quotaWindow(sessionsOf([never]), new Date('2026-11-30T12:00:00.000Z'));
    expect(window.spentHours).toBe(0);
    expect(window.measuredHoursPerRun).toBe(false);
    expect(window.hoursPerRun).toBe(DEFAULT_RUN_HOURS);
  });
});
