import type {AllocateRequest} from '../../shared/governor.ts';
import type {AuditRequest, ComposeRequest, PairRequest} from '../../shared/bridge.ts';
import type {IpcMain} from 'electron';
import type {Ledger} from '../ai/ledger.ts';

import {readOutcomes} from '../fossil/outcomes.ts';
import {allocateBudget, auditRequest, composeRequest, fossilIndex, openDataset, openFolder, pairRequest} from './helpers.ts';
import { registerQueryIpc } from './query.ts';
import { registerReconstructIpc } from './reconstruct.ts';
import { registerSampleIpc } from './sample.ts';
import {registerVerdictIpc} from './verdict.ts';
import {registerChangeIpc} from './change.ts';
import {registerLaunchReadIpc} from './launch.ts';
import {registerVocabularyIpc} from './vocabulary.ts';
import {registerSyncIpc} from './sync.ts';
import {registerActionsIpc} from './actions.ts';
import {registerLoopIpc} from './loop.ts';
import {tool, type AgentTool} from '../operation/tools.ts';

export const DATASET_OPEN = 'kepler:dataset:open';

export const GOVERNOR_ALLOCATE = 'kepler:governor:allocate';

export const FOSSIL_INDEX = 'kepler:fossil:index';

export const CONFIG_COMPOSE = 'kepler:config:compose';

export const DEMO_BEAT = 'kepler:demo:beat';

export const PAIRING_PAIR = 'kepler:pairing:pair';

export const AUDIT_SCAN = 'kepler:audit:scan';

export const DIALOG_OPEN_FOLDER = 'dialog:open-folder';

export const OUTCOMES_READ = 'kepler:outcomes:read';

/**
 * The data layer's own channels, and the groups that hang off it.
 *
 * This one function is what a surface's first call lands in, so it stays the entry point even
 * though the handlers now live beside the things they drive: the query in `query.ts`, the verdict in
 * `verdict.ts`, a change in `change.ts`, the launch reader and the vocabulary join in their own
 * files. Everything below is additive to that.
 */
export function registerDatasetIpc(ipcMain: IpcMain, ledger: Ledger): void {
  ipcMain.handle(DATASET_OPEN, (_event, root: unknown) => openDataset(String(root)));
  ipcMain.handle(GOVERNOR_ALLOCATE, (_event, request: AllocateRequest) => allocateBudget(request));
  ipcMain.handle(FOSSIL_INDEX, (_event, root: unknown) => fossilIndex(String(root)));
  ipcMain.handle(CONFIG_COMPOSE, (_event, request: ComposeRequest) => composeRequest(request));
  ipcMain.handle(OUTCOMES_READ, (_event, root: unknown) => readOutcomes(String(root)));
  ipcMain.handle(PAIRING_PAIR, (_event, request: PairRequest) => pairRequest(request));
  ipcMain.handle(AUDIT_SCAN, (_event, request: AuditRequest) => auditRequest(request));
  ipcMain.handle(DIALOG_OPEN_FOLDER, (event) =>
    openFolder(async () => {
      const { dialog, BrowserWindow } = await import('electron');
      const parent = BrowserWindow.fromWebContents(event.sender);
      const answer = await (parent === null
        ? dialog.showOpenDialog({ properties: ['openDirectory'] })
        : dialog.showOpenDialog(parent, { properties: ['openDirectory'] }));
      return answer.canceled ? null : (answer.filePaths[0] ?? null);
    }),
  );
  // An unknown beat is refused by the renderer, which is where the list lives.
  ipcMain.handle(DEMO_BEAT, (event, name: unknown) => {
    event.sender.send('kepler:demo:apply', String(name));
    return { ok: true };
  });
  registerSampleIpc(ipcMain);
  registerReconstructIpc(ipcMain);
  registerQueryIpc(ipcMain);
  registerVerdictIpc(ipcMain, ledger);
  registerChangeIpc(ipcMain);
  registerLaunchReadIpc(ipcMain);
  registerVocabularyIpc(ipcMain);
  registerSyncIpc(ipcMain);
  registerActionsIpc(ipcMain, ledger);
  registerLoopIpc(ipcMain);
}

/**
 * The agent's doors onto the data layer, each one a control that already exists.
 *
 * These four are the reads a person performs by opening a folder: the picker opens the dataset, the
 * brief's Success column is the outcomes read, the audit strip is the scan, and the iteration strip
 * is the history. Nothing here writes, and nothing here opens a door the toolbar does not have.
 */
export function datasetTools(): readonly AgentTool[] {
  const audit = tool({
    name: 'scan_audit',
    description:
      'Scan a dataset\'s frames and return the flags it found, each naming its episode, its frame and the numbers it came from. Episodes left unscanned are reported as not scanned, never as clean.',
    channel: AUDIT_SCAN,
    surface: 'the audit strip on the Evaluate station',
    properties: {
      root: { type: 'string', description: 'the dataset folder to scan, absolute' },
      episodes: { type: 'number', description: 'how many episodes to scan; omit to use the default budget' },
    },
    required: ['root'],
    call: async (args) => {
      const episodes = typeof args['episodes'] === 'number' ? args['episodes'] : undefined;
      return auditRequest(episodes === undefined ? { root: String(args['root']) } : { root: String(args['root']), episodes });
    },
    unexpected: (detail) =>
      `cannot scan this folder: it holds no frames to read (${detail}). Name the dataset root — the folder holding meta/ and data/ — and scan again`,
  });

  return [
    tool({
      name: 'open_dataset',
      description:
        'Read a LeRobot dataset folder into the episode table: every episode, its length, its task and the videos it names. This is the read every other dataset tool is built on.',
      channel: DATASET_OPEN,
      surface: 'Cmd O, the folder a person picks from the platform dialog',
      properties: { root: { type: 'string', description: 'the dataset folder to open, absolute' } },
      required: ['root'],
      call: async (args) => openDataset(String(args['root'])),
      unexpected: (detail) =>
        `cannot open this as a dataset: it holds no take table (${detail}). Name the folder that holds meta/info.json, not the repository around it`,
    }),
    tool({
      name: 'read_outcomes',
      description:
        'Every evaluation\'s per-episode outcome in the folder, which is what the Success column is joined from. An episode nothing measured is null rather than false.',
      channel: OUTCOMES_READ,
      surface: 'the episode table\'s Success column',
      properties: { root: { type: 'string', description: 'the folder whose evaluations to read, absolute' } },
      required: ['root'],
      call: async (args) => readOutcomes(String(args['root'])),
      unexpected: (detail) =>
        `cannot read outcomes here: this folder holds no evaluation to join (${detail}). Open the folder a run wrote its results into`,
    }),
    tool({
      name: 'read_attempt_history',
      description:
        'The lab\'s own history: every attempt and evaluation under a folder, parsed into the index the iteration strip draws from.',
      channel: FOSSIL_INDEX,
      surface: 'the iteration strip above every station',
      properties: { root: { type: 'string', description: 'the folder to read history from, absolute' } },
      required: ['root'],
      call: async (args) => fossilIndex(String(args['root'])),
      unexpected: (detail) =>
        `cannot read history from this folder (${detail}). Name the lab folder that holds the run outputs, or the repository they were trained in`,
    }),
    audit,
  ];
}
