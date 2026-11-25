/**
 * A content tree: the identity of a directory without paths or times entering it.
 *
 * Every file contributes a leaf of its relative path, its byte length and the
 * BLAKE3 hash of its content. Leaves are ordered by path and combined pairwise
 * with domain separation, so the root commits to what the files contain and to
 * their order, and to nothing about where they sit on a disk or when they were
 * written. Two copies of one dataset at two paths therefore hash equal, which is
 * the whole point: if re-materialisation changed the root, the record would
 * dangle.
 */
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import type { ManifestEntry, MerkleProof, TreeHash } from '../../shared/identity.ts';
import { hashBytes, hashFilesInPool } from './blake3.ts';

const LEAF = 0x00;
const NODE = 0x01;
const ROOT = 0x02;
const TREE_DOMAIN = Buffer.from('kepler-tree-v1', 'utf8');
const PROGRESS_EVERY = 64;

export function canonicalLine(entry: ManifestEntry): string {
  return `${entry.path}\u0000${entry.size}\u0000${entry.hash}`;
}

function prefixed(domain: number, ...parts: Buffer[]): Buffer {
  return Buffer.concat([Buffer.from([domain]), ...parts]);
}

export async function leafHash(entry: ManifestEntry): Promise<string> {
  return hashBytes(prefixed(LEAF, Buffer.from(canonicalLine(entry), 'utf8')));
}

async function nodeHash(left: string, right: string): Promise<string> {
  return hashBytes(
    prefixed(NODE, Buffer.from(left, 'hex'), Buffer.from(right, 'hex')),
  );
}

async function rootFromNode(node: string): Promise<string> {
  return hashBytes(prefixed(ROOT, TREE_DOMAIN, Buffer.from(node, 'hex')));
}

/**
 * Combines leaves pairwise. An odd node at a level is carried up unchanged rather
 * than duplicated, so two trees cannot collide by one of them having a repeated
 * final node.
 */
export async function merkleRoot(leaves: readonly string[]): Promise<string> {
  if (leaves.length === 0) {
    return hashBytes(prefixed(ROOT, TREE_DOMAIN, Buffer.from([0])));
  }
  let level = [...leaves];
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i]!;
      const right = level[i + 1];
      next.push(right === undefined ? left : await nodeHash(left, right));
    }
    level = next;
  }
  return rootFromNode(level[0]!);
}

export async function merkleProof(
  leaves: readonly string[],
  index: number,
): Promise<readonly (string | null)[]> {
  if (index < 0 || index >= leaves.length) {
    throw new Error(`There is no leaf ${index} in a tree of ${leaves.length}`);
  }
  const siblings: (string | null)[] = [];
  let level = [...leaves];
  let cursor = index;
  while (level.length > 1) {
    const partner = cursor % 2 === 0 ? cursor + 1 : cursor - 1;
    siblings.push(partner < level.length ? level[partner]! : null);
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i]!;
      const right = level[i + 1];
      next.push(right === undefined ? left : await nodeHash(left, right));
    }
    level = next;
    cursor = Math.floor(cursor / 2);
  }
  return siblings;
}

export async function verifyProof(proof: MerkleProof): Promise<boolean> {
  let hash = proof.leaf;
  let cursor = proof.index;
  for (const sibling of proof.siblings) {
    if (sibling !== null) {
      hash = cursor % 2 === 0 ? await nodeHash(hash, sibling) : await nodeHash(sibling, hash);
    }
    cursor = Math.floor(cursor / 2);
  }
  return (await rootFromNode(hash)) === proof.root;
}

function comparePaths(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

export interface WalkedFiles {
  readonly files: readonly string[];
  /** Symlinks and special files are named rather than followed or hashed. */
  readonly skipped: readonly string[];
  /** Directories that refused to be listed. */
  readonly unreadable: readonly string[];
}

/** Every regular file under a directory, relative, with forward slashes, sorted. */
export async function walkFiles(root: string, prefix = ''): Promise<WalkedFiles> {
  const files: string[] = [];
  const skipped: string[] = [];
  const unreadable: string[] = [];
  let entries;
  try {
    entries = await readdir(path.join(root, prefix), { withFileTypes: true });
  } catch {
    return { files, skipped, unreadable: [prefix === '' ? '.' : prefix] };
  }
  for (const entry of entries) {
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      const deeper = await walkFiles(root, relative);
      files.push(...deeper.files);
      skipped.push(...deeper.skipped);
      unreadable.push(...deeper.unreadable);
    } else if (entry.isFile()) {
      files.push(relative);
    } else {
      skipped.push(relative);
    }
  }
  return { files: prefix === '' ? files.sort(comparePaths) : files, skipped, unreadable };
}

async function hashEntries(
  root: string,
  relativePaths: readonly string[],
  onProgress?: (done: number, total: number, bytes: number) => void,
): Promise<{ entries: ManifestEntry[]; bytes: number; unreadable: string[] }> {
  const hashed = await hashFilesInPool(relativePaths.map((relative) => path.join(root, relative)));
  const entries: ManifestEntry[] = [];
  const unreadable: string[] = [];
  let bytes = 0;

  for (const relative of relativePaths) {
    const result = hashed.get(path.join(root, relative));
    if (result === undefined) {
      unreadable.push(relative);
      continue;
    }
    entries.push({ path: relative, size: result.size, hash: result.hex });
    bytes += result.size;
    if (onProgress && entries.length % PROGRESS_EVERY === 0) {
      onProgress(entries.length, relativePaths.length, bytes);
    }
  }

  onProgress?.(entries.length, relativePaths.length, bytes);
  return { entries, bytes, unreadable };
}

export interface HashTreeOptions {
  /** Called after each file, for a progress line that does not lie about what it has read. */
  readonly onProgress?: (done: number, total: number, bytes: number) => void;
}

/** The identity of a directory: every regular file under it, ordered by path. */
export async function hashTree(root: string, options: HashTreeOptions = {}): Promise<TreeHash> {
  const started = Date.now();
  const walked = await walkFiles(root);
  const { entries, bytes, unreadable } = await hashEntries(root, walked.files, options.onProgress);
  const leaves = await Promise.all(entries.map((entry) => leafHash(entry)));
  const rootHash = await merkleRoot(leaves);
  return {
    root: rootHash,
    algorithm: 'blake3',
    entries,
    header: [],
    files: entries.length,
    bytes,
    ms: Date.now() - started,
    skipped: [...walked.skipped],
    unreadable: [...walked.unreadable, ...unreadable],
    complete: walked.unreadable.length === 0 && unreadable.length === 0,
  };
}

export interface NamedFile {
  /** The name this file has inside the manifest, which is part of the identity. */
  readonly name: string;
  readonly absolutePath: string;
}

/**
 * The identity of a chosen set of files, plus a header of the facts that say
 * which slice of them is meant. Two episodes that share one data chunk and one
 * camera file would otherwise hash identically.
 */
export async function hashFiles(
  files: readonly NamedFile[],
  header: readonly string[] = [],
): Promise<TreeHash> {
  const started = Date.now();
  const ordered = [...files].sort((a, b) => comparePaths(a.name, b.name));
  const results = await hashFilesInPool(ordered.map((file) => file.absolutePath));
  const hashed: ManifestEntry[] = [];
  for (const file of ordered) {
    const result = results.get(file.absolutePath);
    if (result === undefined) throw new Error(`Kepler could not read ${file.absolutePath}`);
    hashed.push({ path: file.name, size: result.size, hash: result.hex });
  }
  const headerLeaves = await Promise.all(
    header.map((line) => hashBytes(prefixed(LEAF, Buffer.from(`#${line}`, 'utf8')))),
  );
  const fileLeaves = await Promise.all(hashed.map((entry) => leafHash(entry)));
  const rootHash = await merkleRoot([...headerLeaves, ...fileLeaves]);
  return {
    root: rootHash,
    algorithm: 'blake3',
    entries: hashed,
    header: [...header],
    files: hashed.length,
    bytes: hashed.reduce((sum, entry) => sum + entry.size, 0),
    ms: Date.now() - started,
    skipped: [],
    unreadable: [],
    complete: true,
  };
}
