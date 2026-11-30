/**
 * The channels the pane uses. Seven calls and one event stream, and no channel that writes a file
 * directly: a write is an `accept` of a proposal the person just read, and a command is an `answer`
 * to an ask that was already shown.
 */
import type { IpcMain } from 'electron';
import type { ApprovalRule, CodeAnswer, CodePaneState, CodeProposal, CodeProposeResult, CodeRefusal } from '../../shared/code.ts';
import type { CodeHost } from './host.ts';

export const AGENT_STATE = 'kepler:agent:state';

export const AGENT_ACCEPT = 'kepler:agent:accept';

export const AGENT_REJECT = 'kepler:agent:reject';

export const AGENT_EDIT = 'kepler:agent:edit';

export const AGENT_UNDO = 'kepler:agent:undo';

export const AGENT_ANSWER = 'kepler:agent:answer';

export const AGENT_CANCEL = 'kepler:agent:cancel';

export const AGENT_RULES = 'kepler:agent:rules';

/** The one channel main writes to, for a proposal, a command's state and its output as it lands. */
export const AGENT_EVENT = 'kepler:agent:event';

export function registerAgentIpc(ipcMain: IpcMain, host: CodeHost): void {
  ipcMain.handle(AGENT_STATE, (_event, root: unknown) => host.state(String(root)));
  ipcMain.handle(AGENT_ACCEPT, (_event, request: { root: string; id: string }) => host.accept(request.root, request.id));
  ipcMain.handle(AGENT_REJECT, (_event, request: { root: string; id: string; reason: string }) =>
    host.reject(request.root, request.id, request.reason),
  );
  ipcMain.handle(AGENT_EDIT, (_event, request: { root: string; id: string; content: string }) =>
    host.edit(request.root, request.id, request.content),
  );
  ipcMain.handle(AGENT_UNDO, (_event, request: { root: string }) => host.undo(request.root));
  ipcMain.handle(AGENT_ANSWER, (_event, request: { id: string; answer: CodeAnswer }) => host.answer(request.id, request.answer));
  ipcMain.handle(AGENT_CANCEL, (_event, request: { root: string; id: string }) => host.cancel(request.root, request.id));
  /**
   * The rule list: read with no argument, replaced with one. It is the only place a person changes
   * what may run unattended, so it answers with the list it actually holds rather than an echo.
   */
  ipcMain.handle(AGENT_RULES, (_event, request: { rules?: readonly ApprovalRule[] } | undefined) => {
    if (request !== undefined && Array.isArray(request.rules)) return { rules: host.setRules(request.rules) };
    return { rules: host.rules };
  });
}

export type { CodePaneState, CodeProposal, CodeProposeResult, CodeRefusal };
