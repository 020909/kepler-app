import type { IpcMain } from 'electron';
import type { Ledger } from '../ai/ledger.ts';
import { readTakeLedger } from '../take-ledger/index.ts';

/** What one dataset's takes add up to, with the folder's judgements joined on. */
export const TAKE_LEDGER_READ = 'kepler:take-ledger:read';

/**
 * The ledger over one dataset: how many takes it holds, how many a person kept, what the rest were
 * rejected for, and the rate each channel actually recorded at.
 *
 * The counts come from the dataset's own rows and the judgements from the folder's verdict ledger,
 * so a take nobody judged is unjudged rather than counted as kept — the two would be the same
 * number and the opposite fact.
 */
export function registerTakeLedgerIpc(ipcMain: IpcMain, ledger: Ledger): void {
  ipcMain.handle(TAKE_LEDGER_READ, async (_event, root: unknown) => {
    const into = typeof root === 'string' ? root : '';
    const verdicts = new Map<number, { readonly value: string; readonly reason: string | null }>();
    if (into.trim() !== '') {
      for (const state of ledger.verdictsFor(into)) {
        if (state.target.kind !== 'episode' || state.current === null) continue;
        verdicts.set(state.target.id, { value: state.current.value, reason: state.current.reason });
      }
    }
    return readTakeLedger({ root: into, verdicts });
  });
}
