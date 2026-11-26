import {ACTIONS} from '../actions/index.ts';
import type {ActionContext} from '../actions/index.ts';
import type {IpcMain} from 'electron';
import type {Ledger} from '../ai/ledger.ts';
import type {WorkspaceActionId} from '../../shared/actions.ts';
import {actionsPerform, actionsPreview} from './helpers.ts';

/** The AI floor's three calls: what it can do, what it would do, and doing it. */
export const ACTIONS_LIST = 'kepler:actions:list';
export const ACTIONS_PREVIEW = 'kepler:actions:preview';
export const ACTIONS_PERFORM = 'kepler:actions:perform';

export function registerActionsIpc(ipcMain: IpcMain, ledger: Ledger): void {
  ipcMain.handle(ACTIONS_LIST, () => ACTIONS);
  ipcMain.handle(ACTIONS_PREVIEW, (_event, id: WorkspaceActionId, context: Omit<ActionContext, 'dryRun'>) =>
    actionsPreview(id, context, ledger),
  );
  ipcMain.handle(ACTIONS_PERFORM, (_event, id: WorkspaceActionId, context: Omit<ActionContext, 'dryRun'>) =>
    actionsPerform(id, context, ledger),
  );
}
