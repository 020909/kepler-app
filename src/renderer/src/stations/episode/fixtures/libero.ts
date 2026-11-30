import type { DatasetIndex } from '../../../../../shared/lerobot';
import { rowsFrom, type EpisodeRow } from '../source';
import libero from './libero.json';

/**
 * The published `libero` dataset, as a `DatasetIndex`: 1,693 episodes, 273,465
 * frames, 40 tasks, 2 cameras, read from `meta/info.json` and the episode
 * metadata at the revision named below.
 *
 * Two fields the real reader will carry are absent here rather than invented:
 * the index has no revision field yet (the snapshot is passed in alongside it),
 * and no episode has been scored or hashed, so the table renders `unknown` for
 * the success flag and the initial state on every row. `generated` is null
 * because this is a recording: a person drove the arm, and no generator did.
 *
 * The capture harness and the tests load this through the same store action the
 * reader's index reaches.
 */
export const LIBERO_REVISION = libero.revision;

export function liberoIndex(): DatasetIndex {
  return libero.index as DatasetIndex;
}

export function liberoRows(): readonly EpisodeRow[] {
  return rowsFrom(liberoIndex(), libero.revision);
}
