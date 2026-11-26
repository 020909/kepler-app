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
import { createHash, createPublicKey, verify } from 'node:crypto';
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

/**
 * The envelope: who signed this bundle, and does the signature cover these bytes.
 *
 * The writer's domain separator is reproduced exactly, and so is its canonical JSON, because a
 * signature over different bytes is a signature over a different manifest. This file imports nothing
 * from the application on purpose: the program a stranger runs to test our honesty cannot depend on
 * the thing being tested.
 */
const ENVELOPE_DOMAIN = 'kepler-envelope-v1\n';
const ENVELOPE_FILE = 'envelope.json';

function fingerprint(publicKey) {
  return createHash('sha256').update(Buffer.from(publicKey, 'base64')).digest('hex').slice(0, 16).replace(/(.{4})(?=.)/g, '$1 ');
}

/** The verdict of the signature alone, separate from the verdict on the files. */
function checkEnvelope(envelope, manifest) {
  if (envelope === null) {
    return { ok: false, reason: 'this bundle is unsigned: a manifest hash proves the files agree with each other and nothing about who wrote them', line: null };
  }
  if (envelope.algorithm !== 'ed25519') {
    return { ok: false, reason: `the envelope says its algorithm is ${String(envelope.algorithm)}, and this program only knows ed25519`, line: null };
  }
  const covered = Buffer.from(`${ENVELOPE_DOMAIN}${canonicalJson(manifest)}`, 'utf8');
  try {
    const key = createPublicKey({ key: Buffer.from(envelope.publicKey, 'base64'), format: 'der', type: 'spki' });
    if (!verify(null, covered, key, Buffer.from(envelope.signature, 'base64'))) {
      return {
        ok: false,
        reason: 'the signature does not cover this manifest: either the manifest was edited after signing, or it was signed by a different key',
        line: null,
      };
    }
  } catch (error) {
    return { ok: false, reason: `the envelope's public key does not parse: ${String(error.message ?? error)}`, line: null };
  }
  const line = `ed25519 · ${envelope.signer} · fingerprint ${fingerprint(envelope.publicKey)} · signed ${envelope.signedAt} · signed, not notarized`;
  return { ok: true, reason: null, line };
}

async function main() {
  const directory = process.argv[2];
  if (!directory) {
    console.log(line('usage', 'kepler-verify <bundle-directory>'));
    process.exit(EXIT_REFUSED);
  }

  let manifest;
  let claim;
  let envelope = null;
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

  /**
   * An unsigned bundle is refused rather than passed with a note. Integrity is not authorship: a
   * stranger can rewrite every file, recompute the root and hand over a bundle that agrees with
   * itself perfectly, and a verifier that accepted it would be telling a person somebody vouched.
   */
  try {
    envelope = JSON.parse(await readFile(path.join(directory, ENVELOPE_FILE), 'utf8'));
  } catch {
    envelope = null;
  }
  const signature = checkEnvelope(envelope, manifest);
  if (!signature.ok && signature.reason !== null) failures.push(signature.reason);

  const pins = Array.isArray(claim.pins) ? claim.pins.length : 0;

  const intact = matched === manifest.files.length && root === manifest.root;
  console.log(line('bundle', path.basename(path.resolve(directory))));
  console.log(line('files', `${matched} of ${manifest.files.length} match the manifest`));
  console.log(line('root', intact ? `blake3-${manifest.root}` : 'does not match the files'));
  console.log(line('claim', `${claimId} · ${claim.status} · ${pins} of 7 pins`));
  console.log(line('signed', signature.line ?? 'unsigned, or not covered by its own signature'));
  console.log(line('verdict', failures.length === 0 ? 'ok' : `refused: ${failures.join('; ')}`));
  process.exit(failures.length === 0 ? EXIT_OK : EXIT_REFUSED);
}

await main();
