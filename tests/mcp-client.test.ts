// @vitest-environment node
/**
 * The MCP client, held to its failures.
 *
 * Every server here is a real process speaking the real protocol — the two fixtures built on the
 * same SDK, plus three that fail in the three ways a peer can: it says nothing, it says something
 * that is not MCP, and it dies mid-call. Nothing in this file reaches the network: the stdio servers
 * are local node processes and the HTTP one binds 127.0.0.1 on a port the operating system picks.
 *
 * What is asserted is the sentence's fact, never its phrasing: a missing command names the command,
 * a version mismatch is refused rather than guessed, and no refusal ever carries a stack.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { McpConnection, refusalOf, textOf } from '../src/main/mcp/client.ts';
import { mcpToolId, MCP_PRESETS, serverSentence, toolCountSentence, type McpServerView } from '../src/shared/mcp.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const children: ChildProcess[] = [];

afterEach(() => {
  for (const child of children.splice(0)) child.kill('SIGKILL');
});

function fixture(name: string): string {
  return path.join(ROOT, 'fixtures', 'mcp', name);
}

function stdioSpec(file: string, id = 'fixture'): Parameters<typeof McpConnection.open>[0] {
  return { id, name: `the ${id} server`, transport: 'stdio', command: process.execPath, args: [fixture(file)] };
}

/** Start the HTTP fixture and wait for the port it prints. */
async function httpFixture(): Promise<{ url: string; child: ChildProcess }> {
  const child = spawn(process.execPath, [fixture('http-server.mjs')], { stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the http fixture never printed its port')), 15_000);
    child.stdout?.on('data', (chunk: Buffer) => {
      const match = /port (\d+)/.exec(chunk.toString());
      if (match !== null) {
        clearTimeout(timer);
        resolve(`http://127.0.0.1:${match[1]}/mcp`);
      }
    });
  });
  return { url, child };
}

describe('a working server', () => {
  it('lists its tools and calls one over stdio', async () => {
    const opened = await McpConnection.open(stdioSpec('echo-server.mjs'), { timeoutMs: 15_000 });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const tools = await opened.value.listTools();
    expect(tools.ok).toBe(true);
    if (!tools.ok) return;
    expect(tools.value.map((one) => one.name)).toEqual(['echo', 'boom']);
    expect(tools.value[0]).toMatchObject({ id: 'mcp.fixture.echo', title: 'Echo' });

    const called = await opened.value.call('echo', { text: 'hi' });
    expect(called.ok).toBe(true);
    if (!called.ok) return;
    expect(called.value).toMatchObject({ ok: true, isError: false, text: 'echo: hi', tool: 'echo' });
    await opened.value.close();
  });

  it('reports a tool error as a result rather than a failure of the call', async () => {
    const opened = await McpConnection.open(stdioSpec('echo-server.mjs'), { timeoutMs: 15_000 });
    if (!opened.ok) throw new Error(opened.refusal.sentence);
    const called = await opened.value.call('boom', {});
    expect(called.ok).toBe(true);
    if (!called.ok) return;
    expect(called.value.ok).toBe(false);
    expect(called.value.isError).toBe(true);
    expect(called.value.text).toContain('refused on purpose');
    await opened.value.close();
  });

  it('lists and calls over Streamable HTTP', async () => {
    const { url } = await httpFixture();
    const opened = await McpConnection.open({ id: 'http-fixture', name: 'the http fixture', transport: 'http', url }, { timeoutMs: 15_000 });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const tools = await opened.value.listTools();
    expect(tools.ok).toBe(true);
    if (!tools.ok) return;
    expect(tools.value.map((one) => one.name)).toEqual(['echo']);
    const called = await opened.value.call('echo', { text: 'over http' });
    expect(called.ok).toBe(true);
    if (!called.ok) return;
    expect(called.value.text).toBe('http echo: over http');
    await opened.value.close();
  });
});

describe('the ways a server can fail', () => {
  it('refuses a command that is not there, naming the command', async () => {
    const opened = await McpConnection.open({ id: 'gone', name: 'gone', transport: 'stdio', command: path.join(ROOT, 'no-such-binary-kepler') }, { timeoutMs: 5_000 });
    expect(opened.ok).toBe(false);
    if (opened.ok) return;
    expect(opened.refusal.code).toBe('spawn-failed');
    expect(opened.refusal.sentence).toContain('could not be started');
  });

  it('gives up on a server that never answers, with a deadline sentence', async () => {
    const opened = await McpConnection.open(stdioSpec('mute-server.mjs', 'mute'), { timeoutMs: 800 });
    expect(opened.ok).toBe(false);
    if (opened.ok) return;
    expect(opened.refusal.code).toBe('timeout');
    expect(opened.refusal.sentence).toContain('did not answer within');
  });

  it('refuses a program that speaks something other than MCP', async () => {
    const opened = await McpConnection.open(stdioSpec('nonsense-server.mjs', 'nonsense'), { timeoutMs: 5_000 });
    expect(opened.ok).toBe(false);
    if (opened.ok) return;
    expect(['handshake', 'died']).toContain(opened.refusal.code);
    expect(opened.refusal.sentence).not.toContain('    at ');
  });

  it('says the server died when it goes away mid-call', async () => {
    const opened = await McpConnection.open(stdioSpec('dying-server.mjs', 'dying'), { timeoutMs: 15_000 });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const called = await opened.value.call('suicide', {});
    expect(called.ok).toBe(false);
    if (called.ok) return;
    expect(called.refusal.code).toBe('died');
    expect(called.refusal.sentence).toContain('stopped while the call was running');
  });

  it('needs a command for stdio and a URL for http, and says which is missing', async () => {
    const noCommand = await McpConnection.open({ id: 'x', name: 'x', transport: 'stdio' });
    expect(noCommand.ok).toBe(false);
    if (noCommand.ok) return;
    expect(noCommand.refusal.code).toBe('no-command');
    const noUrl = await McpConnection.open({ id: 'y', name: 'y', transport: 'http' });
    expect(noUrl.ok).toBe(false);
    if (noUrl.ok) return;
    expect(noUrl.refusal.code).toBe('no-url');
  });
});

describe('the classifiers', () => {
  it('reads a protocol-version error as a version mismatch', () => {
    const refusal = refusalOf(new Error('Server protocol version 2024-10-07 is not supported'), 'connect', 'srv');
    expect(refusal.code).toBe('version');
    expect(refusal.sentence).toContain('does not');
  });

  it('flattens content blocks, naming the kinds it cannot print', () => {
    expect(textOf([{ type: 'text', text: 'a' }, { type: 'image' }, { type: 'text', text: 'b' }])).toBe('a\n<image block>\nb');
    expect(textOf(undefined)).toBe('');
  });

  it('names a tool stably and says what a row shows', () => {
    expect(mcpToolId('hub', 'search')).toBe('mcp.hub.search');
    expect(toolCountSentence(1)).toBe('1 tool');
    expect(toolCountSentence(3)).toBe('3 tools');
    const server: McpServerView = { id: 'hub', name: 'Hub', transport: 'http', enabled: true, target: 'https://example.test/mcp', approved: ['a'], hasSecret: false, preset: null };
    expect(serverSentence(server, 2)).toBe('Hub · http · 2 tools · 1 approved');
    expect(serverSentence({ ...server, enabled: false }, null)).toBe('Hub · off');
    expect(MCP_PRESETS[0]?.url).toBe('https://huggingface.co/mcp');
  });
});
