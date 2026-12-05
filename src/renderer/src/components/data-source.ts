/**
 * The Data station's source, built from the dataset the window already has open.
 *
 * The station is a view over a record, and the record it needs has three parts: the dataset's
 * identity, one row per episode, and the audit's findings. The first two are in the reader's index,
 * which the episode table also reads — so both surfaces are about the same folder rather than two
 * pictures of it. The third is not: the audit is a run, and a folder nobody has audited has no
 * findings. An empty finding list here is that state, and the station prints its own sentence for it
 * rather than an empty table that reads as a clean bill of health.
 *
 * The identity is the folder. `datasetIdentity` in the data layer hashes metadata and episode ids on
 * the main side, and no channel carries that hash to a renderer; naming the folder is the one
 * identity this side can state without inventing one.
 */
import type { DatasetState } from '@renderer/state/episodes';
import type { DataFinding, DataSource, EpisodeRow } from '@renderer/stations/data/data';

export function dataSourceOf(dataset: DatasetState): DataSource {
  if (dataset.status === 'idle') {
    return { status: 'empty' };
  }
  if (dataset.status === 'loading') {
    // Half an index is not a dataset: the station's ready surface would show a count that is still
    // moving, so a read in flight stays the empty state until the reader has the whole folder.
    return { status: 'empty' };
  }
  if (dataset.status === 'error') {
    return { status: 'error', file: dataset.label, sentence: dataset.reason };
  }

  const index = dataset.index;
  const episodes: readonly EpisodeRow[] = index.episodes.map((episode) => ({
    index: episode.index,
    length: episode.length,
    success: null,
    skewMs: null,
    tags: episode.tasks,
  }));
  const findings: readonly DataFinding[] = [];

  return {
    status: 'ready',
    dataset: {
      id: index.root,
      /** K31: a folder of ROS 2 recordings says so, rather than borrowing LeRobot's name. */
      format: index.info.codebaseVersion === 'mcap' ? 'mcap' : index.info.codebaseVersion === 'hdf5' ? 'hdf5' : index.info.codebaseVersion === 'rlds' ? 'rlds' : index.info.codebaseVersion === 'zarr' ? 'zarr' : 'lerobot',
      episodes: index.episodes.length,
      fps: index.info.fps,
      robot: index.info.robotType === '' ? null : index.info.robotType,
      licence: null,
    },
    root: index.root,
    episodes,
    findings,
    stats: [],
  };
}
