import type { IpcMain } from 'electron';
import type { IntakeDetection, IntakeProgress, IntakeReport, IntakeRequest } from '../../shared/intake.ts';
import { convertIntake, detectIntake } from '../intake/index.ts';

/** The ladder's first rung: what a foreign folder is, and the files that decided it. */
export const INTAKE_DETECT = 'kepler:intake:detect';
export const INTAKE_CONVERT = 'kepler:intake:convert';
/** The ladder's own steps, as each one starts, on the same channel shape a setup's steps use. */
export const INTAKE_PROGRESS = 'kepler:intake:progress';

/**
 * The intake ladder, registered with every other channel.
 *
 * The detection is its own call because it is the ladder's first rung and the one a person reads
 * before committing to a conversion: what the folder is, and the files that decided it. The
 * conversion reports its steps on `kepler:intake:progress` the way a setup build does, so a card
 * that can show one can show the other.
 */
export function registerIntakeIpc(
  ipcMain: IpcMain,
  userData: string,
  report: (progress: readonly IntakeProgress[]) => void,
): void {
  ipcMain.handle(INTAKE_DETECT, (_event, root: unknown): Promise<IntakeDetection> => detectIntake(String(root)));
  ipcMain.handle(INTAKE_CONVERT, (_event, request: IntakeRequest): Promise<IntakeReport> =>
    convertIntake({ root: String(request?.root), userData, report }),
  );
}
