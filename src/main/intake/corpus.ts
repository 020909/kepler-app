/**
 * Writing the take table the gates already read.
 *
 * The whole point of the ladder is that what comes out of it is not a second kind of corpus: it is
 * a LeRobot v3 table, and the audit's six checks, the episode table and the reference sets read it
 * with the code they already have. A converted folder that needed its own reader would need its own
 * gates too, and a gate written for one corpus is a gate nobody trusts for another.
 *
 * Two things are deliberate here. The write is staged and renamed, the way the environment build is,
 * so a conversion that dies half way leaves the previous conversion rather than a table whose
 * metadata and data disagree. And the provenance — the format, the fields mapped, the holes — is
 * written **into** `meta/info.json` under `kepler_intake`, so the corpus carries the sentence about
 * what it could not reconstruct even after the card has been closed and the folder moved.
 */
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parquetWriteFile } from 'hyparquet-writer';
import type { IntakeChecks, IntakeField, IntakeFormat, IntakeHole, IntakeIgnored } from '../../shared/intake.ts';
import { auditDataset } from '../audit/index.ts';

/** Where a conversion lands, inside the folder it read, beside the pins. */
export const TAKES_FOLDER = path.join('.kepler', 'intake');

const DATA_PATH = 'data/chunk-000/file-000.parquet';
const EPISODES_PATH = 'meta/episodes/chunk-000/file-000.parquet';
const TASKS_PATH = 'meta/tasks.parquet';

export interface DraftEpisode {
  /** The name the foreign folder gave this episode, so a person can find the original. */
  readonly source: string;
  readonly task: string | null;
  /** In order. For a folder with no clock these are step indices, and `clock` says so. */
  readonly stamps: readonly number[];
  readonly states: readonly (readonly number[])[];
  readonly actions: readonly (readonly number[])[] | null;
}

export interface Draft {
  readonly format: IntakeFormat;
  readonly filesRead: readonly string[];
  readonly fields: readonly IntakeField[];
  readonly holes: readonly IntakeHole[];
  readonly ignored: readonly IntakeIgnored[];
  readonly episodes: readonly DraftEpisode[];
  /** Whether the stamps are seconds from the recordings or a step count standing in for one. */
  readonly clock: 'message-stamps' | 'step-index';
  /** Set when the format was recognised but nothing could be made of it, in a sentence. */
  readonly refusal: string | null;
}

export const emptyDraft = (format: IntakeFormat, refusal: string): Draft => ({
  format,
  filesRead: [],
  fields: [],
  holes: [],
  ignored: [],
  episodes: [],
  clock: 'step-index',
  refusal,
});

/**
 * The rate the stamps imply: one over the median interval between them.
 *
 * The median rather than the mean because one dropped frame should not change the rate a corpus
 * declares, and it is stated as measured from the stamps rather than as the rate the rig claims,
 * which is the number the cadence check is supposed to test.
 */
export function measuredFps(stamps: readonly number[]): number | null {
  const deltas: number[] = [];
  for (let index = 1; index < stamps.length; index += 1) {
    const delta = stamps[index]! - stamps[index - 1]!;
    if (Number.isFinite(delta) && delta > 0) deltas.push(delta);
  }
  if (deltas.length === 0) return null;
  deltas.sort((a, b) => a - b);
  const median = deltas[Math.floor(deltas.length / 2)]!;
  return Number((1 / median).toFixed(4));
}

interface Feature {
  readonly dtype: string;
  readonly shape: (number | null)[];
}

function featuresOf(stateWidth: number, actionWidth: number | null): Record<string, Feature> {
  const features: Record<string, Feature> = { 'observation.state': { dtype: 'float64', shape: [stateWidth] } };
  if (actionWidth !== null) features['action'] = { dtype: 'float64', shape: [actionWidth] };
  return features;
}

const doubleList = (name: string) =>
  [
    { name, repetition_type: 'OPTIONAL' as const, converted_type: 'LIST' as const, num_children: 1 },
    { name: 'list', repetition_type: 'REPEATED' as const, num_children: 1 },
    { name: 'element', type: 'DOUBLE' as const, repetition_type: 'REQUIRED' as const },
  ];

const stringList = (name: string) =>
  [
    { name, repetition_type: 'OPTIONAL' as const, converted_type: 'LIST' as const, num_children: 1 },
    { name: 'list', repetition_type: 'REPEATED' as const, num_children: 1 },
    { name: 'element', type: 'BYTE_ARRAY' as const, converted_type: 'UTF8' as const, repetition_type: 'REQUIRED' as const },
  ];

export interface WrittenCorpus {
  readonly destination: string;
  readonly frames: number;
}

/**
 * Writes the draft as a v3 table and returns where it landed.
 *
 * A draft whose episodes carry different state widths cannot be one table — the format has one
 * `observation.state` shape — so the width is taken from the first episode and the mismatch is a
 * hole rather than a truncation. A reader that silently widened on the fly would make the columns
 * mean different things on different rows.
 */
export async function writeCorpus(root: string, draft: Draft): Promise<WrittenCorpus> {
  const destination = path.join(root, TAKES_FOLDER);
  const staging = `${destination}.staging-${process.pid}`;
  await rm(staging, { recursive: true, force: true });
  await mkdir(path.join(staging, 'meta', 'episodes', 'chunk-000'), { recursive: true });
  await mkdir(path.join(staging, 'data', 'chunk-000'), { recursive: true });

  const first = draft.episodes[0]!;
  const stateWidth = first.states[0]?.length ?? 0;
  const hasActions = draft.episodes.every((episode) => episode.actions !== null);
  const actionWidth = hasActions ? (first.actions?.[0]?.length ?? 0) : null;
  const tasks = [...new Set(draft.episodes.flatMap((episode) => (episode.task === null ? [] : [episode.task])))];
  const taskIndex = new Map(tasks.map((task, index) => [task, index]));

  const dataColumns: { name: string; data: unknown[] }[] = [
    { name: 'episode_index', data: [] },
    { name: 'frame_index', data: [] },
    { name: 'timestamp', data: [] },
    { name: 'task_index', data: [] },
    { name: 'observation.state', data: [] },
  ];
  if (hasActions) dataColumns.push({ name: 'action', data: [] });

  const episodeRows = { index: [] as number[], length: [] as number[], tasks: [] as string[][], from: [] as number[], to: [] as number[] };
  let frames = 0;

  for (let ordinal = 0; ordinal < draft.episodes.length; ordinal += 1) {
    const episode = draft.episodes[ordinal]!;
    const start = episode.stamps[0] ?? 0;
    const from = frames;
    for (let frame = 0; frame < episode.stamps.length; frame += 1) {
      dataColumns[0]!.data.push(ordinal);
      dataColumns[1]!.data.push(frame);
      dataColumns[2]!.data.push(Number((episode.stamps[frame]! - start).toFixed(6)));
      dataColumns[3]!.data.push(episode.task === null ? -1 : (taskIndex.get(episode.task) ?? -1));
      dataColumns[4]!.data.push([...(episode.states[frame] ?? [])]);
      if (hasActions) dataColumns[5]!.data.push([...(episode.actions?.[frame] ?? [])]);
    }
    frames += episode.stamps.length;
    episodeRows.index.push(ordinal);
    episodeRows.length.push(episode.stamps.length);
    episodeRows.tasks.push(episode.task === null ? [] : [episode.task]);
    episodeRows.from.push(from);
    episodeRows.to.push(frames);
  }

  const fps = draft.clock === 'message-stamps' ? (measuredFps(draft.episodes.flatMap((episode) => episode.stamps)) ?? 0) : 0;

  const info = {
    codebase_version: 'v3.0',
    total_episodes: draft.episodes.length,
    total_frames: frames,
    total_tasks: tasks.length,
    chunks_size: 1000,
    fps,
    data_path: 'data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet',
    video_path: null,
    splits: draft.episodes.length === 0 ? {} : { train: `0:${draft.episodes.length}` },
    features: featuresOf(stateWidth, actionWidth),
    kepler_intake: {
      version: 1,
      format: draft.format,
      clock: draft.clock,
      fields: draft.fields,
      holes: draft.holes,
      ignored: draft.ignored,
      filesRead: draft.filesRead,
    },
  };

  await writeFile(path.join(staging, 'meta', 'info.json'), `${JSON.stringify(info, null, 2)}\n`, 'utf8');

  await parquetWriteFile({
    filename: path.join(staging, TASKS_PATH),
    columnData: [
      { name: 'task_index', data: Int32Array.from(tasks.map((_, index) => index)) },
      { name: 'task', data: tasks, type: 'STRING' },
    ],
  });

  await parquetWriteFile({
    filename: path.join(staging, EPISODES_PATH),
    columnData: [
      { name: 'episode_index', data: Int32Array.from(episodeRows.index) },
      { name: 'length', data: Int32Array.from(episodeRows.length) },
      { name: 'tasks', data: episodeRows.tasks },
      { name: 'dataset_from_index', data: Int32Array.from(episodeRows.from) },
      { name: 'dataset_to_index', data: Int32Array.from(episodeRows.to) },
      { name: 'data/chunk_index', data: Int32Array.from(episodeRows.index.map(() => 0)) },
      { name: 'data/file_index', data: Int32Array.from(episodeRows.index.map(() => 0)) },
    ],
    schema: [
      { name: 'root', num_children: 7 },
      { name: 'episode_index', type: 'INT32', repetition_type: 'REQUIRED' },
      { name: 'length', type: 'INT32', repetition_type: 'REQUIRED' },
      ...stringList('tasks'),
      { name: 'dataset_from_index', type: 'INT32', repetition_type: 'REQUIRED' },
      { name: 'dataset_to_index', type: 'INT32', repetition_type: 'REQUIRED' },
      { name: 'data/chunk_index', type: 'INT32', repetition_type: 'REQUIRED' },
      { name: 'data/file_index', type: 'INT32', repetition_type: 'REQUIRED' },
    ],
  });

  const dataSchema = [
    { name: 'root', num_children: dataColumns.length },
    { name: 'episode_index', type: 'INT32' as const, repetition_type: 'REQUIRED' as const },
    { name: 'frame_index', type: 'INT32' as const, repetition_type: 'REQUIRED' as const },
    { name: 'timestamp', type: 'DOUBLE' as const, repetition_type: 'REQUIRED' as const },
    { name: 'task_index', type: 'INT32' as const, repetition_type: 'REQUIRED' as const },
    ...doubleList('observation.state'),
    ...(hasActions ? doubleList('action') : []),
  ];
  await parquetWriteFile({
    filename: path.join(staging, DATA_PATH),
    columnData: dataColumns,
    schema: dataSchema,
  });

  await rm(destination, { recursive: true, force: true });
  await rename(staging, destination);
  return { destination, frames };
}

/**
 * The audit's own report, over the table that was just written.
 *
 * It is called here rather than by the surface so the gates cannot be skipped: a conversion that
 * reported nothing about what the six checks found would be a promise, and the checks exist because
 * the promise is what a foreign corpus breaks.
 */
export async function runChecks(destination: string, budgetMs = 5000): Promise<IntakeChecks> {
  const report = await auditDataset({ root: destination, budgetMs });
  return {
    episodes: report.episodes,
    frames: report.frames,
    complete: report.complete,
    total: report.flags.length,
    byKind: report.byKind,
    first: report.flags.slice(0, 12),
  };
}
