import { BASE_CANDIDATES, buildEnvironment, environmentAt, findBase, usableEnvironment } from '../env/index.ts';
import type { EnvProgress, EnvStatus } from '../../shared/environment.ts';
import type { IpcMain } from 'electron';

export const ENV_STATUS = 'kepler:env:status';

export const ENV_BUILD = 'kepler:env:build';

export const ENV_PROGRESS = 'kepler:env:progress';

export function registerEnvIpc(
  ipcMain: IpcMain,
  root: string,
  configured: () => string | null,
  report: (progress: EnvProgress) => void,
): void {
  ipcMain.handle(ENV_STATUS, async (): Promise<EnvStatus> => ({
    python: await usableEnvironment(root),
    folder: environmentAt(root).folder,
  }));

  ipcMain.handle(ENV_BUILD, async (): Promise<EnvStatus> => {
    const given = configured();
    /** A configured interpreter is used as given; otherwise one is chosen by asking its version. */
    const base = given === null ? (await findBase(BASE_CANDIDATES)).base : given;
    const python = await buildEnvironment({ root, base }, report);
    return { python, folder: environmentAt(root).folder };
  });
}
