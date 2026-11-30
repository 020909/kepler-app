/**
 * The other half of the reader: a LeRobot v3 dataset, written from rows.
 *
 * The build has read v3 since step 2 and has never written one. It needs to now, because the
 * simulator's first job is data generation and a generator that cannot produce the format the
 * record reads is a generator whose output nothing can audit. So this writes exactly the layout
 * `src/main/lerobot/index.ts` reads: `meta/info.json`, `meta/tasks.parquet`, the episode metadata
 * and one data chunk, with `observation.state` and `action` as real list columns — the shape a
 * recorded export has, not a flat one the reader would silently skip.
 *
 * Two things here are deliberate.
 *
 * **The provenance travels in `info.json`.** LeRobot's metadata is a plain JSON object and its own
 * reader ignores keys it does not know, so a `kepler` block sits beside `fps` and `features`
 * without pretending to be part of LeRobot. A generated dataset that omits it reads as a recording,
 * which is the failure this block exists to prevent.
 *
 * **Nothing is compressed twice.** Parquet's own snappy compression is on, and the files are small
 * enough that 200 episodes are a couple of megabytes — a dataset a laptop can hold in memory while
 * it writes, which is the whole point of the bound.
 */
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parquetWriteBuffer } from 'hyparquet-writer';
import type { DatasetEpisodeRows, GeneratedProvenance } from '../../shared/lerobot.ts';

/** The column names the reader knows, in the order the file writes them. */
export const DATA_COLUMNS = [
  'episode_index',
  'frame_index',
  'timestamp',
  'task_index',
  'observation.state',
  'action',
  'observation.cup',
  'observation.drawer',
  'success',
] as const;

export interface WriteDatasetOptions {
  readonly root: string;
  readonly robotType: string;
  readonly task: string;
  readonly fps: number;
  /** The state and action width, and the names of those columns, from the arm's own joint table. */
  readonly jointNames: readonly string[];
  readonly episodes: readonly DatasetEpisodeRows[];
  readonly provenance: GeneratedProvenance;
}

interface Column {
  readonly name: string;
  readonly data: readonly unknown[];
  readonly type?: string;
  /** A list column's element type, with the three schema elements a parquet LIST needs. */
  readonly list?: string;
}

function schemaElement(type: string): Record<string, unknown> {
  return type === 'STRING' ? { type: 'BYTE_ARRAY', converted_type: 'UTF8' } : { type };
}

function listElements(name: string, element: string): Record<string, unknown>[] {
  return [
    { name, repetition_type: 'REQUIRED', num_children: 1, converted_type: 'LIST' },
    { name: 'list', repetition_type: 'REPEATED', num_children: 1 },
    { name: 'element', ...schemaElement(element), repetition_type: 'REQUIRED' },
  ];
}

/**
 * A parquet file from these columns.
 *
 * hyparquet-writer takes an explicit preorder schema, and that is how a list column is written at
 * all: the group carries three elements and the data is one array per row. Without this the state
 * vector would go out as six scalar columns the audit cannot find, and a gate with nothing to read
 * passes everything.
 */
export function parquetBytes(columns: readonly Column[]): Buffer {
  const schema: Record<string, unknown>[] = [{ name: 'root', num_children: columns.length }];
  for (const column of columns) {
    if (column.list !== undefined) {
      schema.push(...listElements(column.name, column.list));
    } else {
      schema.push({ name: column.name, ...schemaElement(column.type ?? 'DOUBLE'), repetition_type: 'REQUIRED' });
    }
  }
  const buffer = parquetWriteBuffer({
    columnData: columns.map((column) => ({ name: column.name, data: column.data as never })),
    schema: schema as never,
  });
  const bytes = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : new Uint8Array(buffer as ArrayBufferLike);
  return Buffer.from(bytes);
}

function vectorColumn(name: string, rows: readonly (readonly unknown[])[], element: string): Column {
  return { name, data: rows.map((row) => [...row]), list: element };
}

function feature(shape: readonly number[], names: readonly string[] | null, dtype: string): Record<string, unknown> {
  return {
    dtype,
    shape,
    ...(names === null ? { names: null } : { names: [names] }),
  };
}

/**
 * Write the dataset, and say what it wrote.
 *
 * The byte count is the sum of the files this call wrote, measured after writing rather than
 * estimated, because "a couple of megabytes" is a claim a person can check against the disk.
 */
export async function writeGeneratedDataset(options: WriteDatasetOptions): Promise<{
  readonly root: string;
  readonly files: readonly string[];
  readonly bytes: number;
}> {
  const { root, episodes, fps } = options;
  const frames = episodes.reduce((total, episode) => total + episode.timestamps.length, 0);
  const width = episodes[0]?.states[0]?.length ?? options.jointNames.length;
  const actionWidth = episodes[0]?.actions[0]?.length ?? width;
  const cupWidth = episodes[0]?.cup[0]?.length ?? 3;

  const write = async (relative: string, bytes: Uint8Array): Promise<void> => {
    const absolute = path.join(root, relative);
    await mkdir(path.dirname(absolute), { recursive: true });
    await writeFile(absolute, bytes);
  };

  const info = {
    codebase_version: 'v3.0',
    robot_type: options.robotType,
    total_episodes: episodes.length,
    total_frames: frames,
    total_tasks: 1,
    chunks_size: 1000,
    fps,
    splits: { train: `0:${episodes.length}` },
    data_path: 'data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet',
    video_path: null,
    // The audit bounds its read by this, so a generated dataset whose every episode is the same
    // length can be scanned without reading the whole chunk to find out.
    frames_per_episode: Math.max(...episodes.map((episode) => episode.timestamps.length), 0),
    features: {
      'observation.state': feature([width], options.jointNames, 'float32'),
      action: feature([actionWidth], options.jointNames, 'float32'),
      'observation.cup': feature([cupWidth], ['x', 'y', 'z'], 'float32'),
      'observation.drawer': feature([1], ['slide'], 'float32'),
      success: feature([1], null, 'bool'),
      timestamp: feature([1], null, 'float32'),
      frame_index: feature([1], null, 'int64'),
      episode_index: feature([1], null, 'int64'),
      task_index: feature([1], null, 'int64'),
    },
    kepler: options.provenance,
  };
  await write('meta/info.json', Buffer.from(`${JSON.stringify(info, null, 2)}\n`, 'utf8'));

  await write(
    'meta/tasks.parquet',
    parquetBytes([
      { name: 'task_index', data: [0n], type: 'INT64' },
      { name: 'task', data: [options.task], type: 'STRING' },
    ]),
  );

  const episodeRows: Column[] = [
    { name: 'episode_index', data: episodes.map((episode) => BigInt(episode.index)), type: 'INT64' },
    { name: 'length', data: episodes.map((episode) => BigInt(episode.timestamps.length)), type: 'INT64' },
    { name: 'task_index', data: episodes.map(() => 0n), type: 'INT64' },
    {
      name: 'dataset_from_index',
      data: episodes.map((_, at) => BigInt(episodes.slice(0, at).reduce((total, episode) => total + episode.timestamps.length, 0))),
      type: 'INT64',
    },
    {
      name: 'dataset_to_index',
      data: episodes.map((_, at) => BigInt(episodes.slice(0, at + 1).reduce((total, episode) => total + episode.timestamps.length, 0))),
      type: 'INT64',
    },
    { name: 'data/chunk_index', data: episodes.map(() => 0n), type: 'INT64' },
    { name: 'data/file_index', data: episodes.map(() => 0n), type: 'INT64' },
    vectorColumn('tasks', episodes.map(() => [options.task]), 'STRING'),
  ];
  await write('meta/episodes/chunk-000/file-000.parquet', parquetBytes(episodeRows));

  const flat = <T>(pick: (episode: DatasetEpisodeRows) => readonly T[]): T[] => episodes.flatMap(pick);
  const dataRows: Column[] = [
    { name: 'episode_index', data: flat((episode) => episode.timestamps.map(() => BigInt(episode.index))), type: 'INT64' },
    { name: 'frame_index', data: flat((episode) => episode.timestamps.map((_, frame) => BigInt(frame))), type: 'INT64' },
    { name: 'timestamp', data: flat((episode) => episode.timestamps), type: 'DOUBLE' },
    { name: 'task_index', data: flat((episode) => episode.timestamps.map(() => 0n)), type: 'INT64' },
    vectorColumn('observation.state', flat((episode) => episode.states), 'FLOAT'),
    vectorColumn('action', flat((episode) => episode.actions), 'FLOAT'),
    vectorColumn('observation.cup', flat((episode) => episode.cup), 'FLOAT'),
    vectorColumn('observation.drawer', flat((episode) => episode.drawer.map((value) => [value])), 'FLOAT'),
    { name: 'success', data: flat((episode) => episode.success), type: 'BOOLEAN' },
  ];
  await write('data/chunk-000/file-000.parquet', parquetBytes(dataRows));

  const files = ['meta/info.json', 'meta/tasks.parquet', 'meta/episodes/chunk-000/file-000.parquet', 'data/chunk-000/file-000.parquet'];
  let bytes = 0;
  for (const relative of files) {
    const written = await stat(path.join(root, relative));
    bytes += written.size;
  }
  return { root, files, bytes };
}
