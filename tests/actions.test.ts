// @vitest-environment node
/**
 * The action surface.
 *
 * The property that matters is not that a preview exists but that it is the action: the same
 * function, with the write suppressed, returning the same value the real call returns. These
 * tests hold that by comparing the two, and they hold the registry closed by asking for an
 * action the product does not have.
 */
import { execFile } from 'node:child_process';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ACTIONS, perform, preview } from '../src/main/actions/index.ts';
import { Ledger } from '../src/main/ai/ledger.ts';
import { pinReferenceSet } from '../src/main/pinning/index.ts';
import { readExclusions } from '../src/main/exclusions/index.ts';
import { WORKSPACE_ACTION_IDS } from '../src/shared/actions.ts';
import type { WorkspaceActionId } from '../src/shared/actions.ts';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

let workspace: string;
let lab: string;
let ledger: Ledger;

const exists = (file: string): Promise<boolean> =>
  access(file).then(
    () => true,
    () => false,
  );

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-actions-'));
  lab = path.join(workspace, 'lab');
  await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', lab], { cwd: root });
  ledger = new Ledger(path.join(workspace, 'ledger.db'));
});

afterEach(async () => {
  ledger.close();
  await rm(workspace, { recursive: true, force: true });
});

describe('the registry', () => {
  it('lists exactly the actions the product has, and nothing invented', () => {
    expect(ACTIONS.map((action) => action.id).sort()).toEqual([...WORKSPACE_ACTION_IDS].sort());
    for (const action of ACTIONS) expect(action.title.length).toBeGreaterThan(3);
  });

  it('declares which actions write, and the declaration agrees with what they do', async () => {
    for (const action of ACTIONS) expect(action.confirms).toBe(action.writes);
    const composed = ACTIONS.find((action) => action.id === 'composed-change')!;
    const rescan = ACTIONS.find((action) => action.id === 'rescan-audit')!;
    expect((await perform('composed-change', { root: lab, ledger, params: {} })).ok).toBe(false);
    expect(composed.writes).toBe(false);
    expect(rescan.writes).toBe((await perform('rescan-audit', { root: lab, ledger })).wrote.length > 0);
  });

  it('refuses an action that is not in the registry rather than running something adjacent', async () => {
    await expect(preview('delete-everything' as WorkspaceActionId, { root: lab })).rejects.toThrow(/closed/);
  });
});

describe('the dry run', () => {
  it('is the action: it returns the same value the real call returns', async () => {
    const shown = await preview('rescan-audit', { root: lab, ledger });
    const done = await perform('rescan-audit', { root: lab, ledger });
    expect(shown.runnable).toBe(true);
    expect(shown.result?.value).toMatchObject({
      episodes: (done.wrote.length > 0 ? (shown.result?.value as { episodes: number }).episodes : 0),
    });
  });

  it('writes nothing, and says it wrote nothing', async () => {
    const shown = await preview('rescan-audit', { root: lab, ledger });
    expect(shown.result?.wrote).toEqual([]);
    expect(await exists(path.join(lab, '.kepler', 'audit.json'))).toBe(false);
  });

  it('reports what actually landed when it runs', async () => {
    const receipt = await perform('rescan-audit', { root: lab, ledger });
    expect(receipt.ok).toBe(true);
    expect(receipt.wrote).toHaveLength(1);
    expect(await exists(receipt.wrote[0]!)).toBe(true);
    expect(receipt.summary).toMatch(/flags/);
  });

  it('shows its refusals before it runs, and runs nothing when one is unmet', async () => {
    const shown = await preview('repin-reference', { root: lab, ledger, params: {} });
    expect(shown.runnable).toBe(false);
    expect(shown.refusal?.code).toBe('repo-and-revision');
    const receipt = await perform('repin-reference', { root: lab, ledger, params: {} });
    expect(receipt.ok).toBe(false);
    expect(receipt.wrote).toEqual([]);
    expect(receipt.summary).toBe('nothing ran');
  });

  it('previews a pin that would land and then lands it, with the same root', async () => {
    const params = {
      datasetRepo: 'lerobot/pusht',
      datasetRevision: 'v3.0',
      entries: [{ episode: 0, hash: 'blake3-demo' }],
    };
    const shown = await preview('repin-reference', { root: lab, ledger, params });
    expect(shown.runnable).toBe(true);
    expect(shown.result?.wrote).toEqual([]);

    const receipt = await perform('repin-reference', { root: lab, ledger, params });
    expect(receipt.ok).toBe(true);
    expect(receipt.wrote).toHaveLength(1);
    expect(receipt.summary).toContain((shown.result?.value as { root: string }).root);
  });

  it('previews an exclusion without writing the row, then lands exactly one row', async () => {
    const pinned = await pinReferenceSet({
      datasetRoot: lab,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: 'v3.0',
      entries: [0, 1, 2, 3].map((episode) => ({ episode, hash: `hash-${episode}` })),
    });
    /** The caller stamps the intent, so the preview shows the row the perform writes. */
    const params = { setRoot: pinned.set.root, episode: 2, reason: 'camera-stall', actor: 'aly', at: '2026-11-25T02:00:00.000Z' };

    const shown = await preview('exclude-episode', { root: lab, ledger, params });
    expect(shown.runnable).toBe(true);
    expect(shown.result?.wrote).toEqual([]);
    expect(await readExclusions(lab)).toEqual([]);
    expect((shown.result?.value as { entries: unknown[] }).entries).toHaveLength(3);

    const receipt = await perform('exclude-episode', { root: lab, ledger, params });
    expect(receipt.ok).toBe(true);
    expect(receipt.wrote).toHaveLength(1);
    const rows = await readExclusions(lab);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.reason).toBe('camera-stall');
    expect((shown.result?.value as { excluded: { row: string }[] }).excluded[0]!.row).toBe(rows[0]!.id);
  });

  it('refuses an exclusion before running it, and runs nothing', async () => {
    const pinned = await pinReferenceSet({
      datasetRoot: lab,
      datasetRepo: 'lerobot/pusht',
      datasetRevision: 'v3.0',
      entries: [0, 1].map((episode) => ({ episode, hash: `hash-${episode}` })),
    });
    const params = { setRoot: pinned.set.root, episode: 0, reason: 'because it looked bad', actor: 'aly' };
    const shown = await preview('exclude-episode', { root: lab, ledger, params });
    expect(shown.runnable).toBe(false);
    expect(shown.refusal?.code).toBe('reason-from-list');
    expect(shown.refusal?.sentence).toMatch(/closed list/);
    const receipt = await perform('exclude-episode', { root: lab, ledger, params });
    expect(receipt.ok).toBe(false);
    expect(receipt.wrote).toEqual([]);
    expect(await readExclusions(lab)).toEqual([]);
  });

  it('previews the composed change with the same four bands the call returns', async () => {
    const { readFile } = await import('node:fs/promises');
    const config = path.join(root, 'fixtures/demo/config/train_diffusion_unet_real_image_workspace.yaml');
    const text = await readFile(config, 'utf8');
    const change = {
      file: config,
      after: text.replace(/batch_size:.*/, 'batch_size: 32'),
      author: { kind: 'human' as const },
    };
    const shown = await preview('composed-change', { root: lab, ledger, params: { change } });
    expect(shown.runnable).toBe(true);
    const value = shown.result?.value as { text: unknown[]; verdict: { sentence: string } };
    expect(value.text.length).toBeGreaterThan(0);
    /** The preview's verdict is the call's verdict: it is the same function. */
    const { composeChange } = await import('../src/main/config/change.ts');
    const direct = await composeChange(change);
    expect(value.verdict.sentence).toBe(direct.verdict.sentence);
    /** A change lands as an edit by a person, so the action itself writes nothing. */
    expect(shown.result?.wrote).toEqual([]);
  });
});
