import type { IpcMain } from 'electron';
import type { LadderView, ReleaseGate, SuiteView, TaskSuite } from '../../shared/suite.ts';
import { gateRelease, readLadder } from '../releases/index.ts';
import { listSuites, suiteFromDataset, writeSuite } from '../suites/index.ts';

export const SUITES_LIST = 'kepler:suites:list';

export const SUITE_FROM_DATASET = 'kepler:suites:from-dataset';

export const SUITE_SAVE = 'kepler:suites:save';

export const LADDER_READ = 'kepler:ladder:read';

export const LADDER_GATE = 'kepler:ladder:gate';

export function registerSuiteIpc(ipcMain: IpcMain, userData: string): void {
  ipcMain.handle(SUITES_LIST, () => listSuites(userData));
  ipcMain.handle(SUITE_FROM_DATASET, (_event, root: unknown): Promise<SuiteView> => {
    if (typeof root !== 'string' || root.trim() === '') {
      throw new Error('Kepler needs a dataset folder to write a task suite from');
    }
    return suiteFromDataset({ userData, root });
  });
  ipcMain.handle(SUITE_SAVE, (_event, suite: TaskSuite): Promise<SuiteView> => writeSuite(userData, suite));
  ipcMain.handle(LADDER_READ, (_event, request: { id: string; suiteVersion: string }): Promise<LadderView> =>
    readLadder({ userData, id: String(request.id), suiteVersion: String(request.suiteVersion) }),
  );
  ipcMain.handle(LADDER_GATE, (_event, request: { id: string; suiteVersion: string }): Promise<ReleaseGate> =>
    gateRelease({ userData, id: String(request.id), suiteVersion: String(request.suiteVersion) }),
  );
}
