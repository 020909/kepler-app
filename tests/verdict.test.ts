// @vitest-environment node
/**
 * A judgement is the one object in the record a machine cannot supply, so its rules are the
 * ones that must not bend: append only, a closed reason list, and no claim about data that
 * is not in the folder the verdict names.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ledger } from '../src/main/ai/ledger.ts';
import { verdictRead, verdictRequest } from '../src/main/ipc.ts';
import { VERDICT_REASONS } from '../src/shared/verdict.ts';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

let workspace: string;
let folder: string;
let ledger: Ledger;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-verdict-'));
  folder = path.join(workspace, 'dataset');
  await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', workspace], {
    cwd: root,
  });
  ledger = new Ledger(path.join(workspace, 'ledger.db'));
});

afterEach(async () => {
  try {
    ledger.close();
  } catch {
    /* the restart test closes and reopens the same file, and closes it again here. */
  }
  await rm(workspace, { recursive: true, force: true });
});

function request(overrides: Record<string, unknown> = {}) {
  return {
    root: folder,
    target: { kind: 'episode' as const, id: 4 },
    value: 'fail' as const,
    reason: 'camera-stall' as const,
    actor: 'aly',
    ...overrides,
  };
}

describe('a verdict', () => {
  it('is append only: a second judgement leaves two rows and names the first', async () => {
    const first = await verdictRequest(request(), ledger);
    const second = await verdictRequest(request({ value: 'warn', supersedes: first.id }), ledger);

    const rows = ledger.verdicts({ kind: 'episode', id: 4 });
    expect(rows).toHaveLength(2);
    expect(rows[0]?.id).toBe(first.id);
    expect(rows[0]?.value).toBe('fail');
    expect(rows[1]?.id).toBe(second.id);
    expect(rows[1]?.supersedes).toBe(first.id);
    expect(rows[1]?.value).toBe('warn');
  });

  it('refuses a reason that is not on the list, and writes nothing', async () => {
    await expect(
      verdictRequest(request({ reason: 'it looked wrong to me' }), ledger),
    ).rejects.toThrow(/not on the reason list/);
    expect(ledger.verdicts({ kind: 'episode', id: 4 })).toEqual([]);
  });

  it('refuses a value that is not one of the four', async () => {
    await expect(verdictRequest(request({ value: 'kind-of-fine' }), ledger)).rejects.toThrow(/not a verdict/);
  });

  it('refuses a judgement on an episode the folder does not hold', async () => {
    await expect(
      verdictRequest(request({ target: { kind: 'episode', id: 9999 } }), ledger),
    ).rejects.toThrow(/has no episode 9999/);
    expect(ledger.verdicts({ kind: 'episode', id: 9999 })).toEqual([]);
  });

  it('refuses to supersede a row that does not exist', async () => {
    await expect(
      verdictRequest(request({ supersedes: 'v-not-a-verdict' }), ledger),
    ).rejects.toThrow(/no verdict v-not-a-verdict/);
  });

  /**
   * The ring is drawn from what the record says, not from what this session did. A restart is
   * modelled by closing the database and opening the same file, which is exactly what a restart
   * does, and the judgement in force has to be the one the person last made — not the row it
   * superseded, and not nothing.
   */
  it('reads back the judgement in force after a restart, not the one it superseded', async () => {
    const first = await verdictRequest(request(), ledger);
    await verdictRequest(request({ value: 'warn', supersedes: first.id }), ledger);
    ledger.close();

    ledger = new Ledger(path.join(workspace, 'ledger.db'));
    const states = await verdictRead({ root: folder }, ledger);
    expect(states).toHaveLength(1);
    expect(states[0]?.target).toEqual({ kind: 'episode', id: 4 });
    expect(states[0]?.current?.value).toBe('warn');
    expect(states[0]?.history).toHaveLength(2);
  });

  it('answers an unjudged folder with nothing rather than an error', async () => {
    expect(await verdictRead({ root: folder }, ledger)).toEqual([]);
    expect(await verdictRead({ root: path.join(workspace, 'nowhere') }, ledger)).toEqual([]);
  });

  it('keeps the reason list closed and short enough to use with arrows', () => {
    expect(VERDICT_REASONS.length).toBeGreaterThan(1);
    expect(VERDICT_REASONS.length).toBeLessThanOrEqual(8);
    expect(new Set(VERDICT_REASONS).size).toBe(VERDICT_REASONS.length);
  });
});
