/**
 * One SQLite index over a lab's own history.
 *
 * The index is rebuilt rather than patched, because a fossil directory is what it
 * is and a half updated index would be worse than a fresh one. Every file it read
 * is recorded with its hash and its size, so the claim writer can later prove that
 * the fossils a claim was built from have not moved underneath it.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import type {
  FossilAttempt,
  FossilEvaluation,
  FossilFile,
  FossilIngest,
  FossilNote,
  TrainConfigSummary,
} from '../../shared/fossil.ts';
import { compareStamps, findFossils, readFossil, readJobStamp, summariseEvalInfo, summariseTrainConfig } from './read.ts';

const SCHEMA = `
DROP TABLE IF EXISTS rollout;
DROP TABLE IF EXISTS evaluation;
DROP TABLE IF EXISTS attempt;
DROP TABLE IF EXISTS file;

CREATE TABLE file (
  path TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  size INTEGER NOT NULL,
  mtime_ms INTEGER NOT NULL,
  hash TEXT NOT NULL,
  status TEXT NOT NULL,
  note TEXT
);

CREATE TABLE attempt (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,
  job TEXT NOT NULL,
  path TEXT NOT NULL,
  stamp TEXT,
  started_at_ms INTEGER,
  clock_source TEXT NOT NULL,
  ord INTEGER NOT NULL,
  dataset_repo TEXT,
  dataset_revision TEXT,
  policy_type TEXT,
  batch_size INTEGER,
  steps INTEGER,
  seed INTEGER,
  resume INTEGER,
  eval_freq INTEGER,
  output_dir TEXT,
  config_file TEXT,
  clock_disorder INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE evaluation (
  id INTEGER PRIMARY KEY,
  attempt_id INTEGER NOT NULL REFERENCES attempt(id),
  file TEXT NOT NULL,
  rollouts INTEGER NOT NULL,
  successes INTEGER NOT NULL,
  rate REAL NOT NULL,
  seed_min INTEGER,
  seed_max INTEGER,
  seeds_contiguous INTEGER NOT NULL,
  checkpoint_id TEXT,
  eval_seconds REAL,
  stated_rate REAL
);

CREATE TABLE rollout (
  evaluation_id INTEGER NOT NULL REFERENCES evaluation(id),
  episode_ix INTEGER NOT NULL,
  seed INTEGER NOT NULL,
  success INTEGER NOT NULL,
  sum_reward REAL,
  max_reward REAL
);

CREATE INDEX rollout_by_evaluation ON rollout (evaluation_id, episode_ix);
`;

interface AttemptDraft {
  kind: 'train' | 'eval';
  job: string;
  path: string;
  stamp: string | null;
  atMs: number | null;
  directory: string;
  mtimeMs: number;
  configFile: string | null;
  config: TrainConfigSummary | null;
  evalFile: string | null;
  evalRaw: unknown | null;
}

export interface IngestOptions {
  readonly root: string;
  /** Where to write the index. Defaults to <root>/../kepler-fossils.db. */
  readonly indexFile?: string;
}

function directoryOf(relativePath: string): string {
  const parts = relativePath.split('/');
  parts.pop();
  return parts.join('/');
}

export async function ingestFossils(options: IngestOptions): Promise<FossilIngest> {
  const started = Date.now();
  const root = path.resolve(options.root);
  const indexFile = options.indexFile ?? path.join(path.dirname(root), 'kepler-fossils.db');

  const notes: FossilNote[] = [];
  const files: FossilFile[] = [];
  const drafts = new Map<string, AttemptDraft>();

  const found = await findFossils(root);
  if (found.length === 0) {
    notes.push({
      severity: 'info',
      subject: root,
      message: 'there is no train_config.json and no eval_info.json under this folder, which is a folder with no history in it rather than an error',
    });
  }

  for (const file of found) {
    const parsed = await readFossil<unknown>(file.absolutePath);
    files.push({
      path: file.relativePath,
      kind: file.kind,
      size: parsed.size,
      mtimeMs: parsed.mtimeMs,
      hash: parsed.hash,
      status: parsed.status,
      note: parsed.note,
    });

    if (parsed.status !== 'read') {
      notes.push({
        severity: parsed.status === 'partial' ? 'warn' : 'refused',
        subject: file.relativePath,
        message: parsed.note ?? 'the file could not be read',
      });
      continue;
    }

    const directory = directoryOf(file.relativePath);
    const jobName = path.basename(directory) || path.basename(root);
    const job = readJobStamp(file.relativePath, jobName);
    const existing = drafts.get(directory);
    const draft: AttemptDraft =
      existing ??
      {
        kind: file.kind,
        job: job.job,
        path: directory,
        stamp: job.stamp,
        atMs: job.atMs,
        directory,
        mtimeMs: parsed.mtimeMs,
        configFile: null,
        config: null,
        evalFile: null,
        evalRaw: null,
      };
    if (file.kind === 'train') {
      draft.configFile = file.relativePath;
      draft.config = summariseTrainConfig(parsed.value);
      draft.kind = 'train';
    } else {
      draft.evalFile = file.relativePath;
      draft.evalRaw = parsed.value;
    }
    drafts.set(directory, draft);
  }

  const ordered = [...drafts.values()].sort(
    (a, b) => compareStamps(a, b) || a.mtimeMs - b.mtimeMs,
  );

  /**
   * The launcher writes an evaluation directory beside the training job it belongs
   * to, and that directory never carries the config itself. So an evaluation
   * inherits the dataset identity of the most recent training attempt with the same
   * job name, which is the only record of the task set both were scored on.
   */
  const datasetByJob = new Map<string, TrainConfigSummary>();
  for (const draft of ordered) {
    if (draft.kind === 'train' && draft.config !== null) {
      datasetByJob.set(draft.job, draft.config);
    } else if (draft.kind === 'eval' && draft.config === null) {
      const inherited = datasetByJob.get(draft.job);
      if (inherited && inherited.datasetRepo !== null && inherited.datasetRevision !== null) {
        draft.config = inherited;
      }
    }
  }

  /**
   * A clock that moved backwards shows up as two attempts whose directory names
   * order one way and whose file times order the other. The directory name wins,
   * because it is what the lab's launcher wrote, and the disagreement is recorded
   * rather than resolved silently.
   */
  const disordered = new Set<string>();
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1]!;
    const current = ordered[index]!;
    if (previous.stamp !== null && current.stamp !== null && current.mtimeMs < previous.mtimeMs - 1000) {
      disordered.add(previous.directory);
      disordered.add(current.directory);
      notes.push({
        severity: 'warn',
        subject: `${previous.path} and ${current.path}`,
        message: `the directory names put ${current.path} after ${previous.path}, and the file times put it earlier, so this machine's clock moved backwards between the two attempts`,
      });
    }
  }

  await mkdir(path.dirname(indexFile), { recursive: true });
  const db = new Database(indexFile);
  let attempts: FossilAttempt[] = [];
  let evaluations: FossilEvaluation[] = [];
  try {
    db.exec(SCHEMA);
    const insertFile = db.prepare(
      'INSERT OR REPLACE INTO file (path, kind, size, mtime_ms, hash, status, note) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    const insertAttempt = db.prepare(`INSERT INTO attempt
      (kind, job, path, stamp, started_at_ms, clock_source, ord, dataset_repo, dataset_revision, policy_type,
       batch_size, steps, seed, resume, eval_freq, output_dir, config_file, clock_disorder)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insertEvaluation = db.prepare(`INSERT INTO evaluation
      (attempt_id, file, rollouts, successes, rate, seed_min, seed_max, seeds_contiguous, eval_seconds,
       stated_rate, checkpoint_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insertRollout = db.prepare(
      'INSERT INTO rollout (evaluation_id, episode_ix, seed, success, sum_reward, max_reward) VALUES (?, ?, ?, ?, ?, ?)',
    );

    const write = db.transaction(() => {
      for (const file of files) {
        insertFile.run(file.path, file.kind, file.size, Math.round(file.mtimeMs), file.hash, file.status, file.note);
      }
      ordered.forEach((draft, index) => {
        const config = draft.config;
        const result = insertAttempt.run(
          draft.kind,
          draft.job,
          draft.path,
          draft.stamp,
          draft.atMs,
          draft.stamp === null ? 'file-time' : 'directory-name',
          index,
          config?.datasetRepo ?? null,
          config?.datasetRevision ?? null,
          config?.policyType ?? null,
          config?.batchSize ?? null,
          config?.steps ?? null,
          config?.seed ?? null,
          config?.resume === null || config?.resume === undefined ? null : config.resume ? 1 : 0,
          config?.evalFreq ?? null,
          config?.outputDir ?? null,
          draft.configFile,
          disordered.has(draft.directory) ? 1 : 0,
        );
        const attemptId = Number(result.lastInsertRowid);

        const evaluation = draft.evalRaw === null ? null : summariseEvalInfo(draft.evalRaw);
        if (draft.evalFile !== null && evaluation === null) {
          notes.push({
            severity: 'refused',
            subject: draft.evalFile,
            message: 'the evaluation has no per_episode list, so no rollout can be counted from it',
          });
        }
        if (evaluation) {
          const inserted = insertEvaluation.run(
            attemptId,
            draft.evalFile,
            evaluation.rollouts,
            evaluation.successes,
            evaluation.rate,
            evaluation.seedMin,
            evaluation.seedMax,
            evaluation.seedsContiguous ? 1 : 0,
            evaluation.evalSeconds,
            evaluation.statedRate,
            // Nothing in a LeRobot evaluation names the weights it scored; see the
            // FossilEvaluation type for the search that established it.
            null,
          );
          const evaluationId = Number(inserted.lastInsertRowid);
          for (const rollout of evaluation.perEpisode) {
            insertRollout.run(
              evaluationId,
              rollout.episodeIx,
              Number.isFinite(rollout.seed) ? rollout.seed : -1,
              rollout.success ? 1 : 0,
              Number.isFinite(rollout.sumReward) ? rollout.sumReward : null,
              Number.isFinite(rollout.maxReward) ? rollout.maxReward : null,
            );
          }
          if (evaluation.statedRate !== null && Math.abs(evaluation.statedRate - evaluation.rate) > 0.05) {
            notes.push({
              severity: 'warn',
              subject: draft.evalFile ?? String(attemptId),
              message: `the file states ${evaluation.statedRate} percent and its own rollouts give ${evaluation.rate} percent`,
            });
          }
          if (!evaluation.seedsContiguous && evaluation.rollouts > 1) {
            notes.push({
              severity: 'warn',
              subject: draft.evalFile ?? String(attemptId),
              message: `the seeds are not one contiguous range: ${evaluation.seedMin} to ${evaluation.seedMax} over ${evaluation.rollouts} rollouts`,
            });
          }
        }
      });
    });
    write();

    attempts = db
      .prepare('SELECT * FROM attempt ORDER BY ord')
      .all()
      .map((row) => mapAttempt(row as Record<string, unknown>));
    evaluations = db
      .prepare('SELECT * FROM evaluation ORDER BY id')
      .all()
      .map((row) => mapEvaluation(row as Record<string, unknown>));
  } finally {
    db.close();
  }

  return {
    root,
    indexFile,
    files,
    attempts,
    evaluations,
    notes,
    totals: {
      attempts: attempts.length,
      evaluations: evaluations.length,
      rollouts: evaluations.reduce((sum, evaluation) => sum + evaluation.rollouts, 0),
    },
    ms: Date.now() - started,
  };
}

function mapAttempt(row: Record<string, unknown>): FossilAttempt {
  return {
    id: Number(row['id']),
    kind: row['kind'] === 'train' ? 'train' : 'eval',
    job: String(row['job']),
    path: String(row['path']),
    stamp: row['stamp'] === null ? null : String(row['stamp']),
    startedAtMs: row['started_at_ms'] === null ? null : Number(row['started_at_ms']),
    clockSource: String(row['clock_source']) as FossilAttempt['clockSource'],
    order: Number(row['ord']),
    file: String(row['config_file'] ?? ''),
    config: {
      datasetRepo: nullableString(row['dataset_repo']),
      datasetRevision: nullableString(row['dataset_revision']),
      policyType: nullableString(row['policy_type']),
      batchSize: nullableNumber(row['batch_size']),
      steps: nullableNumber(row['steps']),
      seed: nullableNumber(row['seed']),
      resume: row['resume'] === null ? null : Number(row['resume']) === 1,
      evalFreq: nullableNumber(row['eval_freq']),
      outputDir: nullableString(row['output_dir']),
      jobName: null,
    },
  };
}

function mapEvaluation(row: Record<string, unknown>): FossilEvaluation {
  return {
    id: Number(row['id']),
    attemptId: Number(row['attempt_id']),
    file: String(row['file']),
    rollouts: Number(row['rollouts']),
    successes: Number(row['successes']),
    rate: Number(row['rate']),
    seedMin: nullableNumber(row['seed_min']),
    seedMax: nullableNumber(row['seed_max']),
    seedsContiguous: Number(row['seeds_contiguous']) === 1,
    checkpointId: nullableString(row['checkpoint_id']),
    evalSeconds: nullableNumber(row['eval_seconds']),
    statedRate: nullableNumber(row['stated_rate']),
  };
}

function nullableNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

function nullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}
