import type {BillRequest} from '../bill/index.ts';
import {priceChange, readChangeDraft, type ChangeDraft, type ChangePrice, type ChangePriceRequest} from '../config/draft.ts';
import type {ComposedChangeRequest} from '../../shared/change.ts';
import type {ExpectationRequest} from '../../shared/expectation.ts';
import type {IpcMain} from 'electron';
import {billRequest, changeRequest, expectationRequest} from './helpers.ts';

/** A change to a config: composed, drafted from a file, and priced. */
export const CHANGE_COMPOSE = 'kepler:change:compose';
export const CHANGE_DRAFT = 'kepler:change:draft';
export const CHANGE_PRICE = 'kepler:change:price';
export const BILL_COMPUTE = 'kepler:bill:compute';
export const EXPECTATION_CHECK = 'kepler:expectation:check';

export function registerChangeIpc(ipcMain: IpcMain): void {
  ipcMain.handle(CHANGE_COMPOSE, (_event, request: ComposedChangeRequest) => changeRequest(request));
  ipcMain.handle(CHANGE_DRAFT, (_event, request: { readonly file?: unknown }): Promise<ChangeDraft> =>
    readChangeDraft(typeof request?.file === 'string' ? request.file : ''),
  );
  ipcMain.handle(CHANGE_PRICE, (_event, request: ChangePriceRequest): Promise<ChangePrice> => priceChange(request));
  ipcMain.handle(BILL_COMPUTE, (_event, request: BillRequest) => billRequest(request));
  ipcMain.handle(EXPECTATION_CHECK, (_event, request: ExpectationRequest) => expectationRequest(request));
}
