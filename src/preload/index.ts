import { contextBridge, ipcRenderer } from 'electron';
import type { ActionRunContext, AuditRequest, ComposeRequest, KeplerBridge, PairRequest, Platform } from '../shared/bridge.ts';
import type { ComposedConfig } from '../shared/config.ts';
import type { AuditReport } from '../shared/audit.ts';
import type { ActionPreview, ActionReceipt, ActionRegistryEntry, WorkspaceActionId } from '../shared/actions.ts';
import type { LoopResult, RecomputeRequest } from '../shared/loop.ts';
import type { AdoptionReport, AdoptionScanRequest, SourceProgress } from '../shared/adoption.ts';
import type { WorkspaceLoadRequestView, WorkspaceLoadView, WorkspaceScanView } from '../shared/discovery.ts';
import type { LiveProbeStatusView } from '../shared/live-probe.ts';
import type { BuiltinModelsView } from '../shared/embodiment-builtins.ts';
import type { SimulateResult } from '../shared/mujoco.ts';
import type { AttemptEventView, AttemptRecord, LaunchPlan } from '../shared/attempt.ts';
import type { TakeSummary } from '../shared/take.ts';
import type { Claim, ClaimDesign, ClaimWrite } from '../shared/claim.ts';
import type { QueryDraft } from '../shared/query.ts';
import type { QueryScore } from '../main/query/index.ts';
import type { OutcomesRead } from '../main/fossil/outcomes.ts';
import type { RehearsalReport } from '../shared/rehearsal.ts';
import type { SampleRead } from '../main/sample/index.ts';
import type {
  ExpectationConfirmRequest,
  ExpectationRead,
  ExpectationWrite,
} from '../shared/expectation.ts';
import type { ReconstructionRead, ReconstructionReadRequest } from '../main/reconstruct/index.ts';
import type { ReachabilityReading, ReachabilityRequest } from '../shared/reachability.ts';
import type { ExperimentModeCost, ExperimentModeRequest, ExperimentPreflight, ExperimentRunRequest, ExperimentStep, Trial } from '../shared/experiment.ts';
import type { CorpusRow } from '../shared/corpus.ts';
import type { TakeChip, TakeChipRequest, TakeTable } from '../shared/takes.ts';
import type { PreflightReport, PreflightRequest } from '../shared/preflight.ts';
import type { ShelfReport } from '../shared/shelf.ts';
import type { BisectReport } from '../shared/bisect.ts';
import type { LaneReport } from '../shared/lanes.ts';
import type { ArtefactPairRequest, DivergenceReport } from '../shared/events.ts';
import type { TrialReport, TrialRequest } from '../shared/trial.ts';
import type { IndexAnswer, IndexQuery, RigLine } from '../shared/search.ts';
import type { RigRecord } from '../shared/rig.ts';
import type { RigConnectReport } from '../main/rig/session.ts';
import type { RecorderAnswer } from '../main/recorder/session.ts';
import type { RecordedSessionRow } from '../main/ipc/recorder.ts';
import type { DiscardReason } from '../shared/recorder.ts';
import type { RigAnswer, RigCapabilities, RigCapture, RigFrameRef, RigReset, RigState } from '../main/rig/agent.ts';
import type { ReferenceSetListing } from '../main/data/index.ts';
import type { Admission, PinAnswer, RegistryListing } from '../shared/registry.ts';
import type { LadderView, ReleaseGate, SuiteView, TaskSuite } from '../shared/suite.ts';
import type { EnvProgress, EnvStatus } from '../shared/environment.ts';
import type { HubDatasetInfo, HubFetchReport, HubPart, HubSearch } from '../shared/hub.ts';
import type { HubTokenStatus } from '../main/hub/token.ts';
import type { IntakeDetection, IntakeProgress, IntakeReport, IntakeRequest } from '../shared/intake.ts';
import type { FitSubmitRequest } from '../main/ipc.ts';
import type { QueueRow } from '../main/queue/index.ts';
import type { FitScore } from '../main/fit/score.ts';
import type { SweepDefinition, SweepRecord } from '../shared/sweep.ts';
import type { CredentialStatus } from '../main/credentials/index.ts';
import type { ChangeDraft, ChangePrice, ChangePriceRequest } from '../main/config/draft.ts';
import type { SyncContract } from '../shared/sync.ts';
import type { LaunchReadRequest, LaunchReading } from '../main/launch-file/index.ts';
import type { VocabularyJoinRequest, VocabularyReading } from '../main/vocabulary/index.ts';
import type { DesignWriteRequest, DesignRecord, DesignSampleRef } from '../shared/design.ts';
import type { Bill, BillKey, BillQuestion } from '../shared/bill.ts';
import type { ExpectationAnswer, ExpectationRequest } from '../shared/expectation.ts';
import type { ComposedChange, ComposedChangeRequest } from '../shared/change.ts';
import type { Verdict, VerdictReadRequest, VerdictRequest, VerdictState } from '../shared/verdict.ts';
import type { PairingReport } from '../shared/pairing.ts';
import type { TerminalOpenRequest, TerminalSession, TerminalSize } from '../shared/terminal.ts';
import type { HypothesisFolder } from '../main/hypothesis/index.ts';
import type { RunSheet } from '../main/run-sheet/index.ts';
import type { TakeLedgerView } from '../main/take-ledger/index.ts';
import type {
  AgentProviderWrite,
  AgentStatus,
  AgentTurnRequest,
  AgentTurnResult,
  ProviderKind,
} from '../shared/agent.ts';
import type { AllocateRequest, BudgetReport } from '../shared/governor.ts';
import type { GitBranches, GitCloneEvent, GitDiff, GitResult, GitStatus } from '../shared/git.ts';
import type { GitCommitView } from '../main/git/index.ts';
import type { McpCallView, McpResult, McpServerView, McpServerWrite, McpToolView } from '../shared/mcp.ts';
import type { McpListView } from '../main/ipc/mcp.ts';
import type { SkillInstallResult, SkillPacksView, SkillResult, SkillUrlReview, SkillView } from '../shared/skills.ts';
import type { SkillList } from '../main/skills/index.ts';
import type { DiagnosticsExportView, LogsFolderView, UpdateChannelView } from '../shared/diagnostics.ts';
import type { OperationCatalogueView, OperationRoleId, OperationRun } from '../shared/operation.ts';
import type { TranscriptEntry } from '../shared/code.ts';
import type { CodeGlobResult, CodeGrepResult, CodeReadResult, CodeRunResult } from '../shared/code.ts';
import type { ConsentGrantRequest, ConsentPreview, ConsentStateView } from '../shared/consent.ts';
import type { FossilIndexView } from '../shared/fossil.ts';
import type { DatasetIndex } from '../shared/lerobot.ts';
import type {
  ApprovalRule,
  CodeAnswer,
  CodeEvent,
  CodePaneState,
  CodeProposal,
  CodeProposeResult,
  CodeRefusal,
  CodeUndoResult,
} from '../shared/code.ts';
import type {
  ProjectReadRequest,
  ProjectText,
  ProjectTree,
  ProjectWriteRequest,
  SymbolReferenceReport,
  SymbolReferenceRequest,
  SymbolRenameReport,
  SymbolRenameRequest,
} from '../shared/project.ts';
import type { OverlayApplyResult, OverlayDiff, OverlayFix, OverlaySnapshot } from '../shared/overlay.ts';
import type { AttributionAnswer, AttributionRequest, CrossSimAnswer, PhysicalRequest } from '../shared/panels.ts';
import type { PhysicalDiffResult } from '../main/code/physical-diff.ts';

/** The channel one parsed line from a child crosses on. Named once, used by both sides. */
const ATTEMPT_EVENT = 'kepler:attempt:event';
/** The channel the agent's surface hears about a proposal, a command and its output on. */
const AGENT_EVENT = 'kepler:agent:event';
/** The channel one row of the operation surface's transcript crosses on. */
const OPERATION_EVENT = 'kepler:operation:event';
/** The channel prose crosses on while it is being written. */
const OPERATION_DELTA = 'kepler:operation:delta';
/** The channel thinking crosses on, kept apart from prose so the pane can label it. */
const OPERATION_THINKING = 'kepler:operation:thinking';
const OPERATION_ASK = 'kepler:operation:ask';
/** The channel a setup's own lines cross on. */
const ENV_PROGRESS = 'kepler:env:progress';
/** The channel the ladder's own steps cross on. */
const INTAKE_PROGRESS = 'kepler:intake:progress';

const bridge: KeplerBridge = {
  version: __APP_VERSION__,
  platform: process.platform as Platform,
  arch: process.arch,
  openDataset(root: string): Promise<DatasetIndex> {
    return ipcRenderer.invoke('kepler:dataset:open', root) as Promise<DatasetIndex>;
  },
  allocateBudget(request: AllocateRequest): Promise<BudgetReport> {
    return ipcRenderer.invoke('kepler:governor:allocate', request) as Promise<BudgetReport>;
  },
  fossilIndex(root: string): Promise<FossilIndexView> {
    return ipcRenderer.invoke('kepler:fossil:index', root) as Promise<FossilIndexView>;
  },
  composeConfig(request: ComposeRequest): Promise<ComposedConfig> {
    return ipcRenderer.invoke('kepler:config:compose', request) as Promise<ComposedConfig>;
  },

  /** The workbench: the tree a tab strip walks, and the text a tab holds. */
  projectTree(root: string): Promise<ProjectTree> {
    return ipcRenderer.invoke('kepler:project:tree', root) as Promise<ProjectTree>;
  },

  workspaceScan(request: { readonly root: string }): Promise<WorkspaceScanView> {
    return ipcRenderer.invoke('kepler:workspace:scan', request) as Promise<WorkspaceScanView>;
  },

  workspaceLoad(request: WorkspaceLoadRequestView): Promise<WorkspaceLoadView> {
    return ipcRenderer.invoke('kepler:workspace:load', request) as Promise<WorkspaceLoadView>;
  },

  workspaceProbeStatus(request: { readonly root: string }): Promise<LiveProbeStatusView> {
    return ipcRenderer.invoke('kepler:workspace:probe-status', request) as Promise<LiveProbeStatusView>;
  },

  embodimentBuiltins(): Promise<BuiltinModelsView> {
    return ipcRenderer.invoke('kepler:embodiment:builtins') as Promise<BuiltinModelsView>;
  },

  simulateModel(request: { readonly id: string }): Promise<SimulateResult> {
    return ipcRenderer.invoke('kepler:sim:simulate', request) as Promise<SimulateResult>;
  },

  readProjectFile(request: ProjectReadRequest): Promise<ProjectText> {
    return ipcRenderer.invoke('kepler:project:read', request) as Promise<ProjectText>;
  },

  writeProjectFile(request: ProjectWriteRequest): Promise<ProjectText> {
    return ipcRenderer.invoke('kepler:project:write', request) as Promise<ProjectText>;
  },

  /** Every place one symbol is named: its definition and the `_target_` values that name it. */
  symbolReferences(request: SymbolReferenceRequest): Promise<SymbolReferenceReport> {
    return ipcRenderer.invoke('kepler:symbol:references', request) as Promise<SymbolReferenceReport>;
  },

  /** Renames the definition and every `_target_` that names it, and reports the lines written. */
  renameSymbol(request: SymbolRenameRequest): Promise<SymbolRenameReport> {
    return ipcRenderer.invoke('kepler:symbol:rename', request) as Promise<SymbolRenameReport>;
  },
  applyOverlayFix(request: { readonly root: string; readonly fix: OverlayFix }): Promise<OverlayApplyResult> {
    return ipcRenderer.invoke('kepler:overlay:apply-fix', request) as Promise<OverlayApplyResult>;
  },
  previewOverlayFix(request: { readonly root: string; readonly fix: OverlayFix }): Promise<OverlayDiff> {
    return ipcRenderer.invoke('kepler:overlay:preview-fix', request) as Promise<OverlayDiff>;
  },
  undoOverlayFix(request: { readonly root: string; readonly snapshot: OverlaySnapshot }): Promise<void> {
    return ipcRenderer.invoke('kepler:overlay:undo-fix', request) as Promise<void>;
  },

  /** The glue pane: open a shell, type into it, and read back the session it writes. */
  terminalOpen(request: TerminalOpenRequest): Promise<TerminalSession> {
    return ipcRenderer.invoke('kepler:terminal:open', request) as Promise<TerminalSession>;
  },
  terminalWrite(id: string, data: string): Promise<void> {
    return ipcRenderer.invoke('kepler:terminal:write', id, data) as Promise<void>;
  },
  terminalCommand(id: string, line: string): Promise<TerminalSession> {
    return ipcRenderer.invoke('kepler:terminal:command', id, line) as Promise<TerminalSession>;
  },
  terminalResize(id: string, size: TerminalSize): Promise<void> {
    return ipcRenderer.invoke('kepler:terminal:resize', id, size) as Promise<void>;
  },
  terminalClose(id: string): Promise<TerminalSession> {
    return ipcRenderer.invoke('kepler:terminal:close', id) as Promise<TerminalSession>;
  },
  terminalSessions(limit?: number): Promise<readonly TerminalSession[]> {
    return ipcRenderer.invoke('kepler:terminal:sessions', limit) as Promise<readonly TerminalSession[]>;
  },
  hypotheses(folder: string): Promise<HypothesisFolder> {
    return ipcRenderer.invoke('kepler:hypothesis:test', folder) as Promise<HypothesisFolder>;
  },
  runSheet(attemptId: string): Promise<RunSheet> {
    return ipcRenderer.invoke('kepler:run-sheet:read', attemptId) as Promise<RunSheet>;
  },
  takeLedger(root: string): Promise<TakeLedgerView> {
    return ipcRenderer.invoke('kepler:take-ledger:read', root) as Promise<TakeLedgerView>;
  },
  /** The agent's record and the two acts a person takes on it: accept a diff, answer an ask. */
  agentState(root: string): Promise<CodePaneState> {
    return ipcRenderer.invoke('kepler:agent:state', root) as Promise<CodePaneState>;
  },
  acceptAgentChange(request: { root: string; id: string }): Promise<CodeProposal | CodeRefusal> {
    return ipcRenderer.invoke('kepler:agent:accept', request) as Promise<CodeProposal | CodeRefusal>;
  },
  /**
   * The five calls the agent's code tools make, reachable from a surface too.
   *
   * They are here rather than private to the model because a tool whose door a person could not open
   * is a second implementation of the reader, the diff and the sandbox waiting to drift from the
   * first. A proposal from here still writes nothing; the accept above is the only write.
   */
  codeRead(request: { root: string; file: string; offset?: number; limit?: number }): Promise<CodeReadResult> {
    return ipcRenderer.invoke('kepler:agent:read', request) as Promise<CodeReadResult>;
  },
  codeList(request: { root: string; pattern: string; limit?: number }): Promise<CodeGlobResult> {
    return ipcRenderer.invoke('kepler:agent:glob', request) as Promise<CodeGlobResult>;
  },
  codeSearch(request: { root: string; pattern: string; filePattern?: string; ignoreCase?: boolean; limit?: number }): Promise<CodeGrepResult> {
    return ipcRenderer.invoke('kepler:agent:grep', request) as Promise<CodeGrepResult>;
  },
  codePropose(request: { root: string; file: string; content?: string; patch?: string; delete?: boolean }): Promise<CodeProposeResult> {
    return ipcRenderer.invoke('kepler:agent:propose', request) as Promise<CodeProposeResult>;
  },
  codeRun(request: { root: string; command: string; timeoutMs?: number; network?: boolean }): Promise<CodeRunResult> {
    return ipcRenderer.invoke('kepler:agent:run', request) as Promise<CodeRunResult>;
  },
  /**
   * The three panels that had content and no door. Each is one call into the module that owns the
   * answer; a panel that computed its own copy could describe a report the report does not hold.
   */
  attributionPanel(request: AttributionRequest): Promise<AttributionAnswer> {
    return ipcRenderer.invoke('kepler:panels:attribution', request) as Promise<AttributionAnswer>;
  },
  physicalDiff(request: PhysicalRequest): Promise<PhysicalDiffResult> {
    return ipcRenderer.invoke('kepler:panels:physical', request) as Promise<PhysicalDiffResult>;
  },
  crossSim(): Promise<CrossSimAnswer> {
    return ipcRenderer.invoke('kepler:panels:cross-sim') as Promise<CrossSimAnswer>;
  },
  rejectAgentChange(request: { root: string; id: string; reason: string }): Promise<CodeProposal | CodeRefusal> {
    return ipcRenderer.invoke('kepler:agent:reject', request) as Promise<CodeProposal | CodeRefusal>;
  },
  editAgentChange(request: { root: string; id: string; content: string }): Promise<CodeProposeResult> {
    return ipcRenderer.invoke('kepler:agent:edit', request) as Promise<CodeProposeResult>;
  },
  undoAgentWrite(root: string): Promise<CodeUndoResult> {
    return ipcRenderer.invoke('kepler:agent:undo', { root }) as Promise<CodeUndoResult>;
  },
  answerAgentCommand(request: { id: string; answer: CodeAnswer }): Promise<boolean> {
    return ipcRenderer.invoke('kepler:agent:answer', request) as Promise<boolean>;
  },
  cancelAgentCommand(request: { root: string; id: string }): Promise<boolean> {
    return ipcRenderer.invoke('kepler:agent:cancel', request) as Promise<boolean>;
  },
  agentRules(request?: { rules?: readonly ApprovalRule[] }): Promise<{ rules: readonly ApprovalRule[] }> {
    return ipcRenderer.invoke('kepler:agent:rules', request) as Promise<{ rules: readonly ApprovalRule[] }>;
  },
  onAgentEvent(listener: (event: CodeEvent) => void): () => void {
    const handler = (_event: unknown, payload: CodeEvent): void => listener(payload);
    ipcRenderer.on(AGENT_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(AGENT_EVENT, handler);
    };
  },
  onTerminalOutput(listener: (id: string, data: string) => void): () => void {
    const handler = (_event: unknown, payload: { readonly id: string; readonly data: string }): void =>
      listener(payload.id, payload.data);
    ipcRenderer.on('kepler:terminal:output', handler);
    return () => {
      ipcRenderer.removeListener('kepler:terminal:output', handler);
    };
  },

  /**
   * The demo channel (E1). It exists because a timed run cannot hunt for DOM
   * nodes: the call asks the main process to put the application into the state
   * where one beat is on screen, and the renderer applies it to the same
   * components a person sees. Readiness is announced by the surface itself with
   * `data-beat-ready` on the root, never by a container on mount.
   */
  demoBeat(name: string): Promise<{ ok: boolean }> {
    return ipcRenderer.invoke('kepler:demo:beat', name) as Promise<{ ok: boolean }>;
  },

  /**
   * The comparison view's one call: the paired audit of two evaluations over the seeds
   * they actually share, or a refusal that carries its reason.
   */
  pair(request: PairRequest): Promise<PairingReport> {
    return ipcRenderer.invoke('kepler:pairing:pair', request) as Promise<PairingReport>;
  },

  /**
   * The scan behind the audit beat: the folder the window has open goes over, the flags
   * for its frames come back.
   */
  audit(request: AuditRequest): Promise<AuditReport> {
    return ipcRenderer.invoke('kepler:audit:scan', request) as Promise<AuditReport>;
  },

  /** The folder picker. Nothing in this build guesses a folder for a person. */
  openFolder(): Promise<string | null> {
    return ipcRenderer.invoke('dialog:open-folder') as Promise<string | null>;
  },

  /** One person's judgement, recorded once and never edited. */
  verdict(request: VerdictRequest): Promise<Verdict> {
    return ipcRenderer.invoke('kepler:verdict:record', request) as Promise<Verdict>;
  },

  /** What this folder's record already says, which is what the ring is drawn from. */
  verdicts(request: VerdictReadRequest): Promise<VerdictState[]> {
    return ipcRenderer.invoke('kepler:verdict:read', request) as Promise<VerdictState[]>;
  },

  /** The four bands of a change, computed rather than described. */
  change(request: ComposedChangeRequest): Promise<ComposedChange> {
    return ipcRenderer.invoke('kepler:change:compose', request) as Promise<ComposedChange>;
  },

  /** What it costs to find out whether a change worked, from this project's own runs. */
  bill(request: { root: string; key?: BillKey; question: BillQuestion }): Promise<Bill> {
    return ipcRenderer.invoke('kepler:bill:compute', request) as Promise<Bill>;
  },

  /** The expectation at entry and on return: three typed columns, never free text. */
  expectation(request: ExpectationRequest): Promise<ExpectationAnswer> {
    return ipcRenderer.invoke('kepler:expectation:check', request) as Promise<ExpectationAnswer>;
  },

  /** What exists over the open folder, and the dry run that says what each one would do. */
  actions(): Promise<readonly ActionRegistryEntry[]> {
    return ipcRenderer.invoke('kepler:actions:list') as Promise<readonly ActionRegistryEntry[]>;
  },

  preview(id: WorkspaceActionId, context: ActionRunContext): Promise<ActionPreview> {
    return ipcRenderer.invoke('kepler:actions:preview', id, context) as Promise<ActionPreview>;
  },

  perform(id: WorkspaceActionId, context: ActionRunContext): Promise<ActionReceipt> {
    return ipcRenderer.invoke('kepler:actions:perform', id, context) as Promise<ActionReceipt>;
  },

  adoption(request?: AdoptionScanRequest): Promise<AdoptionReport> {
    return ipcRenderer.invoke('kepler:adoption:scan', request) as Promise<AdoptionReport>;
  },
  onAdoptionProgress(listener: (progress: readonly SourceProgress[]) => void): () => void {
    const handler = (_event: unknown, progress: readonly SourceProgress[]): void => listener(progress);
    ipcRenderer.on('kepler:adoption:progress', handler);
    return () => {
      ipcRenderer.removeListener('kepler:adoption:progress', handler);
    };
  },
  recompute(request: RecomputeRequest): Promise<LoopResult> {
    return ipcRenderer.invoke('kepler:loop:recompute', request) as Promise<LoopResult>;
  },

  attempts(limit?: number): Promise<readonly AttemptRecord[]> {
    return ipcRenderer.invoke('kepler:attempts:list', limit) as Promise<readonly AttemptRecord[]>;
  },

  attempt(id: string): Promise<AttemptRecord> {
    return ipcRenderer.invoke('kepler:attempts:read', id) as Promise<AttemptRecord>;
  },

  launch(plan: LaunchPlan): Promise<AttemptRecord> {
    return ipcRenderer.invoke('kepler:attempts:launch', plan) as Promise<AttemptRecord>;
  },

  takes(id: string): Promise<readonly TakeSummary[]> {
    return ipcRenderer.invoke('kepler:attempts:takes', id) as Promise<readonly TakeSummary[]>;
  },

  scoreQuery(request: { root: string; evaluation: string; draft: QueryDraft }): Promise<QueryScore> {
    return ipcRenderer.invoke('kepler:query:score', request) as Promise<QueryScore>;
  },

  outcomes(root: string): Promise<OutcomesRead> {
    return ipcRenderer.invoke('kepler:outcomes:read', root) as Promise<OutcomesRead>;
  },

  expectationWrite(request: ExpectationWrite): Promise<ExpectationRead> {
    return ipcRenderer.invoke('kepler:expectation:write', request) as Promise<ExpectationRead>;
  },

  expectationRead(request: { attemptIds: readonly string[] }): Promise<ExpectationRead> {
    return ipcRenderer.invoke('kepler:expectation:read', request) as Promise<ExpectationRead>;
  },

  expectationConfirm(request: ExpectationConfirmRequest): Promise<ExpectationRead> {
    return ipcRenderer.invoke('kepler:expectation:confirm', request) as Promise<ExpectationRead>;
  },

  sample(request: { root: string; evaluation?: string | null }): Promise<SampleRead> {
    return ipcRenderer.invoke('kepler:sample:read', request) as Promise<SampleRead>;
  },

  reconstructRead(request: ReconstructionReadRequest): Promise<ReconstructionRead> {
    return ipcRenderer.invoke('kepler:reconstruct:read', request) as Promise<ReconstructionRead>;
  },
  reachability(request: ReachabilityRequest): Promise<ReachabilityReading> {
    return ipcRenderer.invoke('kepler:spatial:reachability', request) as Promise<ReachabilityReading>;
  },

  runExperiment(request: ExperimentRunRequest): Promise<Trial> {
    return ipcRenderer.invoke('kepler:experiment:run', request) as Promise<Trial>;
  },

  /** Stop the run this window started; it unwinds at its next step and writes no claim. */
  cancelExperiment(): Promise<{ readonly ok: boolean }> {
    return ipcRenderer.invoke('kepler:experiment:cancel') as Promise<{ readonly ok: boolean }>;
  },

  /** The sentence, read as far as the refusal that costs nothing. */
  checkExperiment(sentence: string): Promise<ExperimentPreflight> {
    return ipcRenderer.invoke('kepler:experiment:check', { sentence }) as Promise<ExperimentPreflight>;
  },

  /** What a mode would cost here, measured rather than declared. */
  experimentModeCost(request: ExperimentModeRequest): Promise<ExperimentModeCost> {
    return ipcRenderer.invoke('kepler:experiment:cost', request) as Promise<ExperimentModeCost>;
  },

  /** Each row as the run pushes it, forwarded whole: the surface decides what a row means. */
  onExperimentProgress(listener: (row: ExperimentStep) => void): () => void {
    const handler = (_event: unknown, row: ExperimentStep): void => listener(row);
    ipcRenderer.on('kepler:experiment:progress', handler);
    return () => {
      ipcRenderer.removeListener('kepler:experiment:progress', handler);
    };
  },

  signExperiment(folder: string): Promise<{ verified: boolean; verify: string | null; bundle: string | null; sentence: string }> {
    return ipcRenderer.invoke('kepler:experiment:sign', folder) as Promise<{ verified: boolean; verify: string | null; bundle: string | null; sentence: string }>;
  },

  rehearse(): Promise<RehearsalReport> {
    return ipcRenderer.invoke('kepler:rehearsal:run') as Promise<RehearsalReport>;
  },

  claims(into: string): Promise<readonly Claim[]> {
    return ipcRenderer.invoke('kepler:claims:read', into) as Promise<readonly Claim[]>;
  },

  fileClaim(request: { root: string; into?: string; design?: ClaimDesign | null }): Promise<ClaimWrite> {
    return ipcRenderer.invoke('kepler:claim:file', request) as Promise<ClaimWrite>;
  },

  corpus(request?: { root?: string }): Promise<readonly CorpusRow[]> {
    return ipcRenderer.invoke('kepler:corpus:read', request) as Promise<readonly CorpusRow[]>;
  },

  preflight(request: PreflightRequest): Promise<PreflightReport> {
    return ipcRenderer.invoke('kepler:preflight:rehearse', request) as Promise<PreflightReport>;
  },
  shelf(request: { readonly attemptRoot: string; readonly budgetBytes?: number }): Promise<ShelfReport> {
    return ipcRenderer.invoke('kepler:shelf:read', request) as Promise<ShelfReport>;
  },
  shelfAct(request: { readonly attemptRoot: string; readonly cell: string; readonly action: 'export' | 'delete' }): Promise<{ readonly ok: boolean; readonly sentence: string }> {
    return ipcRenderer.invoke('kepler:shelf:act', request) as Promise<{ readonly ok: boolean; readonly sentence: string }>;
  },
  bisect(request: {
    readonly members: readonly { readonly label: string; readonly file: string }[];
    readonly root?: string;
  }): Promise<BisectReport> {
    return ipcRenderer.invoke('kepler:bisect:read', request) as Promise<BisectReport>;
  },
  lanes(request: { readonly attemptRoot: string; readonly live?: boolean }): Promise<LaneReport> {
    return ipcRenderer.invoke('kepler:lanes:read', request) as Promise<LaneReport>;
  },
  events(request: ArtefactPairRequest): Promise<DivergenceReport> {
    return ipcRenderer.invoke('kepler:events:read', request) as Promise<DivergenceReport>;
  },
  trial(request: TrialRequest): Promise<TrialReport> {
    return ipcRenderer.invoke('kepler:trial:read', request) as Promise<TrialReport>;
  },
  takesTable(request: { readonly root: string; readonly limit?: number }): Promise<TakeTable> {
    return ipcRenderer.invoke('kepler:takes:table', request) as Promise<TakeTable>;
  },
  takeChips(): Promise<readonly TakeChip[]> {
    return ipcRenderer.invoke('kepler:takes:chips') as Promise<readonly TakeChip[]>;
  },
  saveTakeChip(request: TakeChipRequest): Promise<TakeChip> {
    return ipcRenderer.invoke('kepler:takes:save-chip', request) as Promise<TakeChip>;
  },
  removeTakeChip(id: string): Promise<readonly TakeChip[]> {
    return ipcRenderer.invoke('kepler:takes:remove-chip', id) as Promise<readonly TakeChip[]>;
  },

  /** The index over those attempts: text, a similar attempt, or a rig, ranked by all three. */
  searchIndex(
    request: IndexQuery & { readonly root?: string; readonly limit?: number },
  ): Promise<IndexAnswer & { readonly rigs: readonly RigLine[]; readonly written: number }> {
    return ipcRenderer.invoke('kepler:index:search', request) as Promise<
      IndexAnswer & { readonly rigs: readonly RigLine[]; readonly written: number }
    >;
  },

  referenceSets(root: string): Promise<ReferenceSetListing> {
    return ipcRenderer.invoke('kepler:data:sets', root) as Promise<ReferenceSetListing>;
  },

  /**
   * The rig. Every call answers with a value or a refusal, so a surface never has to catch to
   * learn that the arm is gone; it renders the sentence instead.
   */
  rigConnect(): Promise<RigConnectReport> {
    return ipcRenderer.invoke('kepler:rig:connect') as Promise<RigConnectReport>;
  },

  rigStatus(): Promise<{ readonly connected: { readonly name: string; readonly simulation: boolean } | null; readonly capabilities: RigCapabilities | null }> {
    return ipcRenderer.invoke('kepler:rig:status') as Promise<{ readonly connected: { readonly name: string; readonly simulation: boolean } | null; readonly capabilities: RigCapabilities | null }>;
  },

  rigState(): Promise<RigAnswer<RigState>> {
    return ipcRenderer.invoke('kepler:rig:state') as Promise<RigAnswer<RigState>>;
  },

  rigAct(joints: readonly number[]): Promise<RigAnswer<{ readonly joints: readonly number[] }>> {
    return ipcRenderer.invoke('kepler:rig:act', joints) as Promise<RigAnswer<{ readonly joints: readonly number[] }>>;
  },

  rigReset(pose?: readonly number[]): Promise<RigAnswer<RigReset>> {
    return ipcRenderer.invoke('kepler:rig:reset', pose) as Promise<RigAnswer<RigReset>>;
  },

  rigCapture(request: { readonly dir: string; readonly frames: number }): Promise<RigAnswer<RigCapture>> {
    return ipcRenderer.invoke('kepler:rig:capture', request) as Promise<RigAnswer<RigCapture>>;
  },

  rigFrame(dir: string): Promise<RigAnswer<RigFrameRef>> {
    return ipcRenderer.invoke('kepler:rig:frame', dir) as Promise<RigAnswer<RigFrameRef>>;
  },

  rigWatch(): Promise<string> {
    return ipcRenderer.invoke('kepler:rig:watch') as Promise<string>;
  },

  rigCard(): Promise<RigAnswer<{ readonly path: string; readonly text: string }>> {
    return ipcRenderer.invoke('kepler:rig:card') as Promise<RigAnswer<{ readonly path: string; readonly text: string }>>;
  },

  rigClose(): Promise<{ readonly ok: true; readonly value: null }> {
    return ipcRenderer.invoke('kepler:rig:close') as Promise<{ readonly ok: true; readonly value: null }>;
  },

  /**
   * The recorder. A session is opened against whatever driver is connected, a take is started and
   * closed by a key, and every call comes back with the pane's whole state.
   */
  recorderOpen(): Promise<RecorderAnswer> {
    return ipcRenderer.invoke('kepler:recorder:open') as Promise<RecorderAnswer>;
  },

  recorderStart(): Promise<RecorderAnswer> {
    return ipcRenderer.invoke('kepler:recorder:start') as Promise<RecorderAnswer>;
  },

  recorderKeep(): Promise<RecorderAnswer> {
    return ipcRenderer.invoke('kepler:recorder:keep') as Promise<RecorderAnswer>;
  },

  recorderDiscard(reason: DiscardReason): Promise<RecorderAnswer> {
    return ipcRenderer.invoke('kepler:recorder:discard', reason) as Promise<RecorderAnswer>;
  },

  recorderView(): Promise<RecorderAnswer> {
    return ipcRenderer.invoke('kepler:recorder:view') as Promise<RecorderAnswer>;
  },

  recorderSessions(): Promise<readonly RecordedSessionRow[]> {
    return ipcRenderer.invoke('kepler:recorder:sessions') as Promise<readonly RecordedSessionRow[]>;
  },

  /** The policies this profile has admitted, each with the report that admitted it. */
  registry(): Promise<RegistryListing> {
    return ipcRenderer.invoke('kepler:registry:list') as Promise<RegistryListing>;
  },

  /** Runs the conformance suite over a chosen bundle and stores it, or says why it refused. */
  admitBundle(bundle: string): Promise<Admission> {
    return ipcRenderer.invoke('kepler:registry:admit', bundle) as Promise<Admission>;
  },

  /** Records the key that signed one admitted entry, so its identity line names a person's pin. */
  pinRegistryKey(address: string): Promise<PinAnswer> {
    return ipcRenderer.invoke('kepler:registry:pin', address) as Promise<PinAnswer>;
  },

  /** The versioned task suites this profile holds, read from their files. */
  suiteList(): Promise<{ readonly suites: readonly SuiteView[]; readonly unreadable: readonly string[] }> {
    return ipcRenderer.invoke('kepler:suites:list') as Promise<{
      readonly suites: readonly SuiteView[];
      readonly unreadable: readonly string[];
    }>;
  },

  /** Writes a suite from a pinned dataset folder, and answers with the file read back. */
  suiteFromDataset(root: string): Promise<SuiteView> {
    return ipcRenderer.invoke('kepler:suites:from-dataset', root) as Promise<SuiteView>;
  },

  /** Saves a suite back after its release list was edited. */
  saveSuite(suite: TaskSuite): Promise<SuiteView> {
    return ipcRenderer.invoke('kepler:suites:save', suite) as Promise<SuiteView>;
  },

  /** The suite page: its initial states, the claims over its set, and the last verdict. */
  ladder(request: { readonly id: string; readonly suiteVersion: string }): Promise<LadderView> {
    return ipcRenderer.invoke('kepler:ladder:read', request) as Promise<LadderView>;
  },

  /** Runs the tag gate over the suite on disk and answers with the verdict it wrote. */
  gateRelease(request: { readonly id: string; readonly suiteVersion: string }): Promise<ReleaseGate> {
    return ipcRenderer.invoke('kepler:ladder:gate', request) as Promise<ReleaseGate>;
  },

  recordRig(attemptId: string): Promise<RigRecord> {
    return ipcRenderer.invoke('kepler:rig:record', attemptId) as Promise<RigRecord>;
  },

  submitFit(request: FitSubmitRequest): Promise<AttemptRecord> {
    return ipcRenderer.invoke('kepler:fit:submit', request) as Promise<AttemptRecord>;
  },

  pollFit(attemptId: string): Promise<AttemptRecord> {
    return ipcRenderer.invoke('kepler:fit:poll', attemptId) as Promise<AttemptRecord>;
  },

  queue(limit?: number): Promise<readonly QueueRow[]> {
    return ipcRenderer.invoke('kepler:queue:list', limit) as Promise<readonly QueueRow[]>;
  },

  scoreCheckpoint(attemptId: string): Promise<FitScore> {
    return ipcRenderer.invoke('kepler:fit:score', attemptId) as Promise<FitScore>;
  },

  launchRead(request: LaunchReadRequest): Promise<LaunchReading> {
    return ipcRenderer.invoke('kepler:launch:read', request) as Promise<LaunchReading>;
  },

  joinVocabulary(request: VocabularyJoinRequest): Promise<VocabularyReading> {
    return ipcRenderer.invoke('kepler:vocabulary:join', request) as Promise<VocabularyReading>;
  },

  syncContract(root: string): Promise<SyncContract> {
    return ipcRenderer.invoke('kepler:sync:contract', root) as Promise<SyncContract>;
  },

  changeDraft(request: { readonly file: string }): Promise<ChangeDraft> {
    return ipcRenderer.invoke('kepler:change:draft', request) as Promise<ChangeDraft>;
  },

  changePrice(request: ChangePriceRequest): Promise<ChangePrice> {
    return ipcRenderer.invoke('kepler:change:price', request) as Promise<ChangePrice>;
  },

  agentStatus(): Promise<AgentStatus> {
    return ipcRenderer.invoke('kepler:agent:status') as Promise<AgentStatus>;
  },
  configureAgent(write: AgentProviderWrite): Promise<AgentStatus> {
    return ipcRenderer.invoke('kepler:agent:configure', write) as Promise<AgentStatus>;
  },
  saveAgentKey(key: { readonly kind: ProviderKind; readonly key: string }): Promise<AgentStatus> {
    return ipcRenderer.invoke('kepler:agent:key', key) as Promise<AgentStatus>;
  },
  forgetAgentKey(kind: ProviderKind): Promise<AgentStatus> {
    return ipcRenderer.invoke('kepler:agent:key-forget', kind) as Promise<AgentStatus>;
  },
  clearAgentProvider(): Promise<AgentStatus> {
    return ipcRenderer.invoke('kepler:agent:clear') as Promise<AgentStatus>;
  },
  agentTurn(request: AgentTurnRequest & { readonly turnId: string }): Promise<AgentTurnResult> {
    return ipcRenderer.invoke('kepler:agent:turn', request) as Promise<AgentTurnResult>;
  },
  onAgentDelta(listener: (delta: { readonly turnId: string; readonly text: string }) => void): () => void {
    const handler = (_event: unknown, delta: { turnId: string; text: string }): void => listener(delta);
    ipcRenderer.on('kepler:agent:delta', handler);
    return () => {
      ipcRenderer.removeListener('kepler:agent:delta', handler);
    };
  },
  credentialStatus(): Promise<CredentialStatus> {
    return ipcRenderer.invoke('kepler:cred:status') as Promise<CredentialStatus>;
  },

  checkForUpdate(): Promise<{ readonly status: string; readonly sentence: string }> {
    return ipcRenderer.invoke('kepler:update:check') as Promise<{ readonly status: string; readonly sentence: string }>;
  },

  revealUpdate(update: { readonly version: string; readonly path: string }): Promise<{ readonly ok: boolean; readonly sentence: string }> {
    return ipcRenderer.invoke('kepler:update:reveal', update) as Promise<{ readonly ok: boolean; readonly sentence: string }>;
  },

  updateChannel(): Promise<UpdateChannelView> {
    return ipcRenderer.invoke('kepler:update:channel') as Promise<UpdateChannelView>;
  },

  openLogsFolder(): Promise<LogsFolderView> {
    return ipcRenderer.invoke('kepler:diagnostics:open-logs') as Promise<LogsFolderView>;
  },

  exportDiagnostics(request?: { readonly path?: string; readonly quick?: boolean; readonly note?: string; readonly station?: string }): Promise<DiagnosticsExportView> {
    return ipcRenderer.invoke('kepler:diagnostics:export', request) as Promise<DiagnosticsExportView>;
  },

  safeMode(): Promise<{ readonly on: boolean; readonly sentence: string }> {
    return ipcRenderer.invoke('kepler:safe-mode:status') as Promise<{ readonly on: boolean; readonly sentence: string }>;
  },

  crashNotice(): Promise<{ readonly on: boolean; readonly sentence: string; readonly report: string | null }> {
    return ipcRenderer.invoke('kepler:crash:notice') as Promise<{ readonly on: boolean; readonly sentence: string; readonly report: string | null }>;
  },

  prepareFeedback(): Promise<{ readonly ok: boolean; readonly preview: string; readonly mailto: string | null; readonly sentence: string }> {
    return ipcRenderer.invoke('kepler:feedback:prepare') as Promise<{ readonly ok: boolean; readonly preview: string; readonly mailto: string | null; readonly sentence: string }>;
  },

  onOpenUpdates(listener: () => void): () => void {
    const handler = (): void => listener();
    ipcRenderer.on('kepler:update:open', handler);
    return () => {
      ipcRenderer.removeListener('kepler:update:open', handler);
    };
  },

  onOpenFeedback(listener: () => void): () => void {
    const handler = (): void => listener();
    ipcRenderer.on('kepler:feedback:open', handler);
    return () => {
      ipcRenderer.removeListener('kepler:feedback:open', handler);
    };
  },

  saveCredential(credential: { readonly username: string; readonly key: string }): Promise<CredentialStatus> {
    return ipcRenderer.invoke('kepler:cred:save', credential) as Promise<CredentialStatus>;
  },

  forgetCredential(): Promise<CredentialStatus> {
    return ipcRenderer.invoke('kepler:cred:forget') as Promise<CredentialStatus>;
  },

  onOpenCredentials(listener: () => void): () => void {
    const handler = (): void => listener();
    ipcRenderer.on('kepler:cred:open', handler);
    return () => {
      ipcRenderer.removeListener('kepler:cred:open', handler);
    };
  },

  saveSweep(definition: SweepDefinition): Promise<SweepDefinition> {
    return ipcRenderer.invoke('kepler:sweep:save', definition) as Promise<SweepDefinition>;
  },

  sweeps(): Promise<readonly SweepDefinition[]> {
    return ipcRenderer.invoke('kepler:sweep:list') as Promise<readonly SweepDefinition[]>;
  },

  sweep(id: string): Promise<SweepRecord | null> {
    return ipcRenderer.invoke('kepler:sweep:read', id) as Promise<SweepRecord | null>;
  },

  runSweep(id: string): Promise<SweepRecord> {
    return ipcRenderer.invoke('kepler:sweep:run', id) as Promise<SweepRecord>;
  },

  promoteSweep(request: { readonly id: string; readonly attemptId: string }): Promise<SweepRecord> {
    return ipcRenderer.invoke('kepler:sweep:promote', request) as Promise<SweepRecord>;
  },

  onSweepProgress(listener: (progress: { readonly kind: string; readonly attemptId: string | null; readonly text: string }) => void): () => void {
    const handler = (_event: unknown, progress: { readonly kind: string; readonly attemptId: string | null; readonly text: string }): void => listener(progress);
    ipcRenderer.on('kepler:sweep:progress', handler);
    return () => {
      ipcRenderer.removeListener('kepler:sweep:progress', handler);
    };
  },

  /** Whether the simulation environment exists, and the call that builds it. */
  envStatus(): Promise<EnvStatus> {
    return ipcRenderer.invoke('kepler:env:status') as Promise<EnvStatus>;
  },

  envBuild(): Promise<EnvStatus> {
    return ipcRenderer.invoke('kepler:env:build') as Promise<EnvStatus>;
  },

  /** A setup's lines, so a person sees the step rather than a spinner. */
  onEnvProgress(listener: (progress: EnvProgress) => void): () => void {
    const handler = (_event: unknown, progress: EnvProgress): void => listener(progress);
    ipcRenderer.on(ENV_PROGRESS, handler);
    return () => {
      ipcRenderer.removeListener(ENV_PROGRESS, handler);
    };
  },

  /** What a folder is, and the take table it becomes. */
  intakeDetect(root: string): Promise<IntakeDetection> {
    return ipcRenderer.invoke('kepler:intake:detect', root) as Promise<IntakeDetection>;
  },

  intakeConvert(request: IntakeRequest): Promise<IntakeReport> {
    return ipcRenderer.invoke('kepler:intake:convert', request) as Promise<IntakeReport>;
  },

  teleopMode(request) {
    return ipcRenderer.invoke('kepler:teleop:mode', request);
  },
  teleopInput(request) {
    return ipcRenderer.invoke('kepler:teleop:input', request);
  },
  /** K31 (M9): the org policy and the local profile. */
  orgRead(request) {
    return ipcRenderer.invoke('kepler:org:read', request);
  },
  profileExport() {
    return ipcRenderer.invoke('kepler:profile:export');
  },
  profileDelete(request) {
    return ipcRenderer.invoke('kepler:profile:delete', request);
  },
  /** K31 (M2): data quality, exclusions and slices. */
  dataQuality(request) {
    return ipcRenderer.invoke('kepler:data:quality', request);
  },
  dataExclude(request) {
    return ipcRenderer.invoke('kepler:data:exclude', request);
  },
  dataSaveSlice(request) {
    return ipcRenderer.invoke('kepler:data:save-slice', request);
  },
  dataNewVersion(request) {
    return ipcRenderer.invoke('kepler:data:new-version', request);
  },
  dataDiff(request) {
    return ipcRenderer.invoke('kepler:data:diff', request);
  },
  dataSurgeryPreview(request) {
    return ipcRenderer.invoke('kepler:data:surgery-preview', request);
  },
  attributeNearest(request) {
    return ipcRenderer.invoke('kepler:attribute:nearest', request);
  },
  inspectEpisode(request) {
    return ipcRenderer.invoke('kepler:inspect:episode', request);
  },
  agentOllama() {
    return ipcRenderer.invoke('kepler:agent:ollama');
  },
  accountStatus() {
    return ipcRenderer.invoke('kepler:account:status');
  },
  accountMethods() {
    return ipcRenderer.invoke('kepler:account:methods');
  },
  accountEmail(request) {
    return ipcRenderer.invoke('kepler:account:email', request);
  },
  accountVerify(request) {
    return ipcRenderer.invoke('kepler:account:verify', request);
  },
  accountOAuth(provider) {
    return ipcRenderer.invoke('kepler:account:oauth', provider);
  },
  accountBrowser() {
    return ipcRenderer.invoke('kepler:account:browser');
  },
  accountLocal() {
    return ipcRenderer.invoke('kepler:account:local');
  },
  accountSignOut() {
    return ipcRenderer.invoke('kepler:account:sign-out');
  },
  onAccountChanged(listener) {
    const handler = (_event: unknown, account: Parameters<typeof listener>[0]): void => listener(account);
    ipcRenderer.on('kepler:account:changed', handler);
    return () => {
      ipcRenderer.removeListener('kepler:account:changed', handler);
    };
  },
  dataVideos(request) {
    return ipcRenderer.invoke('kepler:data:videos', request);
  },
  dataFrame(request) {
    return ipcRenderer.invoke('kepler:data:frame', request);
  },
  dataEpisode(request) {
    return ipcRenderer.invoke('kepler:data:episode', request);
  },

  /** Testing a robot model (K31): every call is one of the model-test channels, nothing else. */
  modelTestSearch(request) {
    return ipcRenderer.invoke('kepler:model-test:search', request);
  },
  modelTestCheck(request) {
    return ipcRenderer.invoke('kepler:model-test:check', request);
  },
  modelTestStart(request) {
    return ipcRenderer.invoke('kepler:model-test:start', request);
  },
  /** K31: the checkpoint regression watch. */
  watchList() {
    return ipcRenderer.invoke('kepler:watch:list');
  },
  watchAdd(request) {
    return ipcRenderer.invoke('kepler:watch:add', request);
  },
  watchRemove(request) {
    return ipcRenderer.invoke('kepler:watch:remove', request);
  },
  watchTick() {
    return ipcRenderer.invoke('kepler:watch:tick');
  },
  modelTestReal(request) {
    return ipcRenderer.invoke('kepler:model-test:real', request);
  },
  modelTestPpi(request) {
    return ipcRenderer.invoke('kepler:model-test:ppi', request);
  },
  modelTestAgreement() {
    return ipcRenderer.invoke('kepler:model-test:agreement');
  },
  modelTestRealLive(request) {
    return ipcRenderer.invoke('kepler:model-test:real-live', request);
  },
  modelTestReport(request) {
    return ipcRenderer.invoke('kepler:model-test:report', request);
  },
  modelTestExportHtml(request) {
    return ipcRenderer.invoke('kepler:model-test:export-html', request);
  },
  modelTestShare(request) {
    return ipcRenderer.invoke('kepler:model-test:share', request);
  },
  teamFolder(request) {
    return ipcRenderer.invoke('kepler:team:folder', request ?? {});
  },
  modelTestImport(request) {
    return ipcRenderer.invoke('kepler:model-test:import', request);
  },
  exampleDatasets() {
    return ipcRenderer.invoke('kepler:examples:datasets');
  },
  sampleDataset() {
    return ipcRenderer.invoke('kepler:sample:dataset');
  },
  modelTestExamples() {
    return ipcRenderer.invoke('kepler:model-test:examples');
  },
  modelTestList() {
    return ipcRenderer.invoke('kepler:model-test:list');
  },
  modelTestCancel(request) {
    return ipcRenderer.invoke('kepler:model-test:cancel', request);
  },
  modelTestRetry(request) {
    return ipcRenderer.invoke('kepler:model-test:retry', request);
  },
  modelTestScore(request) {
    return ipcRenderer.invoke('kepler:model-test:score', request);
  },
  modelTestCompare(request) {
    return ipcRenderer.invoke('kepler:model-test:compare', request);
  },
  modelTestSign(request) {
    return ipcRenderer.invoke('kepler:model-test:sign', request);
  },
  modelTestSweep(request: { readonly id: string }) {
    return ipcRenderer.invoke('kepler:model-test:sweep', request);
  },
  modelTestFineTune(request) {
    return ipcRenderer.invoke('kepler:model-test:finetune', request);
  },

  /** What exists on the Hub, with a licence on every card that declares one. */
  hubSearch(request: { query: string; limit?: number }): Promise<HubSearch> {
    return ipcRenderer.invoke('kepler:hub:search', request) as Promise<HubSearch>;
  },

  /** One dataset's metadata, read without its data. */
  hubInspect(request: { id: string }): Promise<HubDatasetInfo> {
    return ipcRenderer.invoke('kepler:hub:inspect', request) as Promise<HubDatasetInfo>;
  },

  /** The part of a dataset that was asked for, verified file by file as it arrives. */
  hubFetch(request: { id: string; folder: string; part?: readonly HubPart[]; episodes?: readonly number[] }): Promise<{
    report: HubFetchReport;
    sentence: string;
  }> {
    return ipcRenderer.invoke('kepler:hub:fetch', request) as Promise<{ report: HubFetchReport; sentence: string }>;
  },

  /** Open a fetched dataset, or the sentence saying why it cannot be opened. */
  hubOpen(request: { folder: string }): Promise<unknown> {
    return ipcRenderer.invoke('kepler:hub:open', request) as Promise<unknown>;
  },

  /** Whether a Hugging Face token is saved, and the sentence about it. Never the token. */
  hubTokenStatus(): Promise<HubTokenStatus> {
    return ipcRenderer.invoke('kepler:hub:token-status') as Promise<HubTokenStatus>;
  },

  /** Save or replace it. The answer is the status, so the value never comes back over the bridge. */
  hubTokenSave(request: { token: string }): Promise<HubTokenStatus> {
    return ipcRenderer.invoke('kepler:hub:token-save', request) as Promise<HubTokenStatus>;
  },

  /** Forget it. */
  hubTokenForget(): Promise<HubTokenStatus> {
    return ipcRenderer.invoke('kepler:hub:token-forget') as Promise<HubTokenStatus>;
  },

  /** Git: the bar's reads and acts, and the clone's start, cancel and phases. */
  gitStatus(request: { root: string }): Promise<GitStatus> {
    return ipcRenderer.invoke('kepler:git:status', request) as Promise<GitStatus>;
  },

  /** Stage paths, answered with the status they produced or the sentence that refused. */
  gitStage(request: { root: string; paths: readonly string[] }): Promise<GitResult<GitStatus>> {
    return ipcRenderer.invoke('kepler:git:stage', request) as Promise<GitResult<GitStatus>>;
  },

  /** Unstage paths, leaving the working tree alone. */
  gitUnstage(request: { root: string; paths: readonly string[] }): Promise<GitResult<GitStatus>> {
    return ipcRenderer.invoke('kepler:git:unstage', request) as Promise<GitResult<GitStatus>>;
  },

  /** Commit what is staged. */
  gitCommit(request: { root: string; message: string }): Promise<GitResult<GitCommitView>> {
    return ipcRenderer.invoke('kepler:git:commit', request) as Promise<GitResult<GitCommitView>>;
  },

  /** Every local and remote branch, with the current one named. */
  gitBranches(request: { root: string }): Promise<GitResult<GitBranches>> {
    return ipcRenderer.invoke('kepler:git:branches', request) as Promise<GitResult<GitBranches>>;
  },

  /** Switch branches; a dirty tree is refused with the paths named. */
  gitCheckout(request: { root: string; branch: string }): Promise<GitResult<GitStatus>> {
    return ipcRenderer.invoke('kepler:git:checkout', request) as Promise<GitResult<GitStatus>>;
  },

  /** The working tree's diff, or the index's when `staged` is true. */
  gitDiff(request: { root: string; staged?: boolean; paths?: readonly string[] }): Promise<GitResult<GitDiff>> {
    return ipcRenderer.invoke('kepler:git:diff', request) as Promise<GitResult<GitDiff>>;
  },

  /** Start a clone; the phases arrive on `onGitClone` and the id is what cancel takes. */
  gitClone(request: { url: string; folder: string }): Promise<{ id: string }> {
    return ipcRenderer.invoke('kepler:git:clone', request) as Promise<{ id: string }>;
  },

  /** Stop a clone and remove the folder it had started. */
  gitCloneCancel(request: { id: string }): Promise<{ cancelled: boolean }> {
    return ipcRenderer.invoke('kepler:git:clone-cancel', request) as Promise<{ cancelled: boolean }>;
  },

  /** The clone's phases, then its final event with the folder and branch or the refusal. */
  onGitClone(listener: (event: GitCloneEvent) => void): () => void {
    const handler = (_event: unknown, progress: GitCloneEvent): void => listener(progress);
    ipcRenderer.on('kepler:git:clone-progress', handler);
    return () => {
      ipcRenderer.removeListener('kepler:git:clone-progress', handler);
    };
  },

  /** The MCP servers, the preset list, and the sentence the empty state prints. */
  mcpList(): Promise<McpListView> {
    return ipcRenderer.invoke('kepler:mcp:list') as Promise<McpListView>;
  },

  /** Add a server, or edit one whose id it carries. */
  mcpSave(write: McpServerWrite): Promise<McpResult<McpServerView>> {
    return ipcRenderer.invoke('kepler:mcp:save', write) as Promise<McpResult<McpServerView>>;
  },

  /** Remove a server, its approvals and its secret. */
  mcpRemove(request: { id: string }): Promise<McpResult<{ removed: string }>> {
    return ipcRenderer.invoke('kepler:mcp:remove', request) as Promise<McpResult<{ removed: string }>>;
  },

  /** Turn a server on or off. */
  mcpEnable(request: { id: string; enabled: boolean }): Promise<McpResult<McpServerView>> {
    return ipcRenderer.invoke('kepler:mcp:enable', request) as Promise<McpResult<McpServerView>>;
  },

  /** Approve or withdraw one tool on one server. */
  mcpApprove(request: { id: string; tool: string; approved?: boolean }): Promise<McpResult<readonly string[]>> {
    return ipcRenderer.invoke('kepler:mcp:approve', request) as Promise<McpResult<readonly string[]>>;
  },

  /** Every enabled server's tools, or one server's when an id is given. */
  mcpTools(request?: { id?: string }): Promise<McpResult<readonly McpToolView[]> | { tools: readonly McpToolView[]; refusals: readonly string[] }> {
    return ipcRenderer.invoke('kepler:mcp:tools', request ?? {}) as Promise<McpResult<readonly McpToolView[]> | { tools: readonly McpToolView[]; refusals: readonly string[] }>;
  },

  /** Call one approved tool; the same check the agent's mcp_call runs. */
  mcpCall(request: { id: string; tool: string; arguments?: Record<string, unknown> }): Promise<McpResult<McpCallView>> {
    return ipcRenderer.invoke('kepler:mcp:call', request) as Promise<McpResult<McpCallView>>;
  },

  /** The skills a project can see, with a problem named for every folder that would not load. */
  skillsList(request?: { root?: string }): Promise<SkillList> {
    return ipcRenderer.invoke('kepler:skills:list', request ?? {}) as Promise<SkillList>;
  },

  /** One skill's steps, from the nearest root that has it. */
  skillRead(request: { id: string; root?: string }): Promise<SkillResult<SkillView>> {
    return ipcRenderer.invoke('kepler:skills:read', request) as Promise<SkillResult<SkillView>>;
  },

  /** The packs, and what this application installed; Remove is offered only from this list. */
  skillsPacks(): Promise<SkillPacksView> {
    return ipcRenderer.invoke('kepler:skills:packs') as Promise<SkillPacksView>;
  },
  skillsInstallPack(request: { packId: string }): Promise<SkillInstallResult> {
    return ipcRenderer.invoke('kepler:skills:install-pack', request) as Promise<SkillInstallResult>;
  },
  skillsRemove(request: { id: string }): Promise<SkillInstallResult> {
    return ipcRenderer.invoke('kepler:skills:remove', request) as Promise<SkillInstallResult>;
  },
  skillsUrlReview(request: { url: string }): Promise<{ ok: true; review: SkillUrlReview } | { ok: false; sentence: string }> {
    return ipcRenderer.invoke('kepler:skills:url-review', request) as Promise<{ ok: true; review: SkillUrlReview } | { ok: false; sentence: string }>;
  },
  skillsUrlInstall(request: { url: string; confirm: boolean }): Promise<SkillInstallResult> {
    return ipcRenderer.invoke('kepler:skills:url-install', request) as Promise<SkillInstallResult>;
  },

  /** The ladder's steps, so a card shows the rung it is on rather than a spinner. */
  onIntakeProgress(listener: (progress: readonly IntakeProgress[]) => void): () => void {
    const handler = (_event: unknown, progress: readonly IntakeProgress[]): void => listener(progress);
    ipcRenderer.on(INTAKE_PROGRESS, handler);
    return () => {
      ipcRenderer.removeListener(INTAKE_PROGRESS, handler);
    };
  },

  /**
   * A running child's line as it arrives. The payload is forwarded whole: the surface decides
   * what a `take` or a `done` means, and the main process does not keep a second vocabulary.
   */
  onAttemptEvent(listener: (event: AttemptEventView) => void): () => void {
    const handler = (_event: unknown, payload: AttemptEventView): void => listener(payload);
    ipcRenderer.on(ATTEMPT_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(ATTEMPT_EVENT, handler);
    };
  },

  /**
   * The operation surface. A run answers with its id and then speaks through the stream below,
   * because a pane has to show a call as it lands; the same rows are read back from the shared
   * transcript afterwards.
   */
  consentState(): Promise<ConsentStateView> {
    return ipcRenderer.invoke('kepler:consent:state') as Promise<ConsentStateView>;
  },

  consentPreview(): Promise<ConsentPreview> {
    return ipcRenderer.invoke('kepler:consent:preview') as Promise<ConsentPreview>;
  },

  consentGrant(request: ConsentGrantRequest): Promise<ConsentStateView> {
    return ipcRenderer.invoke('kepler:consent:grant', request) as Promise<ConsentStateView>;
  },

  consentWithdraw(): Promise<ConsentStateView> {
    return ipcRenderer.invoke('kepler:consent:withdraw') as Promise<ConsentStateView>;
  },

  operationCatalogue(): Promise<OperationCatalogueView> {
    return ipcRenderer.invoke('kepler:operation:catalogue') as Promise<OperationCatalogueView>;
  },

  operationRun(request: { readonly prompt: string; readonly root: string | null }): Promise<{ readonly id: string }> {
    return ipcRenderer.invoke('kepler:operation:run', request) as Promise<{ readonly id: string }>;
  },

  operationInvestigate(request: {
    readonly prompt: string;
    readonly root: string | null;
    readonly roles: readonly OperationRoleId[];
    readonly parallel?: boolean;
    readonly history?: readonly { readonly prompt: string; readonly answer: string }[];
    readonly approvals?: 'ask' | 'auto';
  }): Promise<{ readonly id: string }> {
    return ipcRenderer.invoke('kepler:operation:investigate', request) as Promise<{ readonly id: string }>;
  },
  operationCancelLane(request: { readonly id: string; readonly index: number }): Promise<{ readonly stopped: boolean; readonly sentence: string | null }> {
    return ipcRenderer.invoke('kepler:operation:cancel-lane', request) as Promise<{ readonly stopped: boolean; readonly sentence: string | null }>;
  },
  operationCancel(id: string): Promise<{ readonly stopped: boolean; readonly sentence: string | null }> {
    return ipcRenderer.invoke('kepler:operation:cancel', id) as Promise<{ readonly stopped: boolean; readonly sentence: string | null }>;
  },

  operationRecord(id: string): Promise<OperationRun | null> {
    return ipcRenderer.invoke('kepler:operation:read', id) as Promise<OperationRun | null>;
  },

  operationRuns(limit?: number): Promise<readonly OperationRun[]> {
    return ipcRenderer.invoke('kepler:operation:runs', limit) as Promise<readonly OperationRun[]>;
  },

  onOperationEntry(listener: (entry: TranscriptEntry) => void): () => void {
    const handler = (_event: unknown, payload: TranscriptEntry): void => listener(payload);
    ipcRenderer.on(OPERATION_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(OPERATION_EVENT, handler);
    };
  },

  onOperationDelta(listener: (delta: { readonly runId: string | null; readonly text: string }) => void): () => void {
    const handler = (_event: unknown, payload: { readonly runId: string | null; readonly text: string }): void => listener(payload);
    ipcRenderer.on(OPERATION_DELTA, handler);
    return () => {
      ipcRenderer.removeListener(OPERATION_DELTA, handler);
    };
  },

  onOperationThinking(listener: (delta: { readonly runId: string | null; readonly text: string }) => void): () => void {
    const handler = (_event: unknown, payload: { readonly runId: string | null; readonly text: string }): void => listener(payload);
    ipcRenderer.on(OPERATION_THINKING, handler);
    return () => {
      ipcRenderer.removeListener(OPERATION_THINKING, handler);
    };
  },

  onOperationAsk(listener) {
    const handler = (_event: unknown, payload: Parameters<typeof listener>[0]): void => listener(payload);
    ipcRenderer.on(OPERATION_ASK, handler);
    return () => {
      ipcRenderer.removeListener(OPERATION_ASK, handler);
    };
  },

  operationAnswer(request) {
    return ipcRenderer.invoke('kepler:operation:answer', request);
  },

  design(sample: DesignSampleRef): Promise<DesignRecord | null> {
    return ipcRenderer.invoke('kepler:designs:read', sample) as Promise<DesignRecord | null>;
  },

  recordDesign(request: DesignWriteRequest): Promise<DesignRecord> {
    return ipcRenderer.invoke('kepler:designs:record', request) as Promise<DesignRecord>;
  },
};

/**
 * The main process hands the beat back through the page rather than through the
 * bridge, because a renderer callback cannot cross context isolation. A DOM
 * event reaches the application; the surfaces there own the state change.
 */
ipcRenderer.on('kepler:demo:apply', (_event, name: unknown) => {
  // A preload's global object is the page's window; this target's tsconfig has no
  // DOM lib types, so the shape it needs is named here rather than imported.
  (globalThis as unknown as {
    dispatchEvent(event: { type: string; detail: string }): void;
    CustomEvent: new (type: string, init: { detail: string }) => { type: string; detail: string };
  }).dispatchEvent(new (globalThis as unknown as {
    CustomEvent: new (type: string, init: { detail: string }) => { type: string; detail: string };
  }).CustomEvent('kepler:demo-beat', { detail: String(name) }));
});

contextBridge.exposeInMainWorld('kepler', bridge);