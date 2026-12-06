import { isLerobotV2, readLerobotV2 } from '../data/lerobot-v2.ts';
import { recordingIndex } from '../data/recordings.ts';
import { notADatasetSentence } from '../data/not-a-dataset.ts';
import { isZarrDataset, readZarrDataset } from '../data/zarr.ts';
import path from 'node:path';
import { existsSync } from 'node:fs';
import type {ActionContext} from '../actions/index.ts';
import type {ActionPreview, ActionReceipt, WorkspaceActionId} from '../../shared/actions.ts';
import type {AllocateRequest, BudgetReport} from '../../shared/governor.ts';
import type {AuditReport} from '../../shared/audit.ts';
import type {AuditRequest, ComposeRequest, PairRequest} from '../../shared/bridge.ts';
import type {Bill} from '../../shared/bill.ts';
import type {BillRequest} from '../bill/index.ts';
import {CLAIM_VERDICT_REASONS, isClaimVerdictReason, isVerdictReason, isVerdictValue} from '../../shared/verdict.ts';
import type {ComposedChange, ComposedChangeRequest} from '../../shared/change.ts';
import type {ComposedConfig} from '../../shared/config.ts';
import type {DatasetIndex} from '../../shared/lerobot.ts';
import type {ExpectationAnswer, ExpectationRequest} from '../../shared/expectation.ts';
import type {FossilIndexView} from '../../shared/fossil.ts';
import type {Ledger} from '../ai/ledger.ts';
import type {LoopResult, RecomputeRequest} from '../../shared/loop.ts';
import type {PairingReport} from '../../shared/pairing.ts';
import type {Verdict, VerdictReadRequest, VerdictRequest, VerdictState} from '../../shared/verdict.ts';
import {allocate} from '../governor/index.ts';
import {auditDataset} from '../audit/index.ts';
import {checkExpectation} from '../expectation/index.ts';
import {composeChange} from '../config/change.ts';
import {composeConfig} from '../config/index.ts';
import {computeBill} from '../bill/index.ts';
import {ingestFossils} from '../fossil/index.ts';
import {pairEvaluations} from '../pairing/index.ts';
import {perform, preview} from '../actions/index.ts';
import {readClaimLedger} from '../claim/index.ts';
import {readDatasetIndex} from '../lerobot/index.ts';
import {recompute} from '../loop/index.ts';
import { isMcapRecording, mcapDatasetIndex } from '../data/mcap.ts';
import { hdf5DatasetIndex, isHdf5Dataset } from '../data/hdf5.ts';
import { isRldsDataset, rldsDatasetIndex } from '../data/rlds.ts';

export async function openDataset(root: string): Promise<DatasetIndex> {
  if (typeof root !== 'string' || root.trim() === '') {
    throw new Error('Kepler needs a folder to open');
  }
  /** K31: a LeRobot v2.x dataset opens through the recording path (ranking and plots, no videos). */
  if (await isLerobotV2(root)) return recordingIndex(await readLerobotV2(root, 60_000));
  /** A LeRobot dataset is read as one, whatever else lies in its folder. */
  if (existsSync(path.join(root, 'meta', 'info.json'))) return readDatasetIndex(root);
  /** K31: a folder of ROS 2 / MCAP recordings opens as a dataset, one episode per recording. */
  if (await isMcapRecording(root)) return mcapDatasetIndex(root);
  /** K31: Diffusion Policy and UMI replay buffers, a .zarr folder or a .zarr.zip. */
  if (await isZarrDataset(root)) return recordingIndex(await readZarrDataset(root));
  /** K31: robomimic, LIBERO, ALOHA and DROID HDF5 open the same way. */
  if (await isHdf5Dataset(root)) return hdf5DatasetIndex(root);
  /** K31: RLDS / Open X-Embodiment shards, read without TensorFlow. */
  if (await isRldsDataset(root)) return rldsDatasetIndex(root);
  /** Beta: no reader takes it; say so for every format, and name a dataset one level down. */
  throw new Error(await notADatasetSentence(root));
}

export function allocateBudget(request: AllocateRequest): BudgetReport {
  const tiles = Array.isArray(request.tiles) ? request.tiles : [];
  return allocate(tiles, request.requestFull ? { requestFull: request.requestFull } : {});
}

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
    ...(request.clusters === undefined ? {} : { clusters: request.clusters }),
  });
}

let scanning = false;

export function isScanning(): boolean {
  return scanning;
}

export async function auditRequest(request: AuditRequest): Promise<AuditReport> {
  if (typeof request?.root !== 'string' || request.root.trim() === '') {
    throw new Error('Kepler needs a dataset folder to audit');
  }
  scanning = true;
  try {
    return await auditDataset({
      root: request.root,
      ...(Number.isFinite(request.episodes) ? { episodes: request.episodes as number } : {}),
      ...(Number.isFinite(request.budgetMs) ? { budgetMs: request.budgetMs as number } : {}),
      ...(request.jointLimits === undefined ? {} : { jointLimits: request.jointLimits }),
      ...(request.jointNames === undefined ? {} : { jointNames: request.jointNames }),
    });
  } finally {
    scanning = false;
  }
}

export async function verdictRequest(request: VerdictRequest, ledger: Ledger): Promise<Verdict> {
  if (!isVerdictValue(request?.value)) {
    throw new Error(`"${String(request?.value)}" is not a verdict; the four are pass, fail, warn and unknown`);
  }
  if (typeof request.actor !== 'string' || request.actor.trim() === '') {
    throw new Error('a verdict names the person who recorded it');
  }
  if (typeof request.root !== 'string' || request.root.trim() === '') {
    throw new Error('a verdict names the folder it was recorded against');
  }

  /**
   * A claim is judged by the same four values and its own closed list of reasons. The evidence is
   * attached here rather than accepted from the caller: what a judgement rested on is a fact about
   * the claim, and a surface that could assert it could assert the wrong one.
   */
  if (request.target?.kind === 'claim') {
    if (typeof request.target.id !== 'string' || request.target.id.trim() === '') {
      throw new Error('a claim verdict names the claim, by its identity');
    }
    if (!isClaimVerdictReason(request.reason)) {
      throw new Error(
        `"${String(request.reason)}" is not on the claim reason list (${CLAIM_VERDICT_REASONS.join(', ')}), and a claim is not judged by what went wrong in an episode`,
      );
    }
    const claims = await readClaimLedger(request.root);
    const claim = claims.find((entry) => entry.id === request.target.id);
    if (claim === undefined) {
      throw new Error(`this folder holds no claim ${request.target.id}, so there is nothing to judge`);
    }
    const evidence = claim.pins.find((pin) => pin.name === 'evidence')?.value ?? null;
    return ledger.recordVerdict({ ...request, target: { kind: 'claim', id: claim.id, evidence } });
  }

  if (request.target?.kind !== 'episode' || !Number.isInteger(request.target.id)) {
    throw new Error('a verdict is about one episode or one claim');
  }
  if (!isVerdictReason(request.reason)) {
    throw new Error(`"${String(request.reason)}" is not on the reason list, and a reason that is not on the list cannot be counted`);
  }
  const index = await openDataset(String(request.root));
  if (!index.episodes.some((episode) => episode.index === request.target.id)) {
    throw new Error(`this folder has no episode ${request.target.id}, so there is nothing to judge`);
  }
  return ledger.recordVerdict(request);
}

export async function verdictRead(request: VerdictReadRequest, ledger: Ledger): Promise<VerdictState[]> {
  if (typeof request?.root !== 'string' || request.root.trim() === '') {
    throw new Error('Kepler needs a folder to read verdicts for');
  }
  return ledger.verdictsFor(request.root);
}

export type FolderDialog = () => Promise<string | null>;

/**
 * The folder a person chooses, which is the only way a surface can be reached without a
 * harness. It refuses while a scan is running, and it names no default: a picker that
 * guesses is a picker whose answer nobody checked.
 *
 * `KEPLER_PICK_FOLDER` is the seam a headless run uses. The dialog cannot be answered by a
 * machine, so a run that must exercise the same channel supplies the answer the dialog
 * would have given — and the file it opens goes through the identical load path.
 */
export async function openFolder(dialog: FolderDialog | null): Promise<string | null> {
  if (scanning) {
    throw new Error('a scan is running; wait for it to finish before opening another folder');
  }
  const chosen = process.env['KEPLER_PICK_FOLDER'];
  if (chosen !== undefined && chosen !== '') return chosen;
  if (dialog === null) {
    throw new Error('this build has no folder dialog');
  }
  const picked = await dialog();
  return picked !== null && picked.trim() !== '' ? picked : null;
}

export async function changeRequest(request: ComposedChangeRequest): Promise<ComposedChange> {
  if (typeof request?.file !== 'string' || request.file.trim() === '') {
    throw new Error('Kepler needs a config file to compose a change over');
  }
  if (typeof request.after !== 'string') {
    throw new Error('Kepler needs the file as the change would leave it');
  }
  return composeChange(request);
}

export async function billRequest(request: BillRequest): Promise<Bill> {
  return computeBill(request);
}

export async function expectationRequest(request: ExpectationRequest): Promise<ExpectationAnswer> {
  return checkExpectation(request);
}

export async function actionsPreview(
  id: WorkspaceActionId,
  context: Omit<ActionContext, 'dryRun'>,
  ledger: Ledger,
): Promise<ActionPreview> {
  return preview(id, { ...context, ledger });
}

export async function actionsPerform(
  id: WorkspaceActionId,
  context: Omit<ActionContext, 'dryRun'>,
  ledger: Ledger,
): Promise<ActionReceipt> {
  return perform(id, { ...context, ledger });
}

export async function loopRecompute(request: RecomputeRequest): Promise<LoopResult> {
  return recompute(request);
}
