/**
 * Scoring a discriminating query against a dataset's own frames and an evaluation's own outcomes.
 *
 * The columns are measured, not described: an episode's length comes from the dataset index, and a
 * per-frame column's episode value is the mean of its absolute readings over the rows the episode
 * claims in its data chunk. Nothing here reads a summary and calls it a measurement.
 *
 * The two unknowns stay apart. An episode whose column could not be read has no `matched`, and an
 * episode nobody evaluated has no `failed`; both are `null` and neither is written as `false`,
 * because a filter that counted absences as failures would report a corpus it never saw.
 */
import path from 'node:path';
import { chunkFileBase, dataFilePath, readDatasetIndex } from '../lerobot/index.ts';
import { parquetColumns, readParquetRows } from '../lerobot/parquet.ts';
import { readRolloutOutcomes, type RolloutRead } from '../fossil/rollouts.ts';
import { rowsFor, satisfies, thresholdOf, type Measurement, type QueryDraft } from '../../shared/query.ts';
import type { CorpusRow } from '../../shared/discriminate.ts';

export interface ScoreRequest {
  /** The dataset folder whose episodes are the population. */
  readonly root: string;
  /** The evaluation whose per-episode outcomes are the other half of every row. */
  readonly evaluation: string;
  readonly draft: QueryDraft;
}

export interface QueryScore {
  readonly rows: readonly CorpusRow[];
  /** Episodes the index holds, so a surface can say "12 of 377" rather than "12". */
  readonly episodes: number;
  /** Episodes whose column was measured, and how many could not be. */
  readonly measured: number;
  readonly unmeasured: number;
  readonly outcomes: RolloutRead;
}

/** The mean of a row's absolute numbers, for a per-frame column like `action`. */
function absMean(row: Record<string, unknown>): number {
  const values: number[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === 'number') {
      values.push(Math.abs(value));
      return;
    }
    if (typeof value === 'bigint') {
      values.push(Math.abs(Number(value)));
      return;
    }
    if (Array.isArray(value)) {
      for (const entry of value) walk(entry);
      return;
    }
    if (value !== null && typeof value === 'object') {
      for (const entry of Object.values(value as Record<string, unknown>)) walk(entry);
    }
  };
  walk(row);
  if (values.length === 0) return Number.NaN;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * The measurements a draft asks for, one per episode the dataset declares.
 *
 * A per-frame column is read inside the row window the episode claims rather than by filtering the
 * whole chunk, because the episodes are contiguous ranges of one file and a scan per episode over
 * the whole chunk is 377 reads of the same bytes.
 */
export async function measureEpisodes(root: string, draft: QueryDraft): Promise<readonly Measurement[]> {
  const index = await readDatasetIndex(root);
  if (draft.column === 'episode_length') {
    return index.episodes.map((episode) => ({ episode: episode.index, value: episode.length }));
  }

  const field = draft.column === 'action.magnitude' ? 'action' : null;
  if (field === null) {
    return index.episodes.map((episode) => ({ episode: episode.index, value: null }));
  }

  const measurements: Measurement[] = [];
  const known = new Map<string, boolean>();
  for (const episode of index.episodes) {
    // Resolved against the dataset's own root: the template the info carries is relative to it, and
    // a relative path would fail to open and read as "unmeasured" rather than as a bug.
    const relative = dataFilePath(index.info, episode.dataChunk, episode.dataFile);
    const file = path.resolve(root, relative);
    if (!known.has(file)) known.set(file, await parquetColumns(file).then((columns) => columns.has(field) || [...columns].some((name) => name.startsWith(`${field}/`))).catch(() => false));
    if (known.get(file) !== true) {
      measurements.push({ episode: episode.index, value: null });
      continue;
    }
    /**
     * Inside this file, not across the dataset, and the end is exclusive: `datasetTo` is already
     * one past the last frame, so `+ 1` read the next episode's first row into this mean.
     */
    const base = chunkFileBase(index, relative);
    const rows = await readParquetRows(file, [field], { start: episode.datasetFrom - base, end: episode.datasetTo - base }).catch(
      () => [] as Record<string, unknown>[],
    );
    if (rows.length === 0) {
      measurements.push({ episode: episode.index, value: null });
      continue;
    }
    const means = rows.map((row) => absMean(row)).filter((value) => Number.isFinite(value));
    measurements.push({
      episode: episode.index,
      value: means.length === 0 ? null : means.reduce((sum, value) => sum + value, 0) / means.length,
    });
  }
  return measurements;
}

/**
 * The rows a query produces, and the truth about what could not be read.
 *
 * A draft that cannot be evaluated is a refusal here rather than a corpus of nulls, because a bar
 * that renders "0 of 0 separated" over a condition nothing measured is worse than a sentence.
 */
export async function scoreQuery(
  request: ScoreRequest,
  measure: (root: string, draft: QueryDraft) => Promise<readonly Measurement[]> = measureEpisodes,
): Promise<QueryScore> {
  if (thresholdOf(request.draft) === null) {
    throw new Error(
      `the condition names no number, so there is nothing to compare: ${JSON.stringify(request.draft.value)} is not a threshold`,
    );
  }
  const measurements = await measure(request.root, request.draft);
  const outcomes = await readRolloutOutcomes(request.root, request.evaluation);
  if (outcomes.refusal !== null) throw new Error(outcomes.refusal);
  const rows = rowsFor(measurements, outcomes.failed, request.draft);
  const measured = measurements.filter((measurement) => measurement.value !== null).length;
  return {
    rows,
    episodes: measurements.length,
    measured,
    unmeasured: measurements.length - measured,
    outcomes,
  };
}

/** The sentence a surface prints above the numbers: what was measured, and what could not be. */
export function scoreLine(score: QueryScore, draft: QueryDraft): string {
  const written = `${score.measured} of ${score.episodes} episodes measured ${draft.column}`;
  const unmeasured =
    score.unmeasured === 0
      ? 'none unmeasured'
      : `${score.unmeasured} unmeasured, and counted as unknown rather than as outside the filter`;
  return `${written} · ${score.rows.filter((row) => row.matched === true).length} inside the filter · ${unmeasured}`;
}

/** Whether a row's measurement satisfies the draft, for a test that wants the same comparison. */
export function rowSatisfies(draft: QueryDraft, value: number): boolean {
  return satisfies(draft, value);
}
