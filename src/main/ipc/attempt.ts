import type {IpcMain} from 'electron';
import type {LaunchPlan} from '../../shared/attempt.ts';
import type {Launcher} from '../launch/index.ts';
import type {TakeSummary} from '../../shared/take.ts';

export const ATTEMPTS_LIST = 'kepler:attempts:list';

export const ATTEMPTS_READ = 'kepler:attempts:read';

export const ATTEMPTS_LAUNCH = 'kepler:attempts:launch';

export const ATTEMPTS_TAKES = 'kepler:attempts:takes';

export function registerAttemptIpc(ipcMain: IpcMain, launcher: Launcher): void {
  ipcMain.handle(ATTEMPTS_LIST, (_event, limit: unknown) => launcher.list(typeof limit === 'number' ? limit : 50));
  ipcMain.handle(ATTEMPTS_READ, (_event, id: unknown) => launcher.read(String(id)));
  ipcMain.handle(ATTEMPTS_LAUNCH, (_event, plan: LaunchPlan) => launcher.submit(plan));
  // The record keeps the last take, so the folder is read as a folder. The frames stay on
  // disk: a surface that counts takes is handed counts, and asks for a file by its path.
  ipcMain.handle(ATTEMPTS_TAKES, async (_event, id: unknown) => {
    const takes = await launcher.takes(String(id));
    return takes.map((take): TakeSummary => ({
      episode: take.episode,
      seed: typeof take.seed === 'number' ? take.seed : null,
      success: typeof take.success === 'boolean' ? take.success : null,
      coverage: typeof take.coverage === 'number' ? take.coverage : null,
      path: take.path,
    }));
  });
}
