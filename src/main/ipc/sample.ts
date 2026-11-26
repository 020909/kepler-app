import type { IpcMain } from 'electron';
import { readDatasetSample, type SampleRequest } from '../sample/index.ts';

/**
 * The sample a dataset holds: its episodes' own initial states, ordered by an evaluation's failures.
 *
 * Additive and one verb: the comparison's panel read a shape from a fixture until now, and a sample
 * nobody read is the thing this row exists to replace.
 */
export const SAMPLE_READ = 'kepler:sample:read';

export function registerSampleIpc(ipcMain: IpcMain): void {
  ipcMain.handle(SAMPLE_READ, (_event, request: SampleRequest) => readDatasetSample(request));
}
