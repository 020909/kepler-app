/**
 * The audit, over a dataset on disk.
 *
 * It reads each episode's own chunk file through the same byte-range parquet reader
 * the episode table uses, so auditing a folder costs the two columns it needs rather
 * than the whole export.
 */
import path from 'node:path';
import type { AuditFlag, AuditKind, AuditReport, EpisodeFrames } from '../../shared/audit.ts';
import { chunkFileBase, episodesInFile, readDatasetIndex } from '../lerobot/index.ts';
import { hasColumn, parquetColumns, readParquetRows, toNumber } from '../lerobot/parquet.ts';
import { auditEpisode, checkDuplicateInitialStates } from './checks.ts';

const KINDS: readonly AuditKind[] = [
  'cadence',
  'skew',
  'joint-range',
  'joint-limit',
  'duplicate-initial-state',
  'resolution',
  'stall',
  'chunk-seam',
  'action-lag',
];

function column(rows: readonly Record<string, unknown>[], name: string): unknown[] {
  return rows.map((row) => row[name]);
}

function vector(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => toNumber(entry));
}

export interface AuditOptions {
  readonly root: string;
  /** How many episodes to read. Defaults to every episode in every data file, within the budget. */
  readonly episodes?: number;
  /**
   * How long the scan may keep starting work, in milliseconds. Defaults to ten seconds. The budget
   * is checked between files and between episodes, not inside one parquet read: this codebase reads
   * a file in one call, so one enormous chunk can run past it before the next check.
   */
  readonly budgetMs?: number;
  /**
   * The robot's declared travel, for the joint-limit check. A dataset does not carry one: the state
   * vector's order is the exporter's, and inventing a mapping from names would be worse than saying
   * nothing, so this is only supplied by a caller that holds the robot description.
   */
  readonly jointLimits?: {
    readonly lower: readonly number[];
    readonly upper: readonly number[];
  };
  /** Joint names in state-vector order, used only in the flag's sentence. */
  readonly jointNames?: readonly string[];
}

export async function auditDataset(options: AuditOptions): Promise<AuditReport> {
  const started = Date.now();
  const budget = options.budgetMs ?? 10_000;
  const index = await readDatasetIndex(options.root);
  /** The index already parsed `meta/info.json`; a second read here could only disagree with it. */
  const fps = typeof index.info.fps === 'number' ? index.info.fps : 0;

  const wanted = options.episodes ?? Number.POSITIVE_INFINITY;

  const episodes: EpisodeFrames[] = [];
  /**
   * Every data file, not the first one.
   *
   * This used to read `index.dataFiles.slice(0, 1)`, so a dataset big enough to spill into a second
   * chunk was audited on its first chunk and reported as complete. A v3 export of a few thousand
   * episodes is exactly that size, which is the size a lab brings.
   *
   * A bounded scan still reads only the rows it needs: the window is the first `remaining`
   * episodes' own range **inside this file**, because `datasetFrom` is a dataset-wide index and a
   * parquet read is positioned inside one file.
   */
  for (const relative of index.dataFiles) {
    if (episodes.length >= wanted || Date.now() - started > budget) break;
    const inFile = episodesInFile(index, relative);
    if (inFile.length === 0) continue;
    const remaining = Number.isFinite(wanted) ? Math.max(0, wanted - episodes.length) : inFile.length;
    const take = inFile.slice(0, remaining);
    if (take.length === 0) break;
    const base = chunkFileBase(index, relative);
    /** The window spans the episodes taken, in this file's own coordinates; the end is exclusive. */
    let first = Number.POSITIVE_INFINITY;
    let last = Number.NEGATIVE_INFINITY;
    for (const episode of take) {
      first = Math.min(first, episode.datasetFrom);
      last = Math.max(last, episode.datasetTo);
    }
    const rowWindow = { start: first - base, end: last - base };
    const file = path.join(options.root, relative);
    const columns = await parquetColumns(file);
    const wantedColumns = ['episode_index', 'frame_index', 'timestamp', 'observation.state', 'action'].filter(
      (name) => hasColumn(columns, name),
    );
    const rows = await readParquetRows(file, wantedColumns, rowWindow);
    const byEpisode = new Map<number, Record<string, unknown>[]>();
    for (const row of rows) {
      const episode = toNumber(row['episode_index']);
      const list = byEpisode.get(episode);
      if (list) list.push(row);
      else byEpisode.set(episode, [row]);
    }
    for (const [episode, episodeRows] of [...byEpisode.entries()].sort((a, b) => a[0] - b[0])) {
      if (episodes.length >= wanted || Date.now() - started > budget) break;
      episodes.push({
        episode,
        fps,
        timestamps: column(episodeRows, 'timestamp').map(toNumber),
        frameIndices: column(episodeRows, 'frame_index').map(toNumber),
        states: column(episodeRows, 'observation.state').map(vector),
        actions: column(episodeRows, 'action').map(vector),
        ...(options.jointNames === undefined ? {} : { jointNames: options.jointNames }),
        ...(options.jointLimits === undefined
          ? {}
          : {
              jointLimits: options.jointLimits.lower.map((lower, joint) => {
                const upper = options.jointLimits?.upper[joint];
                return upper === undefined ? null : { lower, upper };
              }),
            }),
      });
    }
    if (episodes.length >= wanted) break;
  }

  const flags: AuditFlag[] = [];
  for (const frames of episodes) flags.push(...auditEpisode(frames));
  flags.push(...checkDuplicateInitialStates(episodes));
  flags.sort((a, b) => (a.episode ?? -1) - (b.episode ?? -1) || (a.frame ?? -1) - (b.frame ?? -1) || a.kind.localeCompare(b.kind));

  const byKind = Object.fromEntries(KINDS.map((kind) => [kind, 0])) as Record<AuditKind, number>;
  for (const flag of flags) byKind[flag.kind] += 1;

  return {
    episodes: episodes.length,
    totalEpisodes: index.episodes.length,
    complete: episodes.length >= index.episodes.length,
    frames: episodes.reduce((total, frames) => total + frames.timestamps.length, 0),
    flags,
    byKind,
    elapsedMs: Date.now() - started,
  };
}

export { auditEpisode, checkDuplicateInitialStates } from './checks.ts';
