/**
 * The MCP channels: the seven calls a settings section makes, and nothing that runs a tool the
 * registry has not authorised.
 *
 * `list` answers with the servers, the preset list and the one sentence the empty state prints. The
 * rest answer with `{ok, value}` or `{ok, refusal}`, so a server that will not start is a sentence
 * under its row rather than a dialog. `call` is reachable from a button and from the agent's
 * `mcp_call` tool through the same function and the same approval check — one door, not two.
 */
import type { IpcMain } from 'electron';
import type { McpCallView, McpResult, McpServerView, McpServerWrite, McpToolView } from '../../shared/mcp.ts';
import { MCP_PRESETS, NO_SERVERS } from '../../shared/mcp.ts';
import type { McpRegistry } from '../mcp/registry.ts';

export const MCP_CALL = 'kepler:mcp:call';
export const MCP_LIST = 'kepler:mcp:list';
export const MCP_SAVE = 'kepler:mcp:save';
export const MCP_REMOVE = 'kepler:mcp:remove';
export const MCP_ENABLE = 'kepler:mcp:enable';
export const MCP_APPROVE = 'kepler:mcp:approve';
export const MCP_TOOLS = 'kepler:mcp:tools';

/** What the settings section reads in one call. */
export interface McpListView {
  readonly servers: readonly McpServerView[];
  readonly sentence: string;
  readonly presets: typeof MCP_PRESETS;
}

export function registerMcpIpc(ipcMain: IpcMain, registry: McpRegistry): void {
  ipcMain.handle(MCP_LIST, async (): Promise<McpListView> => {
    const servers = await registry.list();
    return { servers, sentence: servers.length === 0 ? NO_SERVERS : '', presets: MCP_PRESETS };
  });
  ipcMain.handle(MCP_SAVE, (_event, write: McpServerWrite): Promise<McpResult<McpServerView>> => registry.add(write ?? {}));
  ipcMain.handle(MCP_REMOVE, (_event, request: { id?: string }): Promise<McpResult<{ readonly removed: string }>> => registry.remove(String(request?.id ?? '')));
  ipcMain.handle(MCP_ENABLE, (_event, request: { id?: string; enabled?: boolean }): McpResult<McpServerView> => registry.setEnabled(String(request?.id ?? ''), request?.enabled === true));
  ipcMain.handle(MCP_APPROVE, (_event, request: { id?: string; tool?: string; approved?: boolean }): McpResult<readonly string[]> =>
    registry.approve(String(request?.id ?? ''), String(request?.tool ?? ''), request?.approved !== false),
  );
  ipcMain.handle(MCP_TOOLS, async (_event, request: { id?: string }): Promise<McpResult<readonly McpToolView[]> | { readonly tools: readonly McpToolView[]; readonly refusals: readonly string[] }> => {
    const id = typeof request?.id === 'string' ? request.id.trim() : '';
    if (id !== '') return registry.toolsOf(id);
    return registry.tools();
  });
  ipcMain.handle(MCP_CALL, (_event, request: { id?: string; tool?: string; arguments?: Record<string, unknown> }): Promise<McpResult<McpCallView>> => {
    const args = request?.arguments;
    const safe = typeof args === 'object' && args !== null && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
    return registry.call(String(request?.id ?? ''), String(request?.tool ?? ''), safe);
  });
}

