/**
 * The Inspect station's door (B5).
 *
 * Inspect used to be exported and rendered nowhere: a useful surface with no way in. This module
 * answers one episode's own facts — its delivered frame indices, the timestamps those frames arrived
 * at, which camera spans belong to it — in one pass over the data files, so a row in Data or a jump
 * link in Audit can open it with the episode already loaded.
 *
 * The indices and arrivals are the file's own. A dropped frame is a missing index, not a smooth line,
 * and a late frame is a longer step in the arrival list; the station draws both. Nothing is
 * synthesised, and a format that does not record frame indices says so rather than inventing a
 * consecutive list.
 */
import path from 'node:path';
import { readDatasetIndex, videoFilePath } from '../lerobot/index.ts';
import { hasColumn, parquetColumns, readParquetRows, toNumber } from '../lerobot/parquet.ts';

export interface InspectArrival {
  /** Median step between recorded timestamps, in milliseconds; null when there are under two. */
  readonly medianMs: number | null;
  /** 95th-percentile step, so one stall is visible beside the typical step. */
  readonly p95Ms: number | null;
  /** Steps over 1.5 nominal frame periods, counted the same way the quality check counts gaps. */
  readonly late: number;
}

export interface InspectCamera {
  readonly key: string;
  readonly file: string | null;
  readonly fromSeconds: number;
  readonly toSeconds: number;
}

export interface InspectEpisode {
  readonly root: string;
  readonly episode: number;
  readonly frames: number;
  readonly seconds: number;
  readonly nominalFps: number;
  /** Which reader this folder came from, so the door picks the media this format actually holds. */
  readonly codebaseVersion: string;
  /** The dataset's own global row indices for the episode, when the files record them. */
  readonly index: { readonly from: number; readonly to: number } | null;
  /** The episode's frame_index column, first and last, when the files record it. */
  readonly frameIndex: { readonly from: number; readonly to: number } | null;
  /** Every delivered frame index, in file order, so a dropped frame is a hole in this list. */
  readonly indices: readonly number[];
  /** Wall-clock arrival of each delivered frame in milliseconds, aligned with `indices`. */
  readonly arrivalsMs: readonly number[];
  readonly arrivals: InspectArrival;
  readonly cameras: readonly InspectCamera[];
  readonly sentence: string;
}

export interface InspectRow {
  readonly episode: number;
  readonly index: number | null;
  readonly frame: number | null;
  readonly timestamp: number;
}

function quantile(sorted: readonly number[], fraction: number): number | null {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * fraction))]!;
}

/**
 * The episode-local part of the answer, from rows already read. Exported so a test can prove that a
 * dropped frame survives into `indices` and that arrivals stay aligned with it.
 */
export function inspectFromRows(rows: readonly InspectRow[], frames: number, nominalFps: number): {
  readonly frames: number;
  readonly seconds: number;
  readonly indices: readonly number[];
  readonly arrivalsMs: readonly number[];
  readonly index: { from: number; to: number } | null;
  readonly frameIndex: { from: number; to: number } | null;
  readonly arrivals: InspectArrival;
} {
  const ordered = [...rows].sort((a, b) => (a.frame ?? a.index ?? 0) - (b.frame ?? b.index ?? 0));
  const frameValues = ordered.map((row) => row.frame).filter((value): value is number => value !== null);
  const indexValues = ordered.map((row) => row.index).filter((value): value is number => value !== null);
  const indices = frameValues.length > 0 ? frameValues : indexValues;
  const timestamps = ordered.map((row) => row.timestamp * 1000);
  const steps: number[] = [];
  for (let i = 1; i < timestamps.length; i += 1) steps.push(Math.max(0, timestamps[i]! - timestamps[i - 1]!));
  steps.sort((a, b) => a - b);
  const late = nominalFps > 0 ? steps.filter((ms) => ms / 1000 > Math.max(1.5 / nominalFps, 0.05)).length : 0;
  const count = frames > 0 ? frames : ordered.length;
  return {
    frames: count,
    seconds: nominalFps > 0 ? count / nominalFps : 0,
    indices,
    arrivalsMs: timestamps,
    index: indexValues.length === 0 ? null : { from: Math.min(...indexValues), to: Math.max(...indexValues) },
    frameIndex: frameValues.length === 0 ? null : { from: Math.min(...frameValues), to: Math.max(...frameValues) },
    arrivals: { medianMs: quantile(steps, 0.5), p95Ms: quantile(steps, 0.95), late },
  };
}

/** Every row of one episode, across the data files, with the index columns the files actually have. */
async function episodeRows(root: string, episode: number): Promise<InspectRow[]> {
  const layout = await readDatasetIndex(root);
  const rows: InspectRow[] = [];
  for (const file of layout.dataFiles) {
    const available = await parquetColumns(path.join(root, file));
    const read = ['episode_index', 'timestamp', 'index', 'frame_index'].filter((column) => hasColumn(available, column));
    if (!read.includes('episode_index') || !read.includes('timestamp')) continue;
    for (const row of await readParquetRows(path.join(root, file), read)) {
      if (toNumber(row['episode_index']) !== episode) continue;
      rows.push({
        episode,
        index: read.includes('index') ? toNumber(row['index']) : null,
        frame: read.includes('frame_index') ? toNumber(row['frame_index']) : null,
        timestamp: toNumber(row['timestamp']),
      });
    }
  }
  return rows;
}

export async function inspectEpisode(root: string, episode: number, budgetMs = 15_000): Promise<InspectEpisode> {
  if (!Number.isInteger(episode) || episode < 0) throw new Error('Inspect needs an episode number, which is a whole number from zero.');
  const started = Date.now();
  const layout = await readDatasetIndex(root);
  const entry = layout.episodes.find((candidate) => candidate.index === episode);
  if (entry === undefined) throw new Error(`Kepler read ${root} and found no episode ${String(episode)} in it.`);
  const fps = typeof layout.info.fps === 'number' && layout.info.fps > 0 ? layout.info.fps : 0;
  const rows = Date.now() - started > budgetMs ? [] : await episodeRows(root, episode);
  if (rows.length === 0) throw new Error(`Episode ${String(episode)} is declared in ${root} but its rows were not read within the time budget.`);
  const core = inspectFromRows(rows, entry.length, fps);
  const cameras = layout.info.videoKeys.map((key) => {
    const span = entry.videos[key];
    return {
      key,
      file: videoFilePath(layout.info, key, entry),
      fromSeconds: span?.fromTimestamp ?? 0,
      toSeconds: span?.toTimestamp ?? 0,
    };
  });
  const indicesNote = core.frameIndex !== null ? '' : ' The files record no frame_index column, so the global row index is used.';
  return {
    root,
    episode,
    ...core,
    nominalFps: fps,
    /** The station draws a LeRobot span from this reader; the raw meta version is v3.0. */
    codebaseVersion: `lerobot-${layout.info.codebaseVersion.replace(/\.0$/, '')}`,
    cameras,
    sentence: `Episode ${String(episode)}: ${String(core.frames)} frames over ${core.seconds.toFixed(1)} s at ${fps === 0 ? 'an unstated frame rate' : `${String(fps)} fps`}; ${
      core.arrivals.late === 0 ? 'every frame arrived on time' : `${String(core.arrivals.late)} frame step${core.arrivals.late === 1 ? '' : 's'} ran late`
    }, and ${String(cameras.length)} camera${cameras.length === 1 ? '' : 's'} ${cameras.length === 1 ? 'is' : 'are'} declared.${indicesNote}`,
  };
}
