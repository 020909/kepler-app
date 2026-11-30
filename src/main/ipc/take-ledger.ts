import type { IpcMain } from 'electron';
import type { Ledger } from '../ai/ledger.ts';
import { readTakeLedger, type TakeLedgerView } from '../take-ledger/index.ts';
import { tool, type AgentTool } from '../operation/tools.ts';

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
export function takeLedgerFor(ledger: Ledger, root: unknown): Promise<TakeLedgerView> {
  const into = typeof root === 'string' ? root : '';
  const verdicts = new Map<number, { readonly value: string; readonly reason: string | null }>();
  if (into.trim() !== '') {
    for (const state of ledger.verdictsFor(into)) {
      if (state.target.kind !== 'episode' || state.current === null) continue;
      verdicts.set(state.target.id, { value: state.current.value, reason: state.current.reason });
    }
  }
  return readTakeLedger({ root: into, verdicts });
}

export function registerTakeLedgerIpc(ipcMain: IpcMain, ledger: Ledger): void {
  ipcMain.handle(TAKE_LEDGER_READ, (_event, root: unknown) => takeLedgerFor(ledger, root));
}

/** The agent's door to the TAKES row in the brief, which is the same count a person reads there. */
export function takeLedgerTools(ledger: Ledger): readonly AgentTool[] {
  return [
    tool({
      name: 'read_take_ledger',
      description:
        'What a dataset\'s takes add up to: how many were kept, rejected or never judged, the rate each channel recorded, and the closed-list codes the rejected ones carry.',
      channel: TAKE_LEDGER_READ,
      surface: 'the TAKES row in the brief',
      properties: { root: { type: 'string', description: 'the dataset folder to count, absolute' } },
      required: ['root'],
      call: async (args) => takeLedgerFor(ledger, String(args['root'])),
      unexpected: (detail) =>
        `cannot count takes in this folder (${detail}). A ledger is read from the dataset's own rows: name the folder holding meta/info.json`,
    }),
  ];
}
