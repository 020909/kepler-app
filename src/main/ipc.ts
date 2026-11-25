import type { IpcMain } from 'electron';
import type { AuditRequest, ComposeRequest, PairRequest } from '../shared/bridge.ts';
import type { AuditReport } from '../shared/audit.ts';
import type { ComposedConfig } from '../shared/config.ts';
import type { AllocateRequest, BudgetReport } from '../shared/governor.ts';
import type { DatasetIndex } from '../shared/lerobot.ts';
import type { FossilIndexView } from '../shared/fossil.ts';
import type { PairingReport } from '../shared/pairing.ts';
import { auditDataset } from './audit/index.ts';
import { ingestFossils } from './fossil/index.ts';
import { composeConfig } from './config/index.ts';
import { allocate } from './governor/index.ts';
import { pairEvaluations } from './pairing/index.ts';
import { readDatasetIndex } from './lerobot/index.ts';

export const DATASET_OPEN = 'kepler:dataset:open';
export const GOVERNOR_ALLOCATE = 'kepler:governor:allocate';
export const FOSSIL_INDEX = 'kepler:fossil:index';
export const CONFIG_COMPOSE = 'kepler:config:compose';
/** The demo channel (E1): one call that puts the application into a beat's state. */
export const DEMO_BEAT = 'kepler:demo:beat';
export const PAIRING_PAIR = 'kepler:pairing:pair';
export const AUDIT_SCAN = 'kepler:audit:scan';

/**
 * The seam the episode table reads through. The renderer never touches the file
 * system; it hands a path over and gets back an index in which every number was
 * computed from the dataset rather than trusted from its own summary.
 */
export async function openDataset(root: string): Promise<DatasetIndex> {
  if (typeof root !== 'string' || root.trim() === '') {
    throw new Error('Kepler needs a folder to open');
  }
  return readDatasetIndex(root);
}

/**
 * The wall asks the machine what it can decode, one call per layout or scrub. The
 * arithmetic is stateless: the request carries each tile's source size, rate and
 * when it was last scrubbed, and the answer names every tile that was demoted or
 * refused rather than silently rendering fewer pixels.
 */
export function allocateBudget(request: AllocateRequest): BudgetReport {
  const tiles = Array.isArray(request.tiles) ? request.tiles : [];
  return allocate(tiles, request.requestFull ? { requestFull: request.requestFull } : {});
}

/**
 * The fossil index as the stations read it: the attempts and evaluations the
 * walk found, which files carried them and their hashes, and every note about
 * what did not parse. The renderer parses no config and recomputes no statistic;
 * it reads this and renders it.
 */
export async function fossilIndex(root: string): Promise<FossilIndexView> {
  if (typeof root !== 'string' || root.trim() === '') {
    throw new Error('Kepler needs a folder to read history from');
  }
  const result = await ingestFossils({ root });
  return {
    root: result.root,
    indexFile: result.indexFile,
    attempts: result.attempts,
    evaluations: result.evaluations,
    files: result.files,
    notes: result.notes,
    totals: result.totals,
  };
}

/**
 * The Code station's one call. The renderer supplies the file, the arguments the
 * launch will use and the environment, and gets back every leaf with its provenance
 * plus every `_target_` with its definition site. It derives none of it itself.
 */
export async function composeRequest(request: ComposeRequest): Promise<ComposedConfig> {
  if (typeof request?.file !== 'string' || request.file.trim() === '') {
    throw new Error('Kepler needs a config file to compose');
  }
  return composeConfig({
    file: request.file,
    ...(request.cli ? { cli: request.cli } : {}),
    ...(request.env ? { env: request.env } : {}),
    ...(request.roots ? { roots: request.roots } : {}),
  });
}

/**
 * The comparison view's one call. It takes the index file the fossil view already returned,
 * or the folder it came from, and answers with the paired audit or a refusal that carries
 * its reason — never with a comparison of two disjoint samples.
 */
export async function pairRequest(request: PairRequest): Promise<PairingReport> {
  const candidateId = Number(request?.candidateId);
  const baselineId = Number(request?.baselineId);
  if (!Number.isFinite(candidateId) || !Number.isFinite(baselineId)) {
    throw new Error('Kepler needs two evaluations to compare');
  }

  let indexFile = request.indexFile;
  if (!indexFile) {
    if (typeof request.root !== 'string' || request.root.trim() === '') {
      throw new Error('Kepler needs the index file or the folder the evaluations came from');
    }
    indexFile = (await ingestFossils({ root: request.root })).indexFile;
  }

  return pairEvaluations({
    indexFile,
    candidateId,
    baselineId,
    ...(Number.isFinite(request.confidence) ? { confidence: request.confidence as number } : {}),
  });
}

/**
 * The audit beat's one call. The renderer sends the folder it has open and gets back the
 * scan of that folder's frames — the same report shape the surface renders, computed from
 * the files rather than supplied by the beat.
 */
export async function auditRequest(request: AuditRequest): Promise<AuditReport> {
  if (typeof request?.root !== 'string' || request.root.trim() === '') {
    throw new Error('Kepler needs a dataset folder to audit');
  }
  return auditDataset({
    root: request.root,
    ...(Number.isFinite(request.episodes) ? { episodes: request.episodes as number } : {}),
    ...(Number.isFinite(request.budgetMs) ? { budgetMs: request.budgetMs as number } : {}),
  });
}

export function registerDatasetIpc(ipcMain: IpcMain): void {
  ipcMain.handle(DATASET_OPEN, (_event, root: unknown) => openDataset(String(root)));
  ipcMain.handle(GOVERNOR_ALLOCATE, (_event, request: AllocateRequest) => allocateBudget(request));
  ipcMain.handle(FOSSIL_INDEX, (_event, root: unknown) => fossilIndex(String(root)));
  ipcMain.handle(CONFIG_COMPOSE, (_event, request: ComposeRequest) => composeRequest(request));
  ipcMain.handle(PAIRING_PAIR, (_event, request: PairRequest) => pairRequest(request));
  ipcMain.handle(AUDIT_SCAN, (_event, request: AuditRequest) => auditRequest(request));
  // An unknown beat is refused by the renderer, which is where the list lives.
  ipcMain.handle(DEMO_BEAT, (event, name: unknown) => {
    event.sender.send('kepler:demo:apply', String(name));
    return { ok: true };
  });
}
