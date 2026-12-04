/**
 * The recorder's channels: open a session, start a take, keep it, discard it, and read the pane.
 *
 * Every channel answers with the pane's whole state rather than a delta, because the pane is drawn
 * from one object: a start, a keep and a discard all change the take line and the session's totals
 * at once, and a surface that patched them separately could show a count that no recording supports.
 *
 * A discard carries its reason from the closed list. A reason this build does not know is refused by
 * name rather than stored, because the ledger counts those codes and a code nobody knows is a count
 * nobody can act on.
 */
import type { IpcMain } from 'electron';
import { isDiscardReason, DISCARD_REASONS, type DiscardReason } from '../../shared/recorder.ts';
import type { RecorderSession, RecorderAnswer } from '../recorder/session.ts';
import { listSessions, readRecordedSession } from '../recorder/session.ts';
import { TELEOP } from '../recorder/teleop.ts';

export const RECORDER_OPEN = 'kepler:recorder:open';

export const RECORDER_START = 'kepler:recorder:start';

export const RECORDER_KEEP = 'kepler:recorder:keep';

export const RECORDER_DISCARD = 'kepler:recorder:discard';

export const RECORDER_VIEW = 'kepler:recorder:view';

export const RECORDER_SESSIONS = 'kepler:recorder:sessions';
/** K31 (M7): drive the simulated rig by hand. */
export const TELEOP_MODE = 'kepler:teleop:mode';
export const TELEOP_INPUT = 'kepler:teleop:input';

/** One session folder, as the pane lists it: where its table is and what its takes add up to. */
export interface RecordedSessionRow {
  readonly directory: string;
  readonly table: string;
  readonly takes: number;
  readonly kept: number;
  readonly discarded: number;
  readonly incomplete: number;
  readonly discardLine: string;
}

export function registerRecorderIpc(ipcMain: IpcMain, session: RecorderSession, userData: string): void {
  ipcMain.handle(RECORDER_OPEN, () => session.open());
  ipcMain.handle(RECORDER_START, () => session.startTake());
  ipcMain.handle(RECORDER_KEEP, () => session.keep());
  ipcMain.handle(RECORDER_VIEW, () => session.view());
  ipcMain.handle(TELEOP_MODE, (_event, raw: { on?: unknown }) => TELEOP.setMode(raw?.on === true));
  ipcMain.handle(TELEOP_INPUT, (_event, raw: { dx?: unknown; dy?: unknown }) => TELEOP.input(raw?.dx, raw?.dy));
  ipcMain.handle(RECORDER_DISCARD, async (_event, reason: unknown): Promise<RecorderAnswer> => {
    const code: unknown = reason ?? 'operator-discarded';
    if (!isDiscardReason(code)) {
      return {
        ok: false,
        refusal: `"${String(code)}" is not a reason this build knows: a discard is one of ${DISCARD_REASONS.join(', ')}`,
      };
    }
    return session.discard(code as DiscardReason);
  });
  ipcMain.handle(RECORDER_SESSIONS, async (): Promise<readonly RecordedSessionRow[]> => {
    const rows: RecordedSessionRow[] = [];
    for (const directory of await listSessions(userData)) {
      const reading = await readRecordedSession(directory);
      if (reading === null) continue;
      rows.push({
        directory,
        table: reading.table,
        takes: reading.takes.length,
        kept: reading.takes.filter((take) => take.status === 'kept').length,
        discarded: reading.takes.filter((take) => take.status === 'discarded').length,
        incomplete: reading.takes.filter((take) => take.status === 'incomplete').length,
        discardLine: reading.discardLine,
      });
    }
    return rows;
  });
}
