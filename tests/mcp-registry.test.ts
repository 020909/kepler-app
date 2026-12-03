// @vitest-environment node
/**
 * The registry: what survives a restart, what a secret never does, and what an approval costs.
 *
 * The keychain is a fake in this file — a Map behind the same `KeychainRun` shape the real module
 * takes — because the point is where a secret goes, not whether `security` works (the keychain's own
 * test proves that). The servers are the fixture processes: a stdio echo server and the HTTP one, so
 * a listed tool and a refused call are the protocol's answers and not a stub's.
 *
 * The claims: the config file holds names and never values; an approval is per tool and outlives a
 * restart; an unapproved tool is refused before any process starts; and removing a server removes
 * its secret.
 */
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { McpRegistry, idFor, secretService } from '../src/main/mcp/registry.ts';
import type { KeychainAnswer, KeychainRun } from '../src/main/keychain/index.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const made: string[] = [];

async function profile(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'kepler-mcp-'));
  made.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

/**
 * A keychain in a Map, answering the three verbs the keychain module uses.
 *
 * The `-i` form carries the whole `add-generic-password` line on stdin, exactly as `security` does;
 * the parse here is the same one a person's eye would do, because a fake that accepts anything
 * would not prove that the secret never reached the file.
 */
function fakeKeychain(): { run: KeychainRun; items: Map<string, string>; writes: string[] } {
  const items = new Map<string, string>();
  const writes: string[] = [];
  const answer = (code: number, stdout = ''): KeychainAnswer => ({ code, stdout, stderr: '' });
  const run: KeychainRun = async (args, input) => {
    if (args[0] === 'find-generic-password') {
      const service = args[args.indexOf('-s') + 1] ?? '';
      const secret = items.get(service);
      if (secret === undefined) return answer(44);
      if (args.includes('-w')) return answer(0, `${secret}\n`);
      return answer(0, `"acct"<blob>="kepler"\n`);
    }
    if (args[0] === 'delete-generic-password') {
      const service = args[args.indexOf('-s') + 1] ?? '';
      return items.delete(service) ? answer(0) : answer(44);
    }
    if (args[0] === '-i' && input !== undefined) {
      writes.push(input);
      const service = /-s "([^"]*)"/.exec(input)?.[1] ?? '';
      // `writeSecret` escapes inner quotes and backslashes, as `security -i` expects; undo that here.
      const raw = /-w "(.*)"\s*$/m.exec(input)?.[1] ?? '';
      const secret = raw.replace(/\\(["\\])/g, '$1');
      items.set(service, secret);
      return answer(0);
    }
    return answer(1);
  };
  return { run, items, writes };
}

function echoServer(id = 'fixture', name = 'Fixture'): Parameters<McpRegistry['add']>[0] {
  return { name, transport: 'stdio', command: process.execPath, args: [path.join(ROOT, 'fixtures', 'mcp', 'echo-server.mjs')], ...(id === 'fixture' ? {} : { id }) };
}

describe('ids', () => {
  it('makes a stable id from a name and suffixes a duplicate', () => {
    expect(idFor('Hugging Face', [])).toBe('hugging-face');
    expect(idFor('Hugging Face', ['hugging-face'])).toBe('hugging-face-2');
    expect(idFor('  ', [])).toBe('server');
  });
});

describe('the registry', () => {
  it('adds a server, lists it, and remembers it across a restart', async () => {
    const dir = await profile();
    const { run } = fakeKeychain();
    const first = new McpRegistry({ profile: dir, keychain: run });
    const added = await first.add(echoServer());
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.value).toMatchObject({ id: 'fixture', name: 'Fixture', transport: 'stdio', enabled: true, approved: [] });
    await first.close();

    const second = new McpRegistry({ profile: dir, keychain: run });
    const listed = await second.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.id).toBe('fixture');
    await second.close();
  });

  it('stores a secret in the keychain and never in the file', async () => {
    const dir = await profile();
    const { run, items, writes } = fakeKeychain();
    const registry = new McpRegistry({ profile: dir, keychain: run });
    const added = await registry.add({
      ...echoServer(),
      env: ['HF_TOKEN'],
      secrets: { HF_TOKEN: 'hf_secret_value' },
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.value.hasSecret).toBe(true);
    expect(items.get(secretService('fixture'))).toBe(JSON.stringify({ HF_TOKEN: 'hf_secret_value' }));
    expect(writes.some((one) => one.includes('hf_secret_value'))).toBe(true);
    const file = readFileSync(path.join(dir, 'mcp.json'), 'utf8');
    expect(file).not.toContain('hf_secret_value');
    expect(file).toContain('HF_TOKEN');
    await registry.close();
  });

  it('refuses an unapproved tool before any process starts, then runs it once approved', async () => {
    const dir = await profile();
    const { run } = fakeKeychain();
    const registry = new McpRegistry({ profile: dir, keychain: run, timeoutMs: 15_000 });
    await registry.add(echoServer());
    const refused = await registry.call('fixture', 'echo', { text: 'hi' });
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.refusal.code).toBe('not-approved');

    const approved = registry.approve('fixture', 'echo');
    expect(approved.ok).toBe(true);
    const called = await registry.call('fixture', 'echo', { text: 'hi' });
    expect(called.ok).toBe(true);
    if (!called.ok) return;
    expect(called.value.text).toBe('echo: hi');

    const listed = await registry.toolsOf('fixture');
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.value.find((one) => one.name === 'echo')?.approved).toBe(true);
    expect(await registry.approvedToolIds()).toEqual(['mcp.fixture.echo']);
    await registry.close();
  });

  it('remembers an approval across a restart and refuses a disabled server', async () => {
    const dir = await profile();
    const { run } = fakeKeychain();
    const first = new McpRegistry({ profile: dir, keychain: run, timeoutMs: 15_000 });
    await first.add(echoServer());
    first.approve('fixture', 'echo');
    await first.close();

    const second = new McpRegistry({ profile: dir, keychain: run, timeoutMs: 15_000 });
    const listed = await second.list();
    expect(listed[0]?.approved).toEqual(['echo']);
    second.setEnabled('fixture', false);
    const called = await second.call('fixture', 'echo', { text: 'x' });
    expect(called.ok).toBe(false);
    if (called.ok) return;
    expect(called.refusal.code).toBe('not-enabled');
    await second.close();
  });

  it('names a missing server and refuses a bad add with a sentence', async () => {
    const dir = await profile();
    const { run } = fakeKeychain();
    const registry = new McpRegistry({ profile: dir, keychain: run });
    const missing = await registry.call('nope', 'echo', {});
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(missing.refusal.code).toBe('unknown-server');

    const noCommand = await registry.add({ name: 'No command', transport: 'stdio' });
    expect(noCommand.ok).toBe(false);
    if (noCommand.ok) return;
    expect(noCommand.refusal.code).toBe('no-command');

    const noName = await registry.add({ transport: 'stdio', command: 'x' });
    expect(noName.ok).toBe(false);
    if (noName.ok) return;
    expect(noName.refusal.code).toBe('bad-request');
    await registry.close();
  });

  it('removes a server, its approvals and its secret', async () => {
    const dir = await profile();
    const { run, items } = fakeKeychain();
    const registry = new McpRegistry({ profile: dir, keychain: run });
    await registry.add({ ...echoServer(), secrets: { TOKEN: 'x' } });
    registry.approve('fixture', 'echo');
    expect(items.has(secretService('fixture'))).toBe(true);
    const removed = await registry.remove('fixture');
    expect(removed.ok).toBe(true);
    expect(items.has(secretService('fixture'))).toBe(false);
    expect(await registry.list()).toEqual([]);
    await registry.close();
  });

  it('reports a server that cannot start rather than hiding it', async () => {
    const dir = await profile();
    const { run } = fakeKeychain();
    const registry = new McpRegistry({ profile: dir, keychain: run, timeoutMs: 3_000 });
    await registry.add({ name: 'Gone', transport: 'stdio', command: path.join(ROOT, 'no-such-mcp-binary') });
    const listed = await registry.toolsOf('gone');
    expect(listed.ok).toBe(false);
    if (listed.ok) return;
    expect(listed.refusal.code).toBe('spawn-failed');
    const all = await registry.tools();
    expect(all.tools).toEqual([]);
    expect(all.refusals).toHaveLength(1);
    await registry.close();
  });
});
