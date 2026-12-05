/**
 * RLDS / Open X-Embodiment datasets (K31), read without TensorFlow.
 *
 * On disk an RLDS dataset is a TFDS folder: `dataset_info.json`, `features.json` and shards named
 * `<name>-<split>.tfrecord-00000-of-000NN`. A shard is TFRecord framing (a little-endian uint64
 * length, its masked CRC32C, the bytes, their masked CRC32C) around serialized `tf.train.Example`
 * protos, one per episode, with each step's fields flattened and concatenated:
 * `steps/action`, `steps/observation/state`, `steps/is_first`, ...
 *
 * Kepler decodes the framing and the three Feature kinds (bytes, float, int64 lists, packed or not)
 * by hand, checks every record's CRC, and takes:
 *
 *   steps     the length of `steps/is_first` (every RLDS episode carries it)
 *   action    `steps/action`, or the `steps/action/*` parts joined in name order
 *   state     the `steps/observation/*` float field whose name says state, joint, qpos or proprio
 *
 * Images (bytes lists) are skipped. RLDS carries no frame rate, so Open X-Embodiment's common
 * 10 Hz is assumed unless `dataset_info.json` names one, and the sentence says so.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { DatasetIndex } from '../../shared/lerobot.ts';
import type { DatasetQuality } from './quality.ts';
import { recordingIndex, recordingQuality, type RecordedEpisode, type Recording } from './recordings.ts';

// CRC32C (Castagnoli), masked as TFRecord does ---------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0x82f63b78 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** Slice-by-8 tables: table k advances a byte that sits k bytes further back. */
const CRC_SLICES = (() => {
  const slices = [CRC_TABLE];
  for (let k = 1; k < 8; k += 1) {
    const previous = slices[k - 1]!;
    const next = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) next[n] = (previous[n]! >>> 8) ^ CRC_TABLE[previous[n]! & 0xff]!;
    slices.push(next);
  }
  return slices;
})();

/** Beta: slice-by-8, eight bytes a step; byte at a time was three quarters of a DROID read. */
export function crc32c(bytes: Uint8Array): number {
  const [t0, t1, t2, t3, t4, t5, t6, t7] = CRC_SLICES as [Uint32Array, Uint32Array, Uint32Array, Uint32Array, Uint32Array, Uint32Array, Uint32Array, Uint32Array];
  let crc = 0xffffffff;
  let i = 0;
  const n = bytes.length;
  for (; i + 8 <= n; i += 8) {
    crc ^= bytes[i]! | (bytes[i + 1]! << 8) | (bytes[i + 2]! << 16) | (bytes[i + 3]! << 24);
    crc =
      t7[crc & 0xff]! ^ t6[(crc >>> 8) & 0xff]! ^ t5[(crc >>> 16) & 0xff]! ^ t4[crc >>> 24]! ^
      t3[bytes[i + 4]!]! ^ t2[bytes[i + 5]!]! ^ t1[bytes[i + 6]!]! ^ t0[bytes[i + 7]!]!;
  }
  for (; i < n; i += 1) crc = t0[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Beta: a shard's records read one at a time from the file, so memory holds one record (one
 * episode) and not the whole shard. Stops at the first corrupt or cut-short record, as
 * `readableRecords` does, and says so.
 */
export async function* streamRecords(file: string): AsyncGenerator<{ readonly data: Uint8Array; readonly offset: number }, { readonly stopped: boolean }> {
  const { open } = await import('node:fs/promises');
  const handle = await open(file, 'r');
  try {
    const size = (await handle.stat()).size;
    const header = new Uint8Array(12);
    let at = 0;
    while (at + 12 <= size) {
      await handle.read(header, 0, 12, at);
      const view = new DataView(header.buffer);
      const length = Number(view.getBigUint64(0, true));
      if (view.getUint32(8, true) !== maskedCrc(header.subarray(0, 8))) return { stopped: true };
      if (at + 12 + length + 4 > size) return { stopped: true };
      const body = new Uint8Array(length + 4);
      await handle.read(body, 0, length + 4, at + 12);
      const data = body.subarray(0, length);
      if (new DataView(body.buffer).getUint32(length, true) !== maskedCrc(data)) return { stopped: true };
      yield { data, offset: at + 12 };
      at += 12 + length + 4;
    }
    return { stopped: false };
  } finally {
    await handle.close();
  }
}

export function maskedCrc(bytes: Uint8Array): number {
  const crc = crc32c(bytes);
  return ((((crc >>> 15) | (crc << 17)) >>> 0) + 0xa282ead8) >>> 0;
}

/** Every record in a TFRecord buffer; a record whose checksum does not match is refused by name. */
export function* tfrecords(buffer: Uint8Array, file = 'shard'): Generator<Uint8Array> {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let at = 0;
  let index = 0;
  while (at + 12 <= buffer.length) {
    const length = Number(view.getBigUint64(at, true));
    const header = buffer.subarray(at, at + 8);
    if (view.getUint32(at + 8, true) !== maskedCrc(header)) throw new Error(`${file}: record ${String(index)}'s length is corrupt`);
    const start = at + 12;
    const data = buffer.subarray(start, start + length);
    if (data.length !== length || view.getUint32(start + length, true) !== maskedCrc(data)) throw new Error(`${file}: record ${String(index)} is corrupt or cut short`);
    yield data;
    at = start + length + 4;
    index += 1;
  }
}

/**
 * K31: every whole record of a shard, stopping at the first corrupt or cut-short one instead of
 * failing the dataset; `stopped` says whether it had to.
 */
export function readableRecords(buffer: Uint8Array, file: string): { records: Uint8Array[]; stopped: boolean } {
  const records: Uint8Array[] = [];
  const iterator = tfrecords(buffer, file);
  for (;;) {
    let next: IteratorResult<Uint8Array>;
    try {
      next = iterator.next();
    } catch {
      return { records, stopped: true };
    }
    if (next.done === true) return { records, stopped: false };
    records.push(next.value);
  }
}

// tf.train.Example, by hand ---------------------------------------------------------------------

export interface FeatureValue {
  readonly floats?: number[];
  readonly ints?: number[];
  readonly bytes?: Uint8Array[];
}

class Reader {
  at = 0;
  readonly bytes: Uint8Array;
  /** A plain field, not a parameter property, so plain Node can load this file. */
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }
  done(): boolean {
    return this.at >= this.bytes.length;
  }
  varint(): number {
    let result = 0;
    let shift = 0;
    for (;;) {
      const byte = this.bytes[this.at++]!;
      result += (byte & 0x7f) * 2 ** shift;
      if ((byte & 0x80) === 0) return result;
      shift += 7;
    }
  }
  /** int64 as protobuf writes it; a negative value comes back as its two's-complement number. */
  int64(): number {
    const value = this.varint();
    return value >= 2 ** 63 ? value - 2 ** 64 : value;
  }
  slice(): Uint8Array {
    const length = this.varint();
    const out = this.bytes.subarray(this.at, this.at + length);
    this.at += length;
    return out;
  }
  skip(wire: number): void {
    if (wire === 0) this.varint();
    else if (wire === 1) this.at += 8;
    else if (wire === 2) this.slice();
    else if (wire === 5) this.at += 4;
    else throw new Error(`unknown protobuf wire type ${String(wire)}`);
  }
}

function floats(bytes: Uint8Array): number[] {
  const out: number[] = [];
  const reader = new Reader(bytes);
  while (!reader.done()) {
    const tag = reader.varint();
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    if (field === 1 && wire === 2) {
      const packed = reader.slice();
      const view = new DataView(packed.buffer, packed.byteOffset, packed.byteLength);
      for (let i = 0; i + 4 <= packed.length; i += 4) out.push(view.getFloat32(i, true));
    } else if (field === 1 && wire === 5) {
      out.push(new DataView(reader.bytes.buffer, reader.bytes.byteOffset + reader.at, 4).getFloat32(0, true));
      reader.at += 4;
    } else reader.skip(wire);
  }
  return out;
}

function ints(bytes: Uint8Array): number[] {
  const out: number[] = [];
  const reader = new Reader(bytes);
  while (!reader.done()) {
    const tag = reader.varint();
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    if (field === 1 && wire === 2) {
      const packed = new Reader(reader.slice());
      while (!packed.done()) out.push(packed.int64());
    } else if (field === 1 && wire === 0) out.push(reader.int64());
    else reader.skip(wire);
  }
  return out;
}

function byteList(bytes: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  const reader = new Reader(bytes);
  while (!reader.done()) {
    const tag = reader.varint();
    if (Math.floor(tag / 8) === 1 && (tag & 7) === 2) out.push(reader.slice());
    else reader.skip(tag & 7);
  }
  return out;
}

function featureValue(bytes: Uint8Array): FeatureValue {
  const reader = new Reader(bytes);
  while (!reader.done()) {
    const tag = reader.varint();
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    if (wire !== 2) {
      reader.skip(wire);
      continue;
    }
    const inner = reader.slice();
    if (field === 1) return { bytes: byteList(inner) };
    if (field === 2) return { floats: floats(inner) };
    if (field === 3) return { ints: ints(inner) };
  }
  return {};
}

/** A serialized tf.train.Example as its feature map. */
export function parseExample(bytes: Uint8Array): Map<string, FeatureValue> {
  const features = new Map<string, FeatureValue>();
  const example = new Reader(bytes);
  while (!example.done()) {
    const tag = example.varint();
    if (Math.floor(tag / 8) !== 1 || (tag & 7) !== 2) {
      example.skip(tag & 7);
      continue;
    }
    const map = new Reader(example.slice());
    while (!map.done()) {
      const entryTag = map.varint();
      if (Math.floor(entryTag / 8) !== 1 || (entryTag & 7) !== 2) {
        map.skip(entryTag & 7);
        continue;
      }
      const entry = new Reader(map.slice());
      let key = '';
      let value: FeatureValue = {};
      while (!entry.done()) {
        const fieldTag = entry.varint();
        const field = Math.floor(fieldTag / 8);
        if (field === 1 && (fieldTag & 7) === 2) key = new TextDecoder().decode(entry.slice());
        else if (field === 2 && (fieldTag & 7) === 2) value = featureValue(entry.slice());
        else entry.skip(fieldTag & 7);
      }
      features.set(key, value);
    }
  }
  return features;
}

// The dataset -------------------------------------------------------------------------------------

const SHARD = /\.tfrecord(-\d+-of-\d+)?$/;

/** The shards of a TFDS folder (dataset_info.json beside them), searched two levels down. */
export async function rldsShards(root: string): Promise<string[]> {
  const found: string[] = [];
  const visit = async (folder: string, depth: number): Promise<void> => {
    const names = (await readdir(folder).catch(() => [] as string[])).sort();
    if (names.includes('dataset_info.json')) for (const name of names) if (SHARD.test(name)) found.push(path.join(folder, name));
    if (depth < 2) {
      for (const name of names) {
        if (name.startsWith('.')) continue;
        const full = path.join(folder, name);
        if ((await stat(full).catch(() => null))?.isDirectory() === true) await visit(full, depth + 1);
      }
    }
  };
  const info = await stat(root).catch(() => null);
  if (info?.isDirectory() === true) await visit(root, 0);
  return found;
}

export async function isRldsDataset(root: string): Promise<boolean> {
  return (await rldsShards(root)).length > 0;
}

const STATE_NAME = /state|joint|qpos|proprio/i;

function asRows(values: readonly number[], steps: number): number[][] {
  const width = Math.floor(values.length / steps);
  return Array.from({ length: steps }, (_, i) => values.slice(i * width, (i + 1) * width));
}

function episodeOf(features: Map<string, FeatureValue>, name: string, fps: number): { episode: RecordedEpisode; source: string } | null {
  const steps = features.get('steps/is_first')?.ints?.length ?? features.get('steps/is_last')?.ints?.length ?? 0;
  if (steps === 0) return null;
  const direct = features.get('steps/action')?.floats;
  const parts = [...features.keys()].filter((key) => key.startsWith('steps/action/') && features.get(key)?.floats !== undefined).sort();
  let action: number[][] | null = null;
  let actionName = '';
  if (direct !== undefined && direct.length >= steps) {
    action = asRows(direct, steps);
    actionName = 'steps/action';
  } else if (parts.length > 0) {
    const split = parts.map((key) => asRows(features.get(key)!.floats!, steps));
    action = Array.from({ length: steps }, (_, i) => split.flatMap((rows) => rows[i]!));
    actionName = parts.join(' + ');
  }
  const stateKey = [...features.keys()]
    .filter((key) => key.startsWith('steps/observation/') && features.get(key)?.floats !== undefined && STATE_NAME.test(key.slice('steps/observation/'.length)))
    .sort((a, b) => Number(/joint/i.test(b)) - Number(/joint/i.test(a)))[0];
  const state = stateKey === undefined ? null : asRows(features.get(stateKey)!.floats!, steps);
  if (action === null && state === null) return null;
  const states = state ?? action!;
  return {
    episode: { name, timestamps: Array.from({ length: steps }, (_, i) => i / fps), states, actions: action ?? states, motionOnly: action === null },
    source: `state ${stateKey ?? actionName}${action === null ? '' : `, action ${actionName}`}`,
  };
}

/** The rate dataset_info.json declares beside the shards, or null. */
async function declaredRate(shards: readonly string[]): Promise<number | null> {
  const info = shards[0] === undefined ? null : await readFile(path.join(path.dirname(shards[0]), 'dataset_info.json'), 'utf8').catch(() => null);
  if (info === null) return null;
  const match = /"(?:control_frequency|fps|frequency_hz)"\s*:\s*"?([\d.]+)/.exec(info);
  return match !== null && Number(match[1]) > 0 ? Number(match[1]) : null;
}

/**
 * K31: an RLDS episode's camera frame at `seconds`. RLDS stores each step's image as encoded bytes
 * (JPEG or PNG) under steps/observation/<camera>, so the frame is returned exactly as stored.
 */
/** Where one episode's record sits, so a frame reads that record and not the shards before it. */
interface RecordAt {
  readonly shard: string;
  readonly offset: number;
  readonly length: number;
}

/** Beta: one read of a dataset shared by open, ranking, plot and frames, until a shard changes. */
let cached: { key: string; recording: Recording; places: readonly RecordAt[] } | null = null;

async function cacheKey(root: string, shards: readonly string[]): Promise<string> {
  const stamps = await Promise.all(shards.map(async (shard) => {
    const info = await stat(shard).catch(() => null);
    return `${shard}:${info?.size ?? 0}:${info?.mtimeMs ?? 0}`;
  }));
  return `${root}|${stamps.join('|')}`;
}

/** One record, read by position and checked against its own checksum. */
async function readRecord(place: RecordAt): Promise<Uint8Array> {
  const { open } = await import('node:fs/promises');
  const handle = await open(place.shard, 'r');
  try {
    const bytes = new Uint8Array(place.length + 4);
    await handle.read(bytes, 0, bytes.length, place.offset);
    const data = bytes.subarray(0, place.length);
    if (new DataView(bytes.buffer).getUint32(place.length, true) !== maskedCrc(data)) throw new Error(`${path.basename(place.shard)}: a record is corrupt`);
    return data;
  } finally {
    await handle.close();
  }
}

/**
 * K31: an RLDS episode's camera frame at `seconds`. RLDS stores each step's image as encoded bytes
 * (JPEG or PNG) under steps/observation/<camera>, so the frame is returned exactly as stored.
 */
export async function rldsFrameAt(root: string, episode: number, seconds: number, camera?: string): Promise<{ topic: string; cameras: string[]; mime: 'image/jpeg' | 'image/png'; bytes: Uint8Array; at: number } | null> {
  const recording = await readRldsDataset(root);
  const place = cached?.recording === recording ? cached.places[episode] : undefined;
  if (place === undefined) return null;
  const rate = recording.fps;
  const features = parseExample(await readRecord(place));
  const steps = features.get('steps/is_first')?.ints?.length ?? features.get('steps/is_last')?.ints?.length ?? 0;
  const looksLikeImage = (bytes: Uint8Array | undefined): boolean => bytes !== undefined && bytes.length > 4 && ((bytes[0] === 0xff && bytes[1] === 0xd8) || (bytes[0] === 0x89 && bytes[1] === 0x50));
  const cameras = [...features.keys()].filter((key) => key.startsWith('steps/observation/') && (features.get(key)?.bytes?.length ?? 0) === steps && looksLikeImage(features.get(key)?.bytes?.[0])).sort();
  const chosen = cameras.find((key) => key === camera) ?? cameras.find((key) => /image$|rgb$/.test(key)) ?? cameras[0];
  if (chosen === undefined) return null;
  const row = Math.max(0, Math.min(steps - 1, Math.round(seconds * rate)));
  const bytes = features.get(chosen)!.bytes![row]!;
  return { topic: chosen, cameras, mime: bytes[0] === 0x89 ? 'image/png' : 'image/jpeg', bytes, at: row / rate };
}

/** Beta: one budget for every caller, so the table and the ranking always count the same episodes. */
const READ_BUDGET_MS = 60_000;

export async function readRldsDataset(root: string, budgetMs = READ_BUDGET_MS): Promise<Recording> {
  const started = Date.now();
  const shards = await rldsShards(root);
  const key = await cacheKey(root, shards);
  if (cached?.key === key) return cached.recording;
  const fps = await declaredRate(shards);
  const rate = fps ?? 10;
  const episodes: RecordedEpisode[] = [];
  const places: RecordAt[] = [];
  let source = '';
  let total = 0;
  let shardsRead = 0;
  const damaged: string[] = [];
  for (const shard of shards) {
    if (Date.now() - started > budgetMs) break;
    shardsRead += 1;
    let index = 0;
    const records = streamRecords(shard);
    for (;;) {
      const next = await records.next();
      if (next.done === true) {
        if (next.value.stopped) damaged.push(path.basename(shard));
        break;
      }
      const record = next.value;
      total += 1;
      const read = episodeOf(parseExample(record.data), `${path.basename(shard).replace(SHARD, '')}#${String(index)}`, rate);
      if (read !== null) {
        episodes.push(read.episode);
        places.push({ shard, offset: record.offset, length: record.data.length });
        source ||= read.source;
      }
      index += 1;
    }
  }
  const unread = shards.length - shardsRead;
  const recording: Recording = {
    kind: 'rlds',
    root,
    episodes,
    total,
    fps: rate,
    source: `${source || 'no action or state found'}${damaged.length > 0 ? `; ${String(damaged.length)} shard${damaged.length === 1 ? '' : 's'} read up to a damaged record (${damaged.slice(0, 2).join(', ')}${damaged.length > 2 ? ', …' : ''})` : ''}${unread > 0 ? `; read ${String(shardsRead)} of ${String(shards.length)} shards within ${String(Math.round(budgetMs / 1000))} s` : ''}`,
    assumedFps: fps === null ? "RLDS carries no frame rate, so Open X-Embodiment's common 10 Hz was assumed." : null,
  };
  cached = { key, recording, places };
  return recording;
}

export async function rldsQuality(root: string, budgetMs = READ_BUDGET_MS): Promise<DatasetQuality> {
  return recordingQuality(await readRldsDataset(root, budgetMs));
}

export async function rldsDatasetIndex(root: string): Promise<DatasetIndex> {
  return recordingIndex(await readRldsDataset(root));
}
