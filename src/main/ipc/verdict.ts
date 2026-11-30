import type {IpcMain} from 'electron';
import type {Ledger} from '../ai/ledger.ts';
import type {VerdictReadRequest, VerdictRequest} from '../../shared/verdict.ts';
import {verdictRead, verdictRequest} from './helpers.ts';
import { tool, type AgentTool } from '../operation/tools.ts';

/** A person's judgement of a number, and the state it left behind. */
export const VERDICT_RECORD = 'kepler:verdict:record';
export const VERDICT_READ = 'kepler:verdict:read';

export function registerVerdictIpc(ipcMain: IpcMain, ledger: Ledger): void {
  ipcMain.handle(VERDICT_RECORD, (_event, request: VerdictRequest) => verdictRequest(request, ledger));
  ipcMain.handle(VERDICT_READ, (_event, request: VerdictReadRequest) => verdictRead(request, ledger));
}

/**
 * The agent's door to the judgements a folder carries. Read only, deliberately.
 *
 * Recording a verdict is a person's decision and the propose verb already refuses to decide one
 * (`decides-verdict`). An agent that could write a judgement would be able to author the evidence a
 * claim cites, so the catalogue offers the read and not the write, and the write channel stays where
 * it was.
 */
export function verdictTools(ledger: Ledger): readonly AgentTool[] {
  return [
    tool({
      name: 'read_verdicts',
      description:
        'The judgements recorded in a folder, one row per episode with the judgement in force and the history that got there. Read only: judging an episode is the person\'s.',
      channel: VERDICT_READ,
      surface: 'the verdict ring and the review queue',
      properties: { root: { type: 'string', description: 'the folder whose judgements to read, absolute' } },
      required: ['root'],
      call: async (args) => verdictRead({ root: String(args['root']) }, ledger),
      unexpected: (detail) => `cannot read verdicts in this folder (${detail}). A folder nobody judged returns nothing, which is an answer`,
    }),
  ];
}
