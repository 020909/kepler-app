/**
 * The Inspect station's door (B5).
 *
 * Inspect used to be exported and rendered nowhere: a useful surface with no way in. This module
 * answers one episode's own facts — its frame indices, how punctually frames arrived, and which
 * camera spans belong to it — so a row in Data or a jump link in Audit can open it with the episode
 * already loaded. It reads only what the dataset declares; nothing is inferred or simulated.
 */
import path from 'node:path';
import { readDatasetIndex, videoFilePath } from '../lerobot/index.ts';
import { hasColumn, parquetColumns, readParquetRows, toNumber } from '../lerobot/parquet.ts';
import { readEpisodeSignals } from '../data/quality.ts';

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
  /** The dataset's own global row indices for the episode, when the files record them. */
  readonly index: { readonly from: number; readonly to: number } | null;
  /** The episode's frame_index column, first and last, when the files record it. */
  readonly frameIndex: { readonly from: number; readonly to: number } | null;
  readonly arrivals: InspectArrival;
  readonly cameras: readonly InspectCamera[];
  readonly sentence: string;
}

function quantile(sorted: readonly number[], fraction: number): number | null {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * fraction))]!;
}

/** Read the extra index columns for one episode without keeping the whole file in memory. */
async function indexColumns(root: string, episode: number): Promise<{ index: { from: number; to: number } | null; frameIndex: { from: number; to: number } | null }> {
  const layout = await readDatasetIndex(root);
  const columns = new Set<string>();
  for (const file of layout.dataFiles) {
    for (const column of await parquetColumns(path.join(root, file))) columns.add(column);
  }
  const wanted = ['episode_index', 'index', 'frame_index'].filter((column) => columns.has(column));
  if (!wanted.includes('episode_index')) return { index: null, frameIndex: null };
  let index: { from: number; to: number } | null = null;
  let frameIndex: { from: number; to: number } | null = null;
  for (const file of layout.dataFiles) {
    const available = await parquetColumns(path.join(root, file));
    const read = wanted.filter((column) => hasColumn(available, column));
    if (!read.includes('episode_index')) continue;
    for (const row of await readParquetRows(path.join(root, file), read)) {
      if (toNumber(row['episode_index']) !== episode) continue;
      if (read.includes('index')) {
        const value = toNumber(row['index']);
        index = index === null ? { from: value, to: value } : { from: Math.min(index.from, value), to: Math.max(index.to, value) };
      }
      if (read.includes('frame_index')) {
        const value = toNumber(row['frame_index']);
        frameIndex = frameIndex === null ? { from: value, to: value } : { from: Math.min(frameIndex.from, value), to: Math.max(frameIndex.to, value) };
      }
    }
  }
  return { index, frameIndex };
}

export async function inspectEpisode(root: string, episode: number, budgetMs = 15_000): Promise<InspectEpisode> {
  if (!Number.isInteger(episode) || episode < 0) throw new Error('Inspect needs an episode number, which is a whole number from zero.');
  const layout = await readDatasetIndex(root);
  const entry = layout.episodes.find((candidate) => candidate.index === episode);
  if (entry === undefined) throw new Error(`Kepler read ${root} and found no episode ${String(episode)} in it.`);
  const { signals, fps } = await readEpisodeSignals(root, budgetMs);
  const signal = signals.find((candidate) => candidate.episode === episode);
  if (signal === undefined) throw new Error(`Episode ${String(episode)} is declared in ${root} but its data was not read within the time budget.`);
  const nominalFps = fps > 0 ? fps : 0;
  const steps: number[] = [];
  for (let i = 1; i < signal.timestamps.length; i += 1) steps.push(Math.max(0, signal.timestamps[i]! - signal.timestamps[i - 1]!) * 1000);
  steps.sort((a, b) => a - b);
  const late = nominalFps > 0 ? steps.filter((ms) => ms / 1000 > Math.max(1.5 / nominalFps, 0.05)).length : 0;
  const columns = await indexColumns(root, episode);
  const cameras = layout.info.videoKeys.map((key) => {
    const span = entry.videos[key];
    return {
      key,
      file: videoFilePath(layout.info, key, entry),
      fromSeconds: span?.fromTimestamp ?? 0,
      toSeconds: span?.toTimestamp ?? 0,
    };
  });
  const frames = signal.actions.length;
  const seconds = nominalFps > 0 ? frames / nominalFps : 0;
  return {
    root,
    episode,
    frames,
    seconds,
    nominalFps,
    ...columns,
    arrivals: { medianMs: quantile(steps, 0.5), p95Ms: quantile(steps, 0.95), late },
    cameras,
    sentence: `Episode ${String(episode)}: ${String(frames)} frames over ${seconds.toFixed(1)} s at ${nominalFps === 0 ? 'an unstated frame rate' : `${String(nominalFps)} fps`}; ${
      late === 0 ? 'every frame arrived on time' : `${String(late)} frame step${late === 1 ? '' : 's'} ran late`
    }, and ${String(cameras.length)} camera${cameras.length === 1 ? '' : 's'} ${cameras.length === 1 ? 'is' : 'are'} declared.`,
  };
}
