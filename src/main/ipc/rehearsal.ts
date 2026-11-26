import type {IpcMain} from 'electron';
import {admitBundle, registryDirectory} from '../registry/index.ts';
import path from 'node:path';
import {runRehearsal} from '../rehearsal/index.ts';

export const REHEARSAL_RUN = 'kepler:rehearsal:run';

export function registerRehearsalIpc(ipcMain: IpcMain, userData: string): void {
  ipcMain.handle(REHEARSAL_RUN, async () => {
    const folder = path.join(userData, 'rehearsal');
    const result = await runRehearsal({
      folder,
      verifyBundle: async (directory) => {
        const admission = await admitBundle({ into: registryDirectory(userData), bundle: directory, profile: userData });
        return {
          accepted: admission.admitted,
          sentence: admission.reason ?? 'the admission suite refused it with no reason recorded',
        };
      },
    });
    return {
      lines: result.lines,
      sentence: result.verdict.sentence,
      held: result.verdict.broken.length === 0,
      broken: result.verdict.broken.map((one) => ({ number: one.number, sentence: one.sentence })),
      folder: result.folder,
    };
  });
}
