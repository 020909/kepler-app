// @vitest-environment node
/**
 * The iteration loop: a change, and everything downstream of it, recomputed and measured.
 *
 * The table is asserted before the loop is, because a loop over a wrong table is fast and
 * wrong. Then the budget: a real exclusion over the real fixture, and the dependent recompute
 * timed rather than described.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { perform } from '../src/main/actions/index.ts';
import { Ledger } from '../src/main/ai/ledger.ts';
import { pinReferenceSet } from '../src/main/pinning/index.ts';
import { readExclusions } from '../src/main/exclusions/index.ts';
import { recompute } from '../src/main/loop/index.ts';
import { ACTIONS } from '../src/main/actions/index.ts';
import { DERIVED_IDS, FACT_IDS, affectedBy, order, readersOf } from '../src/shared/loop.ts';
import type { LoopResult } from '../src/shared/loop.ts';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

let workspace: string;
let lab: string;
let ledger: Ledger;
let setRoot: string;
const entries = Array.from({ length: 50 }, (_, episode) => ({ episode, hash: `hash-${episode}` }));

const valueOf = (result: LoopResult, id: string): unknown => result.recomputed.find((entry) => entry.id === id)?.value;
const sentenceOf = (result: LoopResult, id: string): string =>
  result.recomputed.find((entry) => entry.id === id)?.sentence ?? '';

const exclude = async (episode: number) =>
  perform('exclude-episode', {
    root: lab,
    ledger,
    params: { setRoot, episode, reason: 'camera-stall', actor: 'aly', at: '2026-11-25T03:00:00.000Z' },
  });

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-loop-'));
  lab = path.join(workspace, 'lab');
  await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', lab], { cwd: root });
  ledger = new Ledger(path.join(workspace, 'ledger.db'));
  const pinned = await pinReferenceSet({
    datasetRoot: lab,
    datasetRepo: 'lerobot/pusht',
    datasetRevision: 'v3.0',
    entries,
    createdAt: '2026-11-25T00:00:00.000Z',
  });
  setRoot = pinned.set.root;
});

afterEach(async () => {
  ledger.close();
  await rm(workspace, { recursive: true, force: true });
});

describe('the dependency table', () => {
  it('says what an exclusion makes stale, in an order where each value runs after what it reads', () => {
    expect(affectedBy('exclusion')).toEqual(['reference-view', 'claim-number', 'audit-tally']);
    expect(affectedBy('scan')).toEqual(['audit-tally']);
    expect(affectedBy('pin')).toEqual(['reference-view', 'claim-number', 'audit-tally']);
  });

  it('has no cycle, and every declared value is reachable from a fact', () => {
    expect(order([...DERIVED_IDS])).toHaveLength(DERIVED_IDS.length);
    const reached = new Set(FACT_IDS.flatMap((fact) => affectedBy(fact)));
    expect([...reached].sort()).toEqual([...DERIVED_IDS].sort());
  });

  it('names a value downstream of another, so a chain is one edge rather than a special case', () => {
    expect(readersOf('reference-view')).toEqual(['claim-number', 'audit-tally']);
  });

  it('is bound to actions in the registry: every fact has an action that changes it', () => {
    const declared = new Set(ACTIONS.flatMap((action) => action.invalidates));
    expect([...declared].sort()).toEqual([...FACT_IDS].sort());
    for (const action of ACTIONS) {
      if (action.invalidates.length === 0) expect(action.writes).toBe(false);
    }
    expect(ACTIONS.find((action) => action.id === 'exclude-episode')?.invalidates).toEqual(['exclusion']);
  });
});

describe('the loop', () => {
  it('recomputes what a change made stale, and writes nothing itself', async () => {
    const receipt = await exclude(7);
    expect(receipt.ok).toBe(true);

    /** The baseline is taken after the write, so what this asserts is the loop's own silence. */
    const before = await readdir(path.join(lab, '.kepler'));
    const result = await recompute({ root: lab, setRoot, changed: 'exclusion' });
    expect(result.stale).toEqual(['reference-view', 'claim-number', 'audit-tally']);
    const view = valueOf(result, 'reference-view') as { entries: unknown[]; pinnedCount: number };
    expect(view.pinnedCount).toBe(50);
    expect(view.entries).toHaveLength(49);
    expect(sentenceOf(result, 'claim-number')).toBe('49 of 50 episodes: 1 episode excluded (#7 camera-stall)');
    expect(await readdir(path.join(lab, '.kepler'))).toEqual(before);
  });

  it('resolves the folder\'s newest pin when the surface names no set', async () => {
    await exclude(7);
    const result = await recompute({ root: lab, changed: 'exclusion' });
    expect(result.setRoot).toBe(setRoot);
    expect(sentenceOf(result, 'claim-number')).toBe('49 of 50 episodes: 1 episode excluded (#7 camera-stall)');
  });

  it('follows the ledger on the second click rather than a value computed the first time', async () => {
    await exclude(7);
    const first = await recompute({ root: lab, setRoot, changed: 'exclusion' });
    expect((valueOf(first, 'reference-view') as { entries: unknown[] }).entries).toHaveLength(49);

    await exclude(9);
    const second = await recompute({ root: lab, setRoot, changed: 'exclusion' });
    expect((valueOf(second, 'reference-view') as { entries: unknown[] }).entries).toHaveLength(48);
    expect(sentenceOf(second, 'claim-number')).toContain('2 episodes excluded');
  });

  it('names what a scan changes and takes excluded episodes out of the flag count', async () => {
    expect(valueOf(await recompute({ root: lab, setRoot, changed: 'scan' }), 'audit-tally')).toBeNull();

    const scan = await perform('rescan-audit', { root: lab, ledger });
    expect(scan.ok).toBe(true);
    const scanned = await recompute({ root: lab, setRoot, changed: 'scan' });
    const tally = valueOf(scanned, 'audit-tally') as { flags: number; scanned: number; dropped: number };
    expect(tally.scanned).toBe(tally.flags);
    expect(tally.dropped).toBe(0);

    const held = (scanned.recomputed.find((entry) => entry.id === 'audit-tally')?.value as { flags: number }).flags;
    await exclude(0);
    const after = await recompute({ root: lab, setRoot, changed: 'exclusion' });
    const dropped = valueOf(after, 'audit-tally') as { flags: number; dropped: number };
    expect(dropped.flags).toBeLessThanOrEqual(held);
    expect(dropped.flags + dropped.dropped).toBe(held);
  });

  it('computes every dependent of a re-pin in under a second, measured', async () => {
    await perform('rescan-audit', { root: lab, ledger });
    const receipt = await exclude(3);
    expect(receipt.ok).toBe(true);
    expect(await readExclusions(lab)).toHaveLength(1);

    /** One warm pass, then the measured one: the budget is for the loop, not for the first read. */
    await recompute({ root: lab, setRoot, changed: 'pin' });
    const measured = await recompute({ root: lab, setRoot, changed: 'pin' });

    for (const entry of measured.recomputed) {
      console.log(`${entry.id}: ${entry.ms.toFixed(1)} ms — ${entry.sentence}`);
    }
    console.log(`the loop after a re-pin: ${measured.totalMs.toFixed(1)} ms for ${measured.recomputed.length} values`);
    expect(measured.recomputed.map((entry) => entry.id)).toEqual(['reference-view', 'claim-number', 'audit-tally']);
    expect(measured.totalMs).toBeLessThan(1000);

    /** The number a person waits for is the whole beat: the write, then everything that reads it. */
    const beatStarted = performance.now();
    const second = await exclude(11);
    expect(second.ok).toBe(true);
    const beat = await recompute({ root: lab, setRoot, changed: 'exclusion' });
    const beatMs = performance.now() - beatStarted;
    console.log(`the whole beat, exclusion and dependent recompute: ${beatMs.toFixed(1)} ms`);
    expect(beat.totalMs).toBeLessThan(1000);
    expect(beatMs).toBeLessThan(1000);
  });
});
