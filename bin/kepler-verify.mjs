#!/usr/bin/env node
/**
 * kepler verify: check a bundle with no application, no network and no Python.
 *
 * Five lines and an exit code. Nothing here imports from the application, opens a
 * socket, or reads anything the bundle does not carry.
 *
 *   usage: kepler-verify <bundle-directory>
 */
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { createBLAKE3 } from 'hash-wasm';

const EXIT_OK = 0;
const EXIT_REFUSED = 1;

const line = (label, value) => `${label.padEnd(9)}${value}`;

const LEAF = 0x00;
const NODE = 0x01;
const ROOT = 0x02;

async function digest(bytes) {
  const hasher = await createBLAKE3();
  hasher.init();
  hasher.update(bytes);
  return hasher.digest('hex');
}

/** Bare hex, the same shape the writer stores: a prefix here would make every comparison a lie. */
async function hashBytes(bytes) {
  return digest(bytes);
}

function hex2(value) {
  return Buffer.from(value.replace(/^blake3-/, ''), 'hex');
}

/** The writer's domain separated folds, reproduced exactly: byte for byte or the root lies. */
function prefixed(domain, ...parts) {
  return Buffer.concat([Buffer.from([domain]), ...parts]);
}

function hex(value) {
  return hex2(value);
}

/** Sorted keys at every depth, so the claim id recomputes here as it did there. */
function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`);
  return `{${entries.join(',')}}`;
}

/** The merkle root over the manifest's leaves, folded the way the writer folds it. */
async function merkleRoot(leaves) {
  if (leaves.length === 0) {
    return digest(prefixed(ROOT, Buffer.from('kepler-tree-v1'), Buffer.from([0])));
  }
  let level = [...leaves];
  while (level.length > 1) {
    const next = [];
    for (let index = 0; index < level.length; index += 2) {
      const left = level[index];
      const right = level[index + 1];
      next.push(right === undefined ? left : await digest(prefixed(NODE, hex(left), hex(right))));
    }
    level = next;
  }
  return digest(prefixed(ROOT, Buffer.from('kepler-tree-v1'), hex(level[0])));
}

async function leafHash(entry) {
  const line = `${entry.path}\u0000${entry.size}\u0000${entry.hash}`;
  return digest(prefixed(LEAF, Buffer.from(line, 'utf8')));
}

async function main() {
  const directory = process.argv[2];
  if (!directory) {
    console.log(line('usage', 'kepler-verify <bundle-directory>'));
    process.exit(EXIT_REFUSED);
  }

  let manifest;
  let claim;
  try {
    manifest = JSON.parse(await readFile(path.join(directory, 'bundle.json'), 'utf8'));
    claim = JSON.parse(await readFile(path.join(directory, 'claim.json'), 'utf8'));
  } catch (error) {
    console.log(line('bundle', `unreadable: ${String(error.message ?? error)}`));
    process.exit(EXIT_REFUSED);
  }

  const failures = [];

  /**
   * A complete claim that pins nothing, or that says what it is missing while claiming to be
   * complete, is contradicting itself. Both are checked before the files, because a bundle whose
   * claim makes no sense is refused for that reason rather than for a hash that disagrees with it.
   */
  if (claim.status === 'complete' && (!Array.isArray(claim.pins) || claim.pins.length === 0)) {
    console.log(line('bundle', path.basename(path.resolve(directory))));
    console.log(line('claim', `${claim.id} · ${claim.status}`));
    console.log(line('verdict', 'refused: this claim is complete and names no pins, so there is nothing it pinned and nothing to have verified'));
    process.exit(EXIT_REFUSED);
  }
  if (claim.status === 'complete' && Array.isArray(claim.missing) && claim.missing.length > 0) {
    console.log(line('bundle', path.basename(path.resolve(directory))));
    console.log(line('claim', `${claim.id} · ${claim.status} · missing ${claim.missing.join(', ')}`));
    console.log(line('verdict', 'refused: this claim says it is complete and lists what it is missing, and one of those two statements is false'));
    process.exit(EXIT_REFUSED);
  }

  /**
   * Nothing to check is a refusal, not a pass.
   *
   * Every check below compares the manifest against the files, and an empty manifest matches an
   * empty folder — so a bundle carrying no evidence at all verified `ok`. The one program a
   * stranger runs to test our honesty cannot be satisfied by a folder containing nothing.
   */
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    console.log(line('bundle', path.basename(path.resolve(directory))));
    console.log(line('files', '0 listed in the manifest'));
    console.log(line('verdict', 'refused: this bundle lists no evidence, so there is nothing to verify and nothing it could prove'));
    process.exit(EXIT_REFUSED);
  }

  let matched = 0;
  for (const file of manifest.files) {
    const target = path.join(directory, file.path);
    let actual;
    let size;
    try {
      const bytes = await readFile(target);
      actual = await hashBytes(bytes);
      size = (await stat(target)).size;
    } catch {
      failures.push(`${file.path} is missing`);
      continue;
    }
    if (actual !== file.hash) failures.push(`${file.path} hashes ${actual}, and the manifest says ${file.hash}`);
    else if (size !== file.size) failures.push(`${file.path} is ${size} bytes, and the manifest says ${file.size}`);
    else matched += 1;
  }
  const root = await merkleRoot(await Promise.all(manifest.files.map(leafHash)));
  if (root !== manifest.root) failures.push(`the manifest root is ${manifest.root}, and the files give ${root}`);

  const { id: claimId, ...body } = claim;
  const recomputed = await hashBytes(new TextEncoder().encode(canonicalJson(body)));
  if (recomputed !== claimId) failures.push(`the claim id is ${claimId}, and its content gives ${recomputed}`);
  if (claimId !== manifest.claimId) failures.push('the manifest names a different claim than the one inside it');
  if (claim.status !== 'complete') failures.push(`the claim is ${claim.status}`);

  const assisted = claim.assisted_by ?? [];
  const rows = manifest.egress ?? [];
  const unrecorded = assisted.filter((entry) => !rows.some((row) => row.proposal === entry.proposal));
  if (unrecorded.length > 0) {
    failures.push(`the claim cites ${unrecorded.map((entry) => entry.proposal).join(', ')} with no egress row`);
  }

  const pins = Array.isArray(claim.pins) ? claim.pins.length : 0;

  const intact = matched === manifest.files.length && root === manifest.root;
  console.log(line('bundle', path.basename(path.resolve(directory))));
  console.log(line('files', `${matched} of ${manifest.files.length} match the manifest`));
  console.log(line('root', intact ? `blake3-${manifest.root}` : 'does not match the files'));
  console.log(line('claim', `${claimId} · ${claim.status} · ${pins} of 7 pins`));
  console.log(line('verdict', failures.length === 0 ? 'ok' : `refused: ${failures.join('; ')}`));
  process.exit(failures.length === 0 ? EXIT_OK : EXIT_REFUSED);
}

await main();
