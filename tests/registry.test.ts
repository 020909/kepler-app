// @vitest-environment node
/**
 * The registry, over a temporary profile: the same bytes twice, a modified bundle, a tampered
 * one, a claim with no reference set under it, and an entry that went stale after it was stored.
 *
 * Every test runs the real writer, the real admission and the real verifier, because the claim
 * these tests are about — that the report in the drawer is the document `kepler verify` prints —
 * is a claim about the pair.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeBundle } from '../src/main/bundle/index.ts';
import { newEnvelopeKey } from '../src/main/envelope/index.ts';
import { canonicalJson, writeClaim } from '../src/main/claim/index.ts';
import { hashBytes } from '../src/main/hashing/blake3.ts';
import { pinReferenceSet } from '../src/main/pinning/index.ts';
import { admitBundle, conformance, pinAdmittedKey, readRegistry, registryDirectory } from '../src/main/registry/index.ts';
import type { Claim, ClaimNumber } from '../src/shared/claim.ts';
import type { RigRecord } from '../src/shared/rig.ts';

/** A person at the machine, standing in for the press that writes a bundle in the application. */
const HUMAN = { present: true, how: 'a person at this machine' } as const;

const run = promisify(execFile);

/** A key for the fixtures, fresh per run: a bundle is signed by the writer, by #85's rule. */
const KEY = newEnvelopeKey('somebody');

const number: ClaimNumber = {
  metric: 'success rate',
  successes: 327,
  trials: 500,
  rate: 0.654,
  low: 0.611,
  high: 0.694,
  confidence: 0.95,
  method: 'wilson-score',
  reported: 0.654,
  recomputed: 0.654,
};

const RIG: RigRecord = {
  version: 1,
  attemptId: 'eval-0',
  hostname: 'lab-desk',
  platform: 'darwin 25.0.0',
  arch: 'x64',
  cpu: 'Intel(R) Core(TM) i5-8500B',
  cores: 6,
  memoryGb: 16,
  python: '3.11.9',
  pythonPath: '/lab/.venv/bin/python',
  torch: null,
  gpu: null,
  recordedAt: '2026-11-25T09:00:00.000Z',
};

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-registry-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

interface Fixture {
  readonly bundle: string;
  readonly claim: Claim;
  readonly setRoot: string;
}

async function fixture(name: string, options: { readonly rig?: boolean; readonly evidence?: string } = {}): Promise<Fixture> {
  const datasetRoot = path.join(workspace, `${name}-dataset`);
  const pinned = await pinReferenceSet({
    datasetRoot,
    datasetRepo: 'demo/kepler-lab',
    datasetRevision: 'codebase-v3.0',
    entries: [
      { episode: 0, hash: 'aa11' },
      { episode: 1, hash: 'bb22' },
    ],
    createdAt: '2026-11-25T08:00:00.000Z',
  });
  const evidence = path.join(workspace, `${name}-eval_info.json`);
  await writeFile(evidence, options.evidence ?? '{"per_episode":[{"episode":0,"success":true}]}');

  const written = await writeClaim({
    policyHash: 'blake3-act-policy',
    checkpointHash: 'blake3-checkpoint-7',
    referenceSetRoot: pinned.set.root,
    evidenceHash: 'blake3-evidence',
    number,
    design: { pairing: 'single-arm', stopping: 'fixed-horizon', strata: 1, preregistered: true },
    rigDigest: 'blake3-rig-digest',
    assistedBy: null,
    proposals: [],
    into: path.join(workspace, `${name}-claims`),
    writtenAt: '2026-11-25T09:30:00.000Z',
  });
  expect(written.claim.status).toBe('complete');

  const files = [pinned.path, evidence];
  if (options.rig === true) {
    const rigFile = path.join(workspace, `${name}-rig.json`);
    await writeFile(rigFile, `${JSON.stringify(RIG, null, 2)}\n`);
    files.push(rigFile);
  }

  const bundle = await writeBundle({ human: HUMAN, 
    claim: written.claim,
    evidence: files,
    into: path.join(workspace, `${name}-bundle`),
    key: KEY,
    createdAt: '2026-11-25T09:31:00.000Z',
  });
  return { bundle: bundle.directory, claim: written.claim, setRoot: pinned.set.root };
}

function profileDir(): string {
  return path.join(workspace, 'profile');
}

function registry(): string {
  return registryDirectory(profileDir());
}

/** The claim with one pin lifted and its id recomputed, so the bundle is consistent and only the pin is missing. */
async function withoutDesignPin(claim: Claim): Promise<Claim> {
  const { id: _id, ...body } = claim;
  const pins = claim.pins.filter((pin) => pin.name !== 'design');
  const content = { ...body, pins, missing: ['design' as const] };
  return { ...content, id: await hashBytes(new TextEncoder().encode(canonicalJson(content))) };
}

async function verifierLines(directory: string): Promise<string[]> {
  const { stdout } = await run(process.execPath, ['bin/kepler-verify.mjs', directory], { cwd: path.resolve('.') });
  return stdout.trim().split('\n');
}

describe('admitting a bundle', () => {
  it('stores it under the address of its own bytes and reports the same six lines the verifier prints', async () => {
    const built = await fixture('clean', { rig: true });
    const answer = await admitBundle({ into: registry(), profile: profileDir(), bundle: built.bundle, at: '2026-11-25T10:00:00.000Z' });

    expect(answer.admitted).toBe(true);
    expect(answer.reused).toBe(false);
    expect(answer.entry?.address).toBe((await conformanceAnswerRoot(built.bundle)));
    expect(await readdir(registry())).toEqual([answer.entry?.address]);
    expect(answer.report).toHaveLength(6);
    expect(answer.report?.[5]).toBe('verdict  ok');

    const stored = path.join(registry(), String(answer.entry?.address), 'bundle');
    expect(await verifierLines(stored)).toEqual(answer.report);
  });

  it('admits the same bytes twice as one entry, and the second answers that it was already there', async () => {
    const built = await fixture('twice');
    const first = await admitBundle({ into: registry(), profile: profileDir(), bundle: built.bundle, at: '2026-11-25T10:00:00.000Z' });
    const second = await admitBundle({ into: registry(), profile: profileDir(), bundle: built.bundle, at: '2026-11-26T10:00:00.000Z' });

    expect(first.admitted).toBe(true);
    expect(second.admitted).toBe(true);
    expect(second.reused).toBe(true);
    expect(second.entry?.admittedAt).toBe('2026-11-25T10:00:00.000Z');
    expect((await readRegistry(registry(), { profile: profileDir() })).entries).toHaveLength(1);
  });

  it('stores a modified bundle as a different entry rather than editing the first', async () => {
    const original = await fixture('original', { evidence: '{"per_episode":[{"episode":0,"success":true}]}' });
    const changed = await fixture('modified', { evidence: '{"per_episode":[{"episode":0,"success":false}]}' });
    const first = await admitBundle({ into: registry(), profile: profileDir(), bundle: original.bundle });
    const second = await admitBundle({ into: registry(), profile: profileDir(), bundle: changed.bundle });

    expect(second.admitted).toBe(true);
    expect(second.entry?.address).not.toBe(first.entry?.address);
    const listing = await readRegistry(registry(), { profile: profileDir() });
    expect(listing.entries).toHaveLength(2);
    expect(listing.entries.map((entry) => entry.status)).toEqual(['verified', 'verified']);
    expect(listing.entries.map((entry) => entry.address).sort()).toEqual(
      [first.entry?.address, second.entry?.address].sort(),
    );
  });

  it('refuses a claim whose reference set the bundle does not carry, and names the root it looked for', async () => {
    const built = await fixture('no-set');
    /** The same claim, bundled without the pin file it names: the one thing the suite checks beyond the verifier. */
    const bare = await writeBundle({ human: HUMAN, 
      claim: built.claim,
      evidence: [path.join(workspace, 'no-set-eval_info.json')],
      into: path.join(workspace, 'no-set-bare'),
      key: KEY,
      createdAt: '2026-11-25T09:31:00.000Z',
    });
    expect((await verifierLines(bare.directory))[5]).toBe('verdict  ok');

    const answer = await admitBundle({ into: registry(), profile: profileDir(), bundle: bare.directory });
    expect(answer.admitted).toBe(false);
    expect(answer.reason).toContain(`the claim names reference set ${built.setRoot}`);
    expect(answer.reason).toContain('no file in this bundle carries it');
    expect(answer.report).toHaveLength(6);
    expect(answer.report?.[5]).toContain('refused:');
    expect((await readRegistry(registry(), { profile: profileDir() })).entries).toEqual([]);
  });

  it('refuses a claim that pins six of seven things, before anything about its files is believed', async () => {
    const built = await fixture('six-pins');
    const short = await withoutDesignPin(built.claim);
    const bundle = await writeBundle({ human: HUMAN, 
      claim: short,
      evidence: [path.join(workspace, 'six-pins-eval_info.json')],
      into: path.join(workspace, 'six-pins-bundle'),
      key: KEY,
    });

    const answer = await admitBundle({ into: registry(), profile: profileDir(), bundle: bundle.directory });
    expect(answer.admitted).toBe(false);
    expect(answer.reason).toMatch(/^this claim is missing 1 of its seven pins \(design\)/);
    expect(answer.report?.[3]).toContain('6 of 7 pins');
  });

  it('refuses a bundle whose bytes changed under their manifest, and says which file', async () => {
    const built = await fixture('tampered');
    const evidence = path.join(built.bundle, 'evidence', 'tampered-eval_info.json');
    await writeFile(evidence, '{"per_episode":[{"episode":0,"success":true}], "tampered":true}');

    const answer = await admitBundle({ into: registry(), profile: profileDir(), bundle: built.bundle });
    expect(answer.admitted).toBe(false);
    expect(answer.reason).toContain('tampered-eval_info.json hashes');
    expect(answer.report?.[2]).toMatch(/^root {5}does not match the files$/);
    expect((await readRegistry(registry(), { profile: profileDir() })).entries).toEqual([]);
  });

  it('refuses a folder that is not a bundle at all', async () => {
    const answer = await admitBundle({ into: registry(), profile: profileDir(), bundle: workspace });
    expect(answer.admitted).toBe(false);
    expect(answer.reason).toContain('this folder is not a bundle');
    expect(answer.report).toHaveLength(6);
  });
});

describe('the entry a person opens', () => {
  it('carries the rig the number was measured on, and the files and pins behind it', async () => {
    const built = await fixture('with-rig', { rig: true });
    const answer = await admitBundle({ into: registry(), profile: profileDir(), bundle: built.bundle });
    const entry = answer.entry;

    expect(entry?.rig?.hostname).toBe('lab-desk');
    expect(entry?.rigAbsence).toBeNull();
    expect(entry?.files.map((file) => file.path).sort()).toEqual(
      ['claim.json', 'evidence/with-rig-eval_info.json', 'evidence/with-rig-rig.json', `evidence/${built.setRoot}.json`].sort(),
    );
    expect(entry?.pins).toHaveLength(7);
    expect(entry?.referenceSetRoot).toBe(built.setRoot);
    expect(entry?.policy).toBe('blake3-act-policy');
    expect(entry?.writtenAt).toBe('2026-11-25T09:30:00.000Z');
    expect(entry?.interval).toBe('65.4% [61.1%, 69.4%] · wilson-score');
    expect(entry?.method).toContain('the claim held against the reference set it names');
  });

  it('says a rig is absent rather than filling it with the machine reading the entry', async () => {
    const built = await fixture('no-rig');
    const answer = await admitBundle({ into: registry(), profile: profileDir(), bundle: built.bundle });
    expect(answer.entry?.rig).toBeNull();
    expect(answer.entry?.rigAbsence).toBe(
      'this entry carries no rig record, so the machine the number was measured on is not part of it',
    );
  });

  it('marks an entry whose bytes changed under it stale with the date it was first seen, and keeps the row', async () => {
    const built = await fixture('stale');
    const admitted = await admitBundle({ into: registry(), profile: profileDir(), bundle: built.bundle, at: '2026-11-25T10:00:00.000Z' });
    const address = String(admitted.entry?.address);
    const stored = path.join(registry(), address, 'bundle', 'evidence', 'stale-eval_info.json');
    await writeFile(stored, '{"per_episode":[]}');

    const first = await readRegistry(registry(), { profile: profileDir(), now: '2026-11-27T08:00:00.000Z' });
    expect(first.entries).toHaveLength(1);
    expect(first.entries[0]?.status).toBe('stale');
    expect(first.entries[0]?.stale?.since).toBe('2026-11-27T08:00:00.000Z');
    expect(first.entries[0]?.stale?.reason).toContain('hashes');

    const later = await readRegistry(registry(), { profile: profileDir(), now: '2026-12-01T08:00:00.000Z' });
    expect(later.entries[0]?.stale?.since).toBe('2026-11-27T08:00:00.000Z');
    expect(await readdir(path.join(registry(), address))).toContain('stale.json');
  });
});

describe('the key behind an entry', () => {
  it('says identity unverified until a person pins the key, and names the pin afterwards', async () => {
    const built = await fixture('unpinned');
    const admitted = await admitBundle({ into: registry(), profile: profileDir(), bundle: built.bundle, at: '2026-11-25T10:00:00.000Z' });
    const address = String(admitted.entry?.address);

    expect(admitted.entry?.keyId).not.toBeNull();
    expect(admitted.entry?.pinnedAt).toBeNull();
    expect(admitted.entry?.identity).toBe(
      `signed by ${admitted.entry?.keyId} · identity unverified · pin this key to say whose it is`,
    );

    const answer = await pinAdmittedKey({ into: registry(), userData: profileDir(), address, at: '2026-11-26T09:00:00.000Z' });
    expect(answer.reason).toBeNull();
    expect(answer.pinned?.keyId).toBe(admitted.entry?.keyId);

    const after = await readRegistry(registry(), { profile: profileDir(), now: '2026-11-26T10:00:00.000Z' });
    expect(after.entries[0]?.identity).toBe(`signed by ${admitted.entry?.keyId} · pinned by you on 2026-11-26`);
    expect(after.entries[0]?.pinnedAt).toBe('2026-11-26T09:00:00.000Z');

    const stored = await readFile(path.join(profileDir(), 'pinned-keys.json'), 'utf8');
    expect(JSON.parse(stored)).toHaveLength(1);
  });

  it('refuses to pin for an address that is not in this registry, rather than writing a list for nothing', async () => {
    const answer = await pinAdmittedKey({ into: registry(), userData: profileDir(), address: '../somewhere' });
    expect(answer.pinned).toBeNull();
    expect(answer.reason).toBe('that is not an address in this registry');
    expect(await readdir(profileDir()).catch(() => [])).not.toContain('pinned-keys.json');
  });
});

/** The address the bundle hashes to, read from the manifest rather than assumed from the entry. */
async function conformanceAnswerRoot(bundle: string): Promise<string> {
  const manifest = JSON.parse(await readFile(path.join(bundle, 'bundle.json'), 'utf8')) as { root: string };
  return manifest.root;
}
