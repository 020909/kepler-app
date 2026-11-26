import type { IpcMain } from 'electron';
import { readEpisodeStreams, type ReconstructionReadRequest } from '../reconstruct/index.ts';

/**
 * The recording a reconstruction runs on: the commanded and measured columns of one episode.
 *
 * Additive and one verb: the reconstruction's arithmetic runs in the window over the arm model the
 * window draws, and this is the recording it runs on. It reads two columns and interprets neither.
 */
export const RECONSTRUCT_READ = 'kepler:reconstruct:read';

export function registerReconstructIpc(ipcMain: IpcMain): void {
  ipcMain.handle(RECONSTRUCT_READ, (_event, request: ReconstructionReadRequest) => readEpisodeStreams(request ?? { root: '' }));
}
