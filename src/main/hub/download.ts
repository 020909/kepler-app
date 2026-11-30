/**
 * Bringing a dataset home, one declared file at a time.
 *
 * A 50 GB corpus on a laptop is not a download. It is a decision about which episodes matter, made
 * before the first byte arrives, and the fetch is built around that: the caller names the files, this
 * fetches exactly those, and every file is verified against the length and digest the Hub declared
 * before it is allowed to appear under the name the dataset's own metadata points at.
 *
 * Four behaviours, each because of a way a real fetch fails:
 *
 * - **Nothing takes its declared name until it verifies.** Bytes land in `<path>.part`; the sha256 is
 *   computed as they stream in, and the rename happens only on a match. A half-written parquet never
 *   sits where the reader looks, even mid-fetch.
 * - **A fetch resumes.** A `.part` file that stopped at 40 MB continues from 40 MB through an HTTP
 *   Range request, and a file already on disk that matches its declaration is not asked for again. A
 *   session that died after a gigabyte costs the remaining gigabytes, not the first ones twice.
 * - **A resumed file whose digest is wrong is fetched again, once, from the start.** Appending to a
 *   prefix that was corrupted by a bad disk would otherwise produce a file that is the right length
 *   and the wrong content, which is the one thing verification exists to catch.
 * - **The record says what is present.** `hub.json` beside the files names every entry and whether it
 *   arrived, so a folder is either one verified dataset or an object that says which part of it is
 *   missing. There is no third state.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  HUB_RECORD,
  hubRecord,
  hubRefusalSentence,
  type HubCollectedEntry,
  type HubCollection,
  type HubEntry,
  type HubFetchReport,
  type HubPart,
  type HubRefusal,
} from '../../shared/hub.ts';

/** One body being streamed, with the range it answered so a resume can be checked rather than trusted. */
export interface FileStream {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly chunks: AsyncIterable<Uint8Array>;
}

/**
 * Ask for a file from `from` onward. `from` 0 is a plain GET; anything else sends a Range and the
 * caller checks the answer actually started where it asked.
 */
export type RangeRead = (url: string, from: number, signal?: AbortSignal) => Promise<FileStream>;

/** `fetch`, streamed rather than buffered, because the files here are measured in gigabytes. */
export const nodeRangeRead: RangeRead = async (url, from, signal) => {
  const headers: Record<string, string> = { 'user-agent': 'kepler-hub-client' };
  if (from > 0) headers['range'] = `bytes=${String(from)}-`;
  const answer = await fetch(url, { headers, redirect: 'follow', ...(signal === undefined ? {} : { signal }) });
  const collected: Record<string, string> = {};
  answer.headers.forEach((value, key) => {
    collected[key.toLowerCase()] = value;
  });
  const body = answer.body;
  if (body === null) throw new Error(`the Hub answered ${String(answer.status)} with no body`);
  return {
    status: answer.status,
    headers: collected,
    chunks: (async function* iterate() {
      for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) yield chunk;
    })(),
  };
};

export interface FetchOptions {
  readonly folder: string;
  readonly id: string;
  readonly revision: string | null;
  readonly parts: readonly HubPart[];
  readonly entries: readonly HubEntry[];
  /** The URL one declared path is fetched from, resolved by the caller so the revision is pinned once. */
  readonly url: (path: string) => string;
  readonly read?: RangeRead;
  readonly signal?: AbortSignal;
  /** Bytes received as they arrive, so a surface can say how far a long fetch has got. */
  readonly progress?: (received: number, total: number, file: string) => void;
  /**
   * Whether this fetch writes the record. False for the metadata pass that precedes an episode
   * selection: a record that said `complete` with the data still to come would be a folder claiming
   * to be a corpus when it holds a table of contents.
   */
  readonly commit?: boolean;
}

/**
 * Feed the first `bytes` of a file into a hash, in chunks.
 *
 * A resumed download has to know what it is appending to, and a five-gigabyte prefix is not read into
 * memory to find out. This is the same walk for a whole file (`bytes` equal to its length) and for the
 * prefix a `.part` stopped at.
 */
async function hashFileInto(hash: ReturnType<typeof createHash>, file: string, bytes: number): Promise<void> {
  if (bytes === 0) return;
  let read = 0;
  for await (const chunk of createReadStream(file, { start: 0, end: bytes - 1 })) {
    const buffer = chunk as Buffer;
    hash.update(buffer);
    read += buffer.length;
  }
  if (read !== bytes) throw new Error(`only ${String(read)} of ${String(bytes)} bytes could be read back`);
}

/** The digest of the first `bytes` of a file, which is how a resumed prefix is verified rather than assumed. */
async function hashPrefix(file: string, bytes: number): Promise<string> {
  const hash = createHash('sha256');
  await hashFileInto(hash, file, bytes);
  return hash.digest('hex');
}

async function sizeOf(file: string): Promise<number | null> {
  const info = await stat(file).catch(() => null);
  return info !== null && info.isFile() ? info.size : null;
}

/** The digest on disk for a declared entry, or null when it is absent or the wrong length. */
async function presentDigest(target: string, entry: HubEntry): Promise<{ present: boolean; digest: string | null }> {
  const size = await sizeOf(target);
  if (size === null || size !== entry.bytes) return { present: false, digest: null };
  if (entry.digest === null) return { present: true, digest: null };
  return { present: true, digest: `sha256:${await hashPrefix(target, size)}` };
}

/**
 * One file, streamed into a `.part` and renamed only on a verified match.
 *
 * Returns the bytes received and the bytes that were already in the part file. A refusal is a return
 * value rather than a throw: a fetch that dies on its fifth file still leaves the first four verified
 * on disk with a record naming the fifth, and the next attempt costs one file.
 */
async function fetchOne(
  options: FetchOptions,
  entry: HubEntry,
  target: string,
): Promise<{ received: number; resumed: number; refusal: HubRefusal | null }> {
  const read = options.read ?? nodeRangeRead;
  const partial = `${target}.part`;
  await mkdir(path.dirname(target), { recursive: true });

  let attempt = 0;
  let received = 0;
  let resumed = 0;
  for (;;) {
    attempt += 1;
    const have = attempt === 1 ? Math.min((await sizeOf(partial)) ?? 0, entry.bytes) : 0;
    /** A part file that is as long as the declaration is not a prefix of anything worth keeping. */
    const from = have >= entry.bytes ? 0 : have;
    if (from === 0) {
      resumed = 0;
      await rm(partial, { force: true });
    } else {
      resumed = Math.max(resumed, from);
    }

    const stream = await read(options.url(entry.path), from, options.signal);
    /**
     * A server that ignores the Range answers 200 with the whole file. Appending that to a prefix
     * would double the file, so the prefix is discarded and the body is written from zero.
     */
    const answeredFrom = stream.status === 206 && from > 0;
    let position = answeredFrom ? from : 0;
    if (!answeredFrom) {
      await rm(partial, { force: true });
      resumed = 0;
    }

    const hash = createHash('sha256');
    if (position > 0) await hashFileInto(hash, partial, position);
    const out = createWriteStream(partial, { flags: position === 0 ? 'w' : 'a' });
    let failure: string | null = null;
    try {
      for await (const chunk of stream.chunks) {
        position += chunk.byteLength;
        received += chunk.byteLength;
        hash.update(chunk);
        options.progress?.(received, entry.bytes, entry.path);
        if (!out.write(chunk)) await new Promise<void>((resolve) => out.once('drain', resolve));
      }
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    } finally {
      await new Promise<void>((resolve) => out.end(resolve));
    }
    if (failure !== null) {
      return { received, resumed, refusal: { path: entry.path, kind: 'unreachable', sentence: hubRefusalSentence('unreachable', entry, { reason: failure }) } };
    }
    if (stream.status === 404) {
      return { received, resumed, refusal: { path: entry.path, kind: 'missing', sentence: hubRefusalSentence('missing', entry) } };
    }
    if (stream.status !== 200 && stream.status !== 206) {
      return {
        received,
        resumed,
        refusal: {
          path: entry.path,
          kind: 'unreachable',
          sentence: hubRefusalSentence('unreachable', entry, { reason: `the Hub answered ${String(stream.status)}` }),
        },
      };
    }
    if (position !== entry.bytes) {
      return {
        received,
        resumed,
        refusal: { path: entry.path, kind: 'size', sentence: hubRefusalSentence('size', entry, { bytes: position }) },
      };
    }
    const digest = `sha256:${hash.digest('hex')}`;
    if (entry.digest !== null && digest !== entry.digest) {
      await rm(partial, { force: true });
      if (attempt === 1 && resumed > 0) {
        /** The prefix was bad. Fetch the whole file once more before calling it a refusal. */
        received = 0;
        resumed = 0;
        continue;
      }
      return {
        received,
        resumed,
        refusal: { path: entry.path, kind: 'digest', sentence: hubRefusalSentence('digest', entry, { digest }) },
      };
    }
    await rename(partial, target);
    return { received, resumed, refusal: null };
  }
}

/**
 * Fetch what the manifest declares, verify it, and say what is on disk.
 *
 * A refusal does not stop the fetch. A dataset that arrived minus one video is a partial fetch with
 * four hundred verified files, and stopping at the first refusal would throw that away — which is the
 * one thing a session on hotel wifi cannot afford.
 */
export async function fetchFiles(options: FetchOptions): Promise<HubFetchReport> {
  const root = path.resolve(options.folder);
  const entries: HubCollectedEntry[] = [];
  const refusals: HubRefusal[] = [];
  let bytesFetched = 0;
  let bytesResumed = 0;
  let bytesPresent = 0;

  for (const entry of options.entries) {
    const target = path.join(root, entry.path);
    if (!path.resolve(target).startsWith(root + path.sep)) {
      throw new Error(`${entry.path} resolves outside ${root}, so this build will not write it`);
    }
    const onDisk = await presentDigest(target, entry);
    if (onDisk.present && (entry.digest === null || onDisk.digest === entry.digest)) {
      entries.push({ ...entry, present: true, bytesOnDisk: entry.bytes });
      bytesPresent += entry.bytes;
      continue;
    }
    const outcome = await fetchOne(options, entry, target);
    bytesFetched += outcome.received;
    bytesResumed += outcome.resumed;
    if (outcome.refusal !== null) {
      refusals.push(outcome.refusal);
      entries.push({ ...entry, present: false, bytesOnDisk: null });
      continue;
    }
    entries.push({ ...entry, present: true, bytesOnDisk: entry.bytes });
  }

  const collected: HubCollection = {
    id: options.id,
    revision: options.revision,
    parts: options.parts,
    state: refusals.length === 0 && entries.every((entry) => entry.present) ? 'complete' : 'partial',
    entries,
    refusals,
  };
  if (options.commit !== false) {
    await mkdir(root, { recursive: true });
    const record = path.join(root, HUB_RECORD);
    await writeFile(`${record}.part`, hubRecord(collected), 'utf8');
    await rename(`${record}.part`, record);
  }
  return { ...collected, folder: root, bytesFetched, bytesResumed, bytesPresent };
}

/** The record a folder already holds, or null when it holds none. */
export async function readHubRecordFile(folder: string): Promise<string | null> {
  return readFile(path.join(folder, HUB_RECORD), 'utf8').catch(() => null);
}
