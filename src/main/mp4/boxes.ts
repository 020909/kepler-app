/**
 * Reading ISO base media files without reading them.
 *
 * An mp4 is a tree of boxes, and every box states its own length in its first
 * eight bytes. That is the whole reason a seek can be exact: walk the headers,
 * skip what you do not need by arithmetic, and read only what you asked for. A
 * 42 minute file is opened by reading roughly two hundred kilobytes of it, and
 * never a byte before the metadata that locates the frames.
 */
import { open, type FileHandle } from 'node:fs/promises';

export interface Reader {
  readonly path: string;
  readonly size: number;
  /** Every byte this reader has asked the operating system for. */
  readonly bytesRead: number;
  read(offset: number, length: number): Promise<Buffer>;
  close(): Promise<void>;
}

export async function openFile(path: string): Promise<Reader> {
  const handle: FileHandle = await open(path, 'r');
  const { size } = await handle.stat();
  let bytesRead = 0;

  const reader: Reader = {
    path,
    size,
    get bytesRead() {
      return bytesRead;
    },
    async read(offset, length) {
      if (length <= 0) {
        return Buffer.alloc(0);
      }
      if (offset < 0 || offset >= size) {
        throw new RangeError(`${path}: ${offset} is outside a ${size} byte file`);
      }
      const length64 = Math.min(length, size - offset);
      const buffer = Buffer.alloc(length64);
      const { bytesRead: got } = await handle.read(buffer, 0, length64, offset);
      bytesRead += got;
      return got === length64 ? buffer : buffer.subarray(0, got);
    },
    async close() {
      await handle.close();
    },
  };

  return reader;
}

export interface Box {
  readonly type: string;
  /** Offset of the box's first byte, which is its length field. */
  readonly start: number;
  /** 8, or 16 for a 64 bit length. */
  readonly headerSize: number;
  readonly size: number;
  readonly payloadStart: number;
  readonly payloadSize: number;
}

const HEADER = 16;

/** One box header, or null at the end of the file. Reads at most sixteen bytes. */
export async function readHeader(reader: Reader, offset: number): Promise<Box | null> {
  if (offset + 8 > reader.size) {
    return null;
  }
  const bytes = await reader.read(offset, HEADER);
  if (bytes.length < 8) {
    return null;
  }
  const short = bytes.readUInt32BE(0);
  const type = bytes.toString('latin1', 4, 8);
  let size = short;
  let headerSize = 8;
  if (short === 1) {
    if (bytes.length < 16) {
      throw new Error(`${reader.path}: a 64 bit box at ${offset} is cut short`);
    }
    size = Number(bytes.readBigUInt64BE(8));
    headerSize = 16;
  } else if (short === 0) {
    size = reader.size - offset;
  }
  if (size < headerSize) {
    throw new Error(`${reader.path}: box ${type} at ${offset} claims ${size} bytes`);
  }
  return {
    type,
    start: offset,
    headerSize,
    size,
    payloadStart: offset + headerSize,
    payloadSize: size - headerSize,
  };
}

/** The boxes that tile a range, headers only. */
export async function walk(reader: Reader, start: number, end: number): Promise<Box[]> {
  const boxes: Box[] = [];
  let at = start;
  while (at < end) {
    const box = await readHeader(reader, at);
    if (box === null) {
      break;
    }
    boxes.push(box);
    at = box.start + box.size;
  }
  return boxes;
}

export async function children(reader: Reader, parent: Box): Promise<Box[]> {
  return walk(reader, parent.payloadStart, parent.payloadStart + parent.payloadSize);
}

export async function child(reader: Reader, parent: Box, type: string): Promise<Box | null> {
  const found = await children(reader, parent);
  return found.find((box) => box.type === type) ?? null;
}

export async function requireChild(reader: Reader, parent: Box, type: string): Promise<Box> {
  const found = await child(reader, parent, type);
  if (found === null) {
    throw new Error(`${reader.path}: ${parent.type} has no ${type}`);
  }
  return found;
}

/** The path of boxes from the top of the file to `moov`, reading no payloads. */
export async function findMoov(reader: Reader): Promise<Box> {
  let at = 0;
  while (at < reader.size) {
    const box = await readHeader(reader, at);
    if (box === null) {
      break;
    }
    if (box.type === 'moov') {
      return box;
    }
    at = box.start + box.size;
  }
  throw new Error(`${reader.path}: no moov box`);
}
