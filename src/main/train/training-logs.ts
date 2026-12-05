import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { tfrecords } from '../data/rlds.ts';

/**
 * K31: the training curves a team already logs, read without TensorFlow or wandb, so Kepler can set
 * a checkpoint's loss beside its task success. Two writers cover most robot learning:
 *
 *   TensorBoard   events.out.tfevents.*: TFRecord framing, tensorflow.Event protobufs, scalars as
 *                 simple_value or a float tensor (Isaac Lab / rsl_rl, robomimic, ManiSkill)
 *   W&B           run-*.wandb, offline or synced: W&B's LevelDB-style record log of
 *                 wandb_internal.Record protobufs, history items as JSON (LeRobot, openpi,
 *                 Diffusion Policy)
 *
 * Only scalar series are read: tag, step, value.
 */

export interface ScalarSeries {
  readonly tag: string;
  readonly points: readonly { readonly step: number; readonly value: number }[];
}

export interface TrainingLog {
  readonly source: 'tensorboard' | 'wandb';
  readonly files: readonly string[];
  readonly series: readonly ScalarSeries[];
}

// Protobuf, by hand --------------------------------------------------------------------------------

interface Field {
  readonly number: number;
  readonly wire: number;
  readonly varint?: bigint;
  readonly bytes?: Uint8Array;
  readonly fixed64?: DataView;
  readonly fixed32?: DataView;
}

function* fields(buffer: Uint8Array): Generator<Field> {
  let at = 0;
  const varint = (): bigint => {
    let result = 0n;
    let shift = 0n;
    for (;;) {
      if (at >= buffer.length) throw new Error('a protobuf varint runs past its end');
      const byte = buffer[at++]!;
      result |= BigInt(byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) return result;
      shift += 7n;
    }
  };
  while (at < buffer.length) {
    const key = Number(varint());
    const number = key >>> 3;
    const wire = key & 7;
    if (wire === 0) yield { number, wire, varint: varint() };
    else if (wire === 1) {
      yield { number, wire, fixed64: new DataView(buffer.buffer, buffer.byteOffset + at, 8) };
      at += 8;
    } else if (wire === 2) {
      const length = Number(varint());
      yield { number, wire, bytes: buffer.subarray(at, at + length) };
      at += length;
    } else if (wire === 5) {
      yield { number, wire, fixed32: new DataView(buffer.buffer, buffer.byteOffset + at, 4) };
      at += 4;
    } else throw new Error(`protobuf wire type ${String(wire)} is not read`);
  }
}

const text = (bytes: Uint8Array | undefined): string => (bytes === undefined ? '' : Buffer.from(bytes).toString('utf8'));

// TensorBoard --------------------------------------------------------------------------------------

/** A float TensorProto's single value: float_val (packed or not), double_val, or tensor_content. */
function tensorScalar(tensor: Uint8Array): number | null {
  let dtype = 0;
  for (const field of fields(tensor)) {
    if (field.number === 1 && field.varint !== undefined) dtype = Number(field.varint);
    if (field.number === 5) {
      if (field.fixed32 !== undefined) return field.fixed32.getFloat32(0, true);
      if (field.bytes !== undefined && field.bytes.length >= 4) return new DataView(field.bytes.buffer, field.bytes.byteOffset, 4).getFloat32(0, true);
    }
    if (field.number === 6) {
      if (field.fixed64 !== undefined) return field.fixed64.getFloat64(0, true);
      if (field.bytes !== undefined && field.bytes.length >= 8) return new DataView(field.bytes.buffer, field.bytes.byteOffset, 8).getFloat64(0, true);
    }
    if (field.number === 4 && field.bytes !== undefined) {
      const view = new DataView(field.bytes.buffer, field.bytes.byteOffset, field.bytes.byteLength);
      if (dtype === 1 && field.bytes.length >= 4) return view.getFloat32(0, true);
      if (dtype === 2 && field.bytes.length >= 8) return view.getFloat64(0, true);
    }
  }
  return null;
}

/**
 * A run still training has a half-written last record; every whole record before it is read, and
 * the reading stops there instead of failing the whole log.
 */
function* wholeRecords(buffer: Uint8Array, file: string): Generator<Uint8Array> {
  const records = tfrecords(buffer, file);
  for (;;) {
    let next: IteratorResult<Uint8Array>;
    try {
      next = records.next();
    } catch {
      return;
    }
    if (next.done === true) return;
    yield next.value;
  }
}

function tensorboardScalars(buffer: Uint8Array, file: string, into: Map<string, { step: number; value: number }[]>): void {
  for (const record of wholeRecords(buffer, file)) {
    let step = 0;
    let summary: Uint8Array | null = null;
    for (const field of fields(record)) {
      if (field.number === 2 && field.varint !== undefined) step = Number(BigInt.asIntN(64, field.varint));
      if (field.number === 5 && field.bytes !== undefined) summary = field.bytes;
    }
    if (summary === null) continue;
    for (const value of fields(summary)) {
      if (value.number !== 1 || value.bytes === undefined) continue;
      let tag = '';
      let scalar: number | null = null;
      for (const part of fields(value.bytes)) {
        if (part.number === 1) tag = text(part.bytes);
        else if (part.number === 2 && part.fixed32 !== undefined) scalar = part.fixed32.getFloat32(0, true);
        else if (part.number === 8 && part.bytes !== undefined) scalar ??= tensorScalar(part.bytes);
      }
      if (tag === '' || scalar === null || !Number.isFinite(scalar)) continue;
      const list = into.get(tag) ?? [];
      list.push({ step, value: scalar });
      into.set(tag, list);
    }
  }
}

// W&B ----------------------------------------------------------------------------------------------

const WANDB_BLOCK = 32_768;
const WANDB_HEADER = 7;

/** W&B's record log: a 7-byte file header, then LevelDB-style chunks (crc32, length, type) in 32 KiB blocks. */
export function* wandbRecords(buffer: Uint8Array, file = 'run.wandb'): Generator<Uint8Array> {
  if (buffer.length < WANDB_HEADER || text(buffer.subarray(0, 4)) !== ':W&B') throw new Error(`${file} is not a W&B run file`);
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let at = WANDB_HEADER;
  let pending: Uint8Array[] = [];
  while (at + 7 <= buffer.length) {
    const room = WANDB_BLOCK - (at % WANDB_BLOCK);
    if (room < 7) {
      at += room;
      continue;
    }
    const checksum = view.getUint32(at, true);
    const length = view.getUint16(at + 4, true);
    const type = buffer[at + 6]!;
    if (type === 0 && length === 0 && checksum === 0) {
      at += room;
      continue;
    }
    const data = buffer.subarray(at + 7, at + 7 + length);
    if (data.length !== length) break;
    const expected = zlib.crc32(data, zlib.crc32(Uint8Array.of(type))) >>> 0;
    if (expected !== checksum) throw new Error(`${file}: a record at byte ${String(at)} is corrupt`);
    at += 7 + length;
    if (type === 1) yield data;
    else if (type === 2) pending = [data];
    else if (type === 3) pending.push(data);
    else if (type === 4) {
      pending.push(data);
      yield new Uint8Array(Buffer.concat(pending));
      pending = [];
    }
  }
}

function wandbScalars(buffer: Uint8Array, file: string, into: Map<string, { step: number; value: number }[]>): void {
  for (const record of wandbRecords(buffer, file)) {
    let history: Uint8Array | null = null;
    for (const field of fields(record)) if (field.number === 2 && field.bytes !== undefined) history = field.bytes;
    if (history === null) continue;
    const items: { key: string; value: string }[] = [];
    let step: number | null = null;
    for (const field of fields(history)) {
      if (field.number === 1 && field.bytes !== undefined) {
        /** `key` (1) in older W&B, `nested_key` (2, repeated) since; the JSON value is field 16. */
        let key = '';
        const nested: string[] = [];
        let value = '';
        for (const part of fields(field.bytes)) {
          if (part.number === 1) key = text(part.bytes);
          else if (part.number === 2) nested.push(text(part.bytes));
          else if (part.number === 16) value = text(part.bytes);
        }
        items.push({ key: key !== '' ? key : nested.join('.'), value });
      } else if (field.number === 2 && field.bytes !== undefined) {
        for (const part of fields(field.bytes)) if (part.number === 1 && part.varint !== undefined) step = Number(part.varint);
      }
    }
    const declared = items.find((item) => item.key === '_step');
    const at = declared === undefined ? step : Number(declared.value);
    if (at === null || !Number.isFinite(at)) continue;
    for (const item of items) {
      if (item.key.startsWith('_')) continue;
      const value = Number(item.value);
      if (item.value === '' || !Number.isFinite(value)) continue;
      const list = into.get(item.key) ?? [];
      list.push({ step: at, value });
      into.set(item.key, list);
    }
  }
}

// Finding them -------------------------------------------------------------------------------------

async function logFiles(root: string, depth = 0): Promise<{ tensorboard: string[]; wandb: string[] }> {
  const found = { tensorboard: [] as string[], wandb: [] as string[] };
  if (depth > 4) return found;
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules') {
      const inner = await logFiles(full, depth + 1);
      found.tensorboard.push(...inner.tensorboard);
      found.wandb.push(...inner.wandb);
    } else if (entry.isFile() && entry.name.startsWith('events.out.tfevents.')) found.tensorboard.push(full);
    else if (entry.isFile() && /^run-[\w-]+\.wandb$/.test(entry.name)) found.wandb.push(full);
  }
  return found;
}

/**
 * Parsed logs by run folder, kept while their files are unchanged: the watch asks on every refresh,
 * and a long run's event files can be tens of megabytes. The key is each file's size and mtime.
 */
const parsed = new Map<string, { readonly signature: string; readonly log: TrainingLog }>();

/** Every scalar series under a training run's folder; W&B when both exist, as LeRobot logs there. Null when there is none. */
export async function readTrainingLog(root: string): Promise<TrainingLog | null> {
  if ((await stat(root).catch(() => null))?.isDirectory() !== true) return null;
  const files = await logFiles(root);
  const source = files.wandb.length > 0 ? 'wandb' : files.tensorboard.length > 0 ? 'tensorboard' : null;
  if (source === null) return null;
  const chosen = (source === 'wandb' ? files.wandb : files.tensorboard).sort();
  const stamps = await Promise.all(chosen.map(async (file) => {
    const info = await stat(file).catch(() => null);
    return `${file}:${String(info?.size ?? -1)}:${String(info?.mtimeMs ?? -1)}`;
  }));
  const signature = stamps.join('|');
  const cached = parsed.get(root);
  if (cached !== undefined && cached.signature === signature) return cached.log;
  const series = new Map<string, { step: number; value: number }[]>();
  for (const file of chosen) {
    const buffer = new Uint8Array(await readFile(file));
    if (source === 'wandb') wandbScalars(buffer, path.basename(file), series);
    else tensorboardScalars(buffer, path.basename(file), series);
  }
  const log: TrainingLog = {
    source,
    files: chosen.map((file) => path.relative(root, file)),
    series: [...series.entries()].map(([tag, points]) => ({ tag, points: [...points].sort((a, b) => a.step - b.step) })).sort((a, b) => a.tag.localeCompare(b.tag)),
  };
  parsed.set(root, { signature, log });
  if (parsed.size > 64) parsed.delete(parsed.keys().next().value!);
  return log;
}

/** The training loss series: train/loss, then loss, then any tag ending in loss. */
export function lossSeries(log: TrainingLog): ScalarSeries | null {
  return (
    log.series.find((one) => one.tag === 'train/loss') ??
    log.series.find((one) => one.tag === 'loss') ??
    log.series.find((one) => /(^|\/)loss$/i.test(one.tag)) ??
    log.series.find((one) => /loss/i.test(one.tag)) ??
    null
  );
}

/** The last value logged at or before a step, which is what the checkpoint at that step had seen. */
export function valueAt(series: ScalarSeries, step: number): number | null {
  let found: number | null = null;
  for (const point of series.points) {
    if (point.step > step) break;
    found = point.value;
  }
  return found;
}
