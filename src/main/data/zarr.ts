import { open, readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import type { RecordedEpisode, Recording } from './recordings.ts';

/**
 * K31: Zarr datasets (format 2), the layout Diffusion Policy's ReplayBuffer and UMI write:
 *
 *   data/<name>          one array per signal, time first (action, state, robot0_eef_pos, ...)
 *   meta/episode_ends    where each episode stops, cumulative
 *
 * as a folder (`*.zarr`) or a ZipStore (`*.zarr.zip`, UMI's). Only the low-dimensional arrays are
 * read (images are skipped), and a zip is read by offset, so a dataset of many gigabytes of
 * camera frames costs only its joint data.
 *
 * Codecs: Blosc with lz4, zstd or zlib inside and byte shuffle (zarr's and numcodecs' defaults),
 * plain zlib or gzip, zstd, and none; byte and (beta) bit shuffle. Anything else (blosclz, snappy, filters) is
 * refused by name rather than read wrong.
 */

const MAX_LOW_DIM = 64;

// Stores -------------------------------------------------------------------------------------------

interface Store {
  readonly keys: () => Promise<string[]>;
  readonly get: (key: string) => Promise<Uint8Array | null>;
  readonly close: () => Promise<void>;
}

async function directoryStore(root: string): Promise<Store> {
  const walk = async (dir: string, prefix: string, depth: number): Promise<string[]> => {
    if (depth > 4) return [];
    const found: string[] = [];
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const key = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      /** Metadata only: chunk files are many and are read by key, never listed. */
      if (entry.isDirectory()) found.push(...(await walk(path.join(dir, entry.name), key, depth + 1)));
      else if (entry.name.startsWith('.z') || entry.name === 'zarr.json') found.push(key);
    }
    return found;
  };
  return {
    keys: () => walk(root, '', 0),
    get: async (key) => {
      if (key.split('/').includes('..')) return null;
      const bytes = await readFile(path.join(root, ...key.split('/'))).catch(() => null);
      return bytes === null ? null : new Uint8Array(bytes);
    },
    close: async () => undefined,
  };
}

interface ZipEntry {
  readonly method: number;
  readonly compressed: number;
  readonly size: number;
  readonly offset: number;
}

/** A zip read by offset: the central directory once, then each entry when asked; zip64 aware. */
async function zipStore(file: string): Promise<Store> {
  const handle = await open(file, 'r');
  const read = async (position: number, length: number): Promise<Buffer> => {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, position);
    return buffer.subarray(0, bytesRead);
  };
  try {
    const size = (await handle.stat()).size;
    const tailLength = Math.min(size, 65_557);
    const tail = await read(size - tailLength, tailLength);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i -= 1) {
      if (tail.readUInt32LE(i) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error(`${path.basename(file)} is not a zip file`);
    let count = tail.readUInt16LE(eocd + 10);
    let dirSize = tail.readUInt32LE(eocd + 12);
    let dirOffset = tail.readUInt32LE(eocd + 16);
    /** Zip64: the classic record says 0xffff…, the zip64 end record holds the real numbers. */
    const locator = eocd - 20;
    if (locator >= 0 && tail.readUInt32LE(locator) === 0x07064b50) {
      const zip64At = Number(tail.readBigUInt64LE(locator + 8));
      const record = await read(zip64At, 56);
      if (record.readUInt32LE(0) === 0x06064b50) {
        count = Number(record.readBigUInt64LE(32));
        dirSize = Number(record.readBigUInt64LE(40));
        dirOffset = Number(record.readBigUInt64LE(48));
      }
    }
    const directory = await read(dirOffset, dirSize);
    const entries = new Map<string, ZipEntry>();
    let at = 0;
    for (let i = 0; i < count && at + 46 <= directory.length; i += 1) {
      if (directory.readUInt32LE(at) !== 0x02014b50) break;
      const method = directory.readUInt16LE(at + 10);
      let compressed = directory.readUInt32LE(at + 20);
      let uncompressed = directory.readUInt32LE(at + 24);
      const nameLength = directory.readUInt16LE(at + 28);
      const extraLength = directory.readUInt16LE(at + 30);
      const commentLength = directory.readUInt16LE(at + 32);
      let offset = directory.readUInt32LE(at + 42);
      const name = directory.toString('utf8', at + 46, at + 46 + nameLength);
      let extra = at + 46 + nameLength;
      const extraEnd = extra + extraLength;
      while (extra + 4 <= extraEnd) {
        const id = directory.readUInt16LE(extra);
        const length = directory.readUInt16LE(extra + 2);
        if (id === 0x0001) {
          let field = extra + 4;
          if (uncompressed === 0xffffffff) {
            uncompressed = Number(directory.readBigUInt64LE(field));
            field += 8;
          }
          if (compressed === 0xffffffff) {
            compressed = Number(directory.readBigUInt64LE(field));
            field += 8;
          }
          if (offset === 0xffffffff) offset = Number(directory.readBigUInt64LE(field));
        }
        extra += 4 + length;
      }
      entries.set(name, { method, compressed, size: uncompressed, offset });
      at = extraEnd + commentLength;
    }
    return {
      keys: async () => [...entries.keys()].filter((key) => { const last = key.split('/').pop()!; return last.startsWith('.z') || last === 'zarr.json'; }),
      get: async (key) => {
        const entry = entries.get(key);
        if (entry === undefined) return null;
        const local = await read(entry.offset, 30);
        if (local.readUInt32LE(0) !== 0x04034b50) throw new Error(`${path.basename(file)} has a broken entry for ${key}`);
        const start = entry.offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
        const body = await read(start, entry.compressed);
        if (entry.method === 0) return new Uint8Array(body);
        if (entry.method === 8) return new Uint8Array(zlib.inflateRawSync(body));
        throw new Error(`${path.basename(file)} stores ${key} with zip method ${String(entry.method)}, which Kepler does not read`);
      },
      close: () => handle.close(),
    };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

// Codecs -------------------------------------------------------------------------------------------

/** LZ4 block format (no frame), as Blosc stores it. */
export function lz4Block(input: Uint8Array, outputLength: number): Uint8Array {
  const output = new Uint8Array(outputLength);
  let ip = 0;
  let op = 0;
  while (ip < input.length) {
    const token = input[ip++]!;
    let literals = token >> 4;
    if (literals === 15) {
      let more: number;
      do {
        more = input[ip++]!;
        literals += more;
      } while (more === 255);
    }
    if (op + literals > outputLength || ip + literals > input.length) throw new Error('an LZ4 block runs past its end');
    output.set(input.subarray(ip, ip + literals), op);
    ip += literals;
    op += literals;
    if (ip >= input.length) break;
    const offset = input[ip]! | (input[ip + 1]! << 8);
    ip += 2;
    if (offset === 0 || offset > op) throw new Error('an LZ4 block points before its start');
    let match = token & 15;
    if (match === 15) {
      let more: number;
      do {
        more = input[ip++]!;
        match += more;
      } while (more === 255);
    }
    match += 4;
    if (op + match > outputLength) throw new Error('an LZ4 block runs past its end');
    for (let i = 0; i < match; i += 1) output[op + i] = output[op - offset + i]!;
    op += match;
  }
  return op === outputLength ? output : output.subarray(0, op);
}

function zstd(input: Uint8Array): Uint8Array {
  const decompress = (zlib as unknown as { zstdDecompressSync?: (buffer: Uint8Array) => Buffer }).zstdDecompressSync;
  if (typeof decompress !== 'function') throw new Error('this build of Node cannot read zstd');
  return new Uint8Array(decompress(input));
}

const BLOSC_CODECS = ['blosclz', 'lz4', 'snappy', 'zlib', 'zstd'] as const;

/** One Blosc 1.x frame: header, block starts, then each block's streams, then the shuffle undone. */
export function blosc(frame: Uint8Array): Uint8Array {
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  const flags = frame[2]!;
  const typesize = frame[3]!;
  const nbytes = view.getUint32(4, true);
  const blocksize = view.getUint32(8, true);
  const codec = BLOSC_CODECS[flags >> 5] ?? `codec ${String(flags >> 5)}`;
  if ((flags & 0x02) !== 0) return frame.slice(16, 16 + nbytes);
  if (codec !== 'lz4' && codec !== 'zstd' && codec !== 'zlib') throw new Error(`this Zarr array uses Blosc with ${codec}, which Kepler does not read yet; lz4, zstd and zlib are read`);
  const out = new Uint8Array(nbytes);
  const blocks = Math.ceil(nbytes / blocksize);
  const leftover = nbytes % blocksize;
  for (let b = 0; b < blocks; b += 1) {
    let at = view.getUint32(16 + 4 * b, true);
    const isLeftover = b === blocks - 1 && leftover !== 0;
    const bsize = isLeftover ? leftover : blocksize;
    const streams = (flags & 0x10) === 0 && !isLeftover ? typesize : 1;
    const neblock = bsize / streams;
    for (let s = 0; s < streams; s += 1) {
      const cbytes = view.getInt32(at, true);
      at += 4;
      const piece = frame.subarray(at, at + cbytes);
      at += cbytes;
      const target = b * blocksize + s * neblock;
      if (cbytes === neblock) out.set(piece, target);
      else out.set(codec === 'lz4' ? lz4Block(piece, neblock) : codec === 'zstd' ? zstd(piece) : new Uint8Array(zlib.inflateSync(piece)), target);
    }
  }
  if ((flags & 0x04) !== 0) return bitUnshuffle(out, typesize, blocksize, frame[0]!);
  if ((flags & 0x01) === 0 || typesize <= 1) return out;
  /** Byte shuffle, undone per block: byte j of every element was stored together. */
  const unshuffled = new Uint8Array(nbytes);
  for (let b = 0; b < blocks; b += 1) {
    const start = b * blocksize;
    const bsize = Math.min(blocksize, nbytes - start);
    const elements = Math.floor(bsize / typesize);
    for (let j = 0; j < typesize; j += 1) {
      for (let i = 0; i < elements; i += 1) unshuffled[start + i * typesize + j] = out[start + j * elements + i]!;
    }
    const tailStart = start + elements * typesize;
    unshuffled.set(out.subarray(tailStart, start + bsize), tailStart);
  }
  return unshuffled;
}

/**
 * Beta: Blosc bit shuffle undone, per block (Diffusion Policy's own PushT replay buffer is written so).
 *
 * Bitshuffle stores bit plane p (byte p >> 3 of each element, bit p & 7) of every element as one row
 * of `elements / 8` bytes, element i at bit i & 7 of byte i >> 3. Only whole groups of eight elements
 * are shuffled; the bytes after them are stored as they are. Blosc format 2 shuffled a block only when
 * its element count was a multiple of eight and copied it otherwise.
 */
export function bitUnshuffle(input: Uint8Array, typesize: number, blocksize: number, version: number): Uint8Array {
  const out = new Uint8Array(input.length);
  for (let start = 0; start < input.length; start += blocksize) {
    const bsize = Math.min(blocksize, input.length - start);
    const all = Math.floor(bsize / typesize);
    const elements = version <= 2 ? (all % 8 === 0 ? all : 0) : all - (all % 8);
    const rowBytes = elements >> 3;
    for (let plane = 0; plane < 8 * typesize; plane += 1) {
      const byteInElement = plane >> 3;
      const bitMask = 1 << (plane & 7);
      const row = start + plane * rowBytes;
      for (let group = 0; group < rowBytes; group += 1) {
        const packed = input[row + group]!;
        if (packed === 0) continue;
        const base = start + group * 8 * typesize + byteInElement;
        for (let bit = 0; bit < 8; bit += 1) {
          if ((packed >> bit) & 1) out[base + bit * typesize]! |= bitMask;
        }
      }
    }
    const done = elements * typesize;
    out.set(input.subarray(start + done, start + bsize), start + done);
  }
  return out;
}

function decompress(compressor: Record<string, unknown> | null, bytes: Uint8Array): Uint8Array {
  if (compressor === null) return bytes;
  const id = String(compressor['id']);
  if (id === 'blosc') return blosc(bytes);
  if (id === 'zlib') return new Uint8Array(zlib.inflateSync(bytes));
  if (id === 'gzip') return new Uint8Array(zlib.gunzipSync(bytes));
  if (id === 'zstd') return zstd(bytes);
  throw new Error(`this Zarr array uses the ${id} codec, which Kepler does not read yet`);
}

// Arrays -------------------------------------------------------------------------------------------

interface ArrayMeta {
  readonly shape: readonly number[];
  readonly chunks: readonly number[];
  readonly dtype: string;
  readonly compressor: Record<string, unknown> | null;
  readonly fill_value: number | null;
  readonly order: string;
  readonly filters: unknown;
  readonly dimension_separator?: string;
  /** Format 3: the chunk's key for its grid indices (`c/0/0` by default); format 2 builds `0.0`. */
  readonly keyOf?: (indices: readonly number[]) => string;
}

const DTYPES: Record<string, { bytes: number; read: (view: DataView, at: number) => number }> = {
  f4: { bytes: 4, read: (v, a) => v.getFloat32(a, true) },
  f8: { bytes: 8, read: (v, a) => v.getFloat64(a, true) },
  i1: { bytes: 1, read: (v, a) => v.getInt8(a) },
  u1: { bytes: 1, read: (v, a) => v.getUint8(a) },
  b1: { bytes: 1, read: (v, a) => v.getUint8(a) },
  i2: { bytes: 2, read: (v, a) => v.getInt16(a, true) },
  u2: { bytes: 2, read: (v, a) => v.getUint16(a, true) },
  i4: { bytes: 4, read: (v, a) => v.getInt32(a, true) },
  u4: { bytes: 4, read: (v, a) => v.getUint32(a, true) },
  i8: { bytes: 8, read: (v, a) => Number(v.getBigInt64(a, true)) },
  u8: { bytes: 8, read: (v, a) => Number(v.getBigUint64(a, true)) },
};

const V3_TYPES: Record<string, string> = {
  bool: '|b1', int8: '|i1', uint8: '|u1', int16: '<i2', uint16: '<u2', int32: '<i4', uint32: '<u4', int64: '<i8', uint64: '<u8', float32: '<f4', float64: '<f8',
};

/**
 * K31: Zarr format 3 (zarr-python 3's default): `zarr.json` holds shape, data_type, the chunk grid,
 * the chunk key encoding and a codec chain, `bytes` (endianness) then at most one compressor. It
 * is read into the same shape as format 2's `.zarray`; sharding and transpose are refused by name.
 */
function fromV3(json: Record<string, unknown>, key: string): ArrayMeta | null {
  if (json['node_type'] !== 'array') return null;
  const grid = json['chunk_grid'] as { name?: string; configuration?: { chunk_shape?: number[] } } | undefined;
  if (grid?.name !== 'regular' || !Array.isArray(grid.configuration?.chunk_shape)) throw new Error(`${key} uses a ${String(grid?.name)} chunk grid, which Kepler does not read`);
  const codecs = (json['codecs'] as { name: string; configuration?: Record<string, unknown> }[] | undefined) ?? [];
  let endian = 'little';
  let compressor: Record<string, unknown> | null = null;
  for (const codec of codecs) {
    if (codec.name === 'bytes') endian = String(codec.configuration?.['endian'] ?? 'little');
    else if (codec.name === 'blosc' || codec.name === 'zstd' || codec.name === 'gzip') {
      if (compressor !== null) throw new Error(`${key} chains two compressors, which Kepler does not read`);
      compressor = { id: codec.name };
    } else throw new Error(`${key} uses the Zarr 3 codec ${codec.name}, which Kepler does not read yet`);
  }
  const type = V3_TYPES[String(json['data_type'])];
  if (type === undefined) throw new Error(`${key} has the data type ${String(json['data_type'])}, which Kepler does not read`);
  const encoding = json['chunk_key_encoding'] as { name?: string; configuration?: { separator?: string } } | undefined;
  const separator = encoding?.configuration?.separator ?? (encoding?.name === 'v2' ? '.' : '/');
  const fill = json['fill_value'];
  return {
    shape: json['shape'] as number[],
    chunks: grid.configuration!.chunk_shape!,
    dtype: endian === 'big' ? `>${type.slice(1)}` : type,
    compressor,
    fill_value: typeof fill === 'number' ? fill : null,
    order: 'C',
    filters: null,
    keyOf: (indices) => (encoding?.name === 'v2' ? indices.join(separator) : ['c', ...indices].join(separator)),
  };
}

async function arrayMeta(store: Store, key: string): Promise<ArrayMeta | null> {
  const bytes = await store.get(`${key}/.zarray`);
  if (bytes !== null) return JSON.parse(Buffer.from(bytes).toString('utf8')) as ArrayMeta;
  const v3 = await store.get(`${key}/zarr.json`);
  if (v3 === null) return null;
  return fromV3(JSON.parse(Buffer.from(v3).toString('utf8')) as Record<string, unknown>, key);
}

/** A chunk's key for either format: `0.0` (or with the array's separator) in 2, `c/0/0` in 3. */
function chunkKey(key: string, meta: ArrayMeta, indices: readonly number[]): string {
  if (meta.keyOf !== undefined) return `${key}/${meta.keyOf(indices)}`;
  return `${key}/${indices.join(meta.dimension_separator ?? '.')}`;
}

/** A dataset-level attribute (fps), from format 2's `.zattrs` or format 3's root `zarr.json`. */
async function rootAttribute(store: Store, name: string): Promise<unknown> {
  const v2 = await store.get('.zattrs');
  if (v2 !== null) return (JSON.parse(Buffer.from(v2).toString('utf8')) as Record<string, unknown>)[name];
  const v3 = await store.get('zarr.json');
  if (v3 === null) return undefined;
  return ((JSON.parse(Buffer.from(v3).toString('utf8')) as { attributes?: Record<string, unknown> }).attributes ?? {})[name];
}

/** A 1-D or 2-D array as rows of numbers, time first; every chunk along time, one along columns. */
export async function readArray(store: Store, key: string, meta: ArrayMeta): Promise<number[][]> {
  if (!/^[<|]/.test(meta.dtype)) throw new Error(`${key} is stored big-endian (${meta.dtype}), which Kepler does not read`);
  const dtype = DTYPES[meta.dtype.slice(1)];
  if (dtype === undefined) throw new Error(`${key} has the dtype ${meta.dtype}, which Kepler does not read`);
  if (meta.order !== 'C') throw new Error(`${key} is stored in Fortran order, which Kepler does not read`);
  if (meta.filters !== null && meta.filters !== undefined) throw new Error(`${key} uses Zarr filters, which Kepler does not read yet`);
  if (meta.shape.length > 2) throw new Error(`${key} has ${String(meta.shape.length)} dimensions; Kepler reads joint arrays of one or two`);
  const rows = meta.shape[0] ?? 0;
  const cols = meta.shape[1] ?? 1;
  const chunkRows = meta.chunks[0] ?? rows;
  const chunkCols = meta.chunks[1] ?? cols;
  const out: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(meta.fill_value ?? 0));
  for (let ci = 0; ci * chunkRows < rows; ci += 1) {
    for (let cj = 0; cj * chunkCols < cols; cj += 1) {
      const raw = await store.get(chunkKey(key, meta, meta.shape.length === 1 ? [ci] : [ci, cj]));
      if (raw === null) continue;
      const bytes = decompress(meta.compressor, raw);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let i = 0; i < chunkRows; i += 1) {
        const row = ci * chunkRows + i;
        if (row >= rows) break;
        for (let j = 0; j < chunkCols; j += 1) {
          const col = cj * chunkCols + j;
          if (col >= cols) continue;
          const at = (i * chunkCols + j) * dtype.bytes;
          if (at + dtype.bytes <= bytes.byteLength) out[row]![col] = dtype.read(view, at);
        }
      }
    }
  }
  return out;
}

// Datasets -----------------------------------------------------------------------------------------

/**
 * What to read: a `.zarr` folder, a `.zarr.zip`, or a folder holding exactly one `.zarr.zip` (how
 * UMI ships `dataset.zarr.zip`, so it opens with the same folder picker as everything else).
 */
async function locate(root: string): Promise<{ kind: 'dir' | 'zip'; path: string } | null> {
  const info = await stat(root).catch(() => null);
  if (info === null) return null;
  if (info.isFile()) return /\.zarr\.zip$/i.test(root) ? { kind: 'zip', path: root } : null;
  const group = (await stat(path.join(root, '.zgroup')).catch(() => null)) !== null || (await stat(path.join(root, 'zarr.json')).catch(() => null)) !== null;
  if (group && (await stat(path.join(root, 'data')).catch(() => null)) !== null) return { kind: 'dir', path: root };
  const zips = (await readdir(root).catch(() => [] as string[])).filter((name) => /\.zarr\.zip$/i.test(name));
  return zips.length === 1 ? { kind: 'zip', path: path.join(root, zips[0]!) } : null;
}

/** The arrays directly under data/, from either format's metadata keys (groups drop out later as null). */
function arrayNames(keys: readonly string[]): string[] {
  const names = keys
    .filter((key) => key.startsWith('data/') && (key.endsWith('/.zarray') || key.endsWith('/zarr.json')))
    .map((key) => key.slice('data/'.length, key.lastIndexOf('/')))
    .filter((name) => name !== '' && !name.includes('/'));
  return [...new Set(names)].sort();
}

async function storeFor(root: string): Promise<Store | null> {
  const found = await locate(root);
  if (found === null) return null;
  return found.kind === 'zip' ? zipStore(found.path) : directoryStore(found.path);
}

export async function isZarrDataset(root: string): Promise<boolean> {
  return (await locate(root)) !== null;
}

export async function readZarrDataset(root: string): Promise<Recording> {
  const store = await storeFor(root);
  if (store === null) throw new Error(`${root} is not a Zarr dataset: give a .zarr folder or a .zarr.zip`);
  try {
    const keys = await store.keys();
    const arrays = arrayNames(keys);
    const metas = new Map<string, ArrayMeta>();
    for (const name of arrays) {
      const meta = await arrayMeta(store, `data/${name}`);
      if (meta !== null) metas.set(name, meta);
    }
    /** Joint-like arrays only: time first, at most two dimensions, a handful of columns, numbers. */
    const lowDim = [...metas.entries()].filter(([name, meta]) => meta.shape.length <= 2 && (meta.shape[1] ?? 1) <= MAX_LOW_DIM && !/time|stamp|^img|rgb|image|depth/i.test(name));
    if (lowDim.length === 0) throw new Error(`${path.basename(root)} has no joint or action arrays under data/ (only ${arrays.join(', ') || 'nothing'})`);
    const actionName = lowDim.find(([name]) => name === 'action')?.[0] ?? lowDim.find(([name]) => /action/i.test(name))?.[0] ?? null;
    const stateNames = lowDim.some(([name]) => name === 'state') ? ['state'] : lowDim.map(([name]) => name).filter((name) => name !== actionName);
    const columns = async (names: readonly string[]): Promise<number[][]> => {
      const parts = await Promise.all(names.map((name) => readArray(store, `data/${name}`, metas.get(name)!)));
      const length = Math.min(...parts.map((part) => part.length));
      return Array.from({ length }, (_, i) => parts.flatMap((part) => part[i]!));
    };
    const states = stateNames.length > 0 ? await columns(stateNames) : null;
    const actions = actionName === null ? null : await columns([actionName]);
    const steps = Math.min(states?.length ?? Infinity, actions?.length ?? Infinity);
    const endsMeta = await arrayMeta(store, 'meta/episode_ends');
    const ends = endsMeta === null ? [steps] : (await readArray(store, 'meta/episode_ends', endsMeta)).map((row) => row[0]!);
    const fpsAttribute = await rootAttribute(store, 'fps');
    const declared = fpsAttribute === undefined ? null : Number(fpsAttribute);
    const umi = arrays.some((name) => name.startsWith('robot0_'));
    const usual = umi ? 60 : 10;
    const fps = declared !== null && Number.isFinite(declared) && declared > 0 ? declared : usual;
    const episodes: RecordedEpisode[] = [];
    let from = 0;
    for (const [index, end] of ends.entries()) {
      const to = Math.min(end, steps);
      if (to <= from) continue;
      const stateRows = (states ?? actions!).slice(from, to);
      const actionRows = (actions ?? states!).slice(from, to);
      episodes.push({ name: `episode ${String(index)}`, timestamps: stateRows.map((_, i) => i / fps), states: stateRows, actions: actionRows, motionOnly: actions === null });
      from = to;
    }
    return {
      kind: 'zarr',
      root,
      episodes,
      total: ends.length,
      fps,
      source: `state ${stateNames.map((name) => `data/${name}`).join(' + ') || 'none'}${actionName === null ? '' : `, action data/${actionName}`}`,
      assumedFps: declared !== null && Number.isFinite(declared) && declared > 0 ? null : `The store carries no frame rate, so ${umi ? "UMI's" : "Diffusion Policy's"} usual ${String(usual)} Hz was assumed.`,
    };
  } finally {
    await store.close();
  }
}

// Camera frames (K31) ------------------------------------------------------------------------------

/** The camera frame at `seconds` into a Zarr episode, from image arrays (time, height, width, 3 or 1) of uint8. */
export async function zarrFrameAt(root: string, episode: number, seconds: number, camera?: string): Promise<{ topic: string; cameras: string[]; png: Uint8Array; at: number } | null> {
  const { encodePng } = await import('./png.ts');
  const store = await storeFor(root);
  if (store === null) return null;
  try {
    const keys = await store.keys();
    const names = arrayNames(keys);
    const cameras: { name: string; meta: ArrayMeta }[] = [];
    for (const name of names) {
      const meta = await arrayMeta(store, `data/${name}`);
      if (meta !== null && meta.shape.length === 4 && (meta.shape[3] === 3 || meta.shape[3] === 1) && /^([|<]u1|<f4)$/.test(meta.dtype)) cameras.push({ name: `data/${name}`, meta });
    }
    const chosen = cameras.find((one) => one.name === camera) ?? cameras[0];
    if (chosen === undefined) return null;
    const endsMeta = await arrayMeta(store, 'meta/episode_ends');
    const ends = endsMeta === null ? [chosen.meta.shape[0]!] : (await readArray(store, 'meta/episode_ends', endsMeta)).map((row) => row[0]!);
    const from = episode === 0 ? 0 : (ends[episode - 1] ?? 0);
    const to = ends[episode];
    if (to === undefined || to <= from) return null;
    const fpsAttribute = await rootAttribute(store, 'fps');
    const declared = fpsAttribute === undefined ? NaN : Number(fpsAttribute);
    const fps = Number.isFinite(declared) && declared > 0 ? declared : names.some((name) => name.startsWith('robot0_')) ? 60 : 10;
    const offset = Math.max(0, Math.min(to - from - 1, Math.round(seconds * fps)));
    const row = from + offset;
    const [, height, width, channels] = chosen.meta.shape as [number, number, number, number];
    const [chunkRows, chunkH, chunkW, chunkC] = chosen.meta.chunks as [number, number, number, number];
    if (chunkH !== height || chunkW !== width || chunkC !== channels) throw new Error(`${chosen.name} is chunked inside a frame, which Kepler does not read for frames`);
    if (chosen.meta.filters !== null && chosen.meta.filters !== undefined) throw new Error(`${chosen.name} uses Zarr filters, which Kepler does not read yet`);
    const chunkIndex = Math.floor(row / chunkRows);
    const raw = await store.get(chunkKey(chosen.name, chosen.meta, [chunkIndex, 0, 0, 0]));
    if (raw === null) return null;
    const bytes = decompress(chosen.meta.compressor, raw);
    const size = height * width * channels;
    const itemsize = chosen.meta.dtype === '<f4' ? 4 : 1;
    const start = (row - chunkIndex * chunkRows) * size * itemsize;
    const pixels = toPixels(bytes.subarray(start, start + size * itemsize), chosen.meta.dtype);
    return { topic: chosen.name, cameras: cameras.map((one) => one.name), png: encodePng(width, height, channels as 1 | 3, pixels), at: offset / fps };
  } finally {
    await store.close();
  }
}

/**
 * Beta: a frame's bytes as 8-bit pixels. Diffusion Policy's PushT keeps its frames as float32 0..255;
 * other writers use 0..1. Values are rounded and clamped; uint8 is returned as it is.
 */
export function toPixels(bytes: Uint8Array, dtype: string): Uint8Array {
  if (dtype !== '<f4') return bytes;
  const count = bytes.byteLength >> 2;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let max = 0;
  for (let i = 0; i < count; i += 1) max = Math.max(max, view.getFloat32(i * 4, true));
  const scale = max <= 1 ? 255 : 1;
  const out = new Uint8Array(count);
  for (let i = 0; i < count; i += 1) out[i] = Math.max(0, Math.min(255, Math.round(view.getFloat32(i * 4, true) * scale)));
  return out;
}

/** One array of a Zarr dataset (either format) as rows, for tools and tests. */
export async function readZarrArray(root: string, key: string): Promise<number[][]> {
  const store = await storeFor(root);
  if (store === null) throw new Error(`${root} is not a Zarr dataset`);
  try {
    const meta = await arrayMeta(store, key);
    if (meta === null) throw new Error(`${root} has no array ${key}`);
    return await readArray(store, key, meta);
  } finally {
    await store.close();
  }
}
