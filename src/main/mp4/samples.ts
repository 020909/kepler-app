/**
 * The sample table: frame to presentation time, byte offset and keyframe.
 *
 * Everything here works on the bytes of one `moov` box already in memory. The
 * tables are small next to the media, which is the point: a 42 minute file keeps
 * its whole index in about 150 kilobytes and every frame's offset, size and time
 * is arithmetic over that.
 *
 * Presentation time is the time a frame is shown, not the time it is decoded.
 * They differ whenever a stream has B frames, so the composition offsets in
 * `ctts` are applied and the frames are ordered by presentation time. A seek is
 * then a binary search over that order, and the keyframe it needs is the latest
 * sync sample at or before the frame asked for.
 */

export interface Sample {
  readonly index: number;
  /** Presentation time in seconds, from the start of the presentation. */
  readonly pts: number;
  readonly duration: number;
  /** Byte offset of the sample's payload in the file. */
  readonly offset: number;
  readonly size: number;
  readonly keyframe: boolean;
}

export interface SampleTable {
  readonly trackId: number;
  readonly handler: string;
  /** Ticks a second in the media timeline. */
  readonly timescale: number;
  readonly width: number;
  readonly height: number;
  readonly count: number;
  /** The presentation's length in seconds. */
  readonly duration: number;
  readonly keyframes: number;
  sample(index: number): Sample;
  /** The frame on screen at a time, or -1 before the first frame. */
  frameAt(time: number): number;
  /** The sync sample a decoder must start from to show the frame at `index`. */
  keyframeFor(index: number): number;
}

export interface Movie {
  readonly timescale: number;
  readonly duration: number;
  readonly tracks: readonly SampleTable[];
}

interface MemBox {
  readonly type: string;
  readonly payloadStart: number;
  readonly payloadEnd: number;
}

function split(buffer: Buffer, start: number, end: number): MemBox[] {
  const boxes: MemBox[] = [];
  let at = start;
  while (at + 8 <= end) {
    let size = buffer.readUInt32BE(at);
    const type = buffer.toString('latin1', at + 4, at + 8);
    let header = 8;
    if (size === 1) {
      size = Number(buffer.readBigUInt64BE(at + 8));
      header = 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < header || at + size > end) {
      break;
    }
    boxes.push({ type, payloadStart: at + header, payloadEnd: at + size });
    at += size;
  }
  return boxes;
}

function find(boxes: readonly MemBox[], type: string): MemBox | null {
  return boxes.find((box) => box.type === type) ?? null;
}

function require_(boxes: readonly MemBox[], type: string, path: string): MemBox {
  const box = find(boxes, type);
  if (box === null) {
    throw new Error(`${path}: no ${type} box`);
  }
  return box;
}

/** Boxes nested inside a full box, after its version and flags. */
function nested(buffer: Buffer, box: MemBox): MemBox[] {
  return split(buffer, box.payloadStart, box.payloadEnd);
}

interface TimeToSample {
  readonly counts: number[];
  readonly deltas: number[];
}

function readStts(buffer: Buffer, box: MemBox): TimeToSample {
  const count = buffer.readUInt32BE(box.payloadStart + 4);
  const counts: number[] = [];
  const deltas: number[] = [];
  for (let at = 0; at < count; at += 1) {
    const entry = box.payloadStart + 8 + at * 8;
    counts.push(buffer.readUInt32BE(entry));
    deltas.push(buffer.readUInt32BE(entry + 4));
  }
  return { counts, deltas };
}

/** Composition offsets, one per sample, after `ctts`. Empty when the moov has none. */
function readCtts(buffer: Buffer, box: MemBox, sampleCount: number): Int32Array {
  const version = buffer.readUInt8(box.payloadStart);
  const entries = buffer.readUInt32BE(box.payloadStart + 4);
  const offsets = new Int32Array(sampleCount);
  let sample = 0;
  for (let at = 0; at < entries && sample < sampleCount; at += 1) {
    const entry = box.payloadStart + 8 + at * 8;
    const count = buffer.readUInt32BE(entry);
    const offset = version === 0 ? buffer.readUInt32BE(entry + 4) : buffer.readInt32BE(entry + 4);
    for (let n = 0; n < count && sample < sampleCount; n += 1) {
      offsets[sample] = offset;
      sample += 1;
    }
  }
  return offsets;
}

interface SampleToChunk {
  readonly firstChunk: number;
  readonly samplesPerChunk: number;
}

function readStsc(buffer: Buffer, box: MemBox): SampleToChunk[] {
  const entries = buffer.readUInt32BE(box.payloadStart + 4);
  const rows: SampleToChunk[] = [];
  for (let at = 0; at < entries; at += 1) {
    const entry = box.payloadStart + 8 + at * 12;
    rows.push({
      firstChunk: buffer.readUInt32BE(entry),
      samplesPerChunk: buffer.readUInt32BE(entry + 4),
    });
  }
  return rows;
}

function readSizes(buffer: Buffer, box: MemBox): { sizes: Uint32Array; count: number } {
  if (box.type === 'stz2') {
    const fieldSize = buffer.readUInt8(box.payloadStart + 7);
    const count = buffer.readUInt32BE(box.payloadStart + 8);
    const sizes = new Uint32Array(count);
    for (let at = 0; at < count; at += 1) {
      if (fieldSize === 8) {
        sizes[at] = buffer.readUInt8(box.payloadStart + 12 + at);
      } else if (fieldSize === 16) {
        sizes[at] = buffer.readUInt16BE(box.payloadStart + 12 + at * 2);
      } else {
        sizes[at] = (buffer.readUInt8(box.payloadStart + 12 + (at >> 1)) >> (at % 2 === 0 ? 4 : 0)) & 0x0f;
      }
    }
    return { sizes, count };
  }
  const uniform = buffer.readUInt32BE(box.payloadStart + 4);
  const count = buffer.readUInt32BE(box.payloadStart + 8);
  const sizes = new Uint32Array(count);
  if (uniform !== 0) {
    sizes.fill(uniform);
    return { sizes, count };
  }
  for (let at = 0; at < count; at += 1) {
    sizes[at] = buffer.readUInt32BE(box.payloadStart + 12 + at * 4);
  }
  return { sizes, count };
}

function readChunkOffsets(buffer: Buffer, box: MemBox): Float64Array {
  const count = buffer.readUInt32BE(box.payloadStart + 4);
  const offsets = new Float64Array(count);
  const width = box.type === 'co64' ? 8 : 4;
  for (let at = 0; at < count; at += 1) {
    const entry = box.payloadStart + 8 + at * width;
    offsets[at] = width === 8 ? Number(buffer.readBigUInt64BE(entry)) : buffer.readUInt32BE(entry);
  }
  return offsets;
}

/** Sync sample numbers, one based as the format writes them. Empty means every sample is one. */
function readStss(buffer: Buffer, box: MemBox): Set<number> {
  const count = buffer.readUInt32BE(box.payloadStart + 4);
  const numbers = new Set<number>();
  for (let at = 0; at < count; at += 1) {
    numbers.add(buffer.readUInt32BE(box.payloadStart + 8 + at * 4) - 1);
  }
  return numbers;
}

/** Where the media starts inside the presentation, from a leading empty edit. */
function readEditShift(buffer: Buffer, edts: MemBox | null): number {
  if (edts === null) {
    return 0;
  }
  const elst = find(nested(buffer, edts), 'elst');
  if (elst === null) {
    return 0;
  }
  const version = buffer.readUInt8(elst.payloadStart);
  const entries = buffer.readUInt32BE(elst.payloadStart + 4);
  const width = version === 0 ? 12 : 20;
  for (let at = 0; at < entries; at += 1) {
    const entry = elst.payloadStart + 8 + at * width;
    const mediaTime = version === 0 ? buffer.readInt32BE(entry + 4) : Number(buffer.readBigInt64BE(entry + 4));
    if (mediaTime >= 0) {
      // A positive media time trims that much of the media off the front.
      return mediaTime;
    }
  }
  return 0;
}

function readTrack(buffer: Buffer, trak: MemBox, path: string): SampleTable | null {
  const tkhd = require_(nested(buffer, trak), 'tkhd', `${path}: trak`);
  const mdia = require_(nested(buffer, trak), 'mdia', `${path}: trak`);
  const mediaBoxes = nested(buffer, mdia);
  const mdhd = require_(mediaBoxes, 'mdhd', `${path}: mdia`);
  const hdlr = require_(mediaBoxes, 'hdlr', `${path}: mdia`);
  const minf = require_(mediaBoxes, 'minf', `${path}: mdia`);
  const stbl = require_(nested(buffer, minf), 'stbl', `${path}: minf`);
  const tables = nested(buffer, stbl);

  const handler = buffer.toString('latin1', hdlr.payloadStart + 8, hdlr.payloadStart + 12);
  if (handler !== 'vide' && handler !== 'soun') {
    return null;
  }

  const mdhdVersion = buffer.readUInt8(mdhd.payloadStart);
  const timescale = buffer.readUInt32BE(mdhd.payloadStart + (mdhdVersion === 1 ? 20 : 12));
  const mediaDuration = mdhdVersion === 1
    ? Number(buffer.readBigUInt64BE(mdhd.payloadStart + 24))
    : buffer.readUInt32BE(mdhd.payloadStart + 16);

  const tkhdVersion = buffer.readUInt8(tkhd.payloadStart);
  const trackId = buffer.readUInt32BE(tkhd.payloadStart + (tkhdVersion === 1 ? 20 : 12));
  const tkhdEnd = tkhd.payloadEnd;
  const width = buffer.readUInt32BE(tkhdEnd - 8) / 65536;
  const height = buffer.readUInt32BE(tkhdEnd - 4) / 65536;

  const stts = readStts(buffer, require_(tables, 'stts', `${path}: stbl`));
  const stsc = readStsc(buffer, require_(tables, 'stsc', `${path}: stbl`));
  const chunkOffsets = readChunkOffsets(buffer, find(tables, 'stco') ?? require_(tables, 'co64', `${path}: stbl`));
  const { sizes, count } = readSizes(buffer, find(tables, 'stsz') ?? require_(tables, 'stz2', `${path}: stbl`));
  const cttsBox = find(tables, 'ctts');
  const ctts = cttsBox === null ? null : readCtts(buffer, cttsBox, count);
  const stssBox = find(tables, 'stss');
  const syncSamples = stssBox === null ? null : readStss(buffer, stssBox);
  const editShift = readEditShift(buffer, find(nested(buffer, trak), 'edts'));

  if (count === 0) {
    return null;
  }

  // Chunk to sample: each describe entry covers every chunk from its own number
  // to the one before the next entry's.
  const offsets = new Float64Array(count);
  let sampleNumber = 0;
  for (let chunk = 0; chunk < chunkOffsets.length && sampleNumber < count; chunk += 1) {
    let perChunk = stsc[0]?.samplesPerChunk ?? 0;
    for (const row of stsc) {
      if (row.firstChunk <= chunk + 1) {
        perChunk = row.samplesPerChunk;
      }
    }
    let at = chunkOffsets[chunk] ?? 0;
    for (let n = 0; n < perChunk && sampleNumber < count; n += 1) {
      offsets[sampleNumber] = at;
      at += sizes[sampleNumber] ?? 0;
      sampleNumber += 1;
    }
  }
  if (sampleNumber !== count) {
    throw new Error(`${path}: the chunk table covers ${sampleNumber} of ${count} samples`);
  }

  // Decode time from stts, composition time from ctts.
  const dts = new Float64Array(count);
  const deltas = new Float64Array(count);
  let tick = 0;
  let sample = 0;
  for (let at = 0; at < stts.counts.length && sample < count; at += 1) {
    const runCount = stts.counts[at] ?? 0;
    const delta = stts.deltas[at] ?? 0;
    for (let n = 0; n < runCount && sample < count; n += 1) {
      dts[sample] = tick;
      deltas[sample] = delta;
      tick += delta;
      sample += 1;
    }
  }
  for (; sample < count; sample += 1) {
    dts[sample] = tick;
    deltas[sample] = deltas[sample - 1] ?? 0;
  }

  const shift = editShift > 0 ? editShift : 0;
  const pts = new Float64Array(count);
  const keyframe = new Uint8Array(count);
  for (let at = 0; at < count; at += 1) {
    const composition = ctts === null ? 0 : (ctts[at] ?? 0);
    pts[at] = (dts[at]! + composition - shift) / timescale;
    keyframe[at] = syncSamples === null || syncSamples.has(at) ? 1 : 0;
  }

  // Presentation order: B frames mean decode order is not the order on screen.
  const order = Array.from({ length: count }, (_, index) => index).sort(
    (a, b) => pts[a]! - pts[b]! || a - b,
  );
  const byPts = Float64Array.from(order, (index) => pts[index]!);
  const keyframeOrder = order.filter((index) => keyframe[index] === 1);

  const frameAt = (time: number): number => {
    if (byPts.length === 0 || time < byPts[0]!) {
      return -1;
    }
    let low = 0;
    let high = byPts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (byPts[mid]! <= time) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }
    return order[low]!;
  };

  /** The latest sync sample at or before this frame, by presentation time. */
  const keyframeFor = (index: number): number => {
    const target = pts[index] ?? 0;
    let low = 0;
    let high = keyframeOrder.length - 1;
    let best = keyframeOrder[0] ?? -1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      const candidate = keyframeOrder[mid]!;
      if (pts[candidate]! <= target) {
        best = candidate;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    return best;
  };

  const sampleAt = (index: number): Sample => ({
    index,
    pts: pts[index] ?? 0,
    duration: (deltas[index] ?? 0) / timescale,
    offset: offsets[index] ?? 0,
    size: sizes[index] ?? 0,
    keyframe: keyframe[index] === 1,
  });

  const last = order[order.length - 1] ?? 0;
  const duration = (pts[last] ?? 0) + (deltas[last] ?? 0) / timescale;

  return {
    trackId,
    handler,
    timescale,
    width,
    height,
    count,
    duration: mediaDuration > 0 ? Math.max(duration, mediaDuration / timescale) : duration,
    keyframes: keyframeOrder.length,
    sample: sampleAt,
    frameAt,
    keyframeFor,
  };
}

export function readMovie(buffer: Buffer, path: string): Movie {
  const boxes = split(buffer, 0, buffer.length);
  const mvhd = require_(boxes, 'mvhd', path);
  const version = buffer.readUInt8(mvhd.payloadStart);
  const timescale = buffer.readUInt32BE(mvhd.payloadStart + (version === 1 ? 20 : 12));
  const duration = version === 1
    ? Number(buffer.readBigUInt64BE(mvhd.payloadStart + 24)) / timescale
    : buffer.readUInt32BE(mvhd.payloadStart + 16) / timescale;

  const tracks: SampleTable[] = [];
  for (const box of boxes) {
    if (box.type !== 'trak') {
      continue;
    }
    const track = readTrack(buffer, box, path);
    if (track !== null) {
      tracks.push(track);
    }
  }
  return { timescale, duration, tracks };
}
