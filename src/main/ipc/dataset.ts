import type {AllocateRequest} from '../../shared/governor.ts';
import type {AuditRequest, ComposeRequest, PairRequest} from '../../shared/bridge.ts';
import type {IpcMain} from 'electron';
import type {Ledger} from '../ai/ledger.ts';

import {readOutcomes} from '../fossil/outcomes.ts';
import {allocateBudget, auditRequest, composeRequest, fossilIndex, openDataset, openFolder, pairRequest} from './helpers.ts';
import { registerQueryIpc } from './query.ts';
import { registerReconstructIpc } from './reconstruct.ts';
import { registerSampleIpc } from './sample.ts';
import {registerVerdictIpc} from './verdict.ts';
import {registerChangeIpc} from './change.ts';
import {registerLaunchReadIpc} from './launch.ts';
import {registerVocabularyIpc} from './vocabulary.ts';
import {registerSyncIpc} from './sync.ts';
import {registerActionsIpc} from './actions.ts';
import {registerLoopIpc} from './loop.ts';

export const DATASET_OPEN = 'kepler:dataset:open';

export const GOVERNOR_ALLOCATE = 'kepler:governor:allocate';

export const FOSSIL_INDEX = 'kepler:fossil:index';

export const CONFIG_COMPOSE = 'kepler:config:compose';

export const DEMO_BEAT = 'kepler:demo:beat';

export const PAIRING_PAIR = 'kepler:pairing:pair';

export const AUDIT_SCAN = 'kepler:audit:scan';

export const DIALOG_OPEN_FOLDER = 'dialog:open-folder';

export const OUTCOMES_READ = 'kepler:outcomes:read';

/**
 * The data layer's own channels, and the groups that hang off it.
 *
 * This one function is what a surface's first call lands in, so it stays the entry point even
 * though the handlers now live beside the things they drive: the query in `query.ts`, the verdict in
 * `verdict.ts`, a change in `change.ts`, the launch reader and the vocabulary join in their own
 * files. Everything below is additive to that.
 */
export function registerDatasetIpc(ipcMain: IpcMain, ledger: Ledger): void {
  ipcMain.handle(DATASET_OPEN, (_event, root: unknown) => openDataset(String(root)));
  ipcMain.handle(GOVERNOR_ALLOCATE, (_event, request: AllocateRequest) => allocateBudget(request));
  ipcMain.handle(FOSSIL_INDEX, (_event, root: unknown) => fossilIndex(String(root)));
  ipcMain.handle(CONFIG_COMPOSE, (_event, request: ComposeRequest) => composeRequest(request));
  ipcMain.handle(OUTCOMES_READ, (_event, root: unknown) => readOutcomes(String(root)));
  ipcMain.handle(PAIRING_PAIR, (_event, request: PairRequest) => pairRequest(request));
  ipcMain.handle(AUDIT_SCAN, (_event, request: AuditRequest) => auditRequest(request));
  ipcMain.handle(DIALOG_OPEN_FOLDER, (event) =>
    openFolder(async () => {
      const { dialog, BrowserWindow } = await import('electron');
      const parent = BrowserWindow.fromWebContents(event.sender);
      const answer = await (parent === null
        ? dialog.showOpenDialog({ properties: ['openDirectory'] })
        : dialog.showOpenDialog(parent, { properties: ['openDirectory'] }));
      return answer.canceled ? null : (answer.filePaths[0] ?? null);
    }),
  );
  // An unknown beat is refused by the renderer, which is where the list lives.
  ipcMain.handle(DEMO_BEAT, (event, name: unknown) => {
    event.sender.send('kepler:demo:apply', String(name));
    return { ok: true };
  });
  registerSampleIpc(ipcMain);
  registerReconstructIpc(ipcMain);
  registerQueryIpc(ipcMain);
  registerVerdictIpc(ipcMain, ledger);
  registerChangeIpc(ipcMain);
  registerLaunchReadIpc(ipcMain);
  registerVocabularyIpc(ipcMain);
  registerSyncIpc(ipcMain);
  registerActionsIpc(ipcMain, ledger);
  registerLoopIpc(ipcMain);
}
