import type { ClaimWrite } from '../../shared/claim.ts';
import { fileClaim, type FileClaimRequest } from '../claim/file.ts';
import type { IpcMain } from 'electron';
import { readClaimLedger } from '../claim/index.ts';
import { tool, type AgentTool } from '../operation/tools.ts';

export const CLAIMS_READ = 'kepler:claims:read';

export const CLAIM_FILE = 'kepler:claim:file';

export function registerClaimIpc(ipcMain: IpcMain): void {
  ipcMain.handle(CLAIMS_READ, (_event, into: unknown) => readClaimLedger(String(into)));
  // The way in: every pin is a fact about the folder, so a surface names the folder and nothing else.
  ipcMain.handle(CLAIM_FILE, (_event, request: unknown): Promise<ClaimWrite> =>
    fileClaim({ request: request as FileClaimRequest }),
  );
}

/**
 * The agent's door to the claim ledger, which the brief and the review feed both read.
 *
 * It reads the pins a claim carries, because a claim is the product's published number: a model that
 * can see the seven pins can answer which fact is missing without inventing one.
 */
export function claimTools(): readonly AgentTool[] {
  return [
    tool({
      name: 'read_claims',
      description:
        'Read the claims filed in a folder: each claim\'s id, its value, the seven pins it rests on and its verdicts. A malformed line is refused by name rather than skipped.',
      channel: CLAIMS_READ,
      surface: 'the brief, and the claim card in the review queue',
      properties: { root: { type: 'string', description: 'the folder whose claims to read, absolute' } },
      required: ['root'],
      call: async (args) => readClaimLedger(String(args['root'])),
      unexpected: (detail) => `cannot read claims in this folder (${detail}). A folder with no claims is an empty list, not an error`,
    }),
  ];
}
