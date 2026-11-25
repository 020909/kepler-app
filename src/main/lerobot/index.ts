import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  DatasetCheck,
  DatasetFeature,
  DatasetIndex,
  DatasetInfo,
  DatasetVerifyResult,
  Episode,
  EpisodeVideoSpan,
  VideoKey,
} from '../../shared/lerobot.ts';
import { expandTemplate, fileExists, listChunkFiles } from './paths.ts';
import { hasColumn, parquetColumns, parquetRowCount, readParquetRows, toNumber, toStringArray } from './parquet.ts';

const INFO_PATH = 'meta/info.json';
const TASKS_PATH = 'meta/tasks.parquet';
const EPISODES_DIR = 'meta/episodes';
const DATA_DIR = 'data';

function fail(message: string): never {
  throw new Error(`Kepler cannot read this dataset: ${message}`);
}

export function parseInfo(raw: unknown, root: string): DatasetInfo {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    fail(`${path.join(root, INFO_PATH)} is not an object`);
  }
  const info = raw as Record<string, unknown>;
  const version = String(info['codebase_version'] ?? '');
  if (!version.startsWith('v3')) {
    fail(`codebase_version is "${version}", and Kepler reads v3 only`);
  }

  const features: Record<string, DatasetFeature> = {};
  const rawFeatures = info['features'];
  if (typeof rawFeatures !== 'object' || rawFeatures === null) {
    fail('info.json carries no features');
  }
  for (const [name, value] of Object.entries(rawFeatures as Record<string, unknown>)) {
    const feature = value as Record<string, unknown>;
    features[name] = {
      dtype: String(feature['dtype'] ?? 'unknown'),
      shape: Array.isArray(feature['shape']) ? (feature['shape'] as (number | null)[]) : [],
      names: Array.isArray(feature['names']) ? (feature['names'] as string[][]) : null,
      isVideo: feature['dtype'] === 'video',
    };
  }

  const splits = info['splits'];
  return {
    codebaseVersion: version,
    robotType: String(info['robot_type'] ?? 'unknown'),
    totalEpisodes: Number(info['total_episodes']),
    totalFrames: Number(info['total_frames']),
    totalTasks: Number(info['total_tasks']),
    chunksSize: Number(info['chunks_size']),
    fps: Number(info['fps']),
    dataPath: String(info['data_path'] ?? ''),
    videoPath: typeof info['video_path'] === 'string' ? info['video_path'] : null,
    splits: typeof splits === 'object' && splits !== null ? (splits as Record<string, string>) : {},
    features,
    videoKeys: Object.entries(features)
      .filter(([, feature]) => feature.isVideo)
      .map(([name]) => name),
  };
}

export async function readInfo(root: string): Promise<DatasetInfo> {
  let text: string;
  try {
    text = await readFile(path.join(root, INFO_PATH), 'utf8');
  } catch {
    fail(`there is no ${INFO_PATH} under ${root}, so this is not a dataset`);
  }
  try {
    return parseInfo(JSON.parse(text), root);
  } catch (error) {
    if (error instanceof SyntaxError) {
      fail(`${INFO_PATH} is not valid JSON (${error.message})`);
    }
    throw error;
  }
}

/**
 * The task table. LeRobot writes it from a pandas frame, so the task string sits
 * in the frame's index column, `__index_level_0__`, rather than in a column of
 * its own name.
 */
export async function readTasks(root: string): Promise<string[]> {
  const rows = await readParquetRows(path.join(root, TASKS_PATH));
  const tasks: string[] = [];
  for (const row of rows) {
    const text = row['task'] ?? row['__index_level_0__'] ?? Object.values(row).find((v) => typeof v === 'string');
    tasks[toNumber(row['task_index'])] = String(text);
  }
  return tasks;
}

/**
 * Older exports name the tasks on every episode; newer ones carry a task index
 * and leave the table to meta/tasks.parquet. Neither is a defect.
 */
function episodeTasks(row: Record<string, unknown>): string[] {
  const named = toStringArray(row['tasks']);
  if (named.length > 0) return named;
  const index = row['task_index'];
  return index === undefined ? [] : [`task ${toNumber(index)}`];
}

function videoSpan(row: Record<string, unknown>, key: VideoKey): EpisodeVideoSpan {
  return {
    chunkIndex: toNumber(row[`videos/${key}/chunk_index`]),
    fileIndex: toNumber(row[`videos/${key}/file_index`]),
    fromTimestamp: toNumber(row[`videos/${key}/from_timestamp`]),
    toTimestamp: toNumber(row[`videos/${key}/to_timestamp`]),
  };
}

export async function readEpisodes(root: string, info: DatasetInfo): Promise<Episode[]> {
  const files = await listChunkFiles(root, EPISODES_DIR);
  if (files.length === 0) {
    fail(`there is no episode metadata under ${EPISODES_DIR}`);
  }
  const columns = [
    'episode_index',
    'length',
    'tasks',
    'dataset_from_index',
    'dataset_to_index',
    'data/chunk_index',
    'data/file_index',
    ...info.videoKeys.flatMap((key) => [
      `videos/${key}/chunk_index`,
      `videos/${key}/file_index`,
      `videos/${key}/from_timestamp`,
      `videos/${key}/to_timestamp`,
    ]),
  ];

  const episodes: Episode[] = [];
  for (const file of files) {
    const absolute = path.join(root, file.path);
    const available = await parquetColumns(absolute);
    const wanted = columns.filter((column) => hasColumn(available, column));
    const rows = await readParquetRows(absolute, wanted);
    for (const row of rows) {
      const videos: Record<VideoKey, EpisodeVideoSpan> = {};
      for (const key of info.videoKeys) {
        videos[key] = videoSpan(row, key);
      }
      episodes.push({
        index: toNumber(row['episode_index']),
        length: toNumber(row['length']),
        tasks: episodeTasks(row),
        datasetFrom: toNumber(row['dataset_from_index']),
        datasetTo: toNumber(row['dataset_to_index']),
        dataChunk: toNumber(row['data/chunk_index']),
        dataFile: toNumber(row['data/file_index']),
        videos,
      });
    }
  }

  return episodes.sort((a, b) => a.index - b.index);
}

export async function readDatasetIndex(root: string): Promise<DatasetIndex> {
  const info = await readInfo(root);
  const [tasks, episodes, dataChunks, episodeChunks] = await Promise.all([
    readTasks(root),
    readEpisodes(root, info),
    listChunkFiles(root, DATA_DIR),
    listChunkFiles(root, EPISODES_DIR),
  ]);
  return {
    root,
    info,
    episodes,
    tasks,
    dataFiles: dataChunks.map((chunk) => chunk.path),
    episodeFiles: episodeChunks.map((chunk) => chunk.path),
  };
}

function check(name: string, expected: unknown, actual: unknown): DatasetCheck {
  const ok = String(expected) === String(actual);
  return { name, expected: String(expected), actual: String(actual), ok, checked: true };
}

function unchecked(name: string, expected: unknown, actual: unknown): DatasetCheck {
  return { name, expected: String(expected), actual: String(actual), ok: true, checked: false };
}

/**
 * Recomputes every total the dataset's own info.json states, from the metadata
 * and the data chunks, and reads the chunks themselves to prove the row ranges
 * the metadata claims are the rows that are there.
 */
export async function verifyDataset(root: string): Promise<DatasetVerifyResult> {
  const index = await readDatasetIndex(root);
  const { info, episodes, tasks, dataFiles } = index;
  const checks: DatasetCheck[] = [];

  const totalFrames = episodes.reduce((sum, episode) => sum + episode.length, 0);
  const distinctTasks = new Set(episodes.flatMap((episode) => episode.tasks));
  const rowsInChunks = new Map<string, number>();
  let rowsRead = 0;

  for (const file of dataFiles) {
    rowsInChunks.set(file, await parquetRowCount(path.join(root, file)));
  }

  checks.push(check('total_episodes', info.totalEpisodes, episodes.length));
  checks.push(check('total_frames', info.totalFrames, totalFrames));
  checks.push(check('total_tasks', info.totalTasks, tasks.length));
  if (distinctTasks.size > 0) {
    checks.push(check('tasks named in episodes', info.totalTasks, distinctTasks.size));
  } else {
    checks.push(unchecked('tasks named in episodes', 'not named, the table carries them', 'not checked'));
  }
  checks.push(check('fps is a rate above zero', 'true', String(info.fps > 0)));

  const indicesDense = episodes.every((episode, position) => episode.index === position);
  checks.push(check('episode indices are 0 to n-1', 'dense', indicesDense ? 'dense' : 'not dense'));

  const lengthsAgree = episodes.every((episode) => episode.length === episode.datasetTo - episode.datasetFrom);
  checks.push(
    check(
      'every episode length equals its row range',
      'all',
      lengthsAgree ? 'all' : episodes.filter((e) => e.length !== e.datasetTo - e.datasetFrom).length + ' disagree',
    ),
  );

  const tiled = episodes.every((episode, position) =>
    position === 0 ? episode.datasetFrom === 0 : episode.datasetFrom === episodes[position - 1]!.datasetTo,
  );
  checks.push(check('row ranges tile the dataset with no gap', 'tiled', tiled ? 'tiled' : 'gap or overlap'));

  const known = new Set(dataFiles);
  const framesPerFile = new Map<string, number>();
  const missingFiles: string[] = [];
  for (const episode of episodes) {
    const file = dataFilePath(info, episode.dataChunk, episode.dataFile);
    if (!known.has(file)) {
      missingFiles.push(`episode ${episode.index} asks for ${file}`);
      continue;
    }
    framesPerFile.set(file, (framesPerFile.get(file) ?? 0) + episode.length);
  }
  checks.push(
    check('every data chunk the metadata names exists', 'all', missingFiles.length === 0 ? 'all' : missingFiles.slice(0, 3).join('; ')),
  );

  const rowCountsAgree = [...framesPerFile.entries()].every(
    ([file, frames]) => rowsInChunks.get(file) === frames,
  );
  checks.push(
    check(
      'chunk row counts equal the frames the metadata claims',
      'all',
      rowCountsAgree ? 'all' : 'disagreement in at least one chunk',
    ),
  );

  rowsRead = await readFrames(index, checks);
  checks.push(...(await checkVideos(index)));

  const computed = {
    totalEpisodes: episodes.length,
    totalFrames,
    totalTasks: tasks.length,
    fps: info.fps,
    dataFiles: dataFiles.length,
    rowsInChunks: rowsRead,
  };

  const ok = checks.every((entry) => !entry.checked || entry.ok);
  return { root, info, computed, checks, ok };
}

export function dataFilePath(info: DatasetInfo, chunk: number, file: number): string {
  return expandTemplate(info.dataPath, { chunk_index: chunk, file_index: file });
}

export function videoFilePath(info: DatasetInfo, key: VideoKey, episode: Episode): string | null {
  if (!info.videoPath) return null;
  const span = episode.videos[key];
  if (!span) return null;
  return expandTemplate(info.videoPath.replace('{video_key}', key), {
    chunk_index: span.chunkIndex,
    file_index: span.fileIndex,
  });
}

/**
 * Reads every data chunk's index columns and checks the frames inside it: that
 * each episode starts at frame zero, that frames do not skip, that the timestamp
 * is the frame divided by the stated fps, and that the boundary between two
 * episodes in one file is the boundary the metadata promised.
 */
async function readFrames(index: DatasetIndex, checks: DatasetCheck[]): Promise<number> {
  const { info, episodes, root, dataFiles } = index;
  const problems: string[] = [];
  let rows = 0;

  for (const file of dataFiles) {
    const inFile = episodes.filter(
      (episode) => dataFilePath(info, episode.dataChunk, episode.dataFile) === file,
    );
    if (inFile.length === 0) continue;
    const read = await readParquetRows(path.join(root, file), [
      'episode_index',
      'frame_index',
      'timestamp',
      'task_index',
    ]);
    rows += read.length;

    let cursor = 0;
    for (const episode of inFile) {
      for (let frame = 0; frame < episode.length; frame += 1) {
        const row = read[cursor];
        cursor += 1;
        if (!row) {
          problems.push(`${file} ends before episode ${episode.index} does`);
          break;
        }
        if (toNumber(row['episode_index']) !== episode.index) {
          problems.push(`${file} row ${cursor - 1} is not episode ${episode.index}`);
          break;
        }
        if (toNumber(row['frame_index']) !== frame) {
          problems.push(`${file} episode ${episode.index} frame ${frame} is labelled ${row['frame_index']}`);
          break;
        }
        const expected = frame / info.fps;
        if (Math.abs(toNumber(row['timestamp']) - expected) > 1e-3) {
          problems.push(`${file} episode ${episode.index} frame ${frame} is stamped ${row['timestamp']}`);
          break;
        }
      }
    }
    if (cursor !== read.length) {
      problems.push(`${file} holds ${read.length} rows and the metadata accounts for ${cursor}`);
    }
  }

  checks.push(
    check(
      'every frame in every chunk is where the metadata says',
      'all',
      problems.length === 0 ? 'all' : problems.slice(0, 3).join('; '),
    ),
  );
  return rows;
}

/**
 * Video files are listed in the metadata but they are not part of the totals, and
 * a reader that is handed a dataset with the videos left off disk must say that
 * rather than claim they are there.
 */
async function checkVideos(index: DatasetIndex): Promise<DatasetCheck[]> {
  const { info, episodes, root } = index;
  if (info.videoKeys.length === 0) {
    return [unchecked('video files', 'none declared', 'none declared')];
  }
  const paths = new Set<string>();
  for (const episode of episodes) {
    for (const key of info.videoKeys) {
      const file = videoFilePath(info, key, episode);
      if (file) paths.add(file);
    }
  }
  let present = 0;
  for (const file of paths) {
    if (await fileExists(path.join(root, file))) present += 1;
  }
  if (present === 0) {
    return [unchecked('video files', `${paths.size} declared`, 'not on disk, so not checked')];
  }
  return [check('video files present', paths.size, present)];
}
