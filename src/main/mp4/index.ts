/**
 * Opening an mp4 and seeking inside it without reading from the front.
 *
 * The file is located by walking box headers: the reader asks the operating
 * system for a header, learns how long the box is, and jumps over it by
 * arithmetic. `mdat` is skipped, never read, so opening a 42 minute recording
 * costs the metadata and nothing else.
 */
import { findMoov, openFile, readHeader, type Box, type Reader } from './boxes.ts';
import { readMovie, type Movie, type Sample, type SampleTable } from './samples.ts';

export interface Mp4 {
  readonly reader: Reader;
  readonly movie: Movie;
  readonly moov: Box;
  /** Bytes spent locating and reading the metadata, before any seek. */
  readonly headerBytes: number;
  /** Milliseconds the open took, from the first read to the sample table being built. */
  readonly openMs: number;
  close(): Promise<void>;
}

export interface Seek {
  /** The frame on screen at the time asked for. */
  readonly frame: Sample;
  /** The sync sample a decoder has to start at to show it. */
  readonly keyframe: Sample;
  /** Whole and fractional milliseconds spent deciding where to read. */
  readonly lookupMs: number;
}

export async function openMp4(path: string): Promise<Mp4> {
  const started = performance.now();
  const reader = await openFile(path);
  const moov = await findMoov(reader);
  const buffer = await reader.read(moov.payloadStart, moov.payloadSize);
  const movie = readMovie(buffer, path);
  if (movie.tracks.length === 0) {
    await reader.close();
    throw new Error(`${path}: no video or audio track`);
  }
  const headerBytes = reader.bytesRead;
  return {
    reader,
    movie,
    moov,
    headerBytes,
    openMs: performance.now() - started,
    close: () => reader.close(),
  };
}

/** The video track, or the first track of any kind. */
export function videoTrack(movie: Movie): SampleTable | null {
  return movie.tracks.find((track) => track.handler === 'video') ?? movie.tracks[0] ?? null;
}

/**
 * Where the playhead has to start reading to show `time`.
 *
 * The lookup is a binary search over presentation times, so its cost is
 * logarithmic in the length of the recording and does not depend on the time
 * asked for. `read` is false when the caller only wants the addresses.
 */
export async function seek(
  mp4: Mp4,
  time: number,
  options: { read?: boolean; track?: SampleTable } = {},
): Promise<Seek | null> {
  const started = performance.now();
  const track = options.track ?? videoTrack(mp4.movie);
  if (track === null) {
    return null;
  }
  const index = track.frameAt(time);
  if (index < 0) {
    return null;
  }
  const keyframeIndex = track.keyframeFor(index);
  if (keyframeIndex < 0) {
    return null;
  }
  const frame = track.sample(index);
  const keyframe = track.sample(keyframeIndex);
  if (options.read === true) {
    // One real read at the address the table produced, so a seek proves its own
    // arithmetic instead of trusting it.
    await mp4.reader.read(keyframe.offset, Math.min(keyframe.size, 1024));
  }
  return { frame, keyframe, lookupMs: performance.now() - started };
}

/** The frame after `index` in presentation order, which is what a step forward means. */
export function nextFrame(mp4: Mp4, index: number, track?: SampleTable): number {
  const chosen = track ?? videoTrack(mp4.movie);
  if (chosen === null) {
    return -1;
  }
  const current = chosen.sample(index);
  const step = current.duration > 0 ? current.duration : 1 / 30;
  const next = chosen.frameAt(current.pts + step / 2);
  return next === index ? Math.min(chosen.count - 1, index + 1) : next;
}

/** Reads one sample whole, which is what a decoder needs next. */
export async function readSample(mp4: Mp4, sample: Sample): Promise<Buffer> {
  return mp4.reader.read(sample.offset, sample.size);
}

export { readHeader };
export type { Box, Movie, Sample, SampleTable };
