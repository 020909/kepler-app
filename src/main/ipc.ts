import path from 'node:path';
import type { IpcMain } from 'electron';
import type { EnvProgress, EnvStatus } from '../shared/environment.ts';
import type { AttemptRecord } from '../shared/attempt.ts';
import type { RemoteView } from '../shared/remote.ts';
import type { FitRequest } from './fit/index.ts';
import type { FitRunner } from './fit/index.ts';
import type { AttemptBook } from './attempts/index.ts';
import { queue, type QueueRow } from './queue/index.ts';
import type { FitScore } from './fit/score.ts';
import type { SweepBook, SweepProgress, SweepRunner } from './sweep/index.ts';
import { credentialStatus, forgetInKeychain, storeInKeychain, type CredentialStatus } from './credentials/index.ts';
import { runSweep } from './sweep/index.ts';
import { comparisonRefusal, type SweepDefinition, type SweepRecord } from '../shared/sweep.ts';
import { fitAttemptId } from './fit/index.ts';

/** A fit request as the surface sends it: the identity it minted, and what it wants run. */
export interface FitSubmitRequest {
  readonly attemptId: string;
  readonly fit: FitRequest;
}
import { BASE_CANDIDATES, buildEnvironment, environmentAt, findBase, usableEnvironment } from './env/index.ts';
import type { IntakeDetection, IntakeProgress, IntakeReport, IntakeRequest } from '../shared/intake.ts';
import { convertIntake, detectIntake } from './intake/index.ts';
import type { AuditRequest, ComposeRequest, PairRequest } from '../shared/bridge.ts';
import type { AuditReport } from '../shared/audit.ts';
import type { ComposedConfig } from '../shared/config.ts';
import type { AllocateRequest, BudgetReport } from '../shared/governor.ts';
import type { DatasetIndex } from '../shared/lerobot.ts';
import type { FossilIndexView } from '../shared/fossil.ts';
import type { PairingReport } from '../shared/pairing.ts';
import type { Bill } from '../shared/bill.ts';
import type { ComposedChange, ComposedChangeRequest } from '../shared/change.ts';
import type { ActionPreview, ActionReceipt, WorkspaceActionId } from '../shared/actions.ts';
import type { ExpectationAnswer, ExpectationRequest } from '../shared/expectation.ts';
import type { LoopResult, RecomputeRequest } from '../shared/loop.ts';
import type { LaunchPlan } from '../shared/attempt.ts';
import type { TakeSummary } from '../shared/take.ts';
import type { CorpusRow } from '../shared/corpus.ts';
import { rehearse } from './preflight/index.ts';
import type { PreflightReport, PreflightRequest } from '../shared/preflight.ts';
import { readTakeTable, type TakeQueryBook } from './takes/index.ts';
import type { TakeChip, TakeChipRequest, TakeTable } from '../shared/takes.ts';
import type { RigRecord } from '../shared/rig.ts';
import type { RigSession } from './rig/session.ts';
import type { RigAnswer, RigCapture, RigFrameRef, RigReset, RigState } from './rig/agent.ts';
import { readTaskCard } from './rig/card.ts';
import { readCorpus } from './corpus/index.ts';
import { searchAttempts, type IndexRequest, type IndexSources } from './search/service.ts';
import type { IndexAnswer, RigLine } from '../shared/search.ts';
import type { DesignRecord, DesignSampleRef, EvaluationDesign } from '../shared/design.ts';
import type { DesignBook } from './designs/index.ts';
import type { Launcher } from './launch/index.ts';
import type { Verdict, VerdictReadRequest, VerdictRequest, VerdictState } from '../shared/verdict.ts';
import { CLAIM_VERDICT_REASONS, isClaimVerdictReason, isVerdictReason, isVerdictValue } from '../shared/verdict.ts';
import { auditDataset } from './audit/index.ts';
import { scanAdoption } from './adoption/index.ts';
import type { AdoptionScanRequest } from '../shared/adoption.ts';
import { recompute } from './loop/index.ts';
import { ingestFossils } from './fossil/index.ts';
import { readOutcomes } from './fossil/outcomes.ts';
import { runRehearsal } from './rehearsal/index.ts';
import { readDatasetSample, type SampleRequest } from './sample/index.ts';
import { readEpisodeStreams, type ReconstructionReadRequest } from './reconstruct/index.ts';
import { composeConfig } from './config/index.ts';
import { scoreQuery, type ScoreRequest } from './query/index.ts';
import { composeChange } from './config/change.ts';
import { priceChange, readChangeDraft, type ChangeDraft, type ChangePrice, type ChangePriceRequest } from './config/draft.ts';
import { readSyncContract } from './sync/index.ts';
import { readLaunch, type LaunchReadRequest, type LaunchReading } from './launch-file/index.ts';
import { joinProjectVocabulary, type VocabularyJoinRequest, type VocabularyReading } from './vocabulary/index.ts';
import type { SyncContract } from '../shared/sync.ts';
import { readClaimLedger } from './claim/index.ts';
import type { ClaimWrite } from '../shared/claim.ts';
import { fileClaim, type FileClaimRequest } from './claim/file.ts';
import { listReferenceSets, type ReferenceSetListing } from './data/index.ts';
import type { BillRequest } from './bill/index.ts';
import { computeBill } from './bill/index.ts';
import { checkExpectation } from './expectation/index.ts';
import { ACTIONS, perform, preview } from './actions/index.ts';
import type { ActionContext } from './actions/index.ts';
import { allocate } from './governor/index.ts';
import type { Ledger } from './ai/ledger.ts';
import { pairEvaluations } from './pairing/index.ts';
import { admitBundle, readRegistry, registryDirectory } from './registry/index.ts';
import type { Admission, RegistryListing } from '../shared/registry.ts';
import { listSuites, suiteFromDataset, writeSuite } from './suites/index.ts';
import { gateRelease, readLadder } from './releases/index.ts';
import type { LadderView, ReleaseGate, SuiteView, TaskSuite } from '../shared/suite.ts';
import { readDatasetIndex } from './lerobot/index.ts';
import { findSymbolReferences, readProjectFile, readProjectTree, renameSymbol, writeProjectFile } from './project/index.ts';
import type { TerminalHost } from './terminal/index.ts';
import { testFolder } from './hypothesis/index.ts';
import { readRunSheet } from './run-sheet/index.ts';
import { readTakeLedger } from './take-ledger/index.ts';
import { readRigs } from './rig/index.ts';
import type {
  ProjectReadRequest,
  ProjectWriteRequest,
  SymbolReferenceRequest,
  SymbolRenameRequest,
} from '../shared/project.ts';
import type { TerminalOpenRequest, TerminalSize } from '../shared/terminal.ts';
import { readShelf } from './shelf/index.ts';
import type { ShelfReport } from '../shared/shelf.ts';

export const DATASET_OPEN = 'kepler:dataset:open';
export const GOVERNOR_ALLOCATE = 'kepler:governor:allocate';
export const FOSSIL_INDEX = 'kepler:fossil:index';
export const CONFIG_COMPOSE = 'kepler:config:compose';
/** The demo channel (E1): one call that puts the application into a beat's state. */
export const DEMO_BEAT = 'kepler:demo:beat';
export const PAIRING_PAIR = 'kepler:pairing:pair';
export const AUDIT_SCAN = 'kepler:audit:scan';
export const DIALOG_OPEN_FOLDER = 'dialog:open-folder';
export const VERDICT_RECORD = 'kepler:verdict:record';
export const VERDICT_READ = 'kepler:verdict:read';
export const CHANGE_COMPOSE = 'kepler:change:compose';

/** Scoring a discriminating query: the dataset's own frames, and an evaluation's own outcomes. */
export const QUERY_SCORE = 'kepler:query:score';

/**
 * The refusal rehearsal, run by the window so the six lines CI prints are the six lines a person can
 * read here.
 *
 * It runs in the app's own scratch folder under the profile, never in the folder a person has open:
 * the rehearsal writes claims, a ledger and a bundle, and none of those belong in a lab directory.
 * The bundle is verified through the product's own admission path rather than the standalone CLI,
 * which is the one difference between this caller and the script — and it is the honest difference,
 * because this is the product checking itself.
 */
export const REHEARSAL_RUN = 'kepler:rehearsal:run';

/**
 * The rehearsal's one call: six lines, the verdict, and the folder they were written in.
 *
 * `userData` is the app's profile, and the rehearsal's scratch folder lives under it. The open
 * folder is never touched: a rehearsal writes claims, a ledger and a bundle, and none of those
 * belong in a lab directory.
 */
export function registerRehearsalIpc(ipcMain: IpcMain, userData: string): void {
  ipcMain.handle(REHEARSAL_RUN, async () => {
    const folder = path.join(userData, 'rehearsal');
    const result = await runRehearsal({
      folder,
      verifyBundle: async (directory) => {
        const admission = await admitBundle({ into: registryDirectory(userData), bundle: directory });
        return {
          accepted: admission.admitted,
          sentence: admission.reason ?? 'the admission suite refused it with no reason recorded',
        };
      },
    });
    return {
      lines: result.lines,
      sentence: result.verdict.sentence,
      held: result.verdict.broken.length === 0,
      broken: result.verdict.broken.map((one) => ({ number: one.number, sentence: one.sentence })),
      folder: result.folder,
    };
  });
}

/**
 * The sample a dataset holds: its episodes' own initial states, ordered by an evaluation's failures.
 *
 * Additive and one verb: the comparison's panel read a shape from a fixture until now, and a sample
 * nobody read is the thing this row exists to replace.
 */
export const SAMPLE_READ = 'kepler:sample:read';

/**
 * One episode's commanded and recorded joint streams, for the labelled reconstruction.
 *
 * Additive and one verb: the reconstruction's arithmetic runs in the window over the arm model the
 * window draws, and this is the recording it runs on. It reads two columns and interprets neither.
 */
export const RECONSTRUCT_READ = 'kepler:reconstruct:read';

/**
 * Every evaluation's per-episode outcome, for the episode table's evidence order and its header.
 *
 * One additive read: a station that orders episodes by what an evaluation found needs the failed
 * episodes themselves, not the count a rate was computed from.
 */
export const OUTCOMES_READ = 'kepler:outcomes:read';
/**
 * The way in for a change: a config file a person picked, and the same change priced in one call.
 *
 * Another lane built these while the surface was being written here, which is the same way in
 * twice: `kepler:config:read` was this thread's version of `CHANGE_DRAFT`, and it is gone rather
 * than kept beside it, because two channels that read a config are two contracts to keep in step.
 */
/** The launch reader: a ROS 2 launch file checked against the workspace it lives in. */
export const LAUNCH_READ = 'kepler:launch:read';
/** The vocabulary join: a robot's joints, a dataset's names, the modality slices and a policy's width. */
export const VOCABULARY_JOIN = 'kepler:vocabulary:join';
/** The simultaneity contract: whether the playhead's streams are measured, assumed or unknown. */
export const SYNC_CONTRACT = 'kepler:sync:contract';
export const CHANGE_DRAFT = 'kepler:change:draft';
export const CHANGE_PRICE = 'kepler:change:price';
export const BILL_COMPUTE = 'kepler:bill:compute';
export const EXPECTATION_CHECK = 'kepler:expectation:check';
export const ACTIONS_LIST = 'kepler:actions:list';
export const ACTIONS_PREVIEW = 'kepler:actions:preview';
export const ACTIONS_PERFORM = 'kepler:actions:perform';
export const LOOP_RECOMPUTE = 'kepler:loop:recompute';
export const ADOPTION_SCAN = 'kepler:adoption:scan';
export const ADOPTION_PROGRESS = 'kepler:adoption:progress';
/** A fit, and the queue that shows every job in flight. */
export const FIT_SUBMIT = 'kepler:fit:submit';
export const FIT_POLL = 'kepler:fit:poll';
export const QUEUE_LIST = 'kepler:queue:list';
/** What a finished checkpoint is worth: two runs, and whether they differ by more than noise. */
export const FIT_SCORE = 'kepler:fit:score';

/** The sweep: a definition a person edits, the runs it produced, and the winner they promote. */
export const SWEEP_SAVE = 'kepler:sweep:save';
export const SWEEP_LIST = 'kepler:sweep:list';
export const SWEEP_READ = 'kepler:sweep:read';
export const SWEEP_RUN = 'kepler:sweep:run';
export const SWEEP_PROMOTE = 'kepler:sweep:promote';
export const SWEEP_PROGRESS = 'kepler:sweep:progress';

/** A person's own Kaggle credential: whether one is there, adding one, and forgetting one. */
export const CRED_STATUS = 'kepler:cred:status';
export const CRED_SAVE = 'kepler:cred:save';
export const CRED_FORGET = 'kepler:cred:forget';
export const CRED_OPEN = 'kepler:cred:open';
/** Every attempt this machine recorded, from the book and from the open lab folder. */
export const CORPUS_READ = 'kepler:corpus:read';
/** The rehearsal a queue commits a run on: seven rows, and the sentence that stops a submit. */
export const PREFLIGHT_REHEARSE = 'kepler:preflight:rehearse';
/** The shelf: what a run left on disk, and what each checkpoint can do. */
export const SHELF_READ = 'kepler:shelf:read';
/** The take table over the open dataset: the rows, and the questions a person saved about them. */
export const TAKES_TABLE = 'kepler:takes:table';
export const TAKES_CHIPS = 'kepler:takes:chips';
export const TAKES_SAVE_CHIP = 'kepler:takes:save-chip';
export const TAKES_REMOVE_CHIP = 'kepler:takes:remove-chip';
/** The index over them: the defect vocabulary, the change vector, and the rig (spec 3.1). */
export const INDEX_SEARCH = 'kepler:index:search';
/** The workbench: the project's tree, one file's text, and the symbols a config names. */
export const PROJECT_TREE = 'kepler:project:tree';
export const PROJECT_READ = 'kepler:project:read';
export const PROJECT_WRITE = 'kepler:project:write';
export const SYMBOL_REFERENCES = 'kepler:symbol:references';
export const SYMBOL_RENAME = 'kepler:symbol:rename';
/** The glue pane: a shell in the project folder, its keystrokes, and the record it writes. */
export const TERMINAL_OPEN = 'kepler:terminal:open';
export const TERMINAL_WRITE = 'kepler:terminal:write';
export const TERMINAL_COMMAND = 'kepler:terminal:command';
export const TERMINAL_RESIZE = 'kepler:terminal:resize';
export const TERMINAL_CLOSE = 'kepler:terminal:close';
export const TERMINAL_SESSIONS = 'kepler:terminal:sessions';
/** The channel a shell's output crosses on, as it arrives rather than when the shell ends. */
export const TERMINAL_OUTPUT = 'kepler:terminal:output';
/** The beliefs a folder holds, rerun against the corpus their own scopes name. */
export const HYPOTHESIS_TEST = 'kepler:hypothesis:test';
/** The run sheet: the four keys one attempt carries, and every other attempt that shares each. */
export const RUN_SHEET_READ = 'kepler:run-sheet:read';
/** What one dataset's takes add up to, with the folder's judgments joined on. */
export const TAKE_LEDGER_READ = 'kepler:take-ledger:read';
/** The rig an attempt ran on: written before a run starts, read by anything that asks. */
export const RIG_RECORD = 'kepler:rig:record';
/** The rig itself: the connection, what it holds, and the six calls every arm answers. */
export const RIG_CONNECT = 'kepler:rig:connect';
export const RIG_STATUS = 'kepler:rig:status';
export const RIG_STATE = 'kepler:rig:state';
export const RIG_ACT = 'kepler:rig:act';
export const RIG_RESET = 'kepler:rig:reset';
export const RIG_CAPTURE = 'kepler:rig:capture';
export const RIG_FRAME = 'kepler:rig:frame';
export const RIG_WATCH = 'kepler:rig:watch';
export const RIG_CLOSE = 'kepler:rig:close';
/** The task card on disk, read rather than invented: the protocol a take is recorded against. */
export const RIG_CARD = 'kepler:rig:card';
export const DATA_SETS_READ = 'kepler:data:sets';
/** The registry: the policies admitted under the address their own bytes hash to. */
export const REGISTRY_LIST = 'kepler:registry:list';
export const REGISTRY_ADMIT = 'kepler:registry:admit';
/** Published tasks: the versioned suites, and the gate a release has to pass (spec 3.11). */
export const SUITES_LIST = 'kepler:suites:list';
export const SUITE_FROM_DATASET = 'kepler:suites:from-dataset';
export const SUITE_SAVE = 'kepler:suites:save';
export const LADDER_READ = 'kepler:ladder:read';
export const LADDER_GATE = 'kepler:ladder:gate';

/** The intake ladder: what a foreign folder is, and the take table it becomes (spec 3.2). */
export const INTAKE_DETECT = 'kepler:intake:detect';
export const INTAKE_CONVERT = 'kepler:intake:convert';
/** The ladder's own steps, as each one starts, on the same channel shape a setup's steps use. */
export const INTAKE_PROGRESS = 'kepler:intake:progress';

/** The simulation environment: whether it exists, the call that builds it, and its own lines. */
export const ENV_STATUS = 'kepler:env:status';
export const ENV_BUILD = 'kepler:env:build';
export const ENV_PROGRESS = 'kepler:env:progress';
export const ATTEMPTS_LIST = 'kepler:attempts:list';
export const ATTEMPTS_READ = 'kepler:attempts:read';
export const ATTEMPTS_LAUNCH = 'kepler:attempts:launch';
/** The whole takes folder an attempt wrote, one row per episode. */
export const ATTEMPTS_TAKES = 'kepler:attempts:takes';
/** The claims a folder's ledger holds, read back rather than assumed. */
export const CLAIMS_READ = 'kepler:claims:read';

/** Filing a claim about the number a folder's newest evaluation states. */
export const CLAIM_FILE = 'kepler:claim:file';
export const DESIGN_READ = 'kepler:designs:read';
export const DESIGN_RECORD = 'kepler:designs:record';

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
/**
 * True while a scan is reading a folder. A second folder chosen mid scan would interleave
 * two reads over one window and show the wrong dataset's flags under the right dataset's
 * name, so the picker refuses rather than racing.
 */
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
    });
  } finally {
    scanning = false;
  }
}

/**
 * One judgement, recorded. Three refusals, in the order they matter: a value or reason the
 * closed lists do not carry is not a judgement this product can count, and a verdict on an
 * episode the folder does not hold is a claim about data nobody can go and look at.
 */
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

/**
 * The judgements a folder carries, resolved. Nothing here asks the dataset to exist: a folder
 * nobody judged answers with no rows, which is what a ring reading "no verdict" needs.
 */
export async function verdictRead(request: VerdictReadRequest, ledger: Ledger): Promise<VerdictState[]> {
  if (typeof request?.root !== 'string' || request.root.trim() === '') {
    throw new Error('Kepler needs a folder to read verdicts for');
  }
  return ledger.verdictsFor(request.root);
}

/** What the picker is allowed to be asked: the platform's own folder dialog, or nothing. */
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

/**
 * The composed change: one call, four bands. It is the gate a model edit has to pass, so the
 * renderer never assembles a consequence of its own.
 */
export async function changeRequest(request: ComposedChangeRequest): Promise<ComposedChange> {
  if (typeof request?.file !== 'string' || request.file.trim() === '') {
    throw new Error('Kepler needs a config file to compose a change over');
  }
  if (typeof request.after !== 'string') {
    throw new Error('Kepler needs the file as the change would leave it');
  }
  return composeChange(request);
}

/**
 * The bill for knowing: four numbers from this project's own history, or `not enough history`
 * when there are fewer than three finished attempts to take a median of.
 */
export async function billRequest(request: BillRequest): Promise<Bill> {
  return computeBill(request);
}

/**
 * The expectation: refused at entry when it rests on episodes the dataset does not hold, and
 * compared on return so the brief can say `consistent, no action` rather than find an effect.
 */
export async function expectationRequest(request: ExpectationRequest): Promise<ExpectationAnswer> {
  return checkExpectation(request);
}

/**
 * The action surface: the closed registry, a dry run for every entry, and the real call whose
 * receipt names what it actually wrote.
 */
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

/** The loop: what a change made stale, recomputed in dependency order and timed. */
export async function loopRecompute(request: RecomputeRequest): Promise<LoopResult> {
  return recompute(request);
}

/**
 * The workbench's own channels. The renderer names a path; the main process decides whether
 * the path is inside the folder the window opened, and refuses with a sentence when it is not.
 */
export function registerProjectIpc(ipcMain: IpcMain): void {
  ipcMain.handle(PROJECT_TREE, (_event, root: unknown) => readProjectTree(String(root)));
  ipcMain.handle(PROJECT_READ, (_event, request: ProjectReadRequest) =>
    readProjectFile(request.root, request.file),
  );
  ipcMain.handle(PROJECT_WRITE, (_event, request: ProjectWriteRequest) =>
    writeProjectFile(request.root, request.file, request.text),
  );
  ipcMain.handle(SYMBOL_REFERENCES, (_event, request: SymbolReferenceRequest) =>
    findSymbolReferences(request.root, request.symbol, request.definition ?? null),
  );
  ipcMain.handle(SYMBOL_RENAME, (_event, request: SymbolRenameRequest) =>
    renameSymbol(request.root, request.symbol, request.to, request.definition ?? null),
  );
}

/**
 * The glue pane's channels. The terminal host owns the pty and the book; a caller names a
 * session and a line, and the main process decides what the record keeps.
 */
export function registerTerminalIpc(ipcMain: IpcMain, host: TerminalHost): void {
  ipcMain.handle(TERMINAL_OPEN, (_event, request: TerminalOpenRequest) => host.open(request));
  ipcMain.handle(TERMINAL_WRITE, (_event, id: unknown, data: unknown) => host.write(String(id), String(data)));
  ipcMain.handle(TERMINAL_COMMAND, (_event, id: unknown, line: unknown) => host.command(String(id), String(line)));
  ipcMain.handle(TERMINAL_RESIZE, (_event, id: unknown, size: TerminalSize) =>
    host.resize(String(id), size.cols, size.rows),
  );
  ipcMain.handle(TERMINAL_CLOSE, (_event, id: unknown) => host.close(String(id)));
  ipcMain.handle(TERMINAL_SESSIONS, (_event, limit: unknown) => host.list(typeof limit === 'number' ? limit : 50));
}

/**
 * The hypothesis folder: every file in it, tested now, by the same arithmetic `kepler test`
 * prints. A read, so the window never decides a verdict on its own.
 */
export function registerHypothesisIpc(ipcMain: IpcMain): void {
  ipcMain.handle(HYPOTHESIS_TEST, (_event, folder: unknown) => testFolder(String(folder)));
}

/**
 * The run sheet: which attempt ran what, and what that makes it share.
 *
 * The sheet reads the whole book rather than the takes folder alone, because the question it
 * answers is a comparison — two attempts share a policy only if the book holds both — and the rig
 * comes from each attempt's own rig file rather than from the record's columns.
 */
export function registerRunSheetIpc(ipcMain: IpcMain, launcher: Launcher, userData: string): void {
  ipcMain.handle(RUN_SHEET_READ, async (_event, id: unknown) => {
    const attemptId = String(id);
    const attempts = await launcher.list(500);
    const rigs = await readRigs(userData);
    return readRunSheet({ attempts, rigs, takesFor: (at: string) => launcher.takes(at) }, attemptId);
  });
}

/**
 * The attempt channels. Reading is how a caller learns how a run ended, because a submit
 * returns the row rather than waiting for the exit.
 */
export function registerAttemptIpc(ipcMain: IpcMain, launcher: Launcher): void {
  ipcMain.handle(ATTEMPTS_LIST, (_event, limit: unknown) => launcher.list(typeof limit === 'number' ? limit : 50));
  ipcMain.handle(ATTEMPTS_READ, (_event, id: unknown) => launcher.read(String(id)));
  ipcMain.handle(ATTEMPTS_LAUNCH, (_event, plan: LaunchPlan) => launcher.submit(plan));
  // The record keeps the last take, so the folder is read as a folder. The frames stay on
  // disk: a surface that counts takes is handed counts, and asks for a file by its path.
  ipcMain.handle(ATTEMPTS_TAKES, async (_event, id: unknown) => {
    const takes = await launcher.takes(String(id));
    return takes.map((take): TakeSummary => ({
      episode: take.episode,
      seed: typeof take.seed === 'number' ? take.seed : null,
      success: typeof take.success === 'boolean' ? take.success : null,
      coverage: typeof take.coverage === 'number' ? take.coverage : null,
      path: take.path,
    }));
  });
}

/**
 * The claim ledger, read back.
 *
 * A claim is written once and never edited, so reading it is parsing the rows the folder
 * already has — and a row that is not a claim is a refusal naming its line rather than a row
 * left out, because a claim that disappears silently is a number nobody can defend.
 */
export function registerClaimIpc(ipcMain: IpcMain): void {
  ipcMain.handle(CLAIMS_READ, (_event, into: unknown) => readClaimLedger(String(into)));
  // The way in: every pin is a fact about the folder, so a surface names the folder and nothing else.
  ipcMain.handle(CLAIM_FILE, (_event, request: unknown): Promise<ClaimWrite> =>
    fileClaim({ request: request as FileClaimRequest }),
  );
}

/**
 * The reference sets a folder has pinned, for the data diff.
 *
 * A read of the folder's own pin files: the sets are the record, so nothing here computes one.
 */
export function registerDataIpc(ipcMain: IpcMain): void {
  ipcMain.handle(DATA_SETS_READ, (_event, root: unknown): Promise<ReferenceSetListing> => {
    if (typeof root !== 'string' || root.trim() === '') {
      throw new Error('Kepler needs a dataset folder to list reference sets for');
    }
    return listReferenceSets(root);
  });
}

/**
 * The registry, which reads and admits from the profile rather than from the open folder.
 *
 * Its folder is inside the application's own profile, so no surface passes a path in: the
 * store is where the application keeps it, and the only path a person supplies is the bundle
 * they chose to admit.
 */
export function registerRegistryIpc(ipcMain: IpcMain, userData: string): void {
  ipcMain.handle(REGISTRY_LIST, (): Promise<RegistryListing> => readRegistry(registryDirectory(userData)));
  ipcMain.handle(REGISTRY_ADMIT, (_event, bundle: unknown): Promise<Admission> => {
    if (typeof bundle !== 'string' || bundle.trim() === '') {
      throw new Error('Kepler needs a bundle folder to admit');
    }
    return admitBundle({ into: registryDirectory(userData), bundle });
  });
}

/**
 * Task suites and the release gate, which are files in the profile like the registry they read.
 *
 * A suite is written from a folder a person chose or saved back after they edited its release
 * list; the gate reads the suite file, reads the registry, and writes its verdict beside them.
 */
export function registerSuiteIpc(ipcMain: IpcMain, userData: string): void {
  ipcMain.handle(SUITES_LIST, () => listSuites(userData));
  ipcMain.handle(SUITE_FROM_DATASET, (_event, root: unknown): Promise<SuiteView> => {
    if (typeof root !== 'string' || root.trim() === '') {
      throw new Error('Kepler needs a dataset folder to write a task suite from');
    }
    return suiteFromDataset({ userData, root });
  });
  ipcMain.handle(SUITE_SAVE, (_event, suite: TaskSuite): Promise<SuiteView> => writeSuite(userData, suite));
  ipcMain.handle(LADDER_READ, (_event, request: { id: string; suiteVersion: string }): Promise<LadderView> =>
    readLadder({ userData, id: String(request.id), suiteVersion: String(request.suiteVersion) }),
  );
  ipcMain.handle(LADDER_GATE, (_event, request: { id: string; suiteVersion: string }): Promise<ReleaseGate> =>
    gateRelease({ userData, id: String(request.id), suiteVersion: String(request.suiteVersion) }),
  );
}

/**
 * The corpus: every attempt the book holds, and the lab folder's attempts when one is open.
 *
 * The read is a merge of two different records rather than two views of one, so the folder is
 * ingested inside this handler: a surface asking what this machine has tried should not have to
 * know which of the two it is asking about.
 */
export function registerCorpusIpc(
  ipcMain: IpcMain,
  book: AttemptBook,
  takesOf: (attemptId: string) => Promise<number>,
  sightings: () => Promise<ReadonlyMap<string, RemoteView>>,
  rigs: {
    readonly read: () => Promise<Map<string, RigRecord>>;
    readonly write: (attemptId: string) => Promise<RigRecord>;
    readonly checkpointOf: (record: Record<string, unknown> & { plan: { argv: readonly string[]; attemptId: string } }) => Promise<string | null>;
  },
): void {
  ipcMain.handle(CORPUS_READ, async (_event, request?: { root?: string }): Promise<readonly CorpusRow[]> => {
    const root = request?.root;
    const index =
      typeof root === 'string' && root.trim() !== ''
        ? await fossilIndex(root).catch(() => null)
        : null;
    const views = await sightings();
    return readCorpus({
      book,
      takesOf,
      serviceOf: (record) => views.get(record.id)?.service ?? 'this machine',
      index,
      rigs: await rigs.read(),
      checkpointOf: (record) => rigs.checkpointOf(record as never),
    });
  });

  /**
   * The rig, written before the run starts.
   *
   * This is the only moment the machine is the machine that ran it, so it is asked for here rather
   * than reconstructed later from a record that never held it.
   */
  ipcMain.handle(RIG_RECORD, async (_event, attemptId: unknown): Promise<RigRecord> => rigs.write(String(attemptId)));
}

/**
 * The index channel.
 *
 * One call, because the three questions are one read of the record: what this machine tried, whose
 * attempts are like this one, and which of them ran on this rig. The rows come from the same corpus
 * the drawer lists, so a hit and a row can never disagree about what an attempt did.
 */
export function registerSearchIpc(ipcMain: IpcMain, sources: IndexSources): void {
  ipcMain.handle(INDEX_SEARCH, async (_event, request?: IndexRequest): Promise<IndexAnswer & { readonly rigs: readonly RigLine[]; readonly written: number }> =>
    searchAttempts(sources, request ?? {}),
  );
}

/**
 * The rig channels: one connection, its six calls, and the news that it is gone.
 *
 * Every one of these answers with `{ ok, value }` or `{ ok: false, refusal }` rather than throwing,
 * because a surface that has to catch an exception to learn that the arm is unplugged will draw a
 * panel that looks connected. Nothing here decides anything: the rig's own answer is the answer.
 */
export function registerRigIpc(ipcMain: IpcMain, session: RigSession): void {
  ipcMain.handle(RIG_CONNECT, () => session.connect());
  ipcMain.handle(RIG_STATUS, () => ({
    connected: session.connected,
    capabilities: session.capabilitiesNow,
  }));
  ipcMain.handle(RIG_STATE, (): Promise<RigAnswer<RigState>> => session.state());
  ipcMain.handle(RIG_ACT, (_event, joints: unknown): Promise<RigAnswer<{ readonly joints: readonly number[] }>> =>
    session.act(Array.isArray(joints) ? joints.map(Number) : []),
  );
  ipcMain.handle(RIG_RESET, (_event, pose: unknown): Promise<RigAnswer<RigReset>> =>
    session.reset(Array.isArray(pose) ? pose.map(Number) : undefined),
  );
  ipcMain.handle(RIG_CAPTURE, (_event, request: { dir?: unknown; frames?: unknown }): Promise<RigAnswer<RigCapture>> =>
    session.capture(String(request?.dir ?? ''), Number(request?.frames ?? 10)),
  );
  ipcMain.handle(RIG_FRAME, (_event, dir: unknown): Promise<RigAnswer<RigFrameRef>> => session.frame(String(dir)));
  // The folder the live frames land in. A read: nothing is written until the rig writes a frame.
  ipcMain.handle(RIG_WATCH, () => session.framesDirectory());
  ipcMain.handle(RIG_CARD, async (): Promise<RigAnswer<{ readonly path: string; readonly text: string }>> => {
    try {
      return { ok: true, value: await readTaskCard() };
    } catch (error) {
      return { ok: false, refusal: error instanceof Error ? error.message : 'the card could not be read' };
    }
  });
  ipcMain.handle(RIG_CLOSE, async () => {
    await session.disconnect();
    return { ok: true as const, value: null };
  });
}

/**
 * The design channels. A design is written before an evaluation starts and read back after,
 * so the card composes a sentence from a row rather than from whatever it can reconstruct.
 */
export function registerDesignIpc(ipcMain: IpcMain, designs: DesignBook): void {
  ipcMain.handle(DESIGN_READ, (_event, sample: DesignSampleRef): DesignRecord | null => designs.read(sample));
  ipcMain.handle(DESIGN_RECORD, (_event, design: EvaluationDesign) => designs.record(design));
}

/**
 * The adoption scan, on its own registration so a first launch can ask for it before
 * anything else is wired. It reads the engineer's machine and answers once; the progress
 * channel carries the sources as they settle so the first launch shows what it is reading
 * rather than a spinner with no subject.
 */
export function registerAdoptionIpc(ipcMain: IpcMain, home: string): void {
  ipcMain.handle(ADOPTION_SCAN, async (event, request: AdoptionScanRequest | undefined) => {
    const sender = event.sender as unknown as { isDestroyed?: () => boolean; send?: (channel: string, payload: unknown) => void };
    return scanAdoption(
      { home, repository: request?.repository ?? null },
      (progress) => {
        if (sender.isDestroyed?.() === true) return;
        sender.send?.(ADOPTION_PROGRESS, progress);
      },
    );
  });
}

export function registerDatasetIpc(ipcMain: IpcMain, ledger: Ledger): void {
  ipcMain.handle(DATASET_OPEN, (_event, root: unknown) => openDataset(String(root)));
  ipcMain.handle(GOVERNOR_ALLOCATE, (_event, request: AllocateRequest) => allocateBudget(request));
  ipcMain.handle(FOSSIL_INDEX, (_event, root: unknown) => fossilIndex(String(root)));
  ipcMain.handle(CONFIG_COMPOSE, (_event, request: ComposeRequest) => composeRequest(request));
  ipcMain.handle(QUERY_SCORE, (_event, request: ScoreRequest) => scoreQuery(request));
  ipcMain.handle(OUTCOMES_READ, (_event, root: unknown) => readOutcomes(String(root)));
  ipcMain.handle(SAMPLE_READ, (_event, request: SampleRequest) => readDatasetSample(request));
  ipcMain.handle(RECONSTRUCT_READ, (_event, request: ReconstructionReadRequest) => readEpisodeStreams(request ?? { root: '' }));
  ipcMain.handle(PAIRING_PAIR, (_event, request: PairRequest) => pairRequest(request));
  ipcMain.handle(AUDIT_SCAN, (_event, request: AuditRequest) => auditRequest(request));
  ipcMain.handle(VERDICT_RECORD, (_event, request: VerdictRequest) => verdictRequest(request, ledger));
  ipcMain.handle(VERDICT_READ, (_event, request: VerdictReadRequest) => verdictRead(request, ledger));
  ipcMain.handle(CHANGE_COMPOSE, (_event, request: ComposedChangeRequest) => changeRequest(request));
  /**
   * One channel for the contract, so every surface that draws a playhead prints the same sentence about
   * what that playhead assumes.
   */
  /**
   * A launch file is a config with a worse dialect, so it gets the same kind of answer: diagnostics with
   * lines, from the main process, so one surface can underline both.
   */
  ipcMain.handle(LAUNCH_READ, (_event, request: LaunchReadRequest): Promise<LaunchReading> => readLaunch(request));
  ipcMain.handle(VOCABULARY_JOIN, (_event, request: VocabularyJoinRequest): Promise<VocabularyReading> =>
    joinProjectVocabulary(request ?? {}),
  );
  ipcMain.handle(SYNC_CONTRACT, (_event, root: unknown): Promise<SyncContract> => readSyncContract(String(root)));
  ipcMain.handle(CHANGE_DRAFT, (_event, request: { readonly file?: unknown }): Promise<ChangeDraft> =>
    readChangeDraft(typeof request?.file === 'string' ? request.file : ''),
  );
  ipcMain.handle(CHANGE_PRICE, (_event, request: ChangePriceRequest): Promise<ChangePrice> => priceChange(request));
  ipcMain.handle(BILL_COMPUTE, (_event, request: BillRequest) => billRequest(request));
  ipcMain.handle(EXPECTATION_CHECK, (_event, request: ExpectationRequest) => expectationRequest(request));
  ipcMain.handle(ACTIONS_LIST, () => ACTIONS);
  ipcMain.handle(ACTIONS_PREVIEW, (_event, id: WorkspaceActionId, context: Omit<ActionContext, 'dryRun'>) =>
    actionsPreview(id, context, ledger),
  );
  ipcMain.handle(ACTIONS_PERFORM, (_event, id: WorkspaceActionId, context: Omit<ActionContext, 'dryRun'>) =>
    actionsPerform(id, context, ledger),
  );
  ipcMain.handle(LOOP_RECOMPUTE, (_event, request: RecomputeRequest) => loopRecompute(request));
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
}

/**
 * A sweep, from its definition to its winner.
 *
 * The definition is the durable part: saving one is how a person edits it, and running one asks the
 * questions it names. Every run goes through the same runner a fit uses, so a sweep row in the queue
 * is an ordinary attempt with a sweep behind it.
 */
export function registerSweepIpc(
  ipcMain: IpcMain,
  book: SweepBook,
  runner: SweepRunner,
  report: (progress: SweepProgress) => void,
): void {
  ipcMain.handle(SWEEP_SAVE, (_event, definition: SweepDefinition): SweepDefinition => {
    const refusal = comparisonRefusal(definition);
    /** A definition that cannot be compared is saved only when it says so: the refusal is the field. */
    if (refusal !== null && definition.metric.direction !== 'none') throw new Error(refusal);
    return book.save(definition);
  });

  ipcMain.handle(SWEEP_LIST, (): readonly SweepDefinition[] => book.definitions());

  ipcMain.handle(SWEEP_READ, (_event, id: string): SweepRecord | null => book.read(id));

  ipcMain.handle(SWEEP_RUN, async (_event, id: string): Promise<SweepRecord> => {
    const definition = book.definition(id);
    if (definition === null) throw new Error(`there is no sweep ${id}, so there is nothing to run`);
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
    return runSweep({
      book,
      runner,
      definition,
      attemptId: (plan, index) => fitAttemptId(requestOf(definition, plan), `${stamp}-${index}`),
      report,
    });
  });

  ipcMain.handle(SWEEP_PROMOTE, (_event, request: { id: string; attemptId: string }): SweepRecord => {
    book.promote(request.id, request.attemptId);
    const record = book.read(request.id);
    if (record === null) throw new Error(`there is no sweep ${request.id}`);
    return record;
  });
}

/** The request one plan makes, so a sweep's attempt ids are named after what they asked. */
function requestOf(definition: SweepDefinition, plan: Readonly<Record<string, number>>): FitRequest {
  return {
    ...definition.base,
    episodes: plan['episodes'] ?? definition.base.episodes,
    epochs: plan['epochs'] ?? definition.base.epochs,
  };
}

/**
 * The person's own credential, and nothing about its value.
 *
 * A surface may learn that a credential is present and whose it is. It cannot read the key, because
 * a surface that can render a secret will eventually render it into a screenshot, a bug report or a
 * screen share — and the fix for that is not a warning label, it is not having the value at all.
 */
export function registerCredentialIpc(ipcMain: IpcMain): void {
  ipcMain.handle(CRED_STATUS, async (): Promise<CredentialStatus> => credentialStatus());

  ipcMain.handle(CRED_SAVE, async (_event, request: { readonly username: string; readonly key: string }): Promise<CredentialStatus> => {
    if (typeof request?.username !== 'string' || typeof request?.key !== 'string') {
      throw new Error('a Kaggle credential needs a username and a key');
    }
    await storeInKeychain({ username: request.username.trim(), key: request.key.trim() });
    return credentialStatus();
  });

  ipcMain.handle(CRED_FORGET, async (): Promise<CredentialStatus> => {
    await forgetInKeychain();
    return credentialStatus();
  });
}

/**
 * The environment a rollout needs, registered here with every other channel.
 *
 * A build is a process, so its steps cross on `kepler:env:progress` the way a run's lines cross on
 * the attempt channel: a surface that can show one can show the other with no new machinery.
 */
export function registerEnvIpc(
  ipcMain: IpcMain,
  root: string,
  configured: () => string | null,
  report: (progress: EnvProgress) => void,
): void {
  ipcMain.handle(ENV_STATUS, async (): Promise<EnvStatus> => ({
    python: await usableEnvironment(root),
    folder: environmentAt(root).folder,
  }));

  ipcMain.handle(ENV_BUILD, async (): Promise<EnvStatus> => {
    const given = configured();
    /** A configured interpreter is used as given; otherwise one is chosen by asking its version. */
    const base = given === null ? (await findBase(BASE_CANDIDATES)).base : given;
    const python = await buildEnvironment({ root, base }, report);
    return { python, folder: environmentAt(root).folder };
  });
}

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

/**
 * A fit, and the queue.
 *
 * `submit` records the attempt before it sends anything and answers with the row, so a surface
 * renders the same states a local run has; `poll` asks the service once and let the caller decide
 * how often; `list` is a read over everything the book holds with each remote sighting folded in.
 */
export function registerFitIpc(
  ipcMain: IpcMain,
  runner: FitRunner,
  book: AttemptBook,
  sightings: () => Promise<ReadonlyMap<string, RemoteView>>,
  score: (attemptId: string) => Promise<FitScore>,
): void {
  ipcMain.handle(FIT_SUBMIT, async (_event, request: FitSubmitRequest): Promise<AttemptRecord> => {
    if (!request.attemptId.startsWith('fit-')) {
      throw new Error(`${request.attemptId} is not a fit identity: a fit is named fit-<kernel>-<stamp>`);
    }
    return runner.submit(request.attemptId, request.fit);
  });

  ipcMain.handle(FIT_POLL, async (_event, attemptId: string): Promise<AttemptRecord> => runner.poll(attemptId));

  ipcMain.handle(QUEUE_LIST, async (_event, limit?: number): Promise<readonly QueueRow[]> => queue(book, await sightings(), limit ?? 50));

  /** Driving the checkpoint is a real run, so this answers when the run has ended rather than before. */
  ipcMain.handle(FIT_SCORE, async (_event, attemptId: string): Promise<FitScore> => score(attemptId));
}

/**
 * The take table and its saved questions (spec 2.7).
 *
 * The table is read from the folder a person has open, joined to that folder's own verdicts, so
 * a query about `verdict = pass` is a question about the judgements this person recorded rather
 * than about a column nobody wrote. A chip is a question, not a result: saving one saves the
 * filters, and running it reads the table again.
 */
/**
 * The ledger over one dataset: how many takes it holds, how many a person kept, what the rest were
 * rejected for, and the rate each channel actually recorded at.
 *
 * The counts come from the dataset's metadata and the judgements from the folder's own verdict
 * ledger, so a take nobody judged is unjudged rather than counted as kept.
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

export function registerTakesIpc(ipcMain: IpcMain, ledger: Ledger, book: TakeQueryBook): void {
  ipcMain.handle(TAKES_TABLE, async (_event, request?: { root?: string; limit?: number }): Promise<TakeTable> => {
    const root = typeof request?.root === 'string' ? request.root : '';
    if (root.trim() === '') {
      return {
        root: '',
        rows: [],
        read: 0,
        total: 0,
        complete: false,
        frames: 0,
        elapsedMs: 0,
        absence: 'no dataset is open, so there is no take table to query',
        keptRate: null,
      };
    }
    /** The folder's judgements, by episode. A ledger that cannot be read leaves every verdict `none`. */
    const verdicts = new Map<number, string>();
    for (const state of ledger.verdictsFor(root)) {
      if (state.target.kind === 'episode' && state.current !== null) verdicts.set(state.target.id, state.current.value);
    }
    return readTakeTable(root, request?.limit === undefined ? { verdicts } : { limit: request.limit, verdicts });
  });
  ipcMain.handle(TAKES_CHIPS, (): readonly TakeChip[] => book.list());
  ipcMain.handle(TAKES_SAVE_CHIP, (_event, request: TakeChipRequest): TakeChip => {
    if (request === null || typeof request !== 'object') {
      throw new Error('a saved question needs a name and the query it stands for');
    }
    return book.save({ name: String(request.name ?? ''), query: request.query });
  });
  ipcMain.handle(TAKES_REMOVE_CHIP, (_event, id: unknown): readonly TakeChip[] => book.remove(String(id)));
}

/**
 * The rehearsal, on its own registration because it needs nothing but the folder.
 *
 * It answers a report and never throws: a folder that will not resolve is a row that fails with
 * the reader's own sentence, so the surface has seven rows to show rather than an exception.
 */
export function registerPreflightIpc(ipcMain: IpcMain, environment: () => Promise<string | null>): void {
  ipcMain.handle(PREFLIGHT_REHEARSE, async (_event, request: PreflightRequest): Promise<PreflightReport> => {
    const python = request?.python ?? (await environment().catch(() => null));
    return rehearse(python === null ? request : { ...request, python });
  });
}

/**
 * The shelf, on its own registration: it reads one folder and needs nothing else.
 *
 * A folder that is not there answers a report with the sentence rather than throwing, because the
 * shelf a person wants to see is often the one belonging to a run that has been moved or deleted,
 * and "there is nothing there" is an answer they act on.
 */
export function registerShelfIpc(ipcMain: IpcMain): void {
  ipcMain.handle(SHELF_READ, (_event, request?: { attemptRoot?: string; budgetBytes?: number }): Promise<ShelfReport> => {
    const budget = request?.budgetBytes === undefined ? {} : { budgetBytes: request.budgetBytes };
    return readShelf(String(request?.attemptRoot ?? ''), budget);
  });
}
