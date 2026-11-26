import type { Admission, PinAnswer, RegistryListing } from '../../shared/registry.ts';
import type { IpcMain } from 'electron';
import { admitBundle, pinAdmittedKey, readRegistry, registryDirectory } from '../registry/index.ts';

export const REGISTRY_LIST = 'kepler:registry:list';

export const REGISTRY_ADMIT = 'kepler:registry:admit';

export const REGISTRY_PIN = 'kepler:registry:pin';

export function registerRegistryIpc(ipcMain: IpcMain, userData: string): void {
  ipcMain.handle(REGISTRY_LIST, (): Promise<RegistryListing> =>
    readRegistry(registryDirectory(userData), { profile: userData }),
  );
  ipcMain.handle(REGISTRY_ADMIT, (_event, bundle: unknown): Promise<Admission> => {
    if (typeof bundle !== 'string' || bundle.trim() === '') {
      throw new Error('Kepler needs a bundle folder to admit');
    }
    return admitBundle({ into: registryDirectory(userData), bundle, profile: userData });
  });
  ipcMain.handle(REGISTRY_PIN, (_event, address: unknown): Promise<PinAnswer> => {
    if (typeof address !== 'string' || address.trim() === '') {
      throw new Error('Kepler needs an entry address to pin a key for');
    }
    return pinAdmittedKey({ into: registryDirectory(userData), userData, address });
  });
}
