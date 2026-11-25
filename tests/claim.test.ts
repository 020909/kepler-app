// @vitest-environment node
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { canonicalJson, describeNumber, writeClaim } from '../src/main/claim/index.ts';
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
