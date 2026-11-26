import type { IpcMain } from 'electron';
import type { ArtefactPairRequest, DivergenceReport } from '../../shared/events.ts';
import { readDivergence } from '../events/ledger.ts';

/** The divergence ledger: two artefacts, aligned on event rather than on the clock (spec 2.14). */
export const EVENTS_READ = 'kepler:events:read';

/**
 * The pair arrives as episode indices into the folder that is open, because that is what the record
 * holds: two episodes are two artefacts, and the alignment is computed by the same code a test reads.
 */
export function registerEventsIpc(ipcMain: IpcMain): void {
  ipcMain.handle(EVENTS_READ, (_event, request: ArtefactPairRequest): Promise<DivergenceReport> => readDivergence(request));
}
