/**
 * The local profile and the org policy over IPC (K31, M9).
 *
 *   org:read          the open project's `.kepler/org.json`, signed or not, in one line
 *   profile:export    copy Kepler's own records to a folder the person picks; never a key
 *   profile:delete    remove them and Kepler's Keychain items after the typed phrase, then restart
 */
import type { IpcMain } from 'electron';
import path from 'node:path';
import { clearSecrets } from '../keychain/index.ts';
import { readOrgPolicy, type OrgReading } from '../org/index.ts';
import { deleteProfile, exportProfile, type ProfileDeletion, type ProfileExport } from '../profile/index.ts';

export const ORG_READ = 'kepler:org:read';
export const PROFILE_EXPORT = 'kepler:profile:export';
export const PROFILE_DELETE = 'kepler:profile:delete';

export function registerProfileIpc(ipcMain: IpcMain, userData: string): void {
  ipcMain.handle(ORG_READ, async (_event, raw: { root?: unknown }): Promise<OrgReading> =>
    readOrgPolicy(typeof raw?.root === 'string' && path.isAbsolute(raw.root) ? raw.root : null),
  );
  ipcMain.handle(PROFILE_EXPORT, async (event): Promise<ProfileExport | null> => {
    const { dialog, BrowserWindow } = await import('electron');
    const parent = BrowserWindow.fromWebContents(event.sender);
    const options = { title: 'Export your Kepler profile to…', properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] };
    const picked = await (parent === null ? dialog.showOpenDialog(options) : dialog.showOpenDialog(parent, options));
    const into = picked.canceled ? undefined : picked.filePaths[0];
    return into === undefined ? null : exportProfile(userData, into);
  });
  ipcMain.handle(PROFILE_DELETE, async (_event, raw: { confirmation?: unknown }): Promise<ProfileDeletion> => {
    const answer = await deleteProfile(userData, String(raw?.confirmation ?? ''), (service) => clearSecrets(service));
    if (answer.deleted) {
      const { app } = await import('electron');
      setTimeout(() => {
        app.relaunch();
        app.exit(0);
      }, 1500);
    }
    return answer;
  });
}
