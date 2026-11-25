/**
 * Sweeps as durable objects: a definition a person edits, the runs it produced, and the one action
 * that promotes a winner.
 *
 * The runs are ordinary attempts. Nothing here spawns a process, writes a take or invents a state:
 * `runSweep` hands each plan to the same runner a fit uses and reads the same record back, so a
 * sweep row in the queue is a fit row with a sweep behind it, and the bill, the preflight and the
 * attempt object are not reimplemented for the second time.
 *
 * What the book adds is what a definition needs: the question, the values, the metric's direction,
 * the stopping rule, and — because this is the product's one object that spends N GPU sessions —
 * a count of what it spent.
 */
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { AttemptRecord } from '../../shared/attempt.ts';
import type { FitRequest } from '../fit/index.ts';
import type { FitScore } from '../fit/score.ts';
import {
  comparisonRefusal,
  expand,
  requestFor,
  runLimit,
  stopReason,
  type SweepDefinition,
  type SweepMetric,
  type SweepRecord,
  type SweepRun,
} from '../../shared/sweep.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sweep (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  definition TEXT NOT NULL,
  stopped_early TEXT,
  promoted TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sweep_run (
  sweep_id TEXT NOT NULL,
  attempt_id TEXT PRIMARY KEY,
  -- the plan a run was given: named knobs because values is a keyword in SQLite
  knobs TEXT NOT NULL,
  state TEXT NOT NULL,
  metric REAL,
  reason TEXT,
  recorded_at TEXT NOT NULL,
  gpu INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sweep_run_of ON sweep_run(sweep_id);
`;

/** What a sweep needs from a runner, which `FitRunner` already is. */
export interface SweepRunner {
  submit(attemptId: string, request: FitRequest): Promise<AttemptRecord>;
  poll(attemptId: string): Promise<AttemptRecord>;
  /** Driving the checkpoint it produced: the run's measurement, from the product's own arithmetic. */
  score(attemptId: string): Promise<FitScore>;
}

/** The only metric this build can read off a run, and the refusal for any other. */
export function metricOf(metric: SweepMetric, score: FitScore): number {
  if (metric.name !== 'coverage') {
    throw new Error(
      `this build measures coverage from a run's takes, and ${metric.name} is not one of the metrics it can read`,
    );
  }
  const estimate = score.learned.meanCoverage;
  if (estimate === null) {
    throw new Error('the checkpoint run came back with fewer than two takes, so it has no mean to compare');
  }
  return estimate.value;
}

export class SweepBook {
  readonly #db: Database.Database;

  constructor(file: string) {
    mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    this.#db = new Database(file);
    this.#db.exec(SCHEMA);
  }

  close(): void {
    this.#db.close();
  }

  /** A definition saved or edited in place. Re-running one is re-reading it, not remembering it. */
  save(definition: SweepDefinition, at = new Date().toISOString()): SweepDefinition {
    this.#db
      .prepare(
        `INSERT INTO sweep (id, name, definition, stopped_early, promoted, updated_at) VALUES (?, ?, ?, NULL, NULL, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, definition = excluded.definition,
           stopped_early = NULL, updated_at = excluded.updated_at`,
      )
      .run(definition.id, definition.name, JSON.stringify(definition), at);
    return definition;
  }

  definitions(): SweepDefinition[] {
    const rows = this.#db.prepare('SELECT definition FROM sweep ORDER BY updated_at DESC, id ASC').all() as {
      definition: string;
    }[];
    return rows.map((row) => JSON.parse(row.definition) as SweepDefinition);
  }

  definition(id: string): SweepDefinition | null {
    const row = this.#db.prepare('SELECT definition FROM sweep WHERE id = ?').get(id) as { definition: string } | undefined;
    return row === undefined ? null : (JSON.parse(row.definition) as SweepDefinition);
  }

  addRun(sweepId: string, run: SweepRun): SweepRun {
    this.#db
      .prepare(
        `INSERT INTO sweep_run (sweep_id, attempt_id, knobs, state, metric, reason, recorded_at, gpu)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(sweepId, run.attemptId, JSON.stringify(run.values), run.state, run.metric, run.reason, run.recordedAt, run.gpu ? 1 : 0);
    return run;
  }

  /** Why the sweep stopped before its last plan. Written once, when it happens. */
  stop(sweepId: string, reason: string): void {
    this.#db.prepare('UPDATE sweep SET stopped_early = ? WHERE id = ?').run(reason, sweepId);
  }

  /** The winner, promoted in one action: the attempt that answered the question. */
  promote(sweepId: string, attemptId: string): void {
    const row = this.#db.prepare('SELECT attempt_id FROM sweep_run WHERE sweep_id = ? AND attempt_id = ?').get(sweepId, attemptId);
    if (row === undefined) {
      throw new Error(`${attemptId} is not a run of this sweep, so there is nothing to promote`);
    }
    this.#db.prepare('UPDATE sweep SET promoted = ? WHERE id = ?').run(attemptId, sweepId);
  }

  read(id: string): SweepRecord | null {
    const head = this.#db
      .prepare('SELECT definition, stopped_early FROM sweep WHERE id = ?')
      .get(id) as { definition: string; stopped_early: string | null } | undefined;
    if (head === undefined) return null;
    const runs = this.#db
      .prepare(
        'SELECT attempt_id, knobs, state, metric, reason, recorded_at, gpu FROM sweep_run WHERE sweep_id = ? ORDER BY recorded_at ASC, attempt_id ASC',
      )
      .all(id) as { attempt_id: string; knobs: string; state: string; metric: number | null; reason: string | null; recorded_at: string; gpu: number }[];
    return {
      definition: JSON.parse(head.definition) as SweepDefinition,
      runs: runs.map((row) => ({
        attemptId: row.attempt_id,
        values: JSON.parse(row.knobs) as Record<string, number>,
        state: row.state,
        metric: row.metric,
        reason: row.reason,
        recordedAt: row.recorded_at,
        gpu: row.gpu === 1,
      })),
      stoppedEarly: head.stopped_early,
    };
  }

  /** The promoted attempt, or null while nobody has chosen one. */
  promoted(sweepId: string): string | null {
    const row = this.#db.prepare('SELECT promoted FROM sweep WHERE id = ?').get(sweepId) as { promoted: string | null } | undefined;
    return row?.promoted ?? null;
  }
}

/** What a sweep run reports back while it happens, so a surface can show progress without polling. */
export interface SweepProgress {
  readonly kind: 'run-started' | 'run-ended' | 'stopped';
  readonly attemptId: string | null;
  readonly text: string;
}

/**
 * Ask the sweep's questions, in order, through the same runner a fit uses.
 *
 * Each plan becomes an ordinary attempt with its own identity: it is written to the attempt book by
 * the runner before anything is submitted, it appears in the queue, and it is measured by driving the
 * checkpoint it produced. A run that never produced a checkpoint is a row saying why, not a gap.
 */
export async function runSweep(options: {
  readonly book: SweepBook;
  readonly runner: SweepRunner;
  readonly definition: SweepDefinition;
  readonly attemptId: (plan: Readonly<Record<string, number>>, index: number) => string;
  readonly report?: (progress: SweepProgress) => void;
  /** How long to wait between polls, and how many before a run is called stuck. */
  readonly pollMs?: number;
  readonly maxPolls?: number;
}): Promise<SweepRecord> {
  const { definition, book, runner } = options;
  const refusal = comparisonRefusal(definition);
  if (refusal !== null) throw new Error(refusal);

  const plans = expand(definition);
  const limit = runLimit(definition, plans.length);
  const report = options.report ?? (() => undefined);
  const pollMs = options.pollMs ?? 20_000;
  const maxPolls = options.maxPolls ?? 90;

  for (const [index, plan] of plans.slice(0, limit).entries()) {
    const request = requestFor(definition, plan);
    const attemptId = options.attemptId(plan, index);
    report({ kind: 'run-started', attemptId, text: `asking ${describe(plan)}` });
    const record = await runner.submit(attemptId, request);

    let ended = record;
    let stalls = 0;
    let previous = record.state;
    for (let poll = 0; poll < maxPolls && !['exited', 'refused', 'unknown'].includes(ended.state); poll += 1) {
      await new Promise((resolve) => setTimeout(resolve, pollMs));
      ended = await runner.poll(attemptId);
      stalls = ended.state === previous ? stalls + 1 : 0;
      previous = ended.state;
      if (stalls >= 20) break;
    }

    const run = await measuredRun({ definition, runner, attemptId, plan, gpu: request.gpu, record: ended });
    book.addRun(definition.id, run);
    report({ kind: 'run-ended', attemptId, text: run.reason ?? `measured ${run.metric?.toFixed(4) ?? 'nothing'}` });

    const reason = stopReason(definition, [...(book.read(definition.id)?.runs ?? [])], index + 1, limit);
    if (reason !== null) {
      book.stop(definition.id, reason);
      report({ kind: 'stopped', attemptId, text: reason });
      break;
    }
  }

  const record = book.read(definition.id);
  if (record === null) throw new Error(`${definition.id} did not survive its own run, which the book should never do`);
  return record;
}

const describe = (plan: Readonly<Record<string, number>>): string => {
  const parts = Object.entries(plan).map(([name, value]) => `${name} ${value}`);
  return parts.length === 0 ? 'the base attempt' : parts.join(', ');
};

/**
 * One run, measured or refused by name.
 *
 * The metric is only read from a run that finished and scored. Everything else is a row with the
 * sentence that says what happened, because a sweep that dropped its failures would report the best
 * of the survivors as the best of the attempts.
 */
async function measuredRun(options: {
  readonly definition: SweepDefinition;
  readonly runner: SweepRunner;
  readonly attemptId: string;
  readonly plan: Readonly<Record<string, number>>;
  readonly gpu: boolean;
  readonly record: AttemptRecord;
}): Promise<SweepRun> {
  const at = new Date().toISOString();
  const base = {
    attemptId: options.attemptId,
    values: options.plan,
    state: options.record.state as string,
    recordedAt: at,
    gpu: options.gpu,
  };

  if (options.record.state !== 'exited') {
    return {
      ...base,
      metric: null,
      reason: `the run ended ${options.record.state}${options.record.note === null ? '' : `: ${options.record.note}`}`,
    };
  }

  try {
    const score = await options.runner.score(options.attemptId);
    return { ...base, metric: metricOf(options.definition.metric, score), reason: null };
  } catch (error) {
    return { ...base, metric: null, reason: String((error as Error).message ?? error) };
  }
}
