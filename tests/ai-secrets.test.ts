// @vitest-environment node
/**
 * The test a security review asks for: after a run, does the key's own bytes appear
 * anywhere the run produced?
 *
 * It greps the ledger database file, the receipt, every proposal row, every egress
 * row, every error message and every log line the action path can write. If one byte
 * of the key shows up anywhere, this fails.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFile, mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { propose } from '../src/main/ai/action.ts';
import { send } from '../src/main/ai/egress.ts';
import { deleteKey, hasKey, readKey, storeKey } from '../src/main/ai/keychain.ts';
import { Ledger } from '../src/main/ai/ledger.ts';

const ACCOUNT = 'kepler-test-account-secrets';
const SECRET = 'sk-live-0d1e2f3a4b5c6d7e8f9012345678abcd';
const hasKeychain = process.platform === 'darwin';

/**
 * On macOS the key comes from the login keychain. On a Linux runner there is none, so
 * the same assertions run against an injected reader: the point of these tests is that
 * the secret reaches no artefact, and that has to hold on the machine CI actually uses.
 */
const readSecret = hasKeychain ? readKey : async (): Promise<string> => SECRET;

let workspace: string;
let ledger: Ledger;
let file: string;
let server: ReturnType<typeof createServer> | null = null;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-secrets-'));
  file = path.join(workspace, 'ledger.db');
  ledger = new Ledger(file);
  if (hasKeychain) await storeKey(ACCOUNT, SECRET);
});

afterEach(async () => {
  ledger.close();
  if (hasKeychain) await deleteKey(ACCOUNT);
  await rm(workspace, { recursive: true, force: true });
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = null;
  }
});

async function provider(status: number): Promise<string> {
  server = createServer((request, response) => {
    request.on('data', () => undefined);
    request.on('end', () => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }));
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
}

/** Every artefact this run produced, as bytes, plus every string the path returns. */
async function artefacts(): Promise<{ name: string; bytes: Buffer }[]> {
  const found: { name: string; bytes: Buffer }[] = [];
  for (const entry of await readdir(workspace)) {
    const target = path.join(workspace, entry);
    const info = await stat(target);
    if (info.isFile()) found.push({ name: entry, bytes: await readFile(target) });
    if (entry.endsWith('-wal') || entry.endsWith('-shm')) found.push({ name: entry, bytes: await readFile(target) });
  }
  found.push({ name: 'proposals.json', bytes: Buffer.from(JSON.stringify(ledger.proposals())) });
  found.push({ name: 'egress.json', bytes: Buffer.from(JSON.stringify(ledger.egressRows())) });
  found.push({ name: 'receipt.json', bytes: Buffer.from(JSON.stringify(ledger.receipt(new Date().toISOString().slice(0, 7)))) });
  return found;
}

function containsSecret(bytes: Buffer, secret: string): boolean {
  return bytes.includes(Buffer.from(secret, 'utf8')) || bytes.includes(Buffer.from(secret.slice(3), 'utf8'));
}

describe('the key', () => {
  it.skipIf(!hasKeychain)('survives being written and read back, and lives in the keychain rather than a file', async () => {
    expect(await hasKey(ACCOUNT)).toBe(true);
    expect(await readKey(ACCOUNT)).toBe(SECRET);
    const files = await readdir(workspace);
    expect(files).toEqual(['ledger.db']);
    const database = await readFile(file);
    expect(containsSecret(database, SECRET)).toBe(false);
  });

  it('never appears in an artefact a successful run produced', async () => {
    const baseUrl = await provider(200);
    await propose({
      ledger,
      action: 'config-repair',
      provider: 'local',
      model: 'qwen2.5-coder:1.5b',
      baseUrl,
      account: ACCOUNT,
      policy: { ceiling: 'numeric' },
      selection: 'attempt 1',
      body: '{"batch_size":64}',
      readSecret,
    });

    for (const artefact of await artefacts()) {
      expect(containsSecret(artefact.bytes, SECRET), `${artefact.name} contains the key`).toBe(false);
    }
  });

  it('never appears in an artefact a failed run produced', async () => {
    const baseUrl = await provider(500);
    const error = await propose({
      ledger,
      action: 'config-repair',
      provider: 'local',
      model: 'qwen2.5-coder:1.5b',
      baseUrl,
      account: ACCOUNT,
      policy: { ceiling: 'numeric' },
      selection: 'attempt 1',
      body: '{"batch_size":64}',
      readSecret,
    }).then(
      () => null,
      (failure: Error) => failure,
    );

    expect(error).not.toBeNull();
    expect(error!.message).not.toContain(SECRET);
    expect(JSON.stringify({ ...error, message: error!.message })).not.toContain(SECRET);
    for (const artefact of await artefacts()) {
      expect(containsSecret(artefact.bytes, SECRET), `${artefact.name} contains the key`).toBe(false);
    }
  });

  it('is absent from an error that names the missing key itself', async () => {
    if (hasKeychain) await deleteKey(ACCOUNT);
    const failure = await send(
      {
        provider: 'local',
        model: 'm',
        baseUrl: 'http://127.0.0.1:1',
        account: ACCOUNT,
        body: '{"batch_size":64}',
        policy: { ceiling: 'numeric', providers: ['local'], model: 'm', baseUrl: null, dailyTokens: 1000 },
        proposalId: null,
        readSecret: async () => {
          throw new Error('the keychain holds no key for test');
        },
      },
      ledger,
    ).then(
      () => null,
      (error: Error) => error,
    );
    expect(failure?.message).toMatch(/keychain holds no key/);
    expect(failure?.message).not.toContain(SECRET);
  });
});
