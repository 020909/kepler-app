/**
 * Deciding which files a fetch is for, before it fetches any.
 *
 * The Hub lists a whole repository in one answer; a person does not want a whole repository. So the
 * listing is filtered twice, and both filters are expressed as the manifest the downloader then
 * executes — there is no second list, and nothing arrives that the manifest did not declare.
 *
 * - **By part.** Metadata is a few megabytes and always needed; data is the states and actions; videos
 *   are the pixels. A corpus being read for its numbers is fetched without its cameras.
 * - **By episode.** LeRobot v3 files episodes into chunks, and the chunks are interleaved, so "episode
 *   7" is a row range inside one parquet file and a range inside one video file. The dataset's own
 *   `meta/episodes` table says which, which is why the episode filter runs after the metadata is on
 *   disk: the answer is read from the corpus rather than guessed from its naming.
 */
import { dataFilePath, readDatasetIndex, videoFilePath } from '../lerobot/index.ts';
import { sizeText } from '../../shared/hub.ts';
import type { HubEntry, HubFile, HubPart } from '../../shared/hub.ts';

/** The declared entries for the parts asked for, in listing order so a fetch is repeatable. */
export function entriesFor(files: readonly HubFile[], parts: readonly HubPart[]): HubEntry[] {
  const wanted = new Set<HubPart>(parts);
  return files
    .filter((file) => (file.part === 'other' ? wanted.has('meta') : wanted.has(file.part)))
    .map((file) => ({ path: file.path, bytes: file.bytes, digest: file.digest, part: file.part }));
}

/**
 * The entries an episode selection has to start with: the metadata and nothing else.
 *
 * An episode is a row range inside a data chunk and a range inside a video, and which chunk that is
 * lives in `meta/episodes`, which lives in the fetch. So the metadata arrives first and the episode
 * paths are read out of it, rather than being guessed from the filenames.
 */
export function metadataEntries(files: readonly HubFile[]): HubEntry[] {
  return entriesFor(files, ['meta']);
}

export interface EpisodeSelection {
  /** The exact file paths those episodes are stored in, which is what a fetch then declares. */
  readonly paths: readonly string[];
  /** Episodes the dataset's own metadata does not have. Named rather than silently dropped. */
  readonly absent: readonly number[];
  readonly notes: readonly string[];
}

/**
 * Which files the requested episodes live in, read from the dataset's own episode table.
 *
 * This runs against a folder whose metadata has already arrived. It reads the whole index because the
 * index is what knows the chunk layout; the data chunks themselves are not read, and a corpus with no
 * data on disk still answers.
 */
export async function selectEpisodes(folder: string, episodes: readonly number[]): Promise<EpisodeSelection> {
  const index = await readDatasetIndex(folder);
  const wanted = new Set(episodes);
  const present = index.episodes.filter((episode) => wanted.has(episode.index));
  const found = new Set(present.map((episode) => episode.index));
  const absent = [...wanted].filter((episode) => !found.has(episode)).sort((a, b) => a - b);
  const paths = new Set<string>();
  const notes: string[] = [];
  for (const episode of present) {
    paths.add(dataFilePath(index.info, episode.dataChunk, episode.dataFile));
    for (const key of index.info.videoKeys) {
      const video = videoFilePath(index.info, key, episode);
      if (video !== null) paths.add(video);
    }
  }
  if (present.length > 0 && present.length < wanted.size) {
    notes.push(`${absent.length} of the ${wanted.size} episodes asked for are not in this dataset, and were not fetched`);
  }
  return { paths: [...paths].sort(), absent, notes };
}

/** The entries a part-and-episode selection comes to, refusing a path the listing does not hold. */
export function narrowTo(files: readonly HubFile[], paths: readonly string[]): { entries: HubEntry[]; missing: readonly string[] } {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const entries: HubEntry[] = [];
  const missing: string[] = [];
  for (const path of [...paths].sort()) {
    const file = byPath.get(path);
    if (file === undefined) {
      missing.push(path);
      continue;
    }
    entries.push({ path: file.path, bytes: file.bytes, digest: file.digest, part: file.part });
  }
  return { entries, missing };
}

/** What a fetch is about to bring home, as one line, before it starts. */
export function selectionLine(entries: readonly HubEntry[], parts: readonly HubPart[]): string {
  const bytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  const files = entries.length === 1 ? '1 file' : `${String(entries.length)} files`;
  const named = parts.length === 0 ? 'nothing' : parts.join(', ');
  return `${files} \u00b7 ${sizeText(bytes)} \u00b7 ${named}`;
}
