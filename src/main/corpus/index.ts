/**
 * Reading the corpus: everything this machine recorded, in one table.
 *
 * Two sources, and they are different records rather than two views of one: the book holds the
 * attempts this application launched, and a lab folder holds the trainings and evaluations that
 * were run before Kepler existed. A row says which one it is, because a person deciding what to
 * trust needs to know whether the number came from a process we watched or a folder we read.
 *
 * Nothing here is inferred. A field one record does not carry stays null and the surface names the
 * absence; a takes folder that is gone becomes a sentence rather than a zero; a rate exists only
 * where evaluations actually scored.
 */
import path from 'node:path';
import { wilson } from '../../shared/stats.ts';
import type { AttemptRecord } from '../../shared/attempt.ts';
import type { FossilIndexView } from '../../shared/fossil.ts';
import type { AttemptBook } from '../attempts/index.ts';
import { composeConfig } from '../config/index.ts';
import type { RigRecord } from '../../shared/rig.ts';
import type { CorpusRow } from '../../shared/corpus.ts';

export interface CorpusSources {
  readonly book: AttemptBook;
  /** How many takes an attempt wrote, or a rejection whose message is the absence. */
  readonly takesOf?: (attemptId: string) => Promise<number>;
  /** The service an attempt ran on, when the record can say. */
  readonly serviceOf?: (record: AttemptRecord) => string;
  /** The lab folder read alongside the book, when one is open. */
  readonly index?: FossilIndexView | null;
  /** The rig files this application wrote, by attempt id. */
  readonly rigs?: ReadonlyMap<string, RigRecord>;
  /** Where an attempt's checkpoint is, when its folder holds one. */
  readonly checkpointOf?: (record: AttemptRecord) => Promise<string | null>;
  readonly limit?: number;
}

const NO_RIG = 'no rig was written for this attempt, so nothing is recorded about the machine it ran on';

/**
 * The dataset a launched attempt read, composed from the config it actually ran.
 *
 * A run's own config is the only place a launched attempt names a dataset, and it names it in one
 * of three shapes depending on the policy family. The first two keys are the launcher's own and
 * the third is what a Hydra config uses; a config that names none of them answers null, and the
 * row says the record cannot say rather than guessing from a path.
 */
async function datasetOf(record: AttemptRecord): Promise<string | null> {
  /** The command's own `--env` first: it says what ran, where a config only says what was available. */
  if (record.uses.dataset !== null) return record.uses.dataset;
  if (record.plan.configFile === '') return null;
  const composed = await composeConfig({ file: record.plan.configFile }).catch(() => null);
  if (composed === null) return null;
  const wanted = ['dataset.repo_id', 'dataset_repo_id', 'dataset.dataset_path', 'dataset_path'];
  for (const key of wanted) {
    const entry = composed.entries.find((candidate) => candidate.path === key);
    if (entry !== undefined && entry.resolvedValue !== null && entry.resolvedValue !== '') return entry.resolvedValue;
  }
  return null;
}

const LAB_NO_TAKES = 'read from a lab folder, which holds evaluations rather than take files';

/** One line per attempt, book first and newest, then the lab's, newest first. */
export async function readCorpus(sources: CorpusSources): Promise<readonly CorpusRow[]> {
  const limit = sources.limit ?? 200;
  const rows: CorpusRow[] = [];

  for (const record of sources.book.list(limit)) {
    let takes: number | null = null;
    let takesAbsence: string | null = null;
    if (typeof sources.takesOf === 'function') {
      try {
        takes = await sources.takesOf(record.id);
      } catch (error) {
        // A folder that is gone is a fact about a disk, not a run that produced nothing.
        takesAbsence = error instanceof Error ? error.message : String(error);
      }
    } else {
      takesAbsence = 'this build exposes no take reader, so the folder was not read';
    }
    const dataset = await datasetOf(record);
    /** The checkpoint the command names first: it is what ran, where a folder is what happens to exist. */
    const checkpoint =
      record.uses.checkpoint ??
      (sources.checkpointOf === undefined ? null : await sources.checkpointOf(record).catch(() => null));
    const rig = sources.rigs?.get(record.id) ?? null;
    rows.push({
      id: record.id,
      source: 'book',
      service: sources.serviceOf?.(record) ?? 'this machine',
      state: record.state,
      dataset,
      config: record.plan.configFile === '' ? null : path.basename(record.plan.configFile),
      configFile: record.plan.configFile === '' ? null : record.plan.configFile,
      checkpoint,
      recordedAt: record.recordedAt,
      note:
        record.note ??
        (dataset === null ? 'its config names no dataset this build can resolve' : `read ${dataset}`),
      takes,
      takesAbsence,
      evaluations: 0,
      rate: null,
      rig,
      rigAbsence: rig === null ? NO_RIG : null,
    });
  }

  const index = sources.index ?? null;
  if (index !== null) {
    for (const attempt of index.attempts) {
      const scored = index.evaluations.filter((evaluation) => evaluation.attemptId === attempt.id);
      const rollouts = scored.reduce((total, evaluation) => total + evaluation.rollouts, 0);
      const successes = scored.reduce((total, evaluation) => total + evaluation.successes, 0);
      rows.push({
        id: `#${attempt.id}`,
        source: 'fossil',
        service: 'lab',
        state: scored.length === 0 ? 'unevaluated' : 'evaluated',
        dataset: attempt.config?.datasetRepo ?? null,
        config: attempt.file === '' ? null : path.basename(attempt.file),
        configFile: attempt.file === '' ? null : attempt.file,
        // The record names no weights for an evaluation; see FossilEvaluation for the search that
        // established it. A null here is the truth, not a gap in this reader.
        checkpoint: null,
        recordedAt: attempt.startedAtMs === null ? null : new Date(attempt.startedAtMs).toISOString(),
        note:
          scored.length === 0
            ? 'this training was never evaluated, so it has a folder and no number'
            : `${scored.length} ${scored.length === 1 ? 'evaluation' : 'evaluations'} scored it`,
        takes: null,
        takesAbsence: LAB_NO_TAKES,
        evaluations: scored.length,
        rate: rollouts === 0 ? null : wilson(successes, rollouts),
        rig: null,
        // A folder read from disk carries no machine: LeRobot writes the dataset's name and the
        // policy's config, and never the host it trained on.
        rigAbsence: 'read from a lab folder, which names no machine',
      });
    }
  }

  return rows.slice(0, limit);
}
