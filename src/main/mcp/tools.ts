/**
 * The agent's way into MCP: one tool, and the approved list written into its description.
 *
 * The tool surface here is typed — an argument is a string, a number or a boolean — and an MCP
 * server's schema is arbitrary JSON. Rather than widen the catalogue's type for every server or
 * silently drop a schema the model needs, this presents the one tool that can carry any of them:
 * `mcp_call` takes a stable tool id and a JSON object of arguments, and its description lists the
 * tools a person approved, each with the schema the server published. The model therefore knows what
 * exists and what shape its arguments take, and the catalogue stays a list of tools a person can
 * reach from a button.
 *
 * The id is the registry's own — `mcp.<server>.<tool>` — so a call recorded in the transcript names
 * the same thing the Integrations row and the server's documentation name.
 */
import { tool, ToolRefusal, type AgentTool } from '../operation/tools.ts';
import type { McpToolView } from '../../shared/mcp.ts';
import type { McpRegistry } from './registry.ts';
import { MCP_CALL } from '../ipc/mcp.ts';

/** How many characters of a tool's schema the description may carry before it is cut. */
const SCHEMA_BUDGET = 1_400;

/** The approved tools, as the one line each that a description can hold. */
export function catalogueLine(views: readonly McpToolView[]): string {
  if (views.length === 0) {
    return 'No tools are approved yet: a person approves them in Integrations, one tool at a time.';
  }
  return views
    .map((one) => {
      const schema = JSON.stringify(one.inputSchema ?? {}).slice(0, SCHEMA_BUDGET);
      const purpose = one.description === null || one.description.trim() === '' ? one.title ?? one.name : one.description.trim();
      return `- ${one.id}: ${purpose} · arguments ${schema}`;
    })
    .join('\n');
}

/**
 * The tool, built from the registry as it stands.
 *
 * It is rebuilt for every catalogue read so a tool approved a minute ago is callable in the next
 * run; the alternative — a list fixed at launch — would make a person restart the application to
 * use a checkbox they just ticked.
 */
export async function mcpCallTool(registry: McpRegistry): Promise<AgentTool> {
  const listed = await registry.tools();
  const approved = listed.tools.filter((one) => one.approved);
  const refused = listed.refusals.length === 0 ? '' : `\nServers that could not be listed: ${listed.refusals.join(' ')}`;
  return tool({
    name: 'mcp_call',
    description: `Call a tool on an MCP server this person approved. Use the id exactly as listed.\n${catalogueLine(approved)}${refused}`,
    channel: MCP_CALL,
    surface: 'the agent pane, after the tool is approved in Integrations',
    properties: {
      tool: { type: 'string', description: 'The stable tool id from the list, for example mcp.hugging-face.search_models' },
      arguments: { type: 'string', description: 'A JSON object of the arguments the tool’s schema asks for, for example {"query":"so101"}. Omit when the tool takes none.' },
    },
    required: ['tool'],
    call: async (args) => {
      const id = String(args['tool'] ?? '').trim();
      const parts = id.split('.');
      if (parts.length < 3 || parts[0] !== 'mcp') {
        throw new ToolRefusal(`\`${id}\` is not an MCP tool id; an id looks like mcp.<server>.<tool>, and the approved ones are:\n${catalogueLine(approved)}`);
      }
      const serverId = parts[1]!;
      const toolName = parts.slice(2).join('.');
      let parsed: Record<string, unknown> = {};
      const raw = args['arguments'];
      if (typeof raw === 'string' && raw.trim() !== '') {
        try {
          const decoded = JSON.parse(raw) as unknown;
          if (typeof decoded !== 'object' || decoded === null || Array.isArray(decoded)) {
            throw new ToolRefusal('the `arguments` field is a JSON object; a list or a bare value is not one.');
          }
          parsed = decoded as Record<string, unknown>;
        } catch (error) {
          if (error instanceof ToolRefusal) throw error;
          throw new ToolRefusal(`the \`arguments\` field is not valid JSON: ${error instanceof Error ? error.message : 'it could not be parsed'}. Send an object, for example {"query":"so101"}.`);
        }
      }
      const called = await registry.call(serverId, toolName, parsed);
      if (!called.ok) throw new ToolRefusal(called.refusal.sentence);
      return {
        tool: called.value.tool,
        server: called.value.serverId,
        ok: called.value.ok,
        text: called.value.text,
      };
    },
    unexpected: (detail) => `the MCP call did not finish: ${detail}`,
  });
}
