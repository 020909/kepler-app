/**
 * Bringing an artefact home, one verified file at a time.
 *
 * The old collector pulled whatever a job's output listing named, if the name matched a pattern. That
 * works for a take and it cannot work for a checkpoint: the weights are gigabytes, the pattern did
 * not name them, and a file pulled by name is a file nobody checked. So the job declares a manifest
 * and this fetches exactly what it declares, verifying each file before it appears under its name.
 *
 * Three behaviours are the whole point, and each exists because of a way a remote run actually fails:
 *
 * - **Nothing is moved into place until it verifies.** The bytes go to a `.part` file, are hashed
 *   there, and are renamed only on a match. A truncated safetensors never takes the name the loader
 *   reads, so a half-written file cannot be mistaken for a whole one even mid-collection.
 * - **A collection resumes.** A file already on disk whose size and digest match is not fetched
 *   again, so a session that died after three of five files costs two downloads, not five.
 * - **The record says what is present.** `artefact.json` beside the files carries each entry's state,
 *   so a folder on disk is either one verified artefact or an object that says which parts of it are
 *   missing. There is no third state and no folder that looks complete and is not.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  ARTEFACT_RECORD,
  artefactPathRefusal,
  collectedRecord,
  digestOf,
  readDigest,
  refusalSentence,
  type ArtefactEntry,
  type ArtefactManifest,
  type ArtefactRefusal,
  type CollectedArtefact,
  type CollectedEntry,
  type DigestAlgorithm,
} from '../../shared/artefact.ts';
import { hashBytes, hashFileInline } from '../hashing/blake3.ts';

/** How one declared file is asked for. Null is the job not offering it, which is a refusal. */
export type ArtefactRead = (entry: ArtefactEntry) => Promise<Uint8Array | null>;

export interface CollectOptions {
  /** The run's folder, which every declared path is relative to. */
  readonly folder: string;
  readonly manifest: ArtefactManifest;
  readonly read: ArtefactRead;
}

/** The digest of a buffer, in the spelling the manifest uses. */
export async function digestBytes(bytes: Uint8Array, algorithm: DigestAlgorithm): Promise<string> {
  if (algorithm === 'blake3') return digestOf('blake3', await hashBytes(bytes));
  return digestOf('sha256', createHash('sha256').update(bytes).digest('hex'));
}

/** The digest of a file, streamed: a multi-gigabyte weight file is not read into memory to check it. */
export async function digestFile(file: string, algorithm: DigestAlgorithm): Promise<{ readonly hex: string; readonly size: number }> {
  if (algorithm === 'blake3') {
    /** The hashing module already reads in 4 MB buffers with one reusable allocation. */
    const result = await hashFileInline(file);
    return { hex: result.hex, size: result.size };
  }
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of createReadStream(file)) {
    const buffer = chunk as Buffer;
    hash.update(buffer);
    size += buffer.length;
  }
  return { hex: hash.digest('hex'), size };
}

/** Whether the file already at a path is the file the manifest declared, without fetching it again. */
async function alreadyPresent(target: string, entry: ArtefactEntry): Promise<boolean> {
  const parts = readDigest(entry.digest);
  if (parts === null) return false;
  const info = await stat(target).catch(() => null);
  if (info === null || !info.isFile() || info.size !== entry.bytes) return false;
  const actual = await digestFile(target, parts.algorithm).catch(() => null);
  return actual !== null && actual.hex === parts.hex;
}

/**
 * Fetch what the manifest declares, verify it, and say what is on disk.
 *
 * A refusal does not stop the collection: a job that offered four of five files still leaves those
 * four verified on disk with a record naming the fifth, and the next attempt fetches only the fifth.
 * Stopping at the first refusal would throw away the part that did arrive, which is the one thing a
 * dying session cannot afford.
 */
export async function collectArtefact(options: CollectOptions): Promise<CollectedArtefact> {
  const root = path.resolve(options.folder);
  const entries: CollectedEntry[] = [];
  const refusals: ArtefactRefusal[] = [];

  for (const entry of options.manifest.entries) {
    const escaped = artefactPathRefusal(entry.path);
    if (escaped !== null) throw new Error(`${entry.path} cannot be written into ${root}: ${escaped}`);
    const target = path.join(root, entry.path);
    if (!path.resolve(target).startsWith(root + path.sep)) {
      throw new Error(`${entry.path} resolves outside ${root}, so this build will not write it`);
    }

    if (await alreadyPresent(target, entry)) {
      entries.push({ ...entry, present: true, bytesOnDisk: entry.bytes });
      continue;
    }

    const bytes = await options.read(entry).catch(() => null);
    if (bytes === null) {
      refusals.push({ path: entry.path, kind: 'missing', sentence: refusalSentence('missing', entry) });
      entries.push({ ...entry, present: false, bytesOnDisk: null });
      continue;
    }
    if (bytes.length !== entry.bytes) {
      const refusal = refusalSentence('size', entry, { bytes: bytes.length });
      refusals.push({ path: entry.path, kind: 'size', sentence: refusal });
      entries.push({ ...entry, present: false, bytesOnDisk: null });
      continue;
    }
    const parts = readDigest(entry.digest);
    const actual = parts === null ? null : await digestBytes(bytes, parts.algorithm);
    if (actual === null || actual !== entry.digest) {
      const refusal = refusalSentence('digest', entry, { digest: actual });
      refusals.push({ path: entry.path, kind: 'digest', sentence: refusal });
      entries.push({ ...entry, present: false, bytesOnDisk: null });
      continue;
    }

    await mkdir(path.dirname(target), { recursive: true });
    const partial = `${target}.part`;
    await writeFile(partial, bytes);
    /** Verified in memory above, and the rename is the only step that gives it the name it was declared under. */
    await rename(partial, target);
    entries.push({ ...entry, present: true, bytesOnDisk: bytes.length });
  }

  const collected: CollectedArtefact = {
    run: options.manifest.run,
    layout: options.manifest.layout,
    state: refusals.length === 0 && entries.every((entry) => entry.present) ? 'complete' : 'partial',
    entries,
    refusals,
  };
  await mkdir(root, { recursive: true });
  const record = path.join(root, ARTEFACT_RECORD);
  const partialRecord = `${record}.part`;
  await writeFile(partialRecord, collectedRecord(collected), 'utf8');
  await rename(partialRecord, record);
  return collected;
}

/**
 * The record a folder already holds, or null when it holds none.
 *
 * A resumed collection starts from this rather than from the manifest alone: the record is what the
 * disk was last shown to hold, and re-verifying against it is the difference between resuming and
 * assuming.
 */
export async function readArtefactRecord(folder: string): Promise<string | null> {
  return readFile(path.join(folder, ARTEFACT_RECORD), 'utf8').catch(() => null);
}
