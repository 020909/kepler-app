// @vitest-environment node
/**
 * The signing channel finds its verifier before it asks a person.
 *
 * A claim can only be signed with somebody at the machine, and that stays true: this test asserts the
 * refusal, not a signature. What it pins is the order, which is the whole difference between the
 * defect and the fix in a bundle. The channel used to build the verifier path from
 * `process.cwd()` and hand it to the composer, so the packaged app asked a person to authorise a
 * signature and then had nothing to check it with. Now the verifier is resolved first and a build
 * with none says so by name, so the sentence a person reads after authorising — or declining — is the
 * presence sentence and never *this machine has no verifier*.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/main/attestation/presence.ts', () => ({
  requestHuman: vi.fn(async () => ({
    present: false,
    how: 'none',
    at: '2026-11-30T15:00:00.000Z',
    absent: 'no person answered at this machine, so this build will not sign',
  })),
  presenceLine: (): string => 'no person at the machine',
}));

import { EXPERIMENT_SIGN, registerExperimentIpc } from '../src/main/ipc/experiment.ts';

const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function runFolder(): string {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'kepler-sign-'));
  folders.push(folder);
  mkdirSync(path.join(folder, 'claims'), { recursive: true });
  writeFileSync(path.join(folder, 'claims', 'claim-0001.json'), JSON.stringify({ id: 'blake3-a-claim', status: 'complete', pins: [], missing: [] }));
  return folder;
}

describe('the signing channel', () => {
  it('answers the presence refusal, which means it found a verifier first', async () => {
    const handlers = new Map<string, (event: unknown, request: unknown) => unknown>();
    const ipcMain = {
      handle: (channel: string, handler: (event: unknown, request: unknown) => unknown) => {
        handlers.set(channel, handler);
      },
    } as unknown as Parameters<typeof registerExperimentIpc>[0];
    registerExperimentIpc(ipcMain, path.join(os.tmpdir(), 'a-kepler-profile'), process.cwd());

    const sign = handlers.get(EXPERIMENT_SIGN);
    expect(sign).toBeTypeOf('function');
    const answer = (await sign?.(null, runFolder())) as { verified: boolean; bundle: string | null; sentence: string };

    expect(answer.verified).toBe(false);
    expect(answer.sentence).toContain('nobody was at the machine');
    expect(answer.sentence).not.toContain('no verifier to check a signature with');
    expect(answer.sentence).not.toContain('cannot run the verifier');
  });

  it('refuses a folder it was not given', async () => {
    const handlers = new Map<string, (event: unknown, request: unknown) => unknown>();
    const ipcMain = {
      handle: (channel: string, handler: (event: unknown, request: unknown) => unknown) => {
        handlers.set(channel, handler);
      },
    } as unknown as Parameters<typeof registerExperimentIpc>[0];
    registerExperimentIpc(ipcMain, path.join(os.tmpdir(), 'a-kepler-profile'), process.cwd());

    await expect(async () => handlers.get(EXPERIMENT_SIGN)?.(null, '')).rejects.toThrow('signing needs the folder a run wrote to');
  });
});
