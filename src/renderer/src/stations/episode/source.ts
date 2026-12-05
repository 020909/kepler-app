import type { DatasetIndex, Episode } from '../../../../shared/lerobot';

/**
 * What the episode table is a view of.
 *
 * The reader owns the dataset: `src/main/lerobot` produces a `DatasetIndex` and
 * nothing here opens a file or re reads a format. This module is the projection
 * from that index into the seven columns the table shows, and the two orders the
 * metadata alone can justify.
 *
 * A column the index does not carry is `null` and renders as `unknown`, because
 * a faded blank reads as zero to everybody who glances at it (spec 6.10).
 */

export interface EpisodeRow {
  /** The dataset's own episode index. */
  readonly index: number;
  /** The instruction the episode was recorded against, or null when it names none. */
  readonly task: string | null;
  /** Length in frames. */
  readonly length: number;
  /** The verdict an evaluation scored, or null when nothing has scored this row. */
  readonly success: boolean | null;
  /** Video streams; null for a recording, whose cameras live in its own topics or arrays (shown beside the plot). */
  readonly cameras: number | null;
  /** The digest of the episode's decoded initial state, once the ingest has hashed it. */
  readonly initialState: string | null;
  /** The dataset revision this row was read from, when the reader knows it. */
  readonly revision: string | null;
  /** The ledger's judgement on this take — kept, rejected and why — or null when nobody judged it. */
  readonly judgement: string | null;
}

/**
 * The three orders this build can justify.
 *
 * `index` and `length` come from the metadata alone. `evidence` comes from an evaluation: the
 * episodes it marked failed, first, in the order the evaluation scored them. It is not a guess
 * dressed as a sort — an episode nobody scored is not flagged, and the header says which evaluation
 * the ordering came from so the claim has a scope.
 */
export type EpisodeOrder = 'index' | 'length' | 'evidence';

const NONE: ReadonlySet<number> = new Set();

function camerasOf(index: DatasetIndex, episode: Episode): number | null {
  if (['mcap', 'hdf5', 'rlds', 'zarr', 'lerobot-v2'].includes(index.info.codebaseVersion)) return null;
  const inEpisode = Object.keys(episode.videos).length;
  return inEpisode > 0 ? inEpisode : index.info.videoKeys.length;
}

/**
 * The rows the table shows. Nothing is scored yet and nothing is hashed yet, so
 * the success flag and the initial state are absent on every row rather than
 * invented: the evaluation fills the first and the ingest's hashing fills the
 * second.
 */
export function rowsFrom(
  index: DatasetIndex,
  revision: string | null = null,
): readonly EpisodeRow[] {
  return index.episodes.map((episode) => ({
    index: episode.index,
    task: episode.tasks[0] ?? null,
    length: episode.length,
    success: null,
    cameras: camerasOf(index, episode),
    initialState: null,
    revision,
    judgement: null,
  }));
}

export function orderEpisodes(
  rows: readonly EpisodeRow[],
  order: EpisodeOrder,
  failed: ReadonlySet<number> = NONE,
): readonly EpisodeRow[] {
  if (order === 'index') {
    return rows;
  }
  if (order === 'evidence') {
    // Failed episodes first, and within each group the dataset's own order: the sort is stable, so
    // a re sort never shuffles the episodes a person was just looking at.
    return [...rows].sort((left, right) => {
      const leftFailed = failed.has(left.index);
      const rightFailed = failed.has(right.index);
      return leftFailed === rightFailed ? 0 : rightFailed ? 1 : -1;
    });
  }
  // Longest first. The sort is stable, so equal lengths keep index order.
  return [...rows].sort((a, b) => b.length - a.length);
}

/** Where an episode sits in an ordered list, or -1 when it is not in it. */
export function positionOf(rows: readonly EpisodeRow[], episodeIndex: number): number {
  return rows.findIndex((row) => row.index === episodeIndex);
}

/** A whole episode's duration from its frame count, in seconds. */
export function secondsOf(frames: number, fps: number): number {
  return fps > 0 ? frames / fps : 0;
}

/** A revision or a digest, shortened for a column, and `null` when there is none. */
export function shortDigest(value: string | null, length = 12): string | null {
  if (value === null) {
    return null;
  }
  const body = value.startsWith('b3:') ? value.slice(3) : value;
  return body.slice(0, length);
}

/** One formatter, built once: `toLocaleString` per call allocates and GC pauses show up in a frame. */
const COUNT_FORMAT = new Intl.NumberFormat('en-US');

/** `1,693`, with the separator the interface uses everywhere. */
export function formatCount(value: number): string {
  return COUNT_FORMAT.format(value);
}

/** `7.6 h` for a dataset, `21.4 s` for an episode. */
export function formatDuration(seconds: number): string {
  if (seconds >= 3600) {
    return `${(seconds / 3600).toFixed(1)} h`;
  }
  if (seconds >= 60) {
    const minutes = Math.floor(seconds / 60);
    const rest = Math.round(seconds - minutes * 60);
    return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
  }
  return `${seconds.toFixed(1)} s`;
}
