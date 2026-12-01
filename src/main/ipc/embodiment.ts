import type { IpcMain } from 'electron';
import { builtinModelsView } from '../embodiment/builtins-view.ts';
import type { BuiltinModelsView } from '../../shared/embodiment-builtins.ts';

export const EMBODIMENT_BUILTINS = 'kepler:embodiment:builtins';

/** The panel's one read: the four models with their counts and unknowns, from a root the main process owns. */
export function registerEmbodimentIpc(ipcMain: IpcMain, root: () => string): void {
  ipcMain.handle(EMBODIMENT_BUILTINS, async (): Promise<BuiltinModelsView> => builtinModelsView(root()));
}
