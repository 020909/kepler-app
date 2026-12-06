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
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { McpRegistry, idFor, secretService } from '../src/main/mcp/registry.ts';
import { httpAuthorization } from '../src/main/mcp/client.ts';
import { MCP_PRESETS } from '../src/shared/mcp.ts';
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

/** One preset, written the way the settings row writes it. */
function preset(id: string): Parameters<McpRegistry['add']>[0] {
  const found = MCP_PRESETS.find((one) => one.id === id);
  if (found === undefined) throw new Error(`no preset ${id}`);
  return {
    name: found.name,
    transport: found.transport,
    url: found.url,
    ...(found.command === undefined ? {} : { command: found.command }),
    ...(found.args === undefined ? {} : { args: found.args }),
    preset: found.id,
  };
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
    /** Nothing a list returns can carry the value either, or a bug report would carry it with it. */
    expect(JSON.stringify(await registry.list())).not.toContain('hf_secret_value');
    expect(JSON.stringify(added.value)).not.toContain('hf_secret_value');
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

  it('checks a preset’s prerequisite before it writes anything, and names what to install', async () => {
    const dir = await profile();
    const { run } = fakeKeychain();
    const asked: string[] = [];
    const registry = new McpRegistry({
      profile: dir,
      keychain: run,
      preflight: async (kind) => {
        asked.push(kind);
        return 'ROS 2 is not on this machine: `ros2` did not answer, so nothing was added. Install ROS 2, then add this preset again.';
      },
    });
    const added = await registry.add(preset('ros2'));
    expect(added.ok).toBe(false);
    if (added.ok) return;
    expect(added.refusal.code).toBe('preflight');
    expect(added.refusal.sentence).toContain('nothing was added');
    expect(added.refusal.sentence).toContain('ros2');
    expect(asked).toEqual(['ros2']);
    // No row, and no half-written command: a failed check leaves the registry exactly as it was.
    expect(await registry.list()).toEqual([]);
    // The registry file is not even created: a refused preset leaves no half-written row behind.
    expect(existsSync(path.join(dir, 'mcp.json'))).toBe(false);
    await registry.close();
  });

  it('adds the ROS 2 preset when its prerequisite answers, and never spawns it to check', async () => {
    const dir = await profile();
    const { run } = fakeKeychain();
    let asked = 0;
    const registry = new McpRegistry({ profile: dir, keychain: run, preflight: async () => { asked += 1; return null; } });
    const added = await registry.add(preset('ros2'));
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(asked).toBe(1);
    expect(added.value).toMatchObject({ transport: 'stdio', enabled: true, preset: 'ros2' });
    expect(added.value.target).toBe('uvx ros-mcp --transport=stdio');
    await registry.close();
  });

  it('refuses a preset with no command without running its check or spawning anything', async () => {
    const dir = await profile();
    const { run } = fakeKeychain();
    let asked = 0;
    const registry = new McpRegistry({ profile: dir, keychain: run, preflight: async () => { asked += 1; return null; } });
    const added = await registry.add({ name: 'ROS 2', transport: 'stdio', preset: 'ros2' });
    expect(added.ok).toBe(false);
    if (added.ok) return;
    expect(added.refusal.code).toBe('no-command');
    expect(asked).toBe(0);
    expect(await registry.list()).toEqual([]);
    await registry.close();
  });

  it('resolves Kepler’s own preset to the installed bin, not a package from somewhere else', async () => {
    const dir = await profile();
    const { run } = fakeKeychain();
    const appRoot = '/Applications/Kepler.app/Contents/Resources/app';
    const registry = new McpRegistry({ profile: dir, keychain: run, appRoot, preflight: async () => null });
    const added = await registry.add(preset('kepler'));
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.value.target).toContain(`${appRoot}/bin/kepler-mcp.mjs`);
    expect(added.value.target).not.toContain('{app}');
    expect(added.value.preset).toBe('kepler');
    await registry.close();
  });

  it('refuses Kepler’s own preset in a build that has only the compiled app', async () => {
    const dir = await profile();
    const { run } = fakeKeychain();
    const packaged = await profile();
    const registry = new McpRegistry({ profile: dir, keychain: run, appRoot: packaged });
    const added = await registry.add(preset('kepler'));
    expect(added.ok).toBe(false);
    if (added.ok) return;
    expect(added.refusal.code).toBe('preflight');
    expect(added.refusal.sentence).toContain('source checkout');
    expect(added.refusal.sentence).toContain('nothing was added');
    expect(await registry.list()).toEqual([]);
    await registry.close();
  });

  it('turns a keychain Authorization value into the one header a hosted server gets', () => {
    expect(httpAuthorization({ id: 'w', name: 'W&B', transport: 'http', url: 'https://mcp.withwandb.com/mcp' })).toEqual({});
    expect(
      httpAuthorization({ id: 'w', name: 'W&B', transport: 'http', url: 'https://mcp.withwandb.com/mcp', env: { Authorization: 'Bearer secret-value' } }),
    ).toEqual({ Authorization: 'Bearer secret-value' });
    // Whitespace alone is not a credential.
    expect(httpAuthorization({ id: 'w', name: 'W&B', transport: 'http', env: { Authorization: '  ' } })).toEqual({});
  });

  it('offers only presets whose server has documentation, and no invented endpoint', () => {
    const ids = MCP_PRESETS.map((one) => one.id);
    expect(ids).toEqual(['hugging-face', 'github', 'filesystem', 'ros2', 'wandb', 'mlflow', 'kepler']);
    const wandb = MCP_PRESETS.find((one) => one.id === 'wandb');
    expect(wandb?.transport).toBe('http');
    expect(wandb?.url).toBe('https://mcp.withwandb.com/mcp');
    const mlflow = MCP_PRESETS.find((one) => one.id === 'mlflow');
    expect(mlflow?.command).toBe('mlflow');
    expect(mlflow?.args).toEqual(['mcp', 'run']);
    const ros = MCP_PRESETS.find((one) => one.id === 'ros2');
    expect(ros?.command).toBe('uvx');
    expect(ros?.args).toEqual(['ros-mcp', '--transport=stdio']);
    expect(ros?.preflight).toBe('ros2');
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
