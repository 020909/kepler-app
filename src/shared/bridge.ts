/**
 * The renderer's only door out of itself. One method per fact or action the
 * interface needs from the main process, and nothing else.
 */
import type { AllocateRequest, BudgetReport } from './governor.ts';
import type { DiagnosticsExportView, LogsFolderView, UpdateChannelView } from './diagnostics.ts';
import type { OperationCatalogueView, OperationRoleId, OperationRun } from './operation.ts';
import type { TranscriptEntry } from './code.ts';
import type { AccountAnswer, AccountMethods, AccountState, OAuthProvider } from './account.ts';
import type { CodeGlobResult, CodeGrepResult, CodeReadResult, CodeRunResult } from './code.ts';
import type { ConsentGrantRequest, ConsentPreview, ConsentStateView } from './consent.ts';
import type { WorkspaceLoadRequestView, WorkspaceLoadView, WorkspaceScanView } from './discovery.ts';
import type { LiveProbeStatusView } from './live-probe.ts';
import type { BuiltinModelsView } from './embodiment-builtins.ts';
import type { SimulateResult } from './mujoco.ts';
import type { AttributionAnswer, AttributionRequest, CrossSimAnswer, PhysicalRequest } from './panels.ts';
import type { PhysicalDiffResult } from '../main/code/physical-diff.ts';
import type { FossilIndexView } from './fossil.ts';
import type { ComposedConfig } from './config.ts';
import type { AuditReport } from './audit.ts';
import type { ActionPreview, ActionReceipt, ActionRegistryEntry, WorkspaceActionId } from './actions.ts';
import type { LoopResult, RecomputeRequest } from './loop.ts';
import type { AdoptionReport, AdoptionScanRequest, SourceProgress } from './adoption.ts';
import type { AttemptEventView, AttemptRecord, LaunchPlan } from './attempt.ts';
import type { EnvProgress, EnvStatus } from './environment.ts';
import type { IntakeDetection, IntakeProgress, IntakeReport, IntakeRequest } from './intake.ts';
import type { FitSubmitRequest } from '../main/ipc.ts';
import type { QueueRow } from '../main/queue/index.ts';
import type { FitScore } from '../main/fit/score.ts';
import type { ModelTestScoreView } from '../main/ipc/model-test.ts';
import type { ModelTestCheck, ModelTestRecord } from '../main/model-test/kaggle-eval.ts';
import type { Comparison } from '../main/model-test/score.ts';
import type { SignedModelTest } from '../main/model-test/sign.ts';
import type { DatasetQuality, EpisodeSignal } from '../main/data/quality.ts';
import type { OrgReading } from '../main/org/index.ts';
import type { WatchView } from '../main/watch/checkpoints.ts';
import type { ProfileDeletion, ProfileExport } from '../main/profile/index.ts';
import type { ExcludeAnswer } from '../main/ipc/data.ts';
import type { NewVersionAnswer } from '../main/data/edit.ts';
import type { DatasetDiff } from '../main/data/diff.ts';
import type { SurgeryPlan } from '../main/data/surgery.ts';
import type { AttributeAnswer } from '../main/attribution/nearest.ts';
import type { InspectEpisode } from '../main/inspect/episode.ts';
import type { OllamaProbe } from '../main/agent/ollama.ts';
import type { HubModelCard, ModelTestRequest } from './model-test.ts';
import type { SweepDefinition, SweepRecord } from './sweep.ts';
import type { CredentialStatus } from '../main/credentials/index.ts';
import type { ChangeDraft, ChangePrice, ChangePriceRequest } from '../main/config/draft.ts';
import type { SyncContract } from './sync.ts';
import type { LaunchReadRequest, LaunchReading } from '../main/launch-file/index.ts';
import type { VocabularyJoinRequest, VocabularyReading } from '../main/vocabulary/index.ts';
import type { DesignRecord, DesignSampleRef, DesignWriteRequest } from './design.ts';
import type { Bill, BillKey, BillQuestion } from './bill.ts';
import type { QueryDraft } from './query.ts';
import type { QueryScore } from '../main/query/index.ts';
import type { OutcomesRead } from '../main/fossil/outcomes.ts';
import type { RehearsalReport } from './rehearsal.ts';
import type { SampleRead } from '../main/sample/index.ts';
import type {
  ExpectationConfirmRequest,
  ExpectationRead,
  ExpectationWrite,
} from './expectation.ts';
import type { ReconstructionRead, ReconstructionReadRequest } from '../main/reconstruct/index.ts';
import type { ReachabilityReading, ReachabilityRequest } from './reachability.ts';
import type {
  ExperimentModeCost,
  ExperimentModeRequest,
  ExperimentPreflight,
  ExperimentRunRequest,
  ExperimentStep,
  Trial,
} from './experiment.ts';
import type { ExpectationAnswer, ExpectationRequest } from './expectation.ts';
import type { ComposedChange, ComposedChangeRequest } from './change.ts';
import type { Verdict, VerdictReadRequest, VerdictRequest, VerdictState } from './verdict.ts';
import type { PairingReport } from './pairing.ts';
import type { ClusterDeclaration } from './cluster.ts';
import type { DatasetIndex } from './lerobot.ts';
import type { TakeSummary } from './take.ts';
import type { Claim, ClaimDesign, ClaimWrite } from './claim.ts';
import type { CorpusRow } from './corpus.ts';
import type { TakeChip, TakeChipRequest, TakeTable } from './takes.ts';
import type { PreflightReport, PreflightRequest } from './preflight.ts';
import type { ShelfReport } from './shelf.ts';
import type { HubDatasetInfo, HubFetchReport, HubPart, HubSearch } from './hub.ts';
import type { HubTokenStatus } from '../main/hub/token.ts';
import type { GitBranches, GitCloneEvent, GitDiff, GitResult, GitStatus } from './git.ts';
import type { GitCommitView } from '../main/git/index.ts';
import type { McpCallView, McpResult, McpServerView, McpServerWrite, McpToolView } from './mcp.ts';
import type { McpListView } from '../main/ipc/mcp.ts';
import type { SkillInstallResult, SkillPacksView, SkillResult, SkillUrlReview, SkillView } from './skills.ts';
import type { SkillList } from '../main/skills/index.ts';
import type { BisectReport } from './bisect.ts';
import type { LaneReport } from './lanes.ts';
import type { ArtefactPairRequest, DivergenceReport } from './events.ts';
import type { TrialReport, TrialRequest } from './trial.ts';
import type { IndexAnswer, IndexQuery, RigLine } from './search.ts';
import type { RigRecord } from './rig.ts';
import type { RigConnectReport } from '../main/rig/session.ts';
import type { RecorderAnswer } from '../main/recorder/session.ts';
import type { RecordedSessionRow } from '../main/ipc/recorder.ts';
import type { DiscardReason } from './recorder.ts';
import type { RigAnswer, RigCapabilities, RigCapture, RigFrameRef, RigReset, RigState } from '../main/rig/agent.ts';
import type { ReferenceSetListing } from '../main/data/index.ts';
import type { Admission, PinAnswer, RegistryListing } from './registry.ts';
import type { LadderView, ReleaseGate, SuiteView, TaskSuite } from './suite.ts';
import type {
  ProjectReadRequest,
  ProjectText,
  ProjectTree,
  ProjectWriteRequest,
  SymbolReferenceReport,
  SymbolReferenceRequest,
  SymbolRenameReport,
  SymbolRenameRequest,
} from './project.ts';
import type { OverlayApplyResult, OverlayDiff, OverlayFix, OverlaySnapshot } from './overlay.ts';
import type { TerminalOpenRequest, TerminalSession, TerminalSize } from './terminal.ts';
import type { HypothesisFolder } from '../main/hypothesis/index.ts';
import type { RunSheet } from '../main/run-sheet/index.ts';
import type { TakeLedgerView } from '../main/take-ledger/index.ts';
import type {
  AgentProviderWrite,
  AgentStatus,
  AgentTurnRequest,
  AgentTurnResult,
  ProviderKind,
} from './agent.ts';
import type {
  ApprovalRule,
  CodeAnswer,
  CodeEvent,
  CodePaneState,
  CodeProposal,
  CodeProposeResult,
  CodeRefusal,
  CodeUndoResult,
} from './code.ts';

export const PLATFORMS = ['darwin', 'win32', 'linux'] as const;

export type Platform = (typeof PLATFORMS)[number];

/**
 * Two evaluations to compare, named by the index they live in. `indexFile` comes from the
 * fossil index view; `root` is accepted too, and resolves through the same ingest, so a
 * station holding one and not the other does not fail silently.
 */
/** What an action is asked to work over, without the write switch the main process owns. */
export interface ActionRunContext {
  readonly root: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

export interface AuditRequest {
  readonly root: string;
  readonly episodes?: number;
  readonly budgetMs?: number;
  /** The robot's declared travel, when the caller has it; absent means joint limits are not asserted. */
  readonly jointLimits?: {
    readonly lower: readonly number[];
    readonly upper: readonly number[];
  };
  /** Joint names in the state vector's order, when the caller knows them. */
  readonly jointNames?: readonly string[];
}

export interface PairRequest {
  readonly candidateId: number;
  readonly baselineId: number;
  readonly indexFile?: string;
  readonly root?: string;
  readonly confidence?: number;
  /** How the shared seeds were clustered, when the caller knows. */
  readonly clusters?: ClusterDeclaration;
}

export interface ComposeRequest {
  readonly file: string;
  readonly cli?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly roots?: readonly string[];
}

/** K31 (M5): one approval the agent is waiting on, in one line with the full call on hover. */
export interface OperationAskView {
  readonly askId: string;
  readonly runId: string | null;
  readonly tool: string;
  readonly line: string;
  readonly detail: string;
}

export interface KeplerBridge {
  readonly version: string;
  readonly platform: Platform;
  /** K31 (M5): the CPU, so a screen can say whether LeRobot runs here (x64 Macs cannot). */
  readonly arch?: string;
  /**
   * The operation surface: the typed operations it may call, one run at a time, the stop, the record.
   *
   * `operationRun` returns an id at once and the run speaks through `onOperationEntry`, so a pane
   * shows a row as it lands rather than a spinner that becomes a list. `operationRecord(id)` reads the
   * same rows back from the shared transcript, which is what makes a stopped run still readable.
   */
  /**
   * What the person has agreed may leave this machine: the state, the bytes that would leave, the
   * grant and the withdrawal. A grant is its own call rather than a settings write, because it is an
   * event with a class, a time and a revocation.
   */
  consentState(): Promise<ConsentStateView>;
  consentPreview(): Promise<ConsentPreview>;
  consentGrant(request: ConsentGrantRequest): Promise<ConsentStateView>;
  consentWithdraw(): Promise<ConsentStateView>;
  operationCatalogue(): Promise<OperationCatalogueView>;
  operationRun(request: {
    readonly prompt: string;
    readonly root: string | null;
    /** K31 (M4): the earlier turns of this conversation, oldest first. */
    readonly history?: readonly { readonly prompt: string; readonly answer: string }[];
    /** K31 (M4): 'plan' reads and proposes numbered steps; the acting tools are withheld. */
    readonly mode?: 'agent' | 'plan';
    /** K31 (M5): false sends the whole history uncompacted (Settings › Agent). */
    readonly compact?: boolean;
    /** K31 (M5): false leaves AGENTS.md and .kepler/rules out (Settings › Agent). */
    readonly rules?: boolean;
    /** K31 (M5): 'ask' waits for the person before a job or a quota spend; 'auto' does not. */
    readonly approvals?: 'ask' | 'auto';
  }): Promise<{ readonly id: string }>;
  /** K31 (M5): the agent asks before a tool that starts a job or spends quota. */
  onOperationAsk(listener: (ask: OperationAskView) => void): () => void;
  operationAnswer(request: { readonly askId: string; readonly allow: boolean }): Promise<boolean>;
  /**
   * A coordinated investigation: one question, four lanes, one merged record. The roles are the
   * coordinator's own names; an unknown one is refused rather than started with an empty remit.
   */
  operationInvestigate(request: {
    readonly prompt: string;
    readonly root: string | null;
    readonly roles: readonly OperationRoleId[];
    readonly parallel?: boolean;
    readonly history?: readonly { readonly prompt: string; readonly answer: string }[];
    readonly approvals?: 'ask' | 'auto';
  }): Promise<{ readonly id: string }>;
  operationCancelLane(request: { readonly id: string; readonly index: number }): Promise<{ readonly stopped: boolean; readonly sentence: string | null }>;
  operationCancel(id: string): Promise<{ readonly stopped: boolean; readonly sentence: string | null }>;
  operationRecord(id: string): Promise<OperationRun | null>;
  operationRuns(limit?: number): Promise<readonly OperationRun[]>;
  onOperationEntry(listener: (entry: TranscriptEntry) => void): () => void;
  /**
   * Prose as it is written, tagged with its run. Not a row and saved nowhere: the row lands once,
   * when the generation is done, so a person sees the answer arriving without the record growing a
   * line per token.
   */
  onOperationDelta(listener: (delta: { readonly runId: string | null; readonly text: string }) => void): () => void;
  /**
   * Thinking as it is written, in its own stream so the pane can label it as the model's reasoning
   * rather than its answer. A thinking model can be silent in prose for minutes while it works.
   */
  onOperationThinking(listener: (delta: { readonly runId: string | null; readonly text: string }) => void): () => void;
  /** Opens a dataset folder and returns the index computed from it. */
  openDataset(root: string): Promise<DatasetIndex>;
  /** Asks the machine what it can decode at, for a set of camera tiles. */
  allocateBudget(request: AllocateRequest): Promise<BudgetReport>;
  /** Reads a lab's train and eval history and returns the index, parsed. */
  fossilIndex(root: string): Promise<FossilIndexView>;
  /**
   * Composes a config the way the launcher would, with every value's provenance and
   * every `_target_` resolved to the file and line that defines it.
   */
  composeConfig(request: ComposeRequest): Promise<ComposedConfig>;
  /**
   * The workbench over the folder this window opened: its tree, one file's text, and the
   * symbol calls behind a `_target_` row. The renderer never touches the file system; a
   * save and a rename are two calls that name what a person asked for, and the main
   * process decides whether the path is inside the folder before it writes.
   */
  projectTree(root: string): Promise<ProjectTree>;
  /** Read a project once and return what is found, what is unknown, and the bounds of the walk. */
  workspaceScan(request: { readonly root: string }): Promise<WorkspaceScanView>;
  /** The one approved executable load; the panel's button is the approval. */
  workspaceLoad(request: WorkspaceLoadRequestView): Promise<WorkspaceLoadView>;
  /** The last live probe's status for this project, or none. Measurements stay in the cache. */
  workspaceProbeStatus(request: { readonly root: string }): Promise<LiveProbeStatusView>;
  /** The four published models, with their counts and the features the parser could not hold. */
  embodimentBuiltins(): Promise<BuiltinModelsView>;
  /** One ten-second diagnostic run of a published model, with its step log. */
  simulateModel(request: { readonly id: string }): Promise<SimulateResult>;
  readProjectFile(request: ProjectReadRequest): Promise<ProjectText>;
  writeProjectFile(request: ProjectWriteRequest): Promise<ProjectText>;
  /** Every place one symbol is named: its definition and the `_target_` values that name it. */
  symbolReferences(request: SymbolReferenceRequest): Promise<SymbolReferenceReport>;
  /** Renames the definition and every `_target_` that names it, and reports the lines written. */
  renameSymbol(request: SymbolRenameRequest): Promise<SymbolRenameReport>;
  /** Writes a non-destructive physical fix into the project overlay and returns an undo receipt. */
  applyOverlayFix(request: { readonly root: string; readonly fix: OverlayFix }): Promise<OverlayApplyResult>;
  /** Previews a canonical sidecar diff without changing the project. */
  previewOverlayFix(request: { readonly root: string; readonly fix: OverlayFix }): Promise<OverlayDiff>;
  /** Restores the previous overlay only if no newer edit replaced this receipt's write. */
  undoOverlayFix(request: { readonly root: string; readonly snapshot: OverlaySnapshot }): Promise<void>;

  /**
   * The glue pane: a shell in the folder this window opened, the keys that go into it, the
   * line a person submitted, and the record of the session so far. The renderer never sees
   * the pty; it names a session and the main process decides what the record keeps.
   */
  terminalOpen(request: TerminalOpenRequest): Promise<TerminalSession>;
  terminalWrite(id: string, data: string): Promise<void>;
  terminalCommand(id: string, line: string): Promise<TerminalSession>;
  terminalResize(id: string, size: TerminalSize): Promise<void>;
  terminalClose(id: string): Promise<TerminalSession>;
  terminalSessions(limit?: number): Promise<readonly TerminalSession[]>;
  onTerminalOutput(listener: (id: string, data: string) => void): () => void;

  /**
   * Every hypothesis in a folder, rerun against the corpus its own scope names. The window
   * renders what this returns rather than deciding a verdict of its own.
   */
  hypotheses(folder: string): Promise<HypothesisFolder>;

  /**
   * The run sheet for one attempt: the four keys it carries, and every other attempt in the
   * book that shares each key, with the episodes its takes folder names.
   */
  runSheet(attemptId: string): Promise<RunSheet>;

  /**
   * The ledger over one dataset (1.17): what its takes add up to, what the rejected ones were
   * rejected for, and the rate each channel recorded at.
   */
  takeLedger(root: string): Promise<TakeLedgerView>;

  /**
   * The demo channel (E1). `name` is one of `brief`, `compare`, `audit`,
   * `code-proposal` or `handoff`; the application enters that beat's state and the
   * surface puts `data-beat-ready` on the root once its own content exists.
   */
  demoBeat(name: string): Promise<{ ok: boolean }>;

  /**
   * The paired audit of two evaluations: the seeds they share, the three outcomes, and a
   * refusal with its reason when they cannot be compared.
   */
  pair(request: PairRequest): Promise<PairingReport>;

  /**
   * The scan of a dataset's frames: every flag names an episode and a frame, and carries
   * the numbers it came from. The demo renders this rather than a recorded report, so the
   * beat on screen is the product's own argument about the folder in front of the room.
   */
  audit(request: AuditRequest): Promise<AuditReport>;
  /** K31 (M2): ranked data quality, an exclusion into the ledger, and a saved slice. */
  /** K31 (M9): the project's org policy, and the local profile's export and delete. */
  orgRead(request: { readonly root: string | null }): Promise<OrgReading>;
  profileExport(): Promise<ProfileExport | null>;
  profileDelete(request: { readonly confirmation: string }): Promise<ProfileDeletion>;
  dataQuality(request: { readonly root: string }): Promise<DatasetQuality>;
  dataExclude(request: { readonly root: string; readonly episode: number; readonly flag?: string | null }): Promise<ExcludeAnswer>;
  dataSaveSlice(request: { readonly root: string; readonly episodes: readonly number[] }): Promise<{ path: string; sentence: string }>;
  dataNewVersion(request: { readonly root: string; readonly episodes: readonly number[] }): Promise<NewVersionAnswer>;
  dataDiff(request: { readonly left: string; readonly right: string }): Promise<DatasetDiff>;
  /** A1: the Surgery plan for these episodes. Preview only; it writes nothing. */
  dataSurgeryPreview(request: { readonly root: string; readonly episodes: readonly number[] }): Promise<SurgeryPlan>;
  /** A3: the training demonstrations closest to one rollout, computed on the CPU. */
  attributeNearest(request: { readonly root: string; readonly episode: number; readonly budgetMs?: number }): Promise<AttributeAnswer>;
  /** B5: one episode's own indices, arrivals and camera spans, for the Inspect station. */
  inspectEpisode(request: { readonly root: string; readonly episode: number }): Promise<InspectEpisode>;
  /** B4: probe the local Ollama server's tags. Reads only; never starts a server. */
  agentOllama(): Promise<OllamaProbe>;
  /** The optional Kyros Labs account. The session itself never crosses the bridge. */
  accountStatus(): Promise<AccountState>;
  accountMethods(): Promise<AccountMethods>;
  accountEmail(request: { readonly email: string }): Promise<AccountAnswer>;
  accountVerify(request: { readonly email: string; readonly code: string }): Promise<AccountAnswer>;
  accountOAuth(provider: OAuthProvider): Promise<AccountAnswer>;
  /** "Sign in": the Kyros Labs site in the browser, which hands the session back. */
  accountBrowser(): Promise<AccountAnswer>;
  accountLocal(): Promise<AccountState>;
  accountSignOut(): Promise<AccountState>;
  onAccountChanged(listener: (account: AccountState) => void): () => void;
  dataEpisode(request: { readonly root: string; readonly episode: number }): Promise<EpisodeSignal | null>;
  /** K31: a LeRobot v2 episode's camera videos (one mp4 per camera), by absolute path. */
  dataVideos?(request: { readonly root: string; readonly episode: number }): Promise<readonly { readonly key: string; readonly file: string; readonly from?: number; readonly to?: number }[]>;
  /** K31: a ROS 2 recording's camera frame at a time, as recorded; null when it has no compressed camera. */
  dataFrame?(request: { readonly root: string; readonly episode: number; readonly seconds: number; readonly topic?: string }): Promise<{ readonly topic: string; readonly cameras: readonly string[]; readonly dataUrl: string; readonly at: number } | null>;


  /**
   * The folder a person chooses, from the platform's own dialog. Null when they cancel,
   * and a refusal when a scan is already running.
   */
  openFolder(): Promise<string | null>;

  /**
   * Record a person's judgement on one episode. Append only: a change of mind is a second
   * verdict naming the row it supersedes, never an edit.
   */
  verdict(request: VerdictRequest): Promise<Verdict>;

  /**
   * The judgements a folder carries, one row per episode with the judgement in force. The
   * ring is drawn from this, so it survives a restart rather than a session.
   */
  verdicts(request: VerdictReadRequest): Promise<VerdictState[]>;

  /**
   * The composed change: four bands over one call — the text that moved, what the config
   * composes to once flags and interpolation are applied, the vocabulary consequences in
   * sentences, and a verdict. A model edit with no reference is refused.
   */
  change(request: ComposedChangeRequest): Promise<ComposedChange>;

  /**
   * Score a discriminating query: this dataset's own per-episode measurements against that
   * evaluation's own per-episode outcomes. The rows are the corpus a bar counts, and an episode
   * whose column or outcome could not be read carries `null` rather than `false`.
   */
  scoreQuery(request: { root: string; evaluation: string; draft: QueryDraft }): Promise<QueryScore>;

  /**
   * Every evaluation's per-episode outcome in the folder, which is what the episode table orders by
   * and what its header counts: the failures of the evaluation in view, and whether another run
   * failed the same episode.
   */
  outcomes(root: string): Promise<OutcomesRead>;

  /**
   * The refusal rehearsal, run by the window: the same six cases CI runs, the same six lines, and
   * the verdict. It writes into the app's own scratch folder rather than the folder a person has
   * open, and it verifies its bundle through the product's own admission path.
   */
  rehearse(): Promise<RehearsalReport>;

  /**
   * The expectation a person typed before the run (1.23): three typed columns on the attempt, written
   * once, read back by the brief, and confirmed at the moment they accept the iteration.
   */
  expectationWrite(request: ExpectationWrite): Promise<ExpectationRead>;
  expectationRead(request: { attemptIds: readonly string[] }): Promise<ExpectationRead>;
  expectationConfirm(request: ExpectationConfirmRequest): Promise<ExpectationRead>;

  /**
   * The sample a dataset holds: its episodes' initial states, digested so the same state is the same
   * state twice, ordered by an evaluation's own failures. It refuses in words rather than answering
   * an empty sample, because a sample nobody could read is not a sample of nothing.
   */
  sample(request: { root: string; evaluation?: string | null }): Promise<SampleRead>;

  /**
   * One episode's commanded and recorded joint streams, for the reconstruction to replay through the
   * arm model the window draws. It answers with the streams or with the sentence that says why the
   * recording holds none, never with an empty pair of columns dressed as an episode.
   */
  reconstructRead(request: ReconstructionReadRequest): Promise<ReconstructionRead>;
  /**
   * The reachability refusal: a scene and a task in, one sentence with its numbers out, before any
   * dataset, checkpoint or run exists. `"pick up the red cup"` comes back impossible in the first
   * second when the jaws do not open that far, or when the cup is past the arm.
   */
  reachability(request: ReachabilityRequest): Promise<ReachabilityReading>;
  /**
   * The loop: one sentence in, one trial out, with a row per step either run or refused by name.
   *
   * The channel asks this machine whether a person is there before it signs, so the presence the
   * trial's claim records is an answer rather than an argument a surface can supply.
   */
  runExperiment(request: ExperimentRunRequest): Promise<Trial>;
  /** Stop the run this window started; it unwinds at its next step and writes no claim. */
  cancelExperiment(): Promise<{ readonly ok: boolean }>;
  /**
   * The same sentence, read only as far as the reachability refusal that costs nothing.
   *
   * Separate from `runExperiment` rather than a flag on it, because the two answer different
   * questions: this one is "can the arm do this at all", asked in the first second and writing no
   * file, and a surface asks it before it spends a person's ten minutes.
   */
  checkExperiment(sentence: string): Promise<ExperimentPreflight>;
  /**
   * What a mode would cost on this machine, measured by stepping one episode of it.
   *
   * A surface offers the choice with the number beside it, and reads the refusal out of the same
   * answer: a physics cost of `null` with a sentence is how a machine without a simulator says so
   * before anything starts, rather than a run that quietly measured the other world.
   */
  experimentModeCost(request: ExperimentModeRequest): Promise<ExperimentModeCost>;
  /**
   * Each row as the run pushes it, so nine steps are watched rather than printed when the run ends.
   * The row is the trial's own row, not a summary of it.
   */
  onExperimentProgress(listener: (row: ExperimentStep) => void): () => void;
  /** Finish a claim a run already wrote, now that somebody is at the machine to authorise it. */
  signExperiment(folder: string): Promise<{
    readonly verified: boolean;
    readonly verify: string | null;
    readonly bundle: string | null;
    readonly sentence: string;
  }>;
  /**
   * The way in for a change: the text of a config file a person picked, and the same change priced in
   * one call. Both refuse by name — a way in that fails quietly looks like a way in that works.
   */
  /** A launch file read against its workspace: the arguments, the includes, and what is wrong. */
  launchRead(request: LaunchReadRequest): Promise<LaunchReading>;
  /**
   * The vocabulary join: the model's joints, the dataset's names, the modality slices and the
   * policy's width, held against each other, with the position where they stop agreeing.
   */
  joinVocabulary(request: VocabularyJoinRequest): Promise<VocabularyReading>;
  /** The simultaneity contract for a dataset: measured, assumed, or unknown, in one sentence. */
  syncContract(root: string): Promise<SyncContract>;
  changeDraft(request: { readonly file: string }): Promise<ChangeDraft>;
  changePrice(request: ChangePriceRequest): Promise<ChangePrice>;

  /**
   * The bill for knowing: what the fit, the evaluation, a rerecord and a decisive reference
   * set would cost, from this project's own finished attempts.
   */
  bill(request: { root: string; key?: BillKey; question: BillQuestion }): Promise<Bill>;

  /**
   * The expectation: three typed columns, checked against the dataset the run will read at
   * entry, and compared against the result on return.
   */
  expectation(request: ExpectationRequest): Promise<ExpectationAnswer>;

  /** The closed registry of actions over the open folder. A surface cannot invent one. */
  actions(): Promise<readonly ActionRegistryEntry[]>;

  /** The dry run: the action itself with its writes suppressed, returning what it would do. */
  preview(id: WorkspaceActionId, context: ActionRunContext): Promise<ActionPreview>;

  /** The real call, whose receipt names what actually landed. */
  perform(id: WorkspaceActionId, context: ActionRunContext): Promise<ActionReceipt>;

  /**
   * Everything a fact made stale, recomputed in one pass and measured. A surface calls this
   * after an action reports what it wrote, with the facts that action declares.
   */
  recompute(request: RecomputeRequest): Promise<LoopResult>;
  /**
   * Reads what this machine already has, and reports progress while it reads. The scan
   * never asks for a path, a key or an account: it reads the engineer's own disk.
   */
  adoption(request?: AdoptionScanRequest): Promise<AdoptionReport>;
  /** The sources as they settle, so the first launch shows what it is reading. */
  onAdoptionProgress(listener: (progress: readonly SourceProgress[]) => void): () => void;

  /**
   * The attempts the book holds, newest first, and one by id. Reading is how a caller learns
   * how a run ended: submitting never waits for it.
   */
  attempts(limit?: number): Promise<readonly AttemptRecord[]>;
  attempt(id: string): Promise<AttemptRecord>;

  /** Records the plan and starts it. Resolves with the row, not with the exit. */
  launch(plan: LaunchPlan): Promise<AttemptRecord>;

  /**
   * Every episode an attempt's takes folder holds, as rows rather than pixels. A folder that
   * is gone is a refusal: an empty list is the claim that the run produced nothing.
   */
  takes(id: string): Promise<readonly TakeSummary[]>;

  /**
   * The claims a folder's ledger holds, oldest first. A row that is not a claim is a refusal
   * naming its line, never a row left out.
   */
  claims(into: string): Promise<readonly Claim[]>;

  /**
   * File the claim this folder can prove, and answer with what was written or what is missing.
   *
   * The surface names the folder and nothing else: every pin is a fact about the folder, and a
   * folder that cannot prove one gets an incomplete claim recorded in the ledger rather than a
   * claim that looks complete.
   */
  fileClaim(request: {
    root: string;
    into?: string;
    design?: ClaimDesign | null;
  }): Promise<ClaimWrite>;

  /**
   * Every attempt this machine recorded: the book's, and the open lab folder's when `root` names
   * one. Rows carry what the record can say and a sentence where it cannot.
   */
  corpus(request?: { root?: string }): Promise<readonly CorpusRow[]>;

  /**
   * The rehearsal a queue commits a run on (spec 2.8): the dataset resolves, the config composes,
   * the checkpoint is on disk, the interpreter and torch answer, the policy's shape matches the
   * observation space, and the target is a slug. Seven rows and no verdict word.
   */
  preflight(request: PreflightRequest): Promise<PreflightReport>;

  /**
   * The checkpoint shelf (spec 2.10): every checkpoint a run left on disk with its step, size, age,
   * parameter count, the metric at that step, and whether it can be resumed.
   */
  shelf(request: { readonly attemptRoot: string; readonly budgetBytes?: number }): Promise<ShelfReport>;
  shelfAct?(request: { readonly attemptRoot: string; readonly cell: string; readonly action: 'export' | 'delete' }): Promise<{ readonly ok: boolean; readonly sentence: string }>;

  /**
   * The bisect (spec 2.16): the members named in the order they happened, each read from its own
   * evaluation, with the pairing verified before any flip is counted.
   */
  bisect(request: {
    readonly members: readonly { readonly label: string; readonly file: string }[];
    readonly root?: string;
  }): Promise<BisectReport>;

  /**
   * The lanes (spec 2.9): the run's per-step numbers and the machine's own, on one axis, sampled
   * while `live` is true and stopped when it is false.
   */
  lanes(request: { readonly attemptRoot: string; readonly live?: boolean }): Promise<LaneReport>;

  /**
   * The divergence ledger (spec 2.14): two artefacts of the open folder held as one and aligned on
   * event rather than on the clock.
   */
  events(request: ArtefactPairRequest): Promise<DivergenceReport>;

  /**
   * The paired trial (spec 2.21): two arms over the same states, one row per state per arm, with the
   * statistic computed over the states the arms disagreed on.
   */
  trial(request: TrialRequest): Promise<TrialReport>;

  /**
   * The take table over the open dataset (spec 2.7): one row per episode, computed from the
   * dataset's own parquet and joined to the folder's verdicts. A folder that cannot be read
   * answers with the sentence rather than throwing, because a query surface that dies on a bad
   * folder is a query surface nobody can ask about a bad folder.
   */
  takesTable(request: { readonly root: string; readonly limit?: number }): Promise<TakeTable>;

  /** The questions a person saved, in the order they were saved. */
  takeChips(): Promise<readonly TakeChip[]>;
  /** Saves a question under a name, replacing the chip with that name. */
  saveTakeChip(request: TakeChipRequest): Promise<TakeChip>;
  removeTakeChip(id: string): Promise<readonly TakeChip[]>;

  /**
   * The index over those attempts: the three questions a person asks their memory — what has been
   * tried for this symptom, what is like the attempt I am looking at, and who ran this policy on
   * this rig — answered from an FTS5 index and a change vector, with the rig named.
   */
  searchIndex(
    request: IndexQuery & { readonly root?: string; readonly limit?: number },
  ): Promise<IndexAnswer & { readonly rigs: readonly RigLine[]; readonly written: number }>;

  /**
   * The reference sets a dataset folder has pinned, newest first, for the data diff.
   *
   * A read: the pins are write-once files beside the dataset, so nothing here makes one.
   */
  referenceSets(root: string): Promise<ReferenceSetListing>;

  /**
   * The registry this profile holds: every admitted policy under the address its own bytes hash
   * to, with the six lines the conformance suite printed when it admitted it.
   */
  registry(): Promise<RegistryListing>;

  /**
   * Runs the conformance suite over a bundle folder and stores it under its own address. The
   * answer carries the entry, or the sentence and the report it refused on.
   */
  admitBundle(bundle: string): Promise<Admission>;

  /**
   * Records the key that signed one admitted entry, so its identity line can say `pinned by you on
   * <date>`. The key comes from the stored envelope, not from this call.
   */
  pinRegistryKey(address: string): Promise<PinAnswer>;

  /**
   * The task suites this profile holds: a versioned set of initial states with the reference set
   * root it pins, read from its file rather than remembered from whoever wrote it.
   */
  suiteList(): Promise<{ readonly suites: readonly SuiteView[]; readonly unreadable: readonly string[] }>;

  /** Writes a suite from the newest pin of a dataset folder, and reads it back. */
  suiteFromDataset(root: string): Promise<SuiteView>;

  /** Saves a suite after its release list was edited, and answers with what the disk says. */
  saveSuite(suite: TaskSuite): Promise<SuiteView>;

  /**
   * The suite page: the versioned suite, the claims the registry holds over its reference set
   * with their intervals and machines, and the verdict the gate last wrote for it.
   */
  ladder(request: { readonly id: string; readonly suiteVersion: string }): Promise<LadderView>;

  /**
   * The tag gate: a release goes out only when every policy the suite names has a verified claim
   * over this suite's set. The answer carries the lines it printed and the refusals it named.
   */
  gateRelease(request: { readonly id: string; readonly suiteVersion: string }): Promise<ReleaseGate>;

  /**
   * The machine this run is about to happen on, written beside the attempt before it starts.
   *
   * Asked once, at the only moment the machine is the machine that ran it. A rig written later
   * would describe whoever read the record instead.
   */
  recordRig(attemptId: string): Promise<RigRecord>;

  /**
   * The rig: one connection, six calls, and every one of them answerable with a refusal.
   *
   * A surface asks `rigConnect` and gets the record it may draw; the calls after it are what make a
   * take possible, and each says why it could not happen rather than throwing. A connection that
   * nobody opened answers `no rig is connected`, which is the truth.
   */
  rigConnect(): Promise<RigConnectReport>;
  rigStatus(): Promise<{ readonly connected: { readonly name: string; readonly simulation: boolean } | null; readonly capabilities: RigCapabilities | null }>;
  rigState(): Promise<RigAnswer<RigState>>;
  rigAct(joints: readonly number[]): Promise<RigAnswer<{ readonly joints: readonly number[] }>>;
  /** K31 (M7): drive the simulated rig by hand while a take records. */
  teleopMode(request: { readonly on: boolean }): Promise<{ readonly on: boolean }>;
  teleopInput(request: { readonly dx: number; readonly dy: number }): Promise<{ readonly dx: number; readonly dy: number }>;
  rigReset(pose?: readonly number[]): Promise<RigAnswer<RigReset>>;
  rigCapture(request: { readonly dir: string; readonly frames: number }): Promise<RigAnswer<RigCapture>>;
  rigFrame(dir: string): Promise<RigAnswer<RigFrameRef>>;
  /** The folder the rig writes live frames into, so a strip can read them by path. */
  rigWatch(): Promise<string>;
  /** The task card as the campaign wrote it, and where it was read from. */
  rigCard(): Promise<RigAnswer<{ readonly path: string; readonly text: string }>>;
  rigClose(): Promise<{ readonly ok: true; readonly value: null }>;

  /**
   * The recorder: a live session written as the take table the gates already read.
   *
   * Every call answers with the pane's whole state rather than a delta, because a start, a keep and
   * a discard all move the take line and the session's totals at once. A discard carries its reason
   * from the closed list, and a reason this build does not know is refused by name.
   */
  recorderOpen(): Promise<RecorderAnswer>;
  recorderStart(): Promise<RecorderAnswer>;
  recorderKeep(): Promise<RecorderAnswer>;
  recorderDiscard(reason: DiscardReason): Promise<RecorderAnswer>;
  recorderView(): Promise<RecorderAnswer>;
  /** The sessions on disk, newest first: where each table is and what its takes add up to. */
  recorderSessions(): Promise<readonly RecordedSessionRow[]>;

  /**
   * A fit: submit records before it sends, poll asks once, and the queue is one read over every
   * job in flight with each remote sighting folded in.
   */
  submitFit(request: FitSubmitRequest): Promise<AttemptRecord>;
  pollFit(attemptId: string): Promise<AttemptRecord>;
  queue(limit?: number): Promise<readonly QueueRow[]>;

  /**
   * What a finished checkpoint is worth: it drives the environment over the same episodes the arm it
   * replaced drove, and the answer is the comparison, not the file. This runs two attempts, so it
   * answers when they have ended.
   */
  scoreCheckpoint(attemptId: string): Promise<FitScore>;

  /**
   * A sweep: a definition a person edits, the runs it produced, and the winner they promote.
   *
   * `runSweep` asks every question the definition names, each as an ordinary attempt, and answers
   * when the last one has ended — which is minutes, not a keystroke. The progress stream is how a
   * surface shows a sweep happening rather than a spinner.
   */
  /**
   * The person's own Kaggle credential: whether one is there and whose it is, adding one, forgetting
   * one. The key goes in and never comes back out — a surface that can render a secret will render
   * it into a screenshot eventually, and the only reliable fix is not having it.
   */
  credentialStatus(): Promise<CredentialStatus>;
  /**
   * An on-demand update check. It answers in a sentence a person reads rather than a status code,
   * because the answer this build gives most often is "this beta does not update itself".
   */
  checkForUpdate(): Promise<{ readonly status: string; readonly sentence: string }>;
  /** Reveal a dmg the guard has already verified, in Finder. */
  revealUpdate(update: { readonly version: string; readonly path: string }): Promise<{ readonly ok: boolean; readonly sentence: string }>;
  /**
   * Which update channel this build is on, and the facts that decided it.
   *
   * A property of the build, not a preference: an unsigned beta answers `manual` because it cannot
   * secure a feed, and only a signed build answers `stable`. Nothing writes this.
   */
  updateChannel(): Promise<UpdateChannelView>;
  /** Open the folder the application's own log is written to, creating it if this is the first run. */
  openLogsFolder(): Promise<LogsFolderView>;
  /**
   * Write one diagnostics zip — the build, the recent log and the crash reports — where the person
   * chooses. Null `path` on a cancelled dialog, and the sentence says so.
   */
  exportDiagnostics(request?: { readonly path?: string; readonly quick?: boolean; readonly note?: string; readonly station?: string }): Promise<DiagnosticsExportView>;
  /** What this boot is running without, decided before the app was ready. */
  safeMode(): Promise<{ readonly on: boolean; readonly sentence: string }>;
  /**
   * What the window is owed about a renderer it lost: the sentence and the report it names.
   *
   * A renderer death does not take the main process with it, so this outlives the page that could
   * have shown it — the reload that follows asks on mount, and so does a boot that followed one.
   */
  crashNotice(): Promise<{ readonly on: boolean; readonly sentence: string; readonly report: string | null }>;
  /** The redacted report and the mail URL that carries it; nothing is sent from here. */
  prepareFeedback(): Promise<{ readonly ok: boolean; readonly preview: string; readonly mailto: string | null; readonly sentence: string }>;
  /** The menu's two doors, so a menu item opens the sheet's own group rather than a second sheet. */
  onOpenUpdates(listener: () => void): () => void;
  onOpenFeedback(listener: () => void): () => void;
  saveCredential(credential: { readonly username: string; readonly key: string }): Promise<CredentialStatus>;
  forgetCredential(): Promise<CredentialStatus>;
  onOpenCredentials(listener: () => void): () => void;

  saveSweep(definition: SweepDefinition): Promise<SweepDefinition>;
  sweeps(): Promise<readonly SweepDefinition[]>;
  sweep(id: string): Promise<SweepRecord | null>;
  runSweep(id: string): Promise<SweepRecord>;
  promoteSweep(request: { readonly id: string; readonly attemptId: string }): Promise<SweepRecord>;
  onSweepProgress(listener: (progress: { readonly kind: string; readonly attemptId: string | null; readonly text: string }) => void): () => void;

  /**
   * Whether the simulation environment exists, and the call that builds it. The build reports its
   * steps on `onEnvProgress` rather than resolving silently, because an install is a process.
   */
  envStatus(): Promise<EnvStatus>;
  envBuild(): Promise<EnvStatus>;
  onEnvProgress(listener: (progress: EnvProgress) => void): () => void;

  /**
   * The intake ladder over a foreign corpus (spec 3.2). Detection answers what the folder is and
   * the evidence for it; a conversion answers with the card a person reads — the takes it produced,
   * the fields it mapped, the holes it names — and reports each rung on `onIntakeProgress`.
   */
  intakeDetect(root: string): Promise<IntakeDetection>;
  intakeConvert(request: IntakeRequest): Promise<IntakeReport>;
  onIntakeProgress(listener: (progress: readonly IntakeProgress[]) => void): () => void;

  /**
   * The dataset hub (layer 2): what exists out there, what one dataset's card says, and the fetch
   * that brings part of it home. Public datasets need no account, so the search and the card work on
   * a first launch with nothing configured.
   */
  /**
   * Testing a robot model (K31, M1): search the Hub's LeRobot models, check one against a benchmark,
   * start it on Kaggle, follow it, and read its score, simulator faults and paired comparison.
   */
  modelTestSearch(request: { readonly query: string; readonly limit?: number }): Promise<{ results: HubModelCard[]; refusal: string | null }>;
  modelTestCheck(request: { readonly request: ModelTestRequest; readonly compareWith?: string | null }): Promise<ModelTestCheck>;
  modelTestStart(request: {
    readonly request: ModelTestRequest;
    readonly compareWith?: string | null;
    readonly project?: string | null;
  }): Promise<ModelTestRecord>;
  modelTestList(): Promise<ModelTestRecord[]>;
  /** K31: the checkpoint regression watch: each new checkpoint tested against the one before. */
  watchList?(): Promise<WatchView[]>;
  watchAdd?(request: {
    readonly runDir: string;
    readonly benchmark: string;
    readonly episodes: number;
    readonly runner: 'local' | 'ssh';
    readonly host?: string;
    readonly trustRemoteCode?: boolean;
    /** K31: where checkpoints appear, with {step}; and the team's own eval command. */
    readonly pattern?: string;
    readonly command?: string;
    readonly evalName?: string;
  }): Promise<unknown>;
  watchRemove?(request: { readonly id: string }): Promise<void>;
  watchTick?(): Promise<WatchView[]>;
  /** K31: save trials an operator scored on the real robot as a finished test. */
  modelTestReal?(request: {
    readonly modelName: string;
    readonly taskSet: string;
    readonly seed: number;
    readonly trials: readonly { readonly task: string; readonly seed: number; readonly success: boolean | null; readonly mode?: string | null }[];
    readonly project: string | null;
  }): Promise<ModelTestRecord>;
  /** K31: a real-robot rate tightened by a simulation run on the same starts. */
  modelTestPpi?(request: { readonly real: string; readonly sim: string }): Promise<{ readonly line: string; readonly sentence: string }>;
  /** K31: whether simulation ranks the checkpoints as the robot does; null until two have both. */
  modelTestAgreement?(): Promise<{ readonly line: string; readonly sentence: string; readonly checkpoints: number } | null>;
  /** K31: the Real robot sheet's live reading: the interval so far, or a paired decision against an earlier run. */
  modelTestRealLive?(request: {
    readonly trials: readonly { readonly task: string; readonly seed: number; readonly success: boolean | null }[];
    readonly against?: string;
  }): Promise<{ readonly line: string; readonly sentence: string; readonly decided: boolean }>;
  /** K31: a finished test, or it against another, as Markdown; also written as kepler-report.md. */
  modelTestReport?(request: { readonly id: string; readonly against?: string }): Promise<{ readonly markdown: string; readonly file: string; readonly htmlFile?: string }>;
  /** M3: write a finished result as one standalone HTML file and reveal it in the Finder. */
  modelTestExportHtml?(request: { readonly id: string; readonly against?: string }): Promise<{ readonly file: string; readonly sentence: string }>;
  /** K31: copy a finished test into the team's shared folder; null when the folder picker is cancelled. */
  modelTestShare?(request: { readonly id: string }): Promise<{ readonly line: string; readonly sentence: string; readonly folder: string } | null>;
  /** K31: the team's shared folder; `pick` asks for one, `clear` forgets it. */
  teamFolder?(request?: { readonly pick?: boolean; readonly clear?: boolean }): Promise<{ readonly folder: string | null }>;
  /** K31: import results — a finished Kepler run folder, rows, an arena experiment or an Inspect log; null when cancelled. */
  modelTestImport?(request: { readonly project: string | null; readonly folder?: string }): Promise<ModelTestRecord | null>;
  /** K31: example datasets Kepler ships (ROS 2 recordings), by absolute path. */
  exampleDatasets?(): Promise<{ readonly name: string; readonly path: string }[]>;
  /** M6: the bundled PushT sample, opened by the first-launch wizard. */
  sampleDataset?(): Promise<{ readonly path: string; readonly sentence: string }>;
  /** K31 (DX-D3): the real results Kepler ships; ids start with `example-`. */
  modelTestExamples?(): Promise<ModelTestRecord[]>;
  modelTestCancel(request: { readonly id: string }): Promise<ModelTestRecord>;
  /** K31: ask a failed remote run again, collecting only the files that are still missing. */
  modelTestRetry?(request: { readonly id: string }): Promise<ModelTestRecord>;
  modelTestScore(request: { readonly id: string; readonly label?: 'a' | 'b' }): Promise<ModelTestScoreView>;
  modelTestCompare(request: { readonly first: string; readonly second?: string }): Promise<Comparison>;
  modelTestSign(request: { readonly id: string; readonly label?: 'a' | 'b' }): Promise<SignedModelTest>;
  /** Launch: a checkpoint sweep's loss and success per checkpoint, or null when the run is not one. */
  modelTestSweep?(request: { readonly id: string }): Promise<import('../main/model-test/sweep.ts').SweepView | null>;
  modelTestFineTune(request: {
    readonly request: ModelTestRequest;
    readonly train: { readonly dataset: string; readonly episodes?: readonly number[] | null; readonly steps?: number; readonly batchSize?: number };
    readonly project?: string | null;
  }): Promise<ModelTestRecord>;
  hubSearch(request: { readonly query: string; readonly limit?: number }): Promise<HubSearch>;
  hubInspect(request: { readonly id: string }): Promise<HubDatasetInfo>;
  hubFetch(request: {
    readonly id: string;
    readonly folder: string;
    readonly part?: readonly HubPart[];
    readonly episodes?: readonly number[];
  }): Promise<{ readonly report: HubFetchReport; readonly sentence: string }>;
  /** Refuses a folder whose fetch record says `partial`, rather than opening part of a corpus. */
  hubOpen(request: { readonly folder: string }): Promise<unknown>;
  /**
   * The Hugging Face token a gated dataset needs: whether one is saved, saving it, forgetting it.
   *
   * None of the three answers with the token, which is what makes the settings field safe to render:
   * a surface that could show four characters would put four characters in a screenshot. Absence is
   * the normal case, because every public dataset on the Hub is reachable without one.
   */
  hubTokenStatus(): Promise<HubTokenStatus>;
  hubTokenSave(request: { readonly token: string }): Promise<HubTokenStatus>;
  hubTokenForget(): Promise<HubTokenStatus>;

  /**
   * Git: the bar's seven reads and acts, the clone's start and cancel, and the event a running
   * clone reports on.
   *
   * Every act answers with `GitResult`: a refusal is a sentence in a value, never an electron
   * error, because the bar prints it under the button that was pressed.
   */
  gitStatus(request: { readonly root: string }): Promise<GitStatus>;
  gitStage(request: { readonly root: string; readonly paths: readonly string[] }): Promise<GitResult<GitStatus>>;
  gitUnstage(request: { readonly root: string; readonly paths: readonly string[] }): Promise<GitResult<GitStatus>>;
  gitCommit(request: { readonly root: string; readonly message: string }): Promise<GitResult<GitCommitView>>;
  gitBranches(request: { readonly root: string }): Promise<GitResult<GitBranches>>;
  gitCheckout(request: { readonly root: string; readonly branch: string }): Promise<GitResult<GitStatus>>;
  gitDiff(request: { readonly root: string; readonly staged?: boolean; readonly paths?: readonly string[] }): Promise<GitResult<GitDiff>>;
  /** Starts a clone and returns its id at once; the phases arrive on `onGitClone`. */
  gitClone(request: { readonly url: string; readonly folder: string }): Promise<{ readonly id: string }>;
  gitCloneCancel(request: { readonly id: string }): Promise<{ readonly cancelled: boolean }>;
  onGitClone(listener: (event: GitCloneEvent) => void): () => void;

  /**
   * MCP: the servers this profile holds, the write that adds or edits one, and one call to a tool.
   *
   * `mcpTools` answers every enabled server's tools when no id is given, and one server's when one
   * is — the section needs the first to count rows and the second to draw a row's list. `mcpCall`
   * is the same function the agent's `mcp_call` tool runs, including the approval check.
   */
  mcpList(): Promise<McpListView>;
  mcpSave(write: McpServerWrite): Promise<McpResult<McpServerView>>;
  mcpRemove(request: { readonly id: string }): Promise<McpResult<{ readonly removed: string }>>;
  mcpEnable(request: { readonly id: string; readonly enabled: boolean }): Promise<McpResult<McpServerView>>;
  mcpApprove(request: { readonly id: string; readonly tool: string; readonly approved?: boolean }): Promise<McpResult<readonly string[]>>;
  mcpTools(request?: { readonly id?: string }): Promise<McpResult<readonly McpToolView[]> | { readonly tools: readonly McpToolView[]; readonly refusals: readonly string[] }>;
  mcpCall(request: { readonly id: string; readonly tool: string; readonly arguments?: Record<string, unknown> }): Promise<McpResult<McpCallView>>;

  /**
   * Skills: the list a settings section renders and one skill's steps. The reads take the project
   * root because a project's `.kepler/skills` outranks the person's folder and the built-ins.
   */
  skillsList(request?: { readonly root?: string }): Promise<SkillList>;
  skillRead(request: { readonly id: string; readonly root?: string }): Promise<SkillResult<SkillView>>;
  /** The packs this build offers, and the skills this application installed into the person's folder. */
  skillsPacks(): Promise<SkillPacksView>;
  skillsInstallPack(request: { readonly packId: string }): Promise<SkillInstallResult>;
  /** Removes only a skill the manifest says this application installed. */
  skillsRemove(request: { readonly id: string }): Promise<SkillInstallResult>;
  /** Fetches and parses a GitHub SKILL.md without writing it, for the confirmation step. */
  skillsUrlReview(request: { readonly url: string }): Promise<{ readonly ok: true; readonly review: SkillUrlReview } | { readonly ok: false; readonly sentence: string }>;
  skillsUrlInstall(request: { readonly url: string; readonly confirm: boolean }): Promise<SkillInstallResult>;

  /**
   * Every line a running child prints, as it arrives, so a surface can show an attempt while it
   * happens instead of polling the record. Returning the unsubscribe keeps a panel honest about
   * how many listeners it holds.
   */
  onAttemptEvent(listener: (event: AttemptEventView) => void): () => void;

  /** The design in force for a sample, or null when nobody wrote one. */
  design(sample: DesignSampleRef): Promise<DesignRecord | null>;

  /** Writes the design, or returns the one in force when it is the same design. */
  recordDesign(request: DesignWriteRequest): Promise<DesignRecord>;

  /**
   * The agent: which model answers, the key it uses, the meter for what it has cost, and one turn.
   *
   * The status is what the pane renders in every state, including the state this machine is in — no
   * provider, or a provider with no key — and its sentence says exactly what to add and where. A key
   * goes in through `saveAgentKey` and never comes back out: a surface that can render one will render
   * it into a screenshot eventually, and the only fix that holds is not returning it.
   */
  agentStatus(): Promise<AgentStatus>;
  configureAgent(write: AgentProviderWrite): Promise<AgentStatus>;
  saveAgentKey(key: { readonly kind: ProviderKind; readonly key: string }): Promise<AgentStatus>;
  forgetAgentKey(kind: ProviderKind): Promise<AgentStatus>;
  clearAgentProvider(): Promise<AgentStatus>;
  /** One turn, refused or answered. `turnId` tags the deltas that arrive on `onAgentDelta`. */
  agentTurn(request: AgentTurnRequest & { readonly turnId: string }): Promise<AgentTurnResult>;
  onAgentDelta(listener: (delta: { readonly turnId: string; readonly text: string }) => void): () => void;

  /**
   * The agent's code surface: what it read, what it proposed and what ran.
   *
   * Reads and searches are the agent's own calls and land in the record; a surface here only reads
   * them. A write is a proposal, and `acceptAgentChange` is the only call that puts one on disk.
   * A command is an ask, and `answerAgentCommand` is the only thing that lets one start.
   */
  agentState(root: string): Promise<CodePaneState>;
  /**
   * The code tools, as calls a surface can make: read, list, search, propose and ask to run.
   *
   * They exist because the agent's catalogue holds them, and a tool may not use a door a person
   * cannot. `codePropose` writes nothing — the accept above is the only write.
   */
  codeRead(request: { readonly root: string; readonly file: string; readonly offset?: number; readonly limit?: number }): Promise<CodeReadResult>;
  codeList(request: { readonly root: string; readonly pattern: string; readonly limit?: number }): Promise<CodeGlobResult>;
  codeSearch(request: {
    readonly root: string;
    readonly pattern: string;
    readonly filePattern?: string;
    readonly ignoreCase?: boolean;
    readonly limit?: number;
  }): Promise<CodeGrepResult>;
  codePropose(request: {
    readonly root: string;
    readonly file: string;
    readonly content?: string;
    readonly patch?: string;
    readonly delete?: boolean;
  }): Promise<CodeProposeResult>;
  codeRun(request: {
    readonly root: string;
    readonly command: string;
    readonly timeoutMs?: number;
    readonly network?: boolean;
  }): Promise<CodeRunResult>;
  acceptAgentChange(request: { readonly root: string; readonly id: string }): Promise<CodeProposal | CodeRefusal>;
  rejectAgentChange(request: { readonly root: string; readonly id: string; readonly reason: string }): Promise<CodeProposal | CodeRefusal>;
  editAgentChange(request: { readonly root: string; readonly id: string; readonly content: string }): Promise<CodeProposeResult>;
  undoAgentWrite(root: string): Promise<CodeUndoResult>;
  answerAgentCommand(request: { readonly id: string; readonly answer: CodeAnswer }): Promise<boolean>;
  cancelAgentCommand(request: { readonly root: string; readonly id: string }): Promise<boolean>;
  agentRules(request?: { readonly rules?: readonly ApprovalRule[] }): Promise<{ readonly rules: readonly ApprovalRule[] }>;
  onAgentEvent(listener: (event: CodeEvent) => void): () => void;
  /**
   * The three panels that had content and no door: attribution, the physical diff and the
   * cross-simulator comparison. Each one call is answered by the module that owns the content.
   */
  attributionPanel(request: AttributionRequest): Promise<AttributionAnswer>;
  physicalDiff(request: PhysicalRequest): Promise<PhysicalDiffResult>;
  crossSim(): Promise<CrossSimAnswer>;
}