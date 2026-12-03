// @vitest-environment node
/**
 * The agent's MCP tool, through the same call shape every other tool uses.
 *
 * The claim the plan makes is that an MCP call runs "through the same loop that runs read_file" —
 * which means the same `AgentTool` interface: a spec the catalogue lists, and a `call` that returns a
 * value or throws a `ToolRefusal` with a sentence. This drives that interface directly, against the
 * fixture server, with the registry's real approval check in the middle.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { McpRegistry } from '../src/main/mcp/registry.ts';
import { catalogueLine, mcpCallTool } from '../src/main/mcp/tools.ts';
import { ToolRefusal } from '../src/main/operation/tools.ts';
import { MCP_CALL } from '../src/main/ipc/mcp.ts';
import type { McpToolView } from '../src/shared/mcp.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const made: string[] = [];

async function registryWithEcho(): Promise<McpRegistry> {
  const profile = await mkdtemp(path.join(tmpdir(), 'kepler-mcp-tool-'));
  made.push(profile);
  const registry = new McpRegistry({ profile, keychain: async () => ({ code: 44, stdout: '', stderr: '' }), timeoutMs: 15_000 });
  await registry.add({ name: 'Fixture', transport: 'stdio', command: process.execPath, args: [path.join(ROOT, 'fixtures', 'mcp', 'echo-server.mjs')] });
  return registry;
}

afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

const context = { root: null, signal: new AbortController().signal };

describe('mcp_call', () => {
  it('declares one tool on the MCP channel, whatever servers exist', async () => {
    const registry = await registryWithEcho();
    const tool = await mcpCallTool(registry);
    expect(tool.spec.name).toBe('mcp_call');
    expect(tool.spec.channel).toBe(MCP_CALL);
    expect(tool.spec.input.required).toEqual(['tool']);
    expect(tool.spec.description).toContain('No tools are approved yet');
    await registry.close();
  });

  it('lists the approved tools with their schemas once one is approved', async () => {
    const registry = await registryWithEcho();
    registry.approve('fixture', 'echo');
    const tool = await mcpCallTool(registry);
    expect(tool.spec.description).toContain('mcp.fixture.echo');
    expect(tool.spec.description).toContain('Return the text it was given');
    expect(tool.spec.description).toContain('"type":"object"');
    await registry.close();
  });

  it('calls the fixture through the interface and returns its text', async () => {
    const registry = await registryWithEcho();
    registry.approve('fixture', 'echo');
    const tool = await mcpCallTool(registry);
    const answer = await tool.call({ tool: 'mcp.fixture.echo', arguments: '{"text":"through the loop"}' }, context);
    expect(answer).toMatchObject({ tool: 'echo', server: 'fixture', ok: true, text: 'echo: through the loop' });
    await registry.close();
  });

  it('refuses an unapproved tool with the registry’s sentence, as a ToolRefusal', async () => {
    const registry = await registryWithEcho();
    const tool = await mcpCallTool(registry);
    await expect(tool.call({ tool: 'mcp.fixture.echo', arguments: '{"text":"x"}' }, context)).rejects.toBeInstanceOf(ToolRefusal);
    await registry.close();
  });

  it('refuses a bad id and bad JSON in sentences the model can act on', async () => {
    const registry = await registryWithEcho();
    const tool = await mcpCallTool(registry);
    const badId = await tool.call({ tool: 'echo' }, context).catch((error: unknown) => error);
    expect(badId).toBeInstanceOf(ToolRefusal);
    expect((badId as ToolRefusal).message).toContain('mcp.<server>.<tool>');
    const badJson = await tool.call({ tool: 'mcp.fixture.echo', arguments: '{nope}' }, context).catch((error: unknown) => error);
    expect(badJson).toBeInstanceOf(ToolRefusal);
    expect((badJson as ToolRefusal).message).toContain('not valid JSON');
    await registry.close();
  });
});

describe('catalogueLine', () => {
  it('says so when nothing is approved and names each tool otherwise', () => {
    expect(catalogueLine([])).toContain('No tools are approved');
    const view: McpToolView = {
      serverId: 'hub',
      serverName: 'Hub',
      name: 'search',
      id: 'mcp.hub.search',
      title: null,
      description: null,
      inputSchema: { type: 'object' },
      approved: true,
    };
    expect(catalogueLine([view])).toContain('mcp.hub.search: search');
  });
});
