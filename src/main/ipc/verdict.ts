import type {IpcMain} from 'electron';
import type {Ledger} from '../ai/ledger.ts';
import type {VerdictReadRequest, VerdictRequest} from '../../shared/verdict.ts';
import {verdictRead, verdictRequest} from './helpers.ts';

/** A person's judgement of a number, and the state it left behind. */
export const VERDICT_RECORD = 'kepler:verdict:record';
export const VERDICT_READ = 'kepler:verdict:read';

export function registerVerdictIpc(ipcMain: IpcMain, ledger: Ledger): void {
  ipcMain.handle(VERDICT_RECORD, (_event, request: VerdictRequest) => verdictRequest(request, ledger));
  ipcMain.handle(VERDICT_READ, (_event, request: VerdictReadRequest) => verdictRead(request, ledger));
}
