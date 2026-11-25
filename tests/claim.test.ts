// @vitest-environment node
import { appendFile, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { canonicalJson, describeNumber, readClaimLedger, writeClaim } from '../src/main/claim/index.ts';
import { PIN_NAMES } from '../src/shared/claim.ts';
import type { ClaimInput, ClaimNumber } from '../src/shared/claim.ts';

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

function complete(overrides: Partial<ClaimInput> = {}): ClaimInput {
  return {
    policyHash: 'blake3-policy',
    checkpointHash: 'blake3-checkpoint',
    referenceSetRoot: 'blake3-reference',
    evidenceHash: 'blake3-evidence',
    number,
    design: { pairing: 'single-arm', stopping: 'fixed-horizon', strata: 1, preregistered: true },
    rigDigest: 'blake3-rig',
    assistedBy: null,
    proposals: [],
    into: workspace,
    writtenAt: '2026-11-25T00:00:00.000Z',
    ...overrides,
  };
}

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-claim-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('a claim that can pin all seven', () => {
  it('writes the document, names every pin, and records itself in the ledger', async () => {
    const write = await writeClaim(complete());
    expect(write.refused).toBe(false);
    expect(write.claim.status).toBe('complete');
    expect(write.claim.pins.map((pin) => pin.name)).toEqual([...PIN_NAMES]);
    expect(write.claim.missing).toEqual([]);
    expect(write.claim.incompleteReason).toBeNull();
    expect(write.claim.number?.agrees).toBe(true);
    expect(write.path).not.toBeNull();

    const onDisk = JSON.parse(await readFile(write.path!, 'utf8')) as { id: string; status: string };
    expect(onDisk.id).toBe(write.claim.id);
    expect(onDisk.status).toBe('complete');
    const ledger = await readFile(write.ledger, 'utf8');
    expect(ledger.trim().split('\n')).toHaveLength(1);
  });

  it('gives one id for one claim, whatever order the pins were supplied in', async () => {
    const first = await writeClaim(complete());
    const second = await writeClaim(complete({ into: path.join(workspace, 'again') }));
    expect(second.claim.id).toBe(first.claim.id);
  });

  it('carries the attribution field from the first version, null when no model was involved', async () => {
    const write = await writeClaim(complete());
    expect(write.claim.assisted_by).toBeNull();
    expect(Object.hasOwn(write.claim, 'assisted_by')).toBe(true);
  });

  it('records an accepted proposal without hiding it', async () => {
    const write = await writeClaim(
      complete({
        assistedBy: [{ proposal: 'p-1', model: 'ollama/llama3.2', acceptedAt: '2026-11-25T16:41:00.000Z' }],
        proposals: ['p-1'],
      }),
    );
    expect(write.claim.assisted_by?.[0]?.model).toBe('ollama/llama3.2');
    expect(write.claim.assisted_by).toHaveLength(1);
  });

  it('marks a number that disagrees with the recomputation instead of hiding it', async () => {
    const write = await writeClaim(complete({ number: { ...number, reported: 0.74 } }));
    expect(write.claim.number?.agrees).toBe(false);
    expect(write.claim.status).toBe('complete');
  });
});

describe('a claim that cannot', () => {
  it('writes no document and records itself as incomplete, naming the pin', async () => {
    const write = await writeClaim(complete({ referenceSetRoot: null }));
    expect(write.refused).toBe(true);
    expect(write.path).toBeNull();
    expect(write.claim.status).toBe('incomplete');
    expect(write.claim.missing).toEqual(['reference-set']);
    expect(write.claim.incompleteReason).toMatch(/missing one pin: reference-set \(the episodes the number was measured over/);

    const files = await readdir(workspace);
    expect(files).toEqual(['claims.jsonl']);
    const ledger = await readFile(path.join(workspace, 'claims.jsonl'), 'utf8');
    expect(JSON.parse(ledger.trim())).toMatchObject({ status: 'incomplete', missing: ['reference-set'] });
  });

  it('names all seven when nothing is pinned', async () => {
    const write = await writeClaim(
      complete({
        policyHash: null,
        checkpointHash: null,
        referenceSetRoot: null,
        evidenceHash: null,
        number: null,
        design: null,
        rigDigest: null,
      }),
    );
    expect(write.claim.missing).toEqual([...PIN_NAMES]);
    expect(write.claim.incompleteReason).toMatch(/missing 7 pins/);
    expect(write.path).toBeNull();
  });

  it('writes a second ledger row rather than replacing the first', async () => {
    await writeClaim(complete({ referenceSetRoot: null }));
    await writeClaim(complete({ evidenceHash: null }));
    const ledger = await readFile(path.join(workspace, 'claims.jsonl'), 'utf8');
    expect(ledger.trim().split('\n')).toHaveLength(2);
  });
});

describe('the ledger read back', () => {
  it('answers every row the folder holds, oldest first, complete and refused alike', async () => {
    await writeClaim(complete());
    await writeClaim(complete({ referenceSetRoot: null, into: workspace }));
    const claims = await readClaimLedger(workspace);
    expect(claims).toHaveLength(2);
    // Refused claims are in the ledger too: the record is every attempt, not every success.
    expect(claims.map((claim) => claim.status)).toEqual(['complete', 'incomplete']);
    expect(claims[0]!.referenceSetRoot).toBe('blake3-reference');
  });

  it('is an empty list for a folder that never had a claim written into it', async () => {
    expect(await readClaimLedger(workspace)).toEqual([]);
  });

  it('names the line it cannot read rather than skipping it', async () => {
    await writeClaim(complete());
    await appendFile(path.join(workspace, 'claims.jsonl'), 'not json at all\n');
    // A skipped row reads as a folder with one claim when the folder has two, and the one
    // that vanished is the one nobody can defend.
    await expect(readClaimLedger(workspace)).rejects.toThrow(/line 2 is not JSON/);

    // JSON that is not a claim is a second refusal, in its own folder so the first bad line
    // is not what this assertion is reading.
    const other = await mkdtemp(path.join(tmpdir(), 'kepler-claim-shape-'));
    try {
      await appendFile(path.join(other, 'claims.jsonl'), '{"id": 7}\n');
      await expect(readClaimLedger(other)).rejects.toThrow(/line 1 is JSON but not a claim/);
    } finally {
      await rm(other, { recursive: true, force: true });
    }
  });
});

describe('canonical json', () => {
  it('sorts keys at every depth so two orders hash equal', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 4, e: 5 }] } })).toBe(
      canonicalJson({ a: { c: [3, { e: 5, f: 4 }], d: 2 }, b: 1 }),
    );
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  it('renders a number with its interval and its method', () => {
    expect(describeNumber(number)).toBe('65.4% [61.1%, 69.4%] · wilson-score');
  });
});
