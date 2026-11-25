import path from 'node:path';
import type { TreeHash } from '../../shared/identity.ts';
import type { DatasetIndex, Episode } from '../../shared/lerobot.ts';
import { dataFilePath, videoFilePath } from '../lerobot/index.ts';
import { hashFiles, type NamedFile } from './manifest.ts';

/**
 * The identity of one episode: the files that carry it, plus the slice within
 * them that the episode is. Two episodes of a dataset share a data chunk and often
 * share camera files, so without the row range and the video spans the two would
 * hash identically.
 */
export async function hashEpisode(dataset: DatasetIndex, episode: Episode): Promise<TreeHash> {
  const files: NamedFile[] = [];
  const data = dataFilePath(dataset.info, episode.dataChunk, episode.dataFile);
  files.push({ name: data, absolutePath: path.join(dataset.root, data) });

  for (const key of dataset.info.videoKeys) {
    const video = videoFilePath(dataset.info, key, episode);
    if (video) files.push({ name: video, absolutePath: path.join(dataset.root, video) });
  }

  const header = [
    `rows:${episode.datasetFrom}-${episode.datasetTo}`,
    ...Object.entries(episode.videos).map(
      ([key, span]) => `video:${key}:${span.fromTimestamp}-${span.toTimestamp}`,
    ),
  ];

  return hashFiles(files, header);
}
