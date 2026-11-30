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
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { AttemptRecord } from '../../shared/attempt.ts';
import type { FitRequest } from '../fit/index.ts';
import type { FitScore } from '../fit/score.ts';
import {
  comparisonRefusal,
  expand,
  metricChoice,
  pairBudget,
  requestFor,
  runLimit,
  stopReason,
  type SweepDefinition,
  type SweepMetric,
  type SweepProbe,
  type SweepPairs,
  type SweepRecord,
  type SweepRun,
} from '../../shared/sweep.ts';
import { quotaRefusal, type QuotaWindow } from '../../shared/quota.ts';
import { sequenceLine, type SequenceState } from '../../shared/seq.ts';
import { sequence as readSequence } from '../stats/index.ts';

/**
 * The columns a database written by an earlier build is missing.
 *
 * A sweep book lives in a person's profile across versions, so the schema is not a create and
 * hope: every added column is listed here and added when it is absent, which keeps a sweep that
 * was designed before the sequential stop — or before the probes — readable after it.
 */
const ADDED_COLUMNS: readonly { readonly table: string; readonly column: string; readonly type: string }[] = [
  { table: 'sweep', column: 'sequence', type: 'TEXT' },
  { table: 'sweep', column: 'sequence_absence', type: 'TEXT' },
  { table: 'sweep_run', column: 'paired', type: 'TEXT' },
  { table: 'sweep_run', column: 'probes', type: 'TEXT' },
];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sweep (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  definition TEXT NOT NULL,
  stopped_early TEXT,
  promoted TEXT,
  updated_at TEXT NOT NULL,
  sequence TEXT,
  sequence_absence TEXT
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
  gpu INTEGER NOT NULL,
  probes TEXT,
  paired TEXT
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

/**
 * What a finished fit said about itself, read from the checkpoint it wrote.
 *
 * The training loop records one entry per epoch — the loss it reached and the loss it validated at —
 * and that array is the trial's own claim about its progress. It is the only intermediate evidence
 * this build has: a remote job sends back a file when it is done and no line while it runs, so these
 * probes arrive all at once, afterwards. The pruning rule compares them with the incumbent; nothing
 * here pretends a fit was killed in place.
 */
export interface TrialReport {
  /** The loss the fit ended on, and null when its history records none. */
  readonly loss: number | null;
  /** One probe per step its history names, in the order the fit recorded them. */
  readonly probes: readonly SweepProbe[] | null;
}

export function trialReport(checkpoint: string): TrialReport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(checkpoint, 'utf8'));
  } catch {
    return { loss: null, probes: null };
  }
  const history = (parsed as { history?: unknown }).history;
  if (!Array.isArray(history)) return { loss: null, probes: null };
  const probes: SweepProbe[] = [];
  for (const entry of history) {
    const step = (entry as { epoch?: unknown }).epoch;
    const value = (entry as { loss?: unknown }).loss;
    if (typeof step === 'number' && typeof value === 'number' && Number.isFinite(value)) {
      probes.push({ step, value });
    }
  }
  if (probes.length === 0) return { loss: null, probes: null };
  return { loss: probes[probes.length - 1]!.value, probes };
}

/**
 * The metric a run reports, read from the catalog's own source.
 *
 * Coverage is measured by driving the checkpoint the fit produced, which is the product's arithmetic
 * on the thing that will be deployed. Loss is read from the fit's own report, because a training loss
 * is a fact only the training loop knows. Any other name is refused naming everything this build can
 * read, rather than silently ranking by a number nobody computed.
 */
export function metricOf(metric: SweepMetric, score: FitScore, trial: TrialReport): number {
  const choice = metricChoice(metric.name);
  if (choice === null) {
    const readable = [...new Set(['coverage', 'loss'])].join(' and ');
    throw new Error(
      `this build reads ${readable} from a run, and ${metric.name} is not one of the metrics it can read`,
    );
  }
  if (choice.source === 'reported') {
    if (trial.loss === null) {
      throw new Error(
        `the checkpoint at ${score.checkpoint} records no training history, so ${metric.name} was not reported and there is nothing to compare`,
      );
    }
    return trial.loss;
  }
  const estimate = score.learned.meanCoverage;
  if (estimate === null) {
    throw new Error('the checkpoint run came back with fewer than two takes, so it has no mean to compare');
  }
  return estimate.value;
}

/**
 * A definition as this build reads it.
 *
 * A sweep saved before the pruning rule existed has no rule, and a rule of null is the honest reading
 * of a row that never had one: "this sweep prunes nothing" rather than a missing field a surface
 * would have to guess about.
 */
function normalised(definition: SweepDefinition): SweepDefinition {
  return { ...definition, prune: definition.prune ?? null };
}

export class SweepBook {
  readonly #db: Database.Database;

  constructor(file: string) {
    mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    this.#db = new Database(file);
    this.#db.exec(SCHEMA);
    for (const added of ADDED_COLUMNS) {
      const present = this.#db.prepare(`PRAGMA table_info(${added.table})`).all() as { name: string }[];
      if (!present.some((column) => column.name === added.column)) {
        this.#db.exec(`ALTER TABLE ${added.table} ADD COLUMN ${added.column} ${added.type}`);
      }
    }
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
           stopped_early = NULL, sequence = NULL, sequence_absence = NULL, updated_at = excluded.updated_at`,
      )
      .run(definition.id, definition.name, JSON.stringify(definition), at);
    return definition;
  }

  definitions(): SweepDefinition[] {
    const rows = this.#db.prepare('SELECT definition FROM sweep ORDER BY updated_at DESC, id ASC').all() as {
      definition: string;
    }[];
    return rows.map((row) => normalised(JSON.parse(row.definition) as SweepDefinition));
  }

  definition(id: string): SweepDefinition | null {
    const row = this.#db.prepare('SELECT definition FROM sweep WHERE id = ?').get(id) as { definition: string } | undefined;
    return row === undefined ? null : normalised(JSON.parse(row.definition) as SweepDefinition);
  }

  addRun(sweepId: string, run: SweepRun): SweepRun {
    this.#db
      .prepare(
        `INSERT INTO sweep_run (sweep_id, attempt_id, knobs, state, metric, reason, recorded_at, gpu, probes, paired)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        sweepId,
        run.attemptId,
        JSON.stringify(run.values),
        run.state,
        run.metric,
        run.reason,
        run.recordedAt,
        run.gpu ? 1 : 0,
        run.probes === null ? null : JSON.stringify(run.probes),
        run.paired === null ? null : JSON.stringify(run.paired),
      );
    return run;
  }

  /**
   * The boundary as the last run left it, with the sentence that says why there is none when the
   * arithmetic could not be read. Written after every run, because a person watching a sweep reads
   * the verdict between runs rather than at the end.
   */
  setSequence(sweepId: string, state: SequenceState | null, absence: string | null): void {
    this.#db
      .prepare('UPDATE sweep SET sequence = ?, sequence_absence = ? WHERE id = ?')
      .run(state === null ? null : JSON.stringify(state), absence, sweepId);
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
      .prepare('SELECT definition, stopped_early, sequence, sequence_absence FROM sweep WHERE id = ?')
      .get(id) as
      | { definition: string; stopped_early: string | null; sequence: string | null; sequence_absence: string | null }
      | undefined;
    if (head === undefined) return null;
    const definition = JSON.parse(head.definition) as SweepDefinition;
    const runs = this.#db
      .prepare(
        'SELECT attempt_id, knobs, state, metric, reason, recorded_at, gpu, probes, paired FROM sweep_run WHERE sweep_id = ? ORDER BY recorded_at ASC, attempt_id ASC',
      )
      .all(id) as {
      attempt_id: string;
      knobs: string;
      state: string;
      metric: number | null;
      reason: string | null;
      recorded_at: string;
      gpu: number;
      probes: string | null;
      paired: string | null;
    }[];
    return {
      definition: normalised(definition),
      runs: runs.map((row) => ({
        attemptId: row.attempt_id,
        values: JSON.parse(row.knobs) as Record<string, number>,
        state: row.state,
        metric: row.metric,
        reason: row.reason,
        recordedAt: row.recorded_at,
        gpu: row.gpu === 1,
        probes: row.probes === null ? null : (JSON.parse(row.probes) as SweepProbe[]),
        paired: row.paired === null ? null : (JSON.parse(row.paired) as SweepPairs),
      })),
      stoppedEarly: head.stopped_early,
      sequence: head.sequence === null ? null : (JSON.parse(head.sequence) as SequenceState),
      sequenceAbsence: head.sequence_absence,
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
  /**
   * The budget this sweep would spend from, when the caller knows it.
   *
   * The refusal happens here rather than at the kernel because it has to happen **before** the first
   * submit: a sweep that discovers the quota is gone at run three has already spent two runs' worth of
   * a week it cannot get back.
   */
  readonly quota?: QuotaWindow;
}): Promise<SweepRecord> {
  const { definition, book, runner } = options;
  const refusal = comparisonRefusal(definition);
  if (refusal !== null) throw new Error(refusal);

  const plans = expand(definition);
  const limit = runLimit(definition, plans.length);
  if (options.quota !== undefined && definition.base.gpu) {
    const needed = limit * options.quota.hoursPerRun;
    const spent = quotaRefusal(options.quota, needed, `this sweep's ${limit} ${limit === 1 ? 'run' : 'runs'}`);
    if (spent !== null) throw new Error(spent);
  }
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
    const so_far = book.read(definition.id)?.runs ?? [];
    const boundary = await readBoundary(definition, so_far);
    book.setSequence(definition.id, boundary.state, boundary.absence);
    const measured = run.reason ?? `measured ${run.metric?.toFixed(4) ?? 'nothing'}`;
    report({
      kind: 'run-ended',
      attemptId,
      text: boundary.state === null ? measured : `${measured} · ${sequenceLine(boundary.state)}`,
    });

    const reason = stopReason(definition, [...so_far], boundary.state, index + 1, limit);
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

/**
 * The boundary as the runs so far leave it, and the sentence that says why there is none.
 *
 * Only pairs the runs themselves reported are counted: a run whose two arms finished no shared
 * episode contributes nothing rather than an assumption, and the reading says so by staying at
 * the whole interval instead of narrowing on evidence nobody produced. The arithmetic is the
 * sidecar's, so a failed read is a sentence on the record rather than a sweep that quietly runs
 * to its cap with no stopping rule at all.
 */
async function readBoundary(
  definition: SweepDefinition,
  runs: readonly SweepRun[],
): Promise<{ state: SequenceState | null; absence: string | null }> {
  if (!runs.some((run) => run.paired !== null)) return { state: null, absence: null };
  let wins = 0;
  let losses = 0;
  let ties = 0;
  for (const run of runs) {
    if (run.paired === null) continue;
    wins += run.paired.wins;
    losses += run.paired.losses;
    ties += run.paired.ties;
  }
  try {
    const state = await readSequence({ wins, losses, ties, budget: pairBudget(definition) });
    return { state, absence: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { state: null, absence: `the boundary could not be read: ${message}` };
  }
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
      probes: null,
      paired: null,
    };
  }

  try {
    const score = await options.runner.score(options.attemptId);
    const trial = trialReport(score.checkpoint);
    return {
      ...base,
      metric: metricOf(options.definition.metric, score, trial),
      reason: null,
      probes: trial.probes,
      paired: pairedOf(score),
    };
  } catch (error) {
    return { ...base, metric: null, reason: String((error as Error).message ?? error), probes: null, paired: null };
  }
}

/**
 * The paired episodes one run contributed, from the run's own two arms.
 *
 * A pair is one episode both arms finished: the checkpoint scored higher and it is a win, lower and
 * it is a loss, the same and it is a tie. Ties are kept as a count because the surface names them
 * and the boundary drops them — an episode both arms finished at the same coverage is a fact about
 * the run, not a fraction of a win. Arms that finished no shared episode answer null.
 */
function pairedOf(score: FitScore): SweepPairs | null {
  const shared = Math.min(score.learned.coverages.length, score.baseline.coverages.length);
  if (shared === 0) return null;
  let wins = 0;
  let losses = 0;
  let ties = 0;
  for (let episode = 0; episode < shared; episode += 1) {
    const learned = score.learned.coverages[episode]!;
    const baseline = score.baseline.coverages[episode]!;
    if (learned > baseline) wins += 1;
    else if (learned < baseline) losses += 1;
    else ties += 1;
  }
  return { wins, losses, ties };
}
