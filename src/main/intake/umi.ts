/**
 * UMI, read as zarr arrays beside their mp4s and a descriptor.
 *
 * A UMI session is a zarr store written by the replay-buffer scripts: `data/` holds the tracked
 * end-effector signal as one array per channel, and `meta/episode_ends` says where each demonstration
 * ends. That is a documented and simple container — a `.zarray` JSON per array and raw chunk files —
 * so this reader decodes the subset it can honestly decode: little-endian numbers, no compressor,
 * C order. Anything else is named: a chunk compressed with zstd is a hole that says so, not a vector
 * of zeros, and the mp4s beside the arrays are a hole that says the corpus carries no pixels.
 *
 * The descriptor is read for the one thing it usually knows and the arrays do not: what the task was.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { IntakeField, IntakeHole, IntakeIgnored } from '../../shared/intake.ts';
import type { Draft, DraftEpisode } from './corpus.ts';

/** How many rows of one array this reader will hold before it stops and says so. */
export const ARRAY_CAP_ROWS = 100_000;

const STATE_CHANNELS = ['robot0_eef_pos', 'robot0_eef_rot_axis_angle', 'robot0_gripper_width'] as const;
const STAMP_CHANNELS = ['timestamp', 'timestamps', 'time'] as const;
const ACTION_CHANNELS = ['action', 'actions'] as const;
const EPISODE_ENDS = ['episode_ends', 'episode_ends_by_env', 'episode_ends_by_env_0'];
const KNOWN_KEYS = new Set([
  'task',
  'task_name',
  'language_instruction',
  'zarr_path',
  'zarr',
  'video_path',
  'videos',
  'episodes',
  'episode_indices',
  'n_demos',
  'camera_names',
  'robot_type',
]);

interface ZarrArray {
  readonly name: string;
  readonly file: string;
  readonly shape: readonly number[];
  readonly dtype: string;
}

async function listArrays(directory: string, depth: number, prefix: string, found: ZarrArray[]): Promise<void> {
  if (depth > 3) return;
  const names = await readdir(directory, { withFileTypes: true }).catch(() => []);
  for (const entry of names) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const child = path.join(directory, entry.name);
    const name = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    const marker = await readFile(path.join(child, '.zarray'), 'utf8').catch(() => null);
    if (marker !== null) {
      const parsed = JSON.parse(marker) as Record<string, unknown>;
      found.push({
        name,
        file: child,
        shape: Array.isArray(parsed['shape']) ? (parsed['shape'] as number[]) : [],
        dtype: String(parsed['dtype'] ?? ''),
      });
      continue;
    }
    await listArrays(child, depth + 1, name, found);
  }
}

const DTYPE_WIDTH: Readonly<Record<string, number>> = { '<f4': 4, '<f8': 8, '<i4': 4, '<i8': 8, '<u4': 4, '<u8': 8, '|u1': 1 };
const DTYPE_READ: Readonly<Record<string, (buffer: Buffer, offset: number) => number>> = {
  '<f4': (buffer, offset) => buffer.readFloatLE(offset),
  '<f8': (buffer, offset) => buffer.readDoubleLE(offset),
  '<i4': (buffer, offset) => buffer.readInt32LE(offset),
  '<i8': (buffer, offset) => Number(buffer.readBigInt64LE(offset)),
  '<u4': (buffer, offset) => buffer.readUInt32LE(offset),
  '<u8': (buffer, offset) => Number(buffer.readBigUInt64LE(offset)),
  '|u1': (buffer, offset) => buffer.readUInt8(offset),
};

/**
 * One array, as rows of numbers.
 *
 * A chunk file is the raw bytes of its block in C order, so reading is an offset per element and
 * the only real work is placing a chunk's rows at the right row of the array. A dtype or a
 * compressor outside the table above returns a sentence rather than a partial array: half an array
 * is worse than none, because it is indistinguishable from a short recording.
 */
function storageProblem(marker: Record<string, unknown>, dtype: string): string | null {
  const format = Number(marker['zarr_format'] ?? 0);
  if (format !== 2) return `zarr format ${format}, and this reader reads format 2`;
  const compressor = marker['compressor'];
  if (compressor !== null && compressor !== undefined) {
    const named = typeof compressor === 'object' && compressor !== null ? String((compressor as Record<string, unknown>)['id'] ?? 'unknown') : String(compressor);
    return `chunks compressed with ${named}, which this reader does not decode`;
  }
  if (marker['filters'] !== null && marker['filters'] !== undefined) return 'chunk filters, which this reader does not apply';
  if (String(marker['order'] ?? 'C') !== 'C') return 'Fortran order, which this reader does not read';
  if (DTYPE_READ[dtype] === undefined) return `dtype ${dtype || 'unknown'}, which this reader does not decode`;
  return null;
}

async function readArray(array: ZarrArray): Promise<{ rows: number[][] } | { unsupported: string }> {
  const marker = JSON.parse(await readFile(path.join(array.file, '.zarray'), 'utf8')) as Record<string, unknown>;
  const problem = storageProblem(marker, array.dtype);
  if (problem !== null) return { unsupported: problem };

  const read = DTYPE_READ[array.dtype]!;
  const width = DTYPE_WIDTH[array.dtype]!;

  const chunks = Array.isArray(marker['chunks']) ? (marker['chunks'] as number[]) : [];
  if (array.shape.length === 0 || array.shape.length > 2 || chunks.length !== array.shape.length) {
    return { unsupported: `shape [${array.shape.join(', ')}], and this reader reads one and two dimensional arrays` };
  }
  const rows = Math.min(array.shape[0] ?? 0, ARRAY_CAP_ROWS);
  const width_ = array.shape.length === 2 ? (array.shape[1] ?? 0) : 1;
  const rowChunk = chunks[0] ?? rows;
  const columnChunk = array.shape.length === 2 ? (chunks[1] ?? width_) : 1;
  const out: number[][] = Array.from({ length: rows }, () => new Array<number>(width_).fill(Number.NaN));

  for (let start = 0; start < rows; start += rowChunk) {
    for (let column = 0; column < width_; column += columnChunk) {
      const suffix = array.shape.length === 2 ? `${start / rowChunk}.${column / columnChunk}` : `${start / rowChunk}`;
      const bytes = await readFile(path.join(array.file, suffix)).catch(() => null);
      if (bytes === null) return { unsupported: `a missing chunk file ${suffix}` };
      const blockRows = Math.min(rowChunk, array.shape[0]! - start);
      const blockColumns = Math.min(columnChunk, width_ - column);
      if (bytes.length < blockRows * blockColumns * width) {
        return { unsupported: `a short chunk file ${suffix}` };
      }
      for (let row = 0; row < blockRows && start + row < rows; row += 1) {
        for (let inner = 0; inner < blockColumns; inner += 1) {
          out[start + row]![column + inner] = read(bytes, (row * blockColumns + inner) * width);
        }
      }
    }
  }
  return { rows: out };
}

async function countVideos(directory: string, depth: number): Promise<number> {
  if (depth > 2) return 0;
  let total = 0;
  const names = await readdir(directory, { withFileTypes: true }).catch(() => []);
  for (const entry of names) {
    if (entry.name.startsWith('.')) continue;
    if (entry.isDirectory()) total += await countVideos(path.join(directory, entry.name), depth + 1);
    else if (/\.(mp4|mov)$/i.test(entry.name)) total += 1;
  }
  return total;
}

function aligned(rowsByChannel: readonly { rows: number[][]; channel: string }[]): number {
  return rowsByChannel.reduce((least, entry) => Math.min(least, entry.rows.length), Number.POSITIVE_INFINITY);
}

function column(rows: readonly number[][], index: number): number[] {
  return rows.map((row) => row[index] ?? Number.NaN);
}

export async function readUmi(root: string): Promise<Draft> {
  const descriptorFile = path.join(root, 'dataset.json');
  const descriptorText = await readFile(descriptorFile, 'utf8').catch(() => null);
  let descriptor: Record<string, unknown> = {};
  const holes: IntakeHole[] = [];
  const ignored: IntakeIgnored[] = [];
  const fields: IntakeField[] = [];
  const filesRead: string[] = [];

  if (descriptorText !== null) {
    filesRead.push('dataset.json');
    try {
      const parsed = JSON.parse(descriptorText) as unknown;
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) descriptor = parsed as Record<string, unknown>;
      else holes.push({ name: 'descriptor', sentence: 'dataset.json is not an object, so nothing in it was read' });
    } catch {
      holes.push({ name: 'descriptor', sentence: 'dataset.json is not valid JSON, so nothing in it was read' });
    }
  } else {
    holes.push({ name: 'descriptor', sentence: 'there is no dataset.json in this folder, so no task name came from a descriptor' });
  }

  const arrays: ZarrArray[] = [];
  await listArrays(root, 0, '', arrays);
  const byName = new Map<string, ZarrArray>();
  for (const array of arrays) {
    byName.set(array.name, array);
    byName.set(array.name.split('/').pop() ?? array.name, array);
  }

  const readChannel = async (names: readonly string[]): Promise<{ channel: string; rows: number[][] } | null> => {
    for (const name of names) {
      const array = byName.get(name);
      if (array === undefined) continue;
      const decoded = await readArray(array);
      if ('unsupported' in decoded) {
        holes.push({ name: `array ${name}`, sentence: `${name} is stored as ${decoded.unsupported}` });
        continue;
      }
      filesRead.push(array.name);
      return { channel: array.name, rows: decoded.rows };
    }
    return null;
  };

  const refusalWithoutFrames = (sentence: string): Draft => ({
    format: 'umi',
    filesRead,
    fields,
    holes,
    ignored,
    episodes: [],
    clock: 'step-index',
    refusal: sentence,
  });

  if (arrays.length === 0) return refusalWithoutFrames(`there is no zarr array under ${root}, so there is no state to read`);

  const stateChannel = await readChannel(['state', 'obs/state']);
  const stateParts: { channel: string; rows: number[][] }[] = [];
  if (stateChannel !== null) stateParts.push(stateChannel);
  for (const name of STATE_CHANNELS) {
    const part = await readChannel([name]);
    if (part !== null) stateParts.push(part);
  }
  if (stateParts.length === 0) {
    return refusalWithoutFrames(
      `the zarr store holds ${arrays.map((array) => array.name).slice(0, 4).join(', ') || 'no arrays'} and none of them is an end-effector state channel this reader maps`,
    );
  }

  const stamps = await readChannel(STAMP_CHANNELS);
  const actions = await readChannel(ACTION_CHANNELS);
  const ends = await readChannel(EPISODE_ENDS);

  const rows = aligned(stateParts);
  if (rows === 0 || !Number.isFinite(rows)) return refusalWithoutFrames('the state arrays hold no row, so there is no frame to make an episode from');
  for (const part of stateParts) {
    if (part.rows.length > rows) {
      holes.push({
        name: `array ${part.channel}`,
        sentence: `${part.channel} holds ${part.rows.length} rows and the shortest state channel holds ${rows}, so the last ${part.rows.length - rows} are not in the corpus`,
      });
    }
  }

  const stateRows: number[][] = [];
  for (let row = 0; row < rows; row += 1) {
    const values: number[] = [];
    for (const part of stateParts) values.push(...(part.rows[row] ?? []));
    stateRows.push(values);
  }
  const actionRows = actions === null ? null : actions.rows.slice(0, rows);
  if (actions !== null && actions.rows.length !== rows) {
    holes.push({
      name: 'action alignment',
      sentence: `${actions.channel} holds ${actions.rows.length} rows and the state ${rows}, so the corpus carries the ${Math.min(rows, actions.rows.length)} rows they share`,
    });
  }
  const stampValues = stamps === null ? null : column(stamps.rows.slice(0, rows), 0);
  if (stamps === null) {
    holes.push({
      name: 'frame clock',
      sentence: 'the zarr store carries no timestamp array, so the frame clock is the step index and the corpus declares no rate',
    });
  }

  /**
   * Every array the reader did not draw on is a hole with its name, whether its storage is one this
   * reader decodes or not. A store with a channel nobody mapped is a channel missing from the take
   * table, which is the same fact a missing topic is.
   */
  const used = new Set(filesRead);
  for (const array of arrays) {
    if (used.has(array.name)) continue;
    const marker = await readFile(path.join(array.file, '.zarray'), 'utf8').then(
      (text) => JSON.parse(text) as Record<string, unknown>,
      () => ({}),
    );
    const problem = storageProblem(marker, array.dtype);
    holes.push({
      name: `array ${array.name}`,
      sentence: problem === null
        ? `${array.name} is stored as ${array.dtype}, and no channel in this reader maps it, so its data is not in the corpus`
        : `${array.name} is stored as ${problem}, so its data is not in the corpus`,
    });
  }

  const boundaries = episodeBoundaries(ends, rows);
  const task = typeof descriptor['task'] === 'string' ? (descriptor['task'] as string) : typeof descriptor['task_name'] === 'string' ? (descriptor['task_name'] as string) : typeof descriptor['language_instruction'] === 'string' ? (descriptor['language_instruction'] as string) : null;
  if (task === null) holes.push({ name: 'task', sentence: 'the descriptor names no task, so no episode names one' });

  const episodes: DraftEpisode[] = [];
  for (const [ordinal, range] of boundaries.entries()) {
    const slice = (list: readonly number[]): number[] => list.slice(range.from, range.to);
    episodes.push({
      source: `episode ${ordinal}`,
      task,
      stamps: stampValues === null ? Array.from({ length: range.to - range.from }, (_unused, index) => index) : slice(stampValues),
      states: stateRows.slice(range.from, range.to),
      actions: actionRows === null ? null : actionRows.slice(range.from, range.to),
    });
  }

  fields.push({
    field: 'observation.state',
    source: stateParts.map((part) => part.channel).join(' then ') + ', concatenated in that order',
  });
  if (actions !== null) fields.push({ field: 'action', source: `${actions.channel}, as the store carries it` });
  if (stamps !== null && stampValues !== null) {
    fields.push({ field: 'timestamp', source: `${stamps.channel}, relative to each episode’s first frame` });
  }
  if (task !== null) fields.push({ field: 'task', source: 'dataset.json' });
  if (ends === null) {
    holes.push({ name: 'episode boundaries', sentence: 'the store carries no meta/episode_ends, so the whole store is one episode' });
  }
  if (!('action' in descriptor) && actions === null) {
    holes.push({
      name: 'action',
      sentence: 'the store carries no action array, and a demo’s pose arrays are not a command sequence, so the corpus has states and no actions',
    });
  }

  for (const key of Object.keys(descriptor)) {
    if (KNOWN_KEYS.has(key)) continue;
    ignored.push({ name: `dataset.json:${key}`, reason: 'a descriptor key this reader does not map' });
  }

  const videos = await countVideos(root, 0);
  if (videos > 0) {
    holes.push({
      name: 'camera frames',
      sentence: `${videos} ${videos === 1 ? 'video file is' : 'video files are'} on disk and this reader does not decode video, so the corpus carries no pixels`,
    });
  }
  if (ends === null) ignored.push({ name: 'meta/episode_ends', reason: 'absent, so the store was read as one episode' });

  return {
    format: 'umi',
    filesRead,
    fields,
    holes,
    ignored,
    episodes,
    clock: stampValues === null ? 'step-index' : 'message-stamps',
    refusal: null,
  };
}

interface Range {
  readonly from: number;
  readonly to: number;
}

/** `meta/episode_ends` holds the index one past each episode's last row, which is what a range needs. */
function episodeBoundaries(ends: { rows: number[][] } | null, rows: number): Range[] {
  if (ends === null || ends.rows.length === 0) return [{ from: 0, to: rows }];
  const ranges: Range[] = [];
  let from = 0;
  for (const row of ends.rows) {
    const to = Math.min(rows, Math.max(from, Math.round(row[0] ?? 0)));
    if (to > from) ranges.push({ from, to });
    from = to;
  }
  if (from < rows) ranges.push({ from, to: rows });
  return ranges;
}
