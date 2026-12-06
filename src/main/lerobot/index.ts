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
  GeneratedProvenance,
  VariationCoverage,
  VideoKey,
} from '../../shared/lerobot.ts';
import { recordedTakesFrom, type RecordedTake, type RecordingProvenance } from '../../shared/recorder.ts';
import type { AssumedNumber } from '../../shared/scene.ts';
import { expandTemplate, fileExists, listChunkFiles } from './paths.ts';
import {
  hasColumn,
  parquetColumns,
  parquetRowCount,
  readParquetRows,
  toNumber,
  toStringArray,
} from './parquet.ts';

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

  const rawFeatures = info['features'];
  if (typeof rawFeatures !== 'object' || rawFeatures === null) {
    fail('info.json carries no features');
  }
  const features: Record<string, DatasetFeature> = {};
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
    generated: parseGenerated(info['kepler']),
    recorded: parseRecorded(info['kepler']),
  };
}

function objectAt(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(`${INFO_PATH} carries ${what}, and it is not an object`);
  }
  return value as Record<string, unknown>;
}

function textAt(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    fail(`${INFO_PATH} carries ${what} with no text in it`);
  }
  return value;
}

function numberAt(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(`${INFO_PATH} carries ${what} with no number in it`);
  }
  return value;
}

function assumedAt(value: unknown): AssumedNumber[] {
  if (!Array.isArray(value)) fail(`${INFO_PATH} carries a kepler.scene.assumed that is not a list`);
  return (value as unknown[]).map((entry) => {
    const record = objectAt(entry, 'a kepler.scene.assumed entry');
    return {
      object: textAt(record['object'], 'a kepler.scene.assumed entry object'),
      field: textAt(record['field'], 'a kepler.scene.assumed entry field'),
      at: textAt(record['at'], 'a kepler.scene.assumed entry name'),
      what: textAt(record['what'], 'a kepler.scene.assumed entry name'),
      because: textAt(record['because'], 'a kepler.scene.assumed entry reason'),
      value: numberAt(record['value'], 'a kepler.scene.assumed entry value'),
      unit: (record['unit'] === 'm' || record['unit'] === 'kg' || record['unit'] === 'rad' ? record['unit'] : 'unitless') as AssumedNumber['unit'],
    };
  });
}

/** The physics block, when the dataset says it was stepped, or null when it was not. */
function physicsAt(value: unknown): GeneratedProvenance['physics'] {
  if (value === undefined || value === null) return null;
  const block = objectAt(value, 'a kepler.physics block');
  const declared = objectAt(block['declared'], 'a kepler.physics.declared block');
  const range = (entry: unknown, what: string): { low: number; high: number } => {
    const record = objectAt(entry, what);
    return { low: numberAt(record['low'], `${what} low`), high: numberAt(record['high'], `${what} high`) };
  };
  return {
    simulator: textAt(block['simulator'], 'kepler.physics.simulator'),
    declared: {
      jaw: (() => {
        const jaw = objectAt(declared['jaw'], 'a kepler.physics.declared.jaw block');
        return {
          gapOpenM: numberAt(jaw['gapOpenM'], 'jaw.gapOpenM'),
          gapClosedM: numberAt(jaw['gapClosedM'], 'jaw.gapClosedM'),
          halfThicknessM: numberAt(jaw['halfThicknessM'], 'jaw.halfThicknessM'),
          halfWidthM: numberAt(jaw['halfWidthM'], 'jaw.halfWidthM'),
          halfLengthM: numberAt(jaw['halfLengthM'], 'jaw.halfLengthM'),
          topM: numberAt(jaw['topM'], 'jaw.topM'),
          faceMassKg: numberAt(jaw['faceMassKg'], 'jaw.faceMassKg'),
        };
      })(),
      graspLiftM: numberAt(declared['graspLiftM'], 'kepler.physics.declared.graspLiftM'),
      timestepS: numberAt(declared['timestepS'], 'kepler.physics.declared.timestepS'),
      substepsPerFrame: numberAt(declared['substepsPerFrame'], 'kepler.physics.declared.substepsPerFrame'),
      frictionRange: range(declared['frictionRange'], 'kepler.physics.declared.frictionRange'),
      cupMassScaleRange: range(declared['cupMassScaleRange'], 'kepler.physics.declared.cupMassScaleRange'),
      gainRange: range(declared['gainRange'], 'kepler.physics.declared.gainRange'),
    },
    draws: Array.isArray(block['draws'])
      ? (block['draws'] as unknown[]).map((entry) => {
          const record = objectAt(entry, 'a kepler.physics.draws entry');
          return {
            index: numberAt(record['index'], 'a draw index'),
            friction: numberAt(record['friction'], 'a draw friction'),
            cupMassKg: numberAt(record['cupMassKg'], 'a draw cup mass'),
            gain: numberAt(record['gain'], 'a draw gain'),
          };
        })
      : [],
    graspFailures: numberAt(block['graspFailures'], 'kepler.physics.graspFailures'),
  };
}

function coverageAt(value: unknown): VariationCoverage[] {
  if (!Array.isArray(value)) fail(`${INFO_PATH} carries a kepler.variation that is not a list`);
  return (value as unknown[]).map((entry) => {
    const record = objectAt(entry, 'a kepler.variation entry');
    return {
      name: textAt(record['name'], 'a kepler.variation entry name'),
      unit: typeof record['unit'] === 'string' && record['unit'] !== '' ? record['unit'] : 'unitless',
      low: numberAt(record['low'], 'a kepler.variation entry low'),
      high: numberAt(record['high'], 'a kepler.variation entry high'),
      observedLow: numberAt(record['observedLow'], 'a kepler.variation entry observed low'),
      observedHigh: numberAt(record['observedHigh'], 'a kepler.variation entry observed high'),
      strataHit: numberAt(record['strataHit'], 'a kepler.variation entry strata hit'),
      strata: numberAt(record['strata'], 'a kepler.variation entry strata'),
    };
  });
}

/**
 * The generated label, or a refusal naming the field.
 *
 * A dataset with no `kepler` block is a recording and reads as one. A dataset that says it is
 * generated and cannot name its sampler, its controller or its seed is refused rather than shown
 * as a recording — the label is the thing this function exists to keep honest, so a half-written
 * one is a defect rather than an absence.
 */
function parseGenerated(raw: unknown): GeneratedProvenance | null {
  if (raw === undefined || raw === null) return null;
  const block = objectAt(raw, 'a kepler block');
  if (block['kind'] !== 'generated') return null;
  const scene = objectAt(block['scene'], 'a kepler.scene');
  const success = objectAt(block['success'], 'a kepler.success');
  const reach = objectAt(block['reach'], 'a kepler.reach');
  return {
    kind: 'generated',
    generator: textAt(block['generator'], 'kepler.generator'),
    generatorVersion: numberAt(block['generatorVersion'], 'kepler.generatorVersion'),
    sampling:
      block['sampling'] === 'scripted-kinematic' || block['sampling'] === 'physics'
        ? block['sampling']
        : fail('kepler.sampling is not a sampler this build knows'),
    controller: textAt(block['controller'], 'kepler.controller'),
    seed: numberAt(block['seed'], 'kepler.seed'),
    episodes: numberAt(block['episodes'], 'kepler.episodes'),
    state: textAt(block['state'], 'kepler.state'),
    scene: {
      sentence: textAt(scene['sentence'], 'kepler.scene.sentence'),
      planHash: textAt(scene['planHash'], 'kepler.scene.planHash'),
      mjcfHash: typeof scene['mjcfHash'] === 'string' ? scene['mjcfHash'] : null,
      assumed: assumedAt(scene['assumed']),
      warnings: Array.isArray(scene['warnings']) ? (scene['warnings'] as unknown[]).map((warning) => String(warning)) : [],
    },
    variation: coverageAt(block['variation']),
    physics: physicsAt(block['physics']),
    success: {
      succeeded: numberAt(success['succeeded'], 'kepler.success.succeeded'),
      total: numberAt(success['total'], 'kepler.success.total'),
    },
    reach: {
      worstPositionM: numberAt(reach['worstPositionM'], 'kepler.reach.worstPositionM'),
      worstAxisRad: numberAt(reach['worstAxisRad'], 'kepler.reach.worstAxisRad'),
    },
  };
}

/**
 * A recorded session's provenance, as the recorder wrote it.
 *
 * A `kepler` block with another kind is not this: a generated dataset carries `generated`, an import
 * carries `kepler_intake`, and a block this function does not recognise reads as a recording nobody
 * in this build made rather than as an error. A take row this build cannot read is the one exception
 * — it is refused by name, because a table with one unreadable take row has counts nobody should
 * believe.
 */
function parseRecorded(raw: unknown): (RecordingProvenance & { readonly takes: readonly RecordedTake[] }) | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const block = raw as Record<string, unknown>;
  if (block['kind'] !== 'recorded') return null;
  const takes = recordedTakesFrom(block['takes']);
  if (takes === null) fail('kepler.takes is not a list of takes this build can read');
  const driver = objectAt(block['driver'], 'a kepler.driver');
  const recorder = objectAt(block['recorder'], 'a kepler.recorder');
  const cameras = Array.isArray(block['cameras']) ? (block['cameras'] as Record<string, unknown>[]) : [];
  return {
    kind: 'recorded',
    recorder: {
      name: textAt(recorder['name'], 'kepler.recorder.name'),
      version: numberAt(recorder['version'], 'kepler.recorder.version'),
    },
    session: textAt(block['session'], 'kepler.session'),
    startedAt: textAt(block['startedAt'], 'kepler.startedAt'),
    task: textAt(block['task'], 'kepler.task'),
    driver: {
      name: textAt(driver['name'], 'kepler.driver.name'),
      simulation: driver['simulation'] === true,
      rigId: textAt(driver['rigId'], 'kepler.driver.rigId'),
      kind: driver['kind'] === 'device' ? 'device' : 'simulated',
      clock: textAt(driver['clock'], 'kepler.driver.clock'),
    },
    cameras: cameras.map((camera) => ({
      id: String(camera['id'] ?? ''),
      serial: typeof camera['serial'] === 'string' ? camera['serial'] : null,
      width: Number(camera['width'] ?? 0),
      height: Number(camera['height'] ?? 0),
      fps: Number(camera['fps'] ?? 0),
      calibratedAt: typeof camera['calibratedAt'] === 'string' ? camera['calibratedAt'] : null,
      calibrated: camera['calibrated'] === true,
    })),
    jointNames: Array.isArray(block['jointNames']) ? (block['jointNames'] as unknown[]).map((name) => String(name)) : [],
    declaredFps: numberAt(block['declaredFps'], 'kepler.declaredFps'),
    state: textAt(block['state'], 'kepler.state'),
    takes,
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
    const text =
      row['task'] ?? row['__index_level_0__'] ?? Object.values(row).find((value) => typeof value === 'string');
    tasks[toNumber(row['task_index'])] = String(text);
  }
  return tasks;
}

/**
 * Older exports name the tasks on every episode; newer ones carry a task index
 * inside the data rows and leave the table to meta/tasks.parquet. Neither is a
 * defect, and neither is guessed at: the index is read in the same pass that
 * walks the chunks.
 */
function episodeTasks(row: Record<string, unknown>): string[] {
  return toStringArray(row['tasks']);
}

function videoSpan(row: Record<string, unknown>, key: VideoKey): EpisodeVideoSpan {
  return {
    chunkIndex: toNumber(row[`videos/${key}/chunk_index`]),
    fileIndex: toNumber(row[`videos/${key}/file_index`]),
    fromTimestamp: toNumber(row[`videos/${key}/from_timestamp`]),
    toTimestamp: toNumber(row[`videos/${key}/to_timestamp`]),
  };
}

interface DatasetLayout {
  readonly root: string;
  readonly info: DatasetInfo;
  readonly episodes: readonly Episode[];
  readonly tasks: readonly string[];
  readonly dataFiles: readonly string[];
  readonly episodeFiles: readonly string[];
}

async function readLayout(root: string): Promise<DatasetLayout> {
  const info = await readInfo(root);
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

  const [tasks, dataChunks, episodeChunks] = await Promise.all([
    readTasks(root),
    listChunkFiles(root, DATA_DIR),
    listChunkFiles(root, EPISODES_DIR),
  ]);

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

  return {
    root,
    info,
    episodes: episodes.sort((a, b) => a.index - b.index),
    tasks,
    dataFiles: dataChunks.map((chunk) => chunk.path),
    episodeFiles: episodeChunks.map((chunk) => chunk.path),
  };
}

interface ScanResult {
  readonly episodes: readonly Episode[];
  readonly rows: number;
  readonly frameProblems: readonly string[];
  readonly taskProblems: readonly string[];
}

/**
 * One pass over the data chunks. It reads the index columns, names each episode's
 * task from the rows where the metadata named none, and — when asked — checks that
 * every frame is where the metadata promised it would be.
 */
async function scanChunks(
  layout: DatasetLayout,
  options: { checkFrames: boolean },
): Promise<ScanResult> {
  const { info, root, dataFiles } = layout;
  const episodeTasksByName = new Map<number, string>();
  const frameProblems: string[] = [];
  const taskProblems: string[] = [];
  let rows = 0;

  for (const file of dataFiles) {
    const inFile = layout.episodes.filter(
      (episode) => dataFilePath(info, episode.dataChunk, episode.dataFile) === file,
    );
    if (inFile.length === 0) continue;

    const absolute = path.join(root, file);
    const columns = await parquetColumns(absolute);
    const available = options.checkFrames
      ? ['episode_index', 'frame_index', 'timestamp', 'task_index']
      : ['episode_index', 'task_index'];
    const wanted = available.filter((column) => hasColumn(columns, column));
    if (wanted.length === 0) continue;

    const read = await readParquetRows(absolute, wanted);
    rows += read.length;

    const firstRow = new Map<number, number>();
    for (let row = 0; row < read.length; row += 1) {
      const episode = toNumber(read[row]!['episode_index']);
      if (!firstRow.has(episode)) firstRow.set(episode, row);
    }

    for (const episode of inFile) {
      const start = firstRow.get(episode.index);
      if (start !== undefined && hasColumn(columns, 'task_index')) {
        const taskIndex = toNumber(read[start]!['task_index']);
        const task = layout.tasks[taskIndex];
        if (task !== undefined) episodeTasksByName.set(episode.index, task);
      }
      if (!options.checkFrames) continue;

      if (start === undefined) {
        frameProblems.push(`${file} holds no row for episode ${episode.index}`);
        continue;
      }
      for (let frame = 0; frame < episode.length; frame += 1) {
        const row = read[start + frame];
        if (!row) {
          frameProblems.push(`${file} ends before episode ${episode.index} does`);
          break;
        }
        if (toNumber(row['episode_index']) !== episode.index) {
          frameProblems.push(`${file} row ${start + frame} is not episode ${episode.index}`);
          break;
        }
        if (toNumber(row['frame_index']) !== frame) {
          frameProblems.push(`${file} episode ${episode.index} frame ${frame} is labelled ${row['frame_index']}`);
          break;
        }
        if (Math.abs(toNumber(row['timestamp']) - frame / info.fps) > 1e-3) {
          frameProblems.push(`${file} episode ${episode.index} frame ${frame} is stamped ${row['timestamp']}`);
          break;
        }
        if (frame > 0 && toNumber(row['task_index']) !== toNumber(read[start]!['task_index'])) {
          taskProblems.push(`${file} episode ${episode.index} changes task at frame ${frame}`);
          break;
        }
      }
    }
    if (options.checkFrames) {
      const accounted = inFile.reduce((sum, episode) => sum + episode.length, 0);
      if (accounted !== read.length) {
        frameProblems.push(`${file} holds ${read.length} rows and the metadata accounts for ${accounted}`);
      }
    }
  }

  const episodes = layout.episodes.map((episode) => {
    if (episode.tasks.length > 0) return episode;
    const task = episodeTasksByName.get(episode.index);
    return task === undefined ? episode : { ...episode, tasks: [task] };
  });

  return { episodes, rows, frameProblems, taskProblems };
}

export async function readDatasetIndex(root: string): Promise<DatasetIndex> {
  const layout = await readLayout(root);
  const scan = await scanChunks(layout, { checkFrames: false });
  return {
    root,
    info: layout.info,
    episodes: scan.episodes,
    tasks: layout.tasks,
    dataFiles: layout.dataFiles,
    episodeFiles: layout.episodeFiles,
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
 * and the data chunks, in one pass over the chunks: the row counts and the frames
 * come from the same read, so nothing here is the metadata agreeing with itself.
 */
export async function verifyDataset(root: string): Promise<DatasetVerifyResult> {
  const layout = await readLayout(root);
  const { info, tasks, dataFiles } = layout;
  const checks: DatasetCheck[] = [];

  const scan = await scanChunks(layout, { checkFrames: true });
  const episodes = scan.episodes;
  const totalFrames = episodes.reduce((sum, episode) => sum + episode.length, 0);

  checks.push(check('total_episodes', info.totalEpisodes, episodes.length));
  checks.push(check('total_frames', info.totalFrames, totalFrames));
  checks.push(check('total_tasks', info.totalTasks, tasks.length));
  checks.push(check('fps is a rate above zero', 'true', String(info.fps > 0)));

  const unnamed = episodes.filter((episode) => episode.tasks.length === 0).length;
  checks.push(check('every episode names a task', 'all', unnamed === 0 ? 'all' : `${unnamed} unnamed`));

  const distinctTasks = new Set(episodes.flatMap((episode) => episode.tasks));
  if (distinctTasks.size > 0 && unnamed === 0) {
    checks.push(check('tasks used match the task table', info.totalTasks, distinctTasks.size));
  }

  const indicesDense = episodes.every((episode, position) => episode.index === position);
  checks.push(check('episode indices are 0 to n-1', 'dense', indicesDense ? 'dense' : 'not dense'));

  const lengthsAgree = episodes.every((episode) => episode.length === episode.datasetTo - episode.datasetFrom);
  checks.push(
    check(
      'every episode length equals its row range',
      'all',
      lengthsAgree ? 'all' : `${episodes.filter((e) => e.length !== e.datasetTo - e.datasetFrom).length} disagree`,
    ),
  );

  const tiled = episodes.every((episode, position) =>
    position === 0 ? episode.datasetFrom === 0 : episode.datasetFrom === episodes[position - 1]!.datasetTo,
  );
  checks.push(check('row ranges tile the dataset with no gap', 'tiled', tiled ? 'tiled' : 'gap or overlap'));

  const known = new Set(dataFiles);
  const framesPerFile = new Map<string, number>();
  const missing: string[] = [];
  for (const episode of episodes) {
    const file = dataFilePath(info, episode.dataChunk, episode.dataFile);
    if (!known.has(file)) {
      missing.push(`episode ${episode.index} asks for ${file}`);
      continue;
    }
    framesPerFile.set(file, (framesPerFile.get(file) ?? 0) + episode.length);
  }
  checks.push(
    check('every data chunk the metadata names exists', 'all', missing.length === 0 ? 'all' : missing.slice(0, 3).join('; ')),
  );

  const rowCountProblems: string[] = [];
  for (const [file, frames] of framesPerFile) {
    const rows = await parquetRowCount(path.join(root, file));
    if (rows !== frames) rowCountProblems.push(`${file} holds ${rows} rows, metadata claims ${frames}`);
  }
  checks.push(
    check(
      'chunk row counts equal the frames the metadata claims',
      'all',
      rowCountProblems.length === 0 ? 'all' : rowCountProblems.slice(0, 3).join('; '),
    ),
  );

  checks.push(
    check(
      'every frame in every chunk is where the metadata says',
      'all',
      scan.frameProblems.length === 0 ? 'all' : scan.frameProblems.slice(0, 3).join('; '),
    ),
  );
  checks.push(
    check(
      'an episode never changes task mid way',
      'all',
      scan.taskProblems.length === 0 ? 'all' : scan.taskProblems.slice(0, 3).join('; '),
    ),
  );

  checks.push(...(await checkVideos(layout, episodes)));

  const computed = {
    totalEpisodes: episodes.length,
    totalFrames,
    totalTasks: tasks.length,
    fps: info.fps,
    dataFiles: dataFiles.length,
    rowsInChunks: scan.rows,
  };
  const ok = checks.every((entry) => !entry.checked || entry.ok);
  return { root, info, computed, checks, ok };
}

export function dataFilePath(info: DatasetInfo, chunk: number, file: number): string {
  return expandTemplate(info.dataPath, { chunk_index: chunk, file_index: file });
}

/**
 * The dataset-wide index of the first row in one data file.
 *
 * `datasetFrom` and `datasetTo` are positions in the whole dataset, not in the file the episode
 * lives in: LeRobot v3 numbers frames continuously across chunks, so episode 400 in
 * `data/chunk-001/file-000.parquet` carries something like 84,000 rather than 214. A parquet read
 * is positioned **inside one file**, so every row window has to subtract this base first.
 *
 * A dataset with a single chunk has a base of 0, which is why a hand-written fixture never showed
 * the defect: the global index and the file index were the same number.
 */
/** One data file's episodes in index order, with the dataset index its first row sits at. */
interface FileRows {
  readonly base: number;
  readonly episodes: readonly Episode[];
}

/**
 * Built once per parsed index, because the question is asked once per episode.
 *
 * Expanding a path template per episode per caller is fine for a fixture and quadratic for a
 * 10,000-episode export: the query scorer asks about every episode, and each answer used to walk
 * the whole list again.
 */
const fileRows = new WeakMap<DatasetIndex, ReadonlyMap<string, FileRows>>();

function fileRowsOf(index: DatasetIndex): ReadonlyMap<string, FileRows> {
  const known = fileRows.get(index);
  if (known !== undefined) return known;
  const built = new Map<string, { base: number; episodes: Episode[] }>();
  for (const episode of [...index.episodes].sort((a, b) => a.index - b.index)) {
    const file = dataFilePath(index.info, episode.dataChunk, episode.dataFile);
    const entry = built.get(file);
    if (entry === undefined) built.set(file, { base: episode.datasetFrom, episodes: [episode] });
    else {
      entry.episodes.push(episode);
      entry.base = Math.min(entry.base, episode.datasetFrom);
    }
  }
  fileRows.set(index, built);
  return built;
}

/** The episodes a data file holds, in index order. */
export function episodesInFile(index: DatasetIndex, file: string): readonly Episode[] {
  return fileRowsOf(index).get(file)?.episodes ?? [];
}

export function chunkFileBase(index: DatasetIndex, file: string): number {
  return fileRowsOf(index).get(file)?.base ?? 0;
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
 * Video files are named in the metadata but they are not part of the totals, and
 * a reader handed a dataset with the videos left off disk must say that rather
 * than claim they are there.
 */
async function checkVideos(
  layout: DatasetLayout,
  episodes: readonly Episode[],
): Promise<DatasetCheck[]> {
  const { info, root } = layout;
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
