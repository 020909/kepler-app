import type { IpcMain } from 'electron';
import type { TrialReport, TrialRequest } from '../../shared/trial.ts';
import { readTrial } from '../trial/index.ts';

/** The paired trial: two arms over the same states, scored one at a time (spec 2.21). */
export const TRIAL_READ = 'kepler:trial:read';

/**
 * The two arms arrive as the evaluations that scored them, because that is what the record holds:
 * the trial's own interleaved harness is not in this build, and the bookkeeping is read from what is.
 */
export function registerTrialIpc(ipcMain: IpcMain): void {
  ipcMain.handle(TRIAL_READ, (_event, request: TrialRequest): Promise<TrialReport> => readTrial(request));
}
