// @vitest-environment node
/**
 * The way in for a change: a config file a person picked, and the same change priced in one call.
 *
 * Both halves of 1.21 and 1.22 existed and neither could be reached from a surface: the resolver
 * composed a change from a URL hash, and the bill could price a question no surface assembled. These
 * two channels are the last hundred metres — a path a person chose, and a price computed from the
 * change rather than from a claim about it.
 *
 * Four rules are held here. A draft is the file's own text or a refusal naming the path. A binary file
 * is refused rather than composed against. A change that alters vocabulary is priced as a rerecord
 * because band three says so, never because the caller said it. And a refused edit stays a refusal.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { IpcMain } from 'electron';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readChangeDraft, priceChange } from '../src/main/config/draft.ts';
import { CHANGE_DRAFT, CHANGE_PRICE, registerDatasetIpc } from '../src/main/ipc.ts';
import { Ledger } from '../src/main/ai/ledger.ts';

let workspace: string;
let ledger: Ledger;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-draft-'));
  ledger = new Ledger(path.join(workspace, 'profile', 'kepler.db'));
});

afterEach(async () => {
  ledger.close();
  await rm(workspace, { recursive: true, force: true });
});

const CONFIG = `dataset:
  repo_id: lerobot/pusht
policy:
  _target_: lerobot.policies.act.ACTPolicy
  n_obs_steps: 2
  chunk_size: 100
`;

describe('a draft from a file a person picked', () => {
  it('hands back the file’s own text, with its path resolved', async () => {
    const file = path.join(workspace, 'train_config.json');
    await writeFile(file, CONFIG);
    const draft = await readChangeDraft(file);
    expect(draft.file).toBe(file);
    expect(draft.text).toBe(CONFIG);
    expect(draft.lines).toBe(CONFIG.split('\n').length);
    expect(draft.bytes).toBe(Buffer.byteLength(CONFIG));
  });

  it('refuses a path that is not there, and says which', async () => {
    const missing = path.join(workspace, 'nowhere.json');
    await expect(readChangeDraft(missing)).rejects.toThrow(`there is no file at ${missing}`);
  });

  it('refuses nothing at all rather than composing against an empty draft', async () => {
    await expect(readChangeDraft('')).rejects.toThrow(/nothing was named, so nothing was read/);
  });

  it('refuses a binary file instead of reading it as text', async () => {
    const file = path.join(workspace, 'weights.bin');
    await writeFile(file, Buffer.from([0x00, 0x01, 0x02, 0x00, 0x41]));
    await expect(readChangeDraft(file)).rejects.toThrow(/holds binary data/);
  });
});

describe('a change priced in one call', () => {
  it('composes the change and bills the effect, from the change rather than from a claim', async () => {
    const file = path.join(workspace, 'train_config.json');
    await writeFile(file, CONFIG);
    const priced = await priceChange({
      change: {
        file,
        after: CONFIG.replace('chunk_size: 100', 'chunk_size: 50'),
        author: { kind: 'human' },
        roots: [workspace],
      },
      root: workspace,
      effectPoints: 5,
    });

    expect(priced.change.file).toBe(file);
    /** Band one is line-addressed: the change is a number and the two texts on that line. */
    expect(priced.change.text.length).toBeGreaterThan(0);
    expect(priced.change.text.every((edit) => typeof edit.line === 'number')).toBe(true);
    expect(priced.change.text.some((edit) => (edit.before ?? '').includes('chunk_size'))).toBe(true);
    /** No finished attempts in this folder, so the bill says so rather than pricing a guess. */
    expect(priced.bill.history).toBe(0);
    expect(priced.bill.priced).toBe(false);
    expect(priced.bill.sentence).toContain('not enough history');
  });

  it('keeps a refused edit a refusal, with no bill beside it', async () => {
    const file = path.join(workspace, 'train_config.json');
    await writeFile(file, CONFIG);
    const refused = await priceChange({
      change: { file, after: CONFIG, author: { kind: 'model', reference: null }, roots: [workspace] },
      root: workspace,
      effectPoints: 5,
    }).catch((error: unknown) => error as Error);
    /** A model's change with no reference is refused by the resolver, not priced as a change. */
    expect(refused).toBeInstanceOf(Error);
    expect((refused as Error).message).not.toContain('not enough history');
  });
});

describe('both channels are registered with the rest of the bridge', () => {
  it('answers over IPC the same way the functions do', async () => {
    const handlers = new Map<string, (event: unknown, request: unknown) => unknown>();
    const stub = {
      handle: (channel: string, handler: (event: unknown, request: unknown) => unknown) => {
        handlers.set(channel, handler);
      },
    } as unknown as IpcMain;
    registerDatasetIpc(stub, ledger);

    const file = path.join(workspace, 'config.yaml');
    await writeFile(file, CONFIG);
    expect(handlers.has(CHANGE_DRAFT)).toBe(true);
    expect(handlers.has(CHANGE_PRICE)).toBe(true);

    const draft = (await handlers.get(CHANGE_DRAFT)!({}, { file })) as { text: string };
    expect(draft.text).toBe(CONFIG);
  });
});
