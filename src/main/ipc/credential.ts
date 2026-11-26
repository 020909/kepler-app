import { credentialStatus, forgetInKeychain, storeInKeychain, type CredentialStatus } from '../credentials/index.ts';
import type { IpcMain } from 'electron';

export const CRED_STATUS = 'kepler:cred:status';

export const CRED_SAVE = 'kepler:cred:save';

export const CRED_FORGET = 'kepler:cred:forget';

export const CRED_OPEN = 'kepler:cred:open';

export function registerCredentialIpc(ipcMain: IpcMain): void {
  ipcMain.handle(CRED_STATUS, async (): Promise<CredentialStatus> => credentialStatus());

  ipcMain.handle(CRED_SAVE, async (_event, request: { readonly username: string; readonly key: string }): Promise<CredentialStatus> => {
    if (typeof request?.username !== 'string' || typeof request?.key !== 'string') {
      throw new Error('a Kaggle credential needs a username and a key');
    }
    await storeInKeychain({ username: request.username.trim(), key: request.key.trim() });
    return credentialStatus();
  });

  ipcMain.handle(CRED_FORGET, async (): Promise<CredentialStatus> => {
    await forgetInKeychain();
    return credentialStatus();
  });
}
