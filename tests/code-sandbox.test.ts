// @vitest-environment node
/**
 * The sandbox, proved by the kernel rather than by a promise.
 *
 * Every assertion here is about a file that does or does not exist afterwards and a socket that
 * does or does not connect — not about what the profile says it should do. A profile that reads
 * correctly and confines nothing is the failure this file exists to catch.
 *
 * It also holds the two things that make a sandbox trustworthy rather than decorative: a command
 * that writes inside the project still succeeds (a false denial teaches a lane to switch the
 * boundary off), and when the boundary does not apply the record says so in a row of its own.
 */
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CodeSession } from '../src/main/code/session.ts';
import { buildProfile, denialsIn, sandboxSupport, SANDBOX_EXEC } from '../src/main/code/sandbox.ts';
import { TranscriptStore } from '../src/main/transcript/index.ts';
import type { CodeAnswer } from '../src/shared/code.ts';

const supported = sandboxSupport().ok && existsSync(SANDBOX_EXEC);

let workspace: string;
let project: string;
let store: TranscriptStore;
let session: CodeSession;

function approving(): (ask: { command: string }) => Promise<CodeAnswer> {
  return async (): Promise<CodeAnswer> => ({ kind: 'approve' });
}

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-sandbox-'));
  project = path.join(workspace, 'robot');
  await mkdir(path.join(project, 'scripts'), { recursive: true });
  store = new TranscriptStore(path.join(workspace, 'profile', 'kepler.db'));
  session = new CodeSession({ root: project, transcript: store, approver: approving() });
});

afterEach(async () => {
  session.close();
  store.close();
  delete process.env['KEPLER_SANDBOX'];
  await rm(workspace, { recursive: true, force: true });
  await rm(path.join(process.env['HOME'] ?? '', 'kepler-sandbox-outside.txt'), { force: true });
});

function kinds(): string[] {
  return session.entries().map((entry) => entry.kind);
}

describe('the profile', () => {
  it('denies by default, names the project as the only place to write, and closes the network', () => {
    const profile = buildProfile({ root: project, network: false });
    expect(profile.indexOf('(deny default)')).toBeLessThan(profile.indexOf('(allow'));
    expect(profile).toContain(`(subpath "${project}")`);
    expect(profile).toContain(osTemp());
    expect(profile).not.toContain('(allow network*)');
  });

  it('opens the network only when the caller declared it, and says so in the profile', () => {
    const profile = buildProfile({ root: project, network: true });
    expect(profile).toContain('(allow network*)');
    expect(profile).toContain('declared by the caller');
  });

  it('reads a denial out of the command\'s own words, so the record can name the path', () => {
    expect(denialsIn('/bin/sh: /Users/x/.ssh/id_ed25519: Operation not permitted\n')).toEqual([
      { path: '/Users/x/.ssh/id_ed25519', denied: 'Operation not permitted' },
    ]);
    expect(denialsIn('cp: /etc/hosts.bak: Permission denied\nnothing else\n')).toEqual([
      { path: '/etc/hosts.bak', denied: 'Permission denied' },
    ]);
    expect(denialsIn('all good\n')).toEqual([]);
  });
});

describe.skipIf(!supported)('a command under the kernel', () => {
  it('writes inside the project and says it was sandboxed', async () => {
    const wrote = await session.run({ command: 'sh -c "echo sandboxed > scripts/out.txt"' });
    expect(wrote.ok).toBe(true);
    if (!wrote.ok) throw new Error('unreachable');
    expect(wrote.command.sandbox.kind).toBe('sandbox-exec');
    expect(wrote.command.sandbox.network).toBe(false);
    const finished = await session.waitFor(wrote.command.id);
    expect(finished.state).toBe('exited');
    expect(finished.exitCode).toBe(0);
    expect((await readFile(path.join(project, 'scripts', 'out.txt'), 'utf8')).trim()).toBe('sandboxed');
    // The record carries the fact, not just the pane.
    const row = session.entries().find((entry) => entry.kind === 'command-sandbox');
    expect(row?.say).toContain('sandboxed by `sandbox-exec`');
    expect(row?.data['kind']).toBe('sandbox-exec');
    expect(session.entries().some((entry) => entry.kind === 'command-denied')).toBe(false);
  });

  /**
   * Two lines of defence, and this is where the difference shows: a `~/.ssh` write is refused by
   * name before anything is started, and a write that no rule names is denied by the kernel once
   * it is running. Both leave the file absent; only the second one needs the sandbox.
   */
  it('refuses a write into ~/.ssh by name before it is ever started', async () => {
    const target = path.join(process.env['HOME'] ?? '', '.ssh', 'kepler-sbx.txt');
    const refused = await session.run({ command: `sh -c 'echo x > ${target}'` });
    expect(refused.ok).toBe(false);
    if (refused.ok) throw new Error('unreachable');
    expect(refused.sentence).toContain('holds a credential');
    expect(existsSync(target)).toBe(false);
    // Refused before a profile was even planned: the ask never reached a person.
    expect(kinds()).toEqual(['refusal']);
  });

  it('cannot write to the home folder or /etc, and the kernel denial names the path', async () => {
    const targets = [path.join(process.env['HOME'] ?? '', 'kepler-sandbox-outside.txt'), '/etc/kepler-sandbox-probe.txt'];
    for (const target of targets) {
      const ran = await session.run({ command: `sh -c 'echo x > ${target}'` });
      expect(ran.ok, target).toBe(true);
      if (!ran.ok) throw new Error('unreachable');
      const finished = await session.waitFor(ran.command.id);
      expect(finished.exitCode, target).toBeGreaterThan(0);
      expect(finished.output, target).toMatch(/Operation not permitted|Permission denied|Read-only file system/);
      expect(existsSync(target), `${target} was written`).toBe(false);
      const denied = session.entries().filter((entry) => entry.kind === 'command-denied');
      expect(denied.at(-1)?.say).toContain(target);
    }
    expect(session.entries().filter((entry) => entry.kind === 'command-denied')).toHaveLength(2);
  });

  it('denies a socket when the command did not declare the network, and allows one when it did', async () => {
    const server = net.createServer((socket) => socket.end());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as net.AddressInfo).port;
    const probe = `node -e "const s=require('net').connect(${port},'127.0.0.1');s.on('connect',()=>{console.log('CONNECTED');process.exit(0)});s.on('error',(e)=>{console.log('FAILED '+e.code);process.exit(2)})"`;
    try {
      const closed = await session.run({ command: probe });
      expect(closed.ok).toBe(true);
      if (!closed.ok) throw new Error('unreachable');
      const refused = await session.waitFor(closed.command.id);
      expect(refused.exitCode).toBe(2);
      expect(refused.output).toContain('FAILED');

      const declared = await session.run({ command: probe, network: true });
      expect(declared.ok).toBe(true);
      if (!declared.ok) throw new Error('unreachable');
      expect(declared.command.sandbox.network).toBe(true);
      const allowed = await session.waitFor(declared.command.id);
      expect(allowed.exitCode).toBe(0);
      expect(allowed.output).toContain('CONNECTED');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('still runs the toolchain the project actually uses', async () => {
    const git = await session.run({ command: 'git --version' });
    expect(git.ok).toBe(true);
    if (!git.ok) throw new Error('unreachable');
    expect((await session.waitFor(git.command.id)).exitCode).toBe(0);

    const node = await session.run({ command: 'node -e "console.log(process.version)"' });
    expect(node.ok).toBe(true);
    if (!node.ok) throw new Error('unreachable');
    const out = await session.waitFor(node.command.id);
    expect(out.exitCode).toBe(0);
    expect(out.output).toMatch(/^v\d+/m);
  });
});

describe('a sandbox that does not apply', () => {
  it('runs the command anyway and says so in the record, because a silent fallback is not a boundary', async () => {
    process.env['KEPLER_SANDBOX'] = 'off';
    const ran = await session.run({ command: 'pwd' });
    expect(ran.ok).toBe(true);
    if (!ran.ok) throw new Error('unreachable');
    expect(ran.command.sandbox.kind).toBe('none');
    expect(ran.command.sandbox.note).toContain('KEPLER_SANDBOX=off');
    const finished = await session.waitFor(ran.command.id);
    expect(finished.exitCode).toBe(0);
    const row = session.entries().find((entry) => entry.kind === 'command-sandbox');
    expect(row?.say).toContain('ran with your own permissions');
    expect(row?.data['kind']).toBe('none');
    expect(kinds()).toContain('command-sandbox');
  });
});

function osTemp(): string {
  return path.resolve(tmpdir());
}
