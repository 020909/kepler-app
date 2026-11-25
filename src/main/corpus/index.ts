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
import type { CorpusRow } from '../../shared/corpus.ts';

export interface CorpusSources {
  readonly book: AttemptBook;
  /** How many takes an attempt wrote, or a rejection whose message is the absence. */
  readonly takesOf?: (attemptId: string) => Promise<number>;
  /** The service an attempt ran on, when the record can say. */
  readonly serviceOf?: (record: AttemptRecord) => string;
  /** The lab folder read alongside the book, when one is open. */
  readonly index?: FossilIndexView | null;
  readonly limit?: number;
}

const LAB_NO_TAKES = 'read from a lab folder, which holds evaluations rather than take files';
const BOOK_NO_DATASET = 'the record names no dataset for an attempt it launched';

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
    rows.push({
      id: record.id,
      source: 'book',
      service: sources.serviceOf?.(record) ?? 'this machine',
      state: record.state,
      dataset: null,
      config: record.plan.configFile === '' ? null : path.basename(record.plan.configFile),
      configFile: record.plan.configFile === '' ? null : record.plan.configFile,
      checkpoint: null,
      recordedAt: record.recordedAt,
      note: record.note ?? BOOK_NO_DATASET,
      takes,
      takesAbsence,
      evaluations: 0,
      rate: null,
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
      });
    }
  }

  return rows.slice(0, limit);
}
