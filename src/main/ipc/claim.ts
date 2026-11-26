import type { ClaimWrite } from '../../shared/claim.ts';
import { fileClaim, type FileClaimRequest } from '../claim/file.ts';
import type { IpcMain } from 'electron';
import { readClaimLedger } from '../claim/index.ts';

export const CLAIMS_READ = 'kepler:claims:read';

export const CLAIM_FILE = 'kepler:claim:file';

export function registerClaimIpc(ipcMain: IpcMain): void {
  ipcMain.handle(CLAIMS_READ, (_event, into: unknown) => readClaimLedger(String(into)));
  // The way in: every pin is a fact about the folder, so a surface names the folder and nothing else.
  ipcMain.handle(CLAIM_FILE, (_event, request: unknown): Promise<ClaimWrite> =>
    fileClaim({ request: request as FileClaimRequest }),
  );
}
