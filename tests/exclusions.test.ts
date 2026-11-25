// @vitest-environment node
/**
 * The one change to data this product makes.
 *
 * Three properties, and each is here because it can fail silently: the row is reversible,
 * the number that follows from a smaller set says so, and every edge refuses with a sentence
 * before anything is written.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readExclusions, readView, recordExclusion } from '../src/main/exclusions/index.ts';
import { pinReferenceSet } from '../src/main/pinning/index.ts';
import { writeClaim } from '../src/main/claim/index.ts';
import { exclusionConditions, viewOfSet } from '../src/shared/exclusion.ts';
import type { ClaimInput, ClaimNumber } from '../src/shared/claim.ts';

let dataset: string;
let setRoot: string;
const entries = Array.from({ length: 50 }, (_, episode) => ({ episode, hash: `hash-${episode}` }));

const number = (trials: number): ClaimNumber => ({
  metric: 'success rate',
  successes: Math.round(trials * 0.6),
  trials,
  rate: 0.6,
  low: 0.46,
  high: 0.72,
  confidence: 0.95,
  method: 'wilson-score',
  reported: 0.6,
  recomputed: 0.6,
});

function claimInput(overrides: Partial<ClaimInput> = {}): ClaimInput {
  return {
    policyHash: 'blake3-policy',
    checkpointHash: 'blake3-checkpoint',
    referenceSetRoot: setRoot,
    evidenceHash: 'blake3-evidence',
    number: number(50),
    design: { pairing: 'single-arm', stopping: 'fixed-horizon', strata: 1, preregistered: true },
    rigDigest: 'blake3-rig',
    assistedBy: null,
    proposals: [],
    into: dataset,
    writtenAt: '2026-11-25T00:00:00.000Z',
    ...overrides,
  };
}

beforeEach(async () => {
  dataset = await mkdtemp(path.join(tmpdir(), 'kepler-exclusions-'));
  const pinned = await pinReferenceSet({
    datasetRoot: dataset,
    datasetRepo: 'lerobot/pusht',
    datasetRevision: 'v3.0',
    entries,
    createdAt: '2026-11-25T00:00:00.000Z',
  });
  setRoot = pinned.set.root;
});

afterEach(async () => {
  await rm(dataset, { recursive: true, force: true });
});

describe('the exclusion is a row', () => {
  it('takes the episode out of the view and leaves the entries on disk untouched', async () => {
    const before = await readFile(path.join(dataset, '.kepler', 'reference', `${setRoot.replace(/^blake3-/, '')}.json`), 'utf8');
    const recorded = await recordExclusion({
      datasetRoot: dataset,
      setRoot,
      episode: 7,
      kind: 'exclude',
      reason: 'camera-stall',
      actor: 'aly',
      at: '2026-11-25T01:00:00.000Z',
    });
    expect(recorded.view.entries).toHaveLength(49);
    expect(recorded.view.pinnedCount).toBe(50);
    expect(recorded.view.excluded).toEqual([
      { episode: 7, reason: 'camera-stall', row: recorded.row.id, actor: 'aly', at: '2026-11-25T01:00:00.000Z' },
    ]);
    const after = await readFile(path.join(dataset, '.kepler', 'reference', `${setRoot.replace(/^blake3-/, '')}.json`), 'utf8');
    expect(after).toBe(before);
  });

  it('is reversed by a second row, and both rows stay in the ledger', async () => {
    const out = await recordExclusion({
      datasetRoot: dataset,
      setRoot,
      episode: 7,
      kind: 'exclude',
      reason: 'camera-stall',
      actor: 'aly',
      at: '2026-11-25T01:00:00.000Z',
    });
    const back = await recordExclusion({
      datasetRoot: dataset,
      setRoot,
      episode: 7,
      kind: 'restore',
      reason: 'camera-stall',
      actor: 'aly',
      at: '2026-11-25T01:05:00.000Z',
      reverses: out.row.id,
    });
    expect(back.view.entries).toHaveLength(50);
    expect(back.view.excluded).toEqual([]);

    const rows = await readExclusions(dataset);
    expect(rows.map((row) => row.kind)).toEqual(['exclude', 'restore']);
    expect(rows[1]!.reverses).toBe(out.row.id);
  });

  it('reads who removed what and why, from the ledger alone', async () => {
    await recordExclusion({ datasetRoot: dataset, setRoot, episode: 3, kind: 'exclude', reason: 'grasp-slipped', actor: 'aly' });
    await recordExclusion({ datasetRoot: dataset, setRoot, episode: 9, kind: 'exclude', reason: 'task-mismatch', actor: 'kep' });
    const read = await readView({ datasetRoot: dataset, setRoot });
    expect(read?.view.excluded.map((entry) => `${entry.episode}:${entry.reason}:${entry.actor}`)).toEqual([
      '3:grasp-slipped:aly',
      '9:task-mismatch:kep',
    ]);
  });

  it('does not count a row about another set against this one', async () => {
    const rows = [
      {
        version: 1 as const,
        id: 'blake3-other',
        setRoot: 'blake3-some-other-set',
        episode: 7,
        kind: 'exclude' as const,
        reason: 'cut-short' as const,
        actor: 'aly',
        at: '2026-11-25T01:00:00.000Z',
        reverses: null,
      },
    ];
    const pinned = (await readView({ datasetRoot: dataset, setRoot }))!.pinned;
    expect(viewOfSet(pinned, rows).entries).toHaveLength(50);
  });
});

describe('the number names the exclusion', () => {
  it('carries the rows and the sentence a reader needs', async () => {
    const recorded = await recordExclusion({ datasetRoot: dataset, setRoot, episode: 7, kind: 'exclude', reason: 'camera-stall', actor: 'aly' });
    const write = await writeClaim(
      claimInput({
        number: number(49),
        exclusions: recorded.view.excluded,
        referenceSetSize: recorded.view.pinnedCount,
      }),
    );
    expect(write.refused).toBe(false);
    expect(write.claim.exclusions).toHaveLength(1);
    expect(write.claim.exclusions).toEqual(recorded.view.excluded);
    expect(write.claim.exclusionsSentence).toBe('49 of 50 episodes: 1 episode excluded (#7 camera-stall)');
  });

  it('refuses a number whose trials outrun what is left of the set', async () => {
    const recorded = await recordExclusion({ datasetRoot: dataset, setRoot, episode: 7, kind: 'exclude', reason: 'camera-stall', actor: 'aly' });
    const write = await writeClaim(
      claimInput({ number: number(50), exclusions: recorded.view.excluded, referenceSetSize: recorded.view.pinnedCount }),
    );
    expect(write.refused).toBe(true);
    expect(write.path).toBeNull();
    expect(write.claim.incompleteReason).toContain('the number says 50 trials and the pinned set holds 49 episodes after 1 exclusion');
  });

  it('says nothing about exclusions when there were none', async () => {
    const write = await writeClaim(claimInput({ referenceSetSize: 50 }));
    expect(write.claim.exclusions).toEqual([]);
    expect(write.claim.exclusionsSentence).toBeNull();
  });
});

describe('the edges', () => {
  const request = (overrides: Partial<{ episode: number | null; kind: 'exclude' | 'restore'; reason: string | null }> = {}) => ({
    episode: 7,
    kind: 'exclude' as const,
    reason: 'camera-stall',
    actor: 'aly',
    ...overrides,
  });

  const unmet = async (overrides: Parameters<typeof request>[0] = {}) => {
    const pinned = (await readView({ datasetRoot: dataset, setRoot }))!.pinned;
    return exclusionConditions(pinned, await readExclusions(dataset), request(overrides))
      .filter((condition) => !condition.met)
      .map((condition) => condition.code);
  };

  it('accepts an exclusion the set can hold', async () => {
    expect(await unmet()).toEqual([]);
  });

  it('refuses an episode that is not in the set', async () => {
    expect(await unmet({ episode: 999 })).toEqual(['episode-in-set', 'episode-in-state']);
  });

  it('refuses a missing reason and a reason it does not know', async () => {
    expect(await unmet({ reason: null })).toEqual(['reason-from-list']);
    expect(await unmet({ reason: 'the camera looked bad' })).toEqual(['reason-from-list']);
  });

  it('refuses a set that would be left with nothing', async () => {
    const small = await pinReferenceSet({
      datasetRoot: dataset,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: 'v3.0',
      entries: [{ episode: 0, hash: 'hash-0' }],
    });
    const pinned = small.set;
    const conditions = exclusionConditions(pinned, [], request({ episode: 0 }));
    expect(conditions.find((condition) => condition.code === 'set-keeps-an-episode')?.met).toBe(false);
  });

  it('refuses excluding an episode twice, and restoring one that is not out', async () => {
    await recordExclusion({ datasetRoot: dataset, setRoot, episode: 7, kind: 'exclude', reason: 'camera-stall', actor: 'aly' });
    expect(await unmet()).toEqual(['episode-in-state']);
    expect(await unmet({ kind: 'restore', episode: 8 })).toEqual(['episode-in-state']);
    expect(await unmet({ kind: 'restore' })).toEqual([]);
  });

  it('refuses everything when no set is pinned, rather than writing a row about nothing', async () => {
    const conditions = exclusionConditions(null, [], request());
    expect(conditions.filter((condition) => !condition.met).map((condition) => condition.code)).toEqual([
      'set-pinned',
      'episode-in-set',
      'reason-from-list',
      'episode-in-state',
    ]);
  });
});
