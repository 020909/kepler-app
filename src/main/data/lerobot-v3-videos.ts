import path from 'node:path';
import { stat } from 'node:fs/promises';
import type { DatasetIndex } from '../../shared/lerobot.ts';
import { readDatasetIndex, videoFilePath } from '../lerobot/index.ts';

/** One camera of one episode: the shared mp4 and the seconds inside it that are this episode. */
export interface VideoSegment {
  readonly key: string;
  readonly file: string;
  readonly from?: number;
  readonly to?: number;
}

/**
 * Beta: LeRobot v3 keeps many episodes in one mp4 per camera and names each episode's span by
 * `from_timestamp` / `to_timestamp`. Visualise plays that span, so a v3 dataset shows its own camera
 * instead of a scripted arm.
 */
export function v3VideoSegments(index: DatasetIndex, episode: number): VideoSegment[] {
  const row = index.episodes.find((entry) => entry.index === episode);
  if (row === undefined) return [];
  const found: VideoSegment[] = [];
  for (const key of [...index.info.videoKeys].sort()) {
    const relative = videoFilePath(index.info, key, row);
    const span = row.videos[key];
    if (relative === null || span === undefined) continue;
    found.push({ key, file: path.join(index.root, relative), from: span.fromTimestamp, to: span.toTimestamp });
  }
  return found;
}

let cached: { root: string; index: DatasetIndex } | null = null;

/** The segments whose mp4 is on disk; the index is kept for the last dataset, as stepping episodes reads it again. */
export async function lerobotV3Videos(root: string, episode: number): Promise<VideoSegment[]> {
  if (cached?.root !== root) {
    const index = await readDatasetIndex(root).catch(() => null);
    if (index === null) return [];
    cached = { root, index };
  }
  const on: VideoSegment[] = [];
  for (const segment of v3VideoSegments(cached.index, episode)) {
    if ((await stat(segment.file).catch(() => null))?.isFile() === true) on.push(segment);
  }
  return on;
}
