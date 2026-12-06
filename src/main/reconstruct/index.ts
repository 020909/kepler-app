/**
 * One episode's streams, read from disk for the reconstruction to replay.
 *
 * The reconstruction itself is arithmetic over a model and a recording, and the model is the arm the
 * window draws, so it happens in the window: this reads the two columns a reconstruction needs and
 * answers with them or with the sentence that says why it cannot. Nothing here interprets the
 * numbers — a commanded angle and a recorded angle are the recording's own, and the only judgements
 * made in this file are about whether the file holds them at all.
 *
 * The whole row is read rather than three columns asked for by name, because a parquet reader asked
 * for a column the file does not have refuses the entire read, and "this episode has no action
 * column" and "I could not open the file" are different statements that would then look the same.
 */

import path from 'node:path';
import { chunkFileBase, dataFilePath, readDatasetIndex } from '../lerobot/index.ts';
import { readParquetRows, toNumber } from '../lerobot/parquet.ts';
import type { ReconstructionStreams } from '../../shared/reconstruction.ts';

export interface ReconstructionReadRequest {
  /** The dataset folder the episode lives in. */
  readonly root: string;
  /** The episode index. Defaults to the first the index lists. */
  readonly episode?: number;
}

export interface ReconstructionRead {
  readonly root: string;
  /** The episode the streams came from, or null when none could be read. */
  readonly episode: number | null;
  readonly streams: ReconstructionStreams | null;
  readonly refusal: string | null;
}

const NO_ACTION = 'this dataset records no action column, so there is no commanded stream to replay';
const NO_STATE = 'this dataset records no observation.state column, so there is nothing to hold the reconstruction against';

function vector(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const numbers: number[] = [];
  for (const entry of value) {
    const number = toNumber(entry);
    if (!Number.isFinite(number)) return null;
    numbers.push(number);
  }
  return numbers.length === 0 ? null : numbers;
}

export async function readEpisodeStreams(request: ReconstructionReadRequest): Promise<ReconstructionRead> {
  const root = typeof request.root === 'string' ? request.root : '';
  if (root === '') {
    return { root, episode: null, streams: null, refusal: 'no dataset folder was named, so no episode was read' };
  }
  let index;
  try {
    index = await readDatasetIndex(root);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return { root, episode: null, streams: null, refusal: `the dataset at ${root} could not be read: ${message}` };
  }
  const wanted = typeof request.episode === 'number' && Number.isFinite(request.episode) ? request.episode : index.episodes[0]?.index;
  const episode = index.episodes.find((candidate) => candidate.index === wanted);
  if (episode === undefined) {
    return {
      root,
      episode: null,
      streams: null,
      refusal: `the dataset lists ${index.episodes.length} episodes and none of them is episode ${String(wanted)}`,
    };
  }

  // `dataFilePath` expands the dataset's own template, which is relative to the folder it came from.
  const relative = dataFilePath(index.info, episode.dataChunk, episode.dataFile);
  const file = path.resolve(index.root, relative);
  /**
   * The parquet window is positioned inside this file, and the episode's range is the dataset's.
   * For a single-chunk dataset the two are the same number; for a v3 export large enough to spill
   * into `chunk-001` they are not, and passing the global range returned zero rows for every
   * episode past the first chunk.
   */
  const base = chunkFileBase(index, relative);
  let rows: Record<string, unknown>[];
  try {
    rows = await readParquetRows(file, undefined, { start: episode.datasetFrom - base, end: episode.datasetTo - base });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return { root, episode: episode.index, streams: null, refusal: `the episode file ${file} could not be read: ${message}` };
  }
  if (rows.length === 0) {
    return { root, episode: episode.index, streams: null, refusal: `episode ${episode.index} holds no rows in ${file}` };
  }

  const first = rows[0] as Record<string, unknown>;
  if (!('action' in first)) return { root, episode: episode.index, streams: null, refusal: NO_ACTION };
  if (!('observation.state' in first)) return { root, episode: episode.index, streams: null, refusal: NO_STATE };

  const timestamps: number[] = [];
  const actions: number[][] = [];
  const states: number[][] = [];
  for (const row of rows) {
    const action = vector(row['action']);
    const state = vector(row['observation.state']);
    if (action === null || state === null) {
      return {
        root,
        episode: episode.index,
        streams: null,
        refusal: `episode ${episode.index} carries a frame whose action or state is not a vector of numbers, so no tick of it can be replayed`,
      };
    }
    const stamp = toNumber(row['timestamp']);
    timestamps.push(Number.isFinite(stamp) ? stamp : Number.NaN);
    actions.push(action);
    states.push(state);
  }
  // A recording with no timestamp column is still a recording: the frame clock is the fps the
  // dataset declares, and the sentence about it prints seconds either way.
  const fps = index.info.fps > 0 ? index.info.fps : 0;
  if (timestamps.some((stamp) => Number.isNaN(stamp))) {
    timestamps.forEach((_, position) => {
      timestamps[position] = fps > 0 ? position / fps : position;
    });
  }
  return { root, episode: episode.index, streams: { fps, timestamps, actions, states }, refusal: null };
}
