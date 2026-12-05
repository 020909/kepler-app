import type { AdoptionScanRequest } from '../../shared/adoption.ts';
import type { IpcMain } from 'electron';
import { scanAdoption } from '../adoption/index.ts';

export const ADOPTION_SCAN = 'kepler:adoption:scan';

export const ADOPTION_PROGRESS = 'kepler:adoption:progress';

export function registerAdoptionIpc(ipcMain: IpcMain, home: string): void {
  ipcMain.handle(ADOPTION_SCAN, async (event, request: AdoptionScanRequest | undefined) => {
    const sender = event.sender as unknown as { isDestroyed?: () => boolean; send?: (channel: string, payload: unknown) => void };
    return scanAdoption(
      // Beta: the app does not read shell history; a tester reads that as their commands being collected.
      { home, repository: request?.repository ?? null, historyLines: 0 },
      (progress) => {
        if (sender.isDestroyed?.() === true) return;
        sender.send?.(ADOPTION_PROGRESS, progress);
      },
    );
  });
}
