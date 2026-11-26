import type { Admission, RegistryListing } from '../../shared/registry.ts';
import type { IpcMain } from 'electron';
import { admitBundle, readRegistry, registryDirectory } from '../registry/index.ts';

export const REGISTRY_LIST = 'kepler:registry:list';

export const REGISTRY_ADMIT = 'kepler:registry:admit';

export function registerRegistryIpc(ipcMain: IpcMain, userData: string): void {
  ipcMain.handle(REGISTRY_LIST, (): Promise<RegistryListing> => readRegistry(registryDirectory(userData)));
  ipcMain.handle(REGISTRY_ADMIT, (_event, bundle: unknown): Promise<Admission> => {
    if (typeof bundle !== 'string' || bundle.trim() === '') {
      throw new Error('Kepler needs a bundle folder to admit');
    }
    return admitBundle({ into: registryDirectory(userData), bundle });
  });
}
