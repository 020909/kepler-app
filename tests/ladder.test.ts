// @vitest-environment node
/**
 * The tag gate and the ladder, over a temporary profile.
 *
 * The gate's whole value is that it refuses for the right reasons and says which policy it is
 * refusing, so every refusal reason the spec names — no claim, a stale claim, a claim over a
 * different set — is driven here against a real registry, and the passing case is driven with the
 * same fixtures so a gate that refused everything would fail too.
 */
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeBundle } from '../src/main/bundle/index.ts';
import { newEnvelopeKey } from '../src/main/envelope/index.ts';
import { writeClaim } from '../src/main/claim/index.ts';
import { pinReferenceSet } from '../src/main/pinning/index.ts';
import { admitBundle, registryDirectory } from '../src/main/registry/index.ts';
import { gateRelease, gatePath, readLadder } from '../src/main/releases/index.ts';

/** Every bundle is signed by its writer (#85), so the fixtures carry a key of their own. */
const KEY = newEnvelopeKey('somebody');
import { listSuites, readSuite, suiteFromDataset, suitePath, writeSuite } from '../src/main/suites/index.ts';
import { readDatasetIndex } from '../src/main/lerobot/index.ts';
import { intervalOf, machineOf, type TaskSuite } from '../src/shared/suite.ts';
import type { ClaimNumber } from '../src/shared/claim.ts';

/** A person at the machine, standing in for the press that writes a bundle in the application. */
const HUMAN = { present: true, how: 'a person at this machine' } as const;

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

const RIG = {
  version: 1 as const,
  attemptId: 'eval-0',
  hostname: 'lab-desk',
  platform: 'darwin 25.0.0',
  arch: 'x64',
  cpu: 'Intel',
  cores: 6,
  memoryGb: 16,
  python: '3.11.9',
  pythonPath: '/lab/python',
  torch: null,
  gpu: null,
  recordedAt: '2026-11-25T09:00:00.000Z',
};

/** This machine's copy of the shared LeRobot fixture, which the pin and dataset tests also read. */
const DATASET = path.join(process.env['HOME'] ?? '', '.capy/work/kepler-datasets/libero');
const hasDataset = existsSync(path.join(DATASET, 'meta', 'info.json'));

let profile: string;

beforeEach(async () => {
  profile = await mkdtemp(path.join(tmpdir(), 'kepler-ladder-'));
});

afterEach(async () => {
  await rm(profile, { recursive: true, force: true });
});

/** A pinned set in the temporary profile: the root it hashes to, and the file that carries it. */
async function pin(name: string, revision: string): Promise<{ readonly root: string; readonly path: string }> {
  const set = await pinReferenceSet({
    datasetRoot: path.join(profile, `${name}-dataset`),
    datasetRepo: 'demo/kepler-lab',
    datasetRevision: revision,
    entries: [
      { episode: 0, hash: 'aa11' },
      { episode: 1, hash: 'bb22' },
    ],
    createdAt: '2026-11-25T08:00:00.000Z',
  });
  return { root: set.set.root, path: set.path };
}

/** One admitted policy over one set, with a rig, so an entry exists to gate. */
async function admit(
  name: string,
  policy: string,
  pinned: { readonly root: string; readonly path: string },
  writtenAt: string,
): Promise<string> {
  const evidence = path.join(profile, `${name}-eval_info.json`);
  await writeFile(evidence, '{"per_episode":[]}');
  const rigFile = path.join(profile, `${name}-rig.json`);
  await writeFile(rigFile, `${JSON.stringify(RIG, null, 2)}\n`);
  const claim = await writeClaim({
    policyHash: policy,
    checkpointHash: 'blake3-checkpoint',
    referenceSetRoot: pinned.root,
    evidenceHash: 'blake3-evidence',
    number,
    design: { pairing: 'single-arm', stopping: 'fixed-horizon', strata: 1, preregistered: true },
    rigDigest: 'blake3-rig-digest',
    assistedBy: null,
    proposals: [],
    into: path.join(profile, `${name}-claims`),
    writtenAt,
  });
  const bundle = await writeBundle({ human: HUMAN, 
    claim: claim.claim,
    evidence: [pinned.path, evidence, rigFile],
    into: path.join(profile, `${name}-bundle`),
    key: KEY,
  });
  const admitted = await admitBundle({ into: registryDirectory(profile), bundle: bundle.directory, profile });
  if (!admitted.admitted) throw new Error(`fixture ${name} was refused: ${admitted.reason}`);
  return String(admitted.entry?.address);
}

function suite(overrides: Partial<TaskSuite> = {}): TaskSuite {
  return {
    version: 1,
    id: 'pusht-core',
    suiteVersion: 'v3',
    name: 'pusht-core at v3',
    referenceSetRoot: 'blake3-9000',
    tasks: [{ episode: 0, initial: 'aa11', task: 'push the T block onto the target' }],
    policies: ['blake3-act-policy'],
    createdAt: '2026-11-25T10:00:00.000Z',
    ...overrides,
  };
}

describe('a suite is a file', () => {
  it('writes one a person can read and reads it back from disk rather than from the object', async () => {
    const written = await writeSuite(profile, suite());
    expect(written.usable).toBe(true);
    const file = suitePath(profile, 'pusht-core', 'v3');
    const onDisk = JSON.parse(await readFile(file, 'utf8')) as TaskSuite;
    expect(onDisk.tasks).toHaveLength(1);

    await writeFile(file, `${JSON.stringify({ ...onDisk, tasks: [] }, null, 2)}\n`);
    const readBack = await readSuite(profile, 'pusht-core', 'v3');
    expect(readBack?.suite.tasks).toEqual([]);
  });

  it('states the absence of a reference set root rather than gating over nothing', async () => {
    const written = await writeSuite(profile, suite({ referenceSetRoot: null, tasks: [] }));
    expect(written.usable).toBe(false);
    expect(written.absence).toBe(
      'this suite pins no reference set root, so no claim can be measured against its initial states and no release can go out over it',
    );
    expect((await listSuites(profile)).suites[0]?.usable).toBe(false);
  });

  it('names a file that does not read as a suite rather than listing a suite with no tasks', async () => {
    const file = suitePath(profile, 'broken', 'v1');
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, '{"id":"broken"}\n');
    const listing = await listSuites(profile);
    expect(listing.suites).toEqual([]);
    expect(listing.unreadable).toEqual(['broken@v1.json']);
  });
});

describe.skipIf(!hasDataset)('a suite from the dataset a person has open', () => {
  /** This machine's shared fixture is read, never written: the test copies what it needs. */
  async function copyOfDataset(name: string): Promise<string> {
    const workspace = await mkdtemp(path.join(tmpdir(), `kepler-suite-${name}-`));
    await cp(path.join(DATASET, 'meta'), path.join(workspace, 'meta'), { recursive: true });
    await cp(path.join(DATASET, 'data'), path.join(workspace, 'data'), { recursive: true });
    return workspace;
  }

  it('writes the suite its newest pin names, with the tasks the dataset records', async () => {
    const dataset = await copyOfDataset('pinned');
    try {
      const index = await readDatasetIndex(dataset);
      await pinReferenceSet({
        datasetRoot: dataset,
        datasetRepo: 'lerobot/libero',
        datasetRevision: 'v0.1',
        entries: index.episodes.slice(0, 2).map((episode) => ({ episode: episode.index, hash: `slice-${episode.index}` })),
        createdAt: '2026-11-25T08:00:00.000Z',
      });

      const written = await suiteFromDataset({ userData: profile, root: dataset, now: '2026-11-25T13:00:00.000Z' });
      expect(written.usable).toBe(true);
      expect(written.suite.referenceSetRoot).toMatch(/^[0-9a-f]{64}$/);
      expect(written.suite.tasks).toHaveLength(2);
      expect(written.suite.tasks[0]?.episode).toBe(index.episodes[0]?.index);
      expect(written.suite.tasks[0]?.task).toBe(index.episodes[0]?.tasks[0] ?? null);
      expect(written.suite.suiteVersion).toContain(index.info.codebaseVersion);

      /** Writing it again refreshes the initial states and keeps the release list a person added. */
      const file = suitePath(profile, written.suite.id, written.suite.suiteVersion);
      const onDisk = JSON.parse(await readFile(file, 'utf8')) as TaskSuite;
      await writeFile(file, `${JSON.stringify({ ...onDisk, policies: ['blake3-act-policy-654'] }, null, 2)}\n`);
      const again = await suiteFromDataset({ userData: profile, root: dataset });
      expect(again.suite.policies).toEqual(['blake3-act-policy-654']);
    } finally {
      await rm(dataset, { recursive: true, force: true });
    }
  }, 60_000);

  it('a dataset with no pin writes a suite that says so, rather than a suite about today’s data', async () => {
    const dataset = await copyOfDataset('bare');
    try {
      const written = await suiteFromDataset({ userData: profile, root: dataset });
      expect(written.usable).toBe(false);
      expect(written.suite.referenceSetRoot).toBeNull();
      expect(written.suite.tasks).toEqual([]);
      expect(written.absence).toContain('pins no reference set root');
    } finally {
      await rm(dataset, { recursive: true, force: true });
    }
  }, 30_000);
});

describe('the tag gate', () => {
  it('refuses a policy the registry holds no claim for, and names it', async () => {
    await writeSuite(profile, suite({ referenceSetRoot: 'blake3-9000', policies: ['blake3-act-policy'] }));
    const verdict = await gateRelease({ userData: profile, id: 'pusht-core', suiteVersion: 'v3', at: '2026-11-25T12:00:00.000Z' });

    expect(verdict.ok).toBe(false);
    expect(verdict.lines[0]).toBe('suite    pusht-core@v3');
    expect(verdict.lines[3]).toBe(
      'release  refused: no claim in this registry names policy blake3-act-policy, so there is nothing to verify it with',
    );
    expect(verdict.refusals).toHaveLength(1);
    expect(verdict.refusals[0]?.reason).toBe('no-claim');
    expect(verdict.refusals[0]?.policy).toBe('blake3-act-policy');
  });

  it('refuses a claim measured over a different set, and prints both roots', async () => {
    const other = await pin('other', 'codebase-v3.0');
    await admit('over-other', 'blake3-act-policy', other, '2026-11-25T09:30:00.000Z');
    await writeSuite(profile, suite({ referenceSetRoot: 'blake3-9000' }));

    const verdict = await gateRelease({ userData: profile, id: 'pusht-core', suiteVersion: 'v3' });
    expect(verdict.ok).toBe(false);
    expect(verdict.refusals[0]?.reason).toBe('different-set');
    expect(verdict.refusals[0]?.sentence).toBe(
      `the claim for policy blake3-act-policy was measured over ${other.root} and this suite pins blake3-9000, so it is not a claim about this suite`,
    );
  });

  it('refuses a stale claim, naming the date it went stale and why', async () => {
    const pinned = await pin('stale', 'codebase-v3.0');
    const address = await admit('stale', 'blake3-act-policy', pinned, '2026-11-25T09:30:00.000Z');
    await writeFile(
      path.join(registryDirectory(profile), address, 'bundle', 'evidence', 'stale-eval_info.json'),
      '{"per_episode":[{"forged":true}]}',
    );
    await writeSuite(profile, suite({ referenceSetRoot: pinned.root }));

    const verdict = await gateRelease({ userData: profile, id: 'pusht-core', suiteVersion: 'v3', at: '2026-12-02T00:00:00.000Z' });
    expect(verdict.ok).toBe(false);
    expect(verdict.refusals[0]?.reason).toBe('stale-claim');
    expect(verdict.refusals[0]?.sentence).toContain('is stale since 2 Dec 2026');
    expect(verdict.refusals[0]?.sentence).toContain('hashes');
  });

  it('passes when every policy in the suite has a verified claim over this suite’s set', async () => {
    const good = await pin('good', 'codebase-v3.0');
    await admit('good', 'blake3-act-policy', good, '2026-11-25T09:30:00.000Z');
    await writeSuite(profile, suite({ referenceSetRoot: good.root }));

    const verdict = await gateRelease({ userData: profile, id: 'pusht-core', suiteVersion: 'v3', at: '2026-11-25T12:00:00.000Z' });
    expect(verdict.ok).toBe(true);
    expect(verdict.lines[3]).toBe('release  may go out');
    expect(verdict.lines[2]).toBe('policies 1 of 1 have a verified claim over this set');

    /** The verdict is a file, and the file is the answer: a colleague reads what the press wrote. */
    const onDisk = JSON.parse(await readFile(gatePath(profile, 'pusht-core', 'v3'), 'utf8')) as typeof verdict;
    expect(onDisk).toEqual(verdict);
    expect(await readdir(path.join(profile, 'releases'))).toEqual(['pusht-core@v3.json']);
  });

  it('refuses a suite that pins no reference set root', async () => {
    await writeSuite(profile, suite({ referenceSetRoot: null, tasks: [] }));
    const verdict = await gateRelease({ userData: profile, id: 'pusht-core', suiteVersion: 'v3' });
    expect(verdict.ok).toBe(false);
    expect(verdict.lines[1]).toBe('root     this suite pins no reference set root');
    expect(verdict.lines[3]).toContain('no release can go out over it');
  });

  it('refuses a release that names no policy, because there is nothing it would measure', async () => {
    const empty = await pin('empty-release', 'codebase-v3.0');
    await writeSuite(profile, suite({ referenceSetRoot: empty.root, policies: [] }));
    const verdict = await gateRelease({ userData: profile, id: 'pusht-core', suiteVersion: 'v3' });
    expect(verdict.ok).toBe(false);
    expect(verdict.lines[2]).toBe('policies this release names no policy');
    expect(verdict.lines[3]).toContain('this release names no policy');
  });

  it('refuses to gate a suite that is not on disk rather than writing a verdict about nothing', async () => {
    await expect(gateRelease({ userData: profile, id: 'absent', suiteVersion: 'v1' })).rejects.toThrow(
      'there is no suite absent@v1 in this profile, so there is nothing to gate',
    );
  });
});

describe('the ladder page', () => {
  it('shows the claims over this suite’s set, with intervals and machines, and nothing else', async () => {
    const root = await pin('ladder', 'codebase-v3.0');
    const other = await pin('ladder-other', 'codebase-v3.1');
    await admit('over-this', 'blake3-act-policy', root, '2026-11-25T09:30:00.000Z');
    await admit('over-that', 'blake3-act-policy', other, '2026-11-25T10:30:00.000Z');
    await writeSuite(profile, suite({ referenceSetRoot: root.root }));
    await gateRelease({ userData: profile, id: 'pusht-core', suiteVersion: 'v3' });

    const ladder = await readLadder({ userData: profile, id: 'pusht-core', suiteVersion: 'v3' });
    expect(ladder.rungs).toHaveLength(1);
    expect(ladder.rungs[0]?.interval).toBe('65.4% [61.1%, 69.4%] · wilson-score');
    expect(ladder.rungs[0]?.machine).toBe('lab-desk');
    expect(ladder.gate?.ok).toBe(true);
    expect(ladder.gateAbsence).toBeNull();
  });

  it('says a claim carries no interval, and a claim whose entry was never given a rig names the absence', () => {
    expect(intervalOf({ interval: null })).toBe(
      'no interval: this claim carries no number, so there is nothing to place on the ladder',
    );
    expect(machineOf({ machine: null, machineAbsence: 'this entry carries no rig record' })).toBe(
      'this entry carries no rig record',
    );
    expect(machineOf({ machine: 'lab-desk', machineAbsence: null })).toBe('lab-desk');
  });
});
