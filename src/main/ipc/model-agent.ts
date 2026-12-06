/**
 * The agent's channels: its status, the provider it points at, the key it uses, and one turn.
 *
 * Two things about the shape are deliberate. The key arrives in an invoke payload and leaves through
 * the key store — never in an arrow key's argv, never in a reply, never in an event. And every answer
 * the pane renders is a value (`AgentStatus`, `AgentTurnResult`), so a refusal is a sentence rather
 * than an exception Electron has wrapped in its own prose.
 */
import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import type { AgentProviderWrite, AgentTurnRequest, ProviderKind } from '../../shared/agent.ts';
import type { AgentService } from '../agent/index.ts';
import { probeOllama, type OllamaProbe } from '../agent/ollama.ts';

export const AGENT_STATUS = 'kepler:agent:status';

export const AGENT_CONFIGURE = 'kepler:agent:configure';

export const AGENT_KEY = 'kepler:agent:key';

export const AGENT_KEY_FORGET = 'kepler:agent:key-forget';

export const AGENT_CLEAR = 'kepler:agent:clear';

export const AGENT_TURN = 'kepler:agent:turn';

/** B4: the one probe behind the Ollama button; it reads tags and never starts a server. */
export const AGENT_OLLAMA = 'kepler:agent:ollama';

export type OllamaAnswer = OllamaProbe;

/** One channel carries every token as it arrives, tagged with the turn it belongs to. */
export const AGENT_DELTA = 'kepler:agent:delta';

export function registerModelAgentIpc(ipcMain: IpcMain, agent: AgentService): void {
  ipcMain.handle(AGENT_STATUS, async () => agent.status());

  ipcMain.handle(AGENT_CONFIGURE, async (_event, write: AgentProviderWrite) => agent.configure(write));

  ipcMain.handle(AGENT_KEY, async (_event, request: { readonly kind: ProviderKind; readonly key: string }) => {
    if (typeof request?.kind !== 'string' || typeof request?.key !== 'string') {
      throw new Error('a key needs a provider and the key itself');
    }
    return agent.saveKey(request.kind, request.key);
  });

  ipcMain.handle(AGENT_KEY_FORGET, async (_event, kind: ProviderKind) => agent.forgetKey(kind));

  ipcMain.handle(AGENT_CLEAR, async () => agent.clear());

  ipcMain.handle(AGENT_OLLAMA, async (): Promise<OllamaProbe> => probeOllama());

  ipcMain.handle(AGENT_TURN, async (event: IpcMainInvokeEvent, request: AgentTurnRequest & { readonly turnId?: string }) => {
    const turnId = typeof request?.turnId === 'string' ? request.turnId : '';
    return agent.turn(request, (delta: string) => {
      if (event.sender.isDestroyed()) return;
      event.sender.send(AGENT_DELTA, { turnId, text: delta });
    });
  });
}
