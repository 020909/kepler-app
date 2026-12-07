/**
 * Who registers what, in one list.
 *
 * Every channel in the application is mounted by a registrar: one per group, each a named entry
 * that takes the collaborators it needs from one `IpcDeps` bag. `src/main/index.ts` builds the bag
 * from the objects it already constructs and mounts this list; `tests/first-launch.test.ts` builds
 * the same bag against a temporary profile and mounts the same list, so the channels a first launch
 * has and the channels the test proves exist come from one place.
 *
 * It lives here rather than in `src/main/index.ts` because that module boots Electron when it is
 * imported, and a test has to mount this list without a window. `src/main/index.ts` is still the
 * only production caller.
 *
 * The rule this file exists to enforce: a lane adding a channel adds one entry here, and no other
 * lane's pull request conflicts with it.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { shell } from 'electron';
import type { IpcMain } from 'electron';
import { registerUpdateIpc } from '../update/register.ts';
import { registerFeedbackIpc } from '../feedback/register.ts';
import { registerCrashIpc, type CrashNotice } from './crash.ts';
import { registerGitIpc } from './git.ts';
import { registerMcpIpc } from './mcp.ts';
import { McpRegistry } from '../mcp/registry.ts';
import { mcpCallTool } from '../mcp/tools.ts';
import { registerSkillsIpc, skillTools } from './skills.ts';
import { SkillLibrary } from '../skills/index.ts';
import { SKILL_READ } from '../skills/channel.ts';
import { registerDiagnosticsIpc } from './diagnostics.ts';
import type { EnvProgress } from '../../shared/environment.ts';
import type { RemoteView } from '../../shared/remote.ts';
import type { IntakeProgress } from '../../shared/intake.ts';
import type { SweepProgress, SweepRunner, SweepBook } from '../sweep/index.ts';
import type { RigRecord } from '../../shared/rig.ts';
import type { RigSession } from '../rig/session.ts';
import type { RecorderSession } from '../recorder/session.ts';
import type { TerminalHost } from '../terminal/index.ts';
import type { AttemptBook } from '../attempts/index.ts';
import { readQuota } from '../quota/index.ts';
import type { Launcher } from '../launch/index.ts';
import type { DesignBook } from '../designs/index.ts';
import type { FitRunner } from '../fit/index.ts';
import type { FitScore } from '../fit/score.ts';
import type { Ledger } from '../ai/ledger.ts';
import type { IndexSources } from '../search/service.ts';
import type { TakeQueryBook } from '../takes/index.ts';
import type { ProjectPolicy } from '../../shared/ai.ts';
import { ConsentBook } from '../ai/consent.ts';
import type { OperationModel } from '../operation/model.ts';
import type { AgentTool } from '../operation/tools.ts';
import { usableEnvironment } from '../env/index.ts';
import { WORKSPACE_CACHE_DIR } from '../discovery/cache.ts';
import { createAgentService } from '../agent/index.ts';
import { registerExpectationIpc } from '../expectation/register.ts';
import type { CodeHost } from '../code/host.ts';
import { registerAgentIpc } from '../code/register.ts';
import { codeTools } from '../code/tools.ts';
import { attributionTools } from '../attribution/tool.ts';
import { physicalProposalTools } from '../code/physical-tool.ts';
import {
  registerAdoptionIpc,
  registerModelAgentIpc,
  registerAttemptIpc,
  registerBisectIpc,
  registerClaimIpc,
  registerCorpusIpc,
  registerCredentialIpc,
  registerDataIpc,
  registerDatasetIpc,
  registerDesignIpc,
  registerEnvIpc,
  registerExperimentIpc,
  registerEventsIpc,
  registerFitIpc,
  registerHubIpc,
  registerHypothesisIpc,
  registerLanesIpc,
  registerIntakeIpc,
  registerPreflightIpc,
  registerProjectIpc,
  registerRehearsalIpc,
  registerRegistryIpc,
  registerRecorderIpc,
  registerRigIpc,
  registerRunSheetIpc,
  registerSearchIpc,
  registerShelfIpc,
  registerSpatialIpc,
  registerSuiteIpc,
  registerSweepIpc,
  registerTakeLedgerIpc,
  registerTakesIpc,
  registerTerminalIpc,
  registerTrialIpc,
  registerOperationIpc,
  registerConsentIpc,
  registerWorkspaceIpc,
  registerOverlayIpc,
  registerEmbodimentIpc,
  registerSimIpc,
  registerPanelsIpc,
  datasetTools,
  hubTools,
  takeTools,
  takeLedgerTools,
  preflightTools,
  shelfTools,
  searchTools,
  claimTools,
  runSheetTools,
  verdictTools,
  experimentTools,
} from '../ipc.ts';
import { modelTestTools, registerModelTestIpc } from './model-test.ts';
import { registerProfileIpc } from './profile.ts';
import { registerAccountIpc } from './account.ts';
import { registerWatchIpc, watchTools } from './watch.ts';

export interface IpcRegistrar {
  /** The group's name, so a failure names the lane it belongs to rather than a channel number. */
  readonly name: string;
  register(ipcMain: IpcMain): void;
  /**
   * The agent's tools for this group, declared beside the channels they mount.
   *
   * A tool is not a second way into the application: it calls the function its button calls, and it
   * names the channel that button uses. Declaring them here rather than in a list of their own is
   * what keeps the catalogue and the bridge from drifting apart — the failure this build has paid for
   * twice already.
   */
  readonly tools?: readonly AgentTool[];
}

/** Everything a channel group might need, built once by whoever mounts the list. */
export interface IpcDeps {
  /** The profile folder: the ledger, the registry, the suites and the environment all live in it. */
  readonly userData: string;
  /** The version this build is, which the About panel and the update channel both report. */
  readonly version: string;
  /** The commit it was built from, which About and a feedback bundle both name. */
  readonly commit: string;
  /** What this boot decided about safe mode, decided before the app was ready. */
  readonly safeMode: { readonly on: boolean; readonly sentence: string };
  /**
   * What the window is owed about a renderer it lost, read at the moment it asks rather than at
   * mount: a death during the run is newer than the boot that mounted this registrar.
   */
  readonly crashNotice: () => CrashNotice;
  /**
   * Where `sim/` sits: the checkout in development, the bundle's own resources once packaged.
   *
   * Anything that starts a Python runner resolves it from here rather than from the working
   * directory, which on an installed application is wherever Finder left it.
   */
  readonly simRoot: string;
  /** The home folder, which is where a first launch looks for datasets and rigs that already exist. */
  readonly home: string;
  readonly ledger: Ledger;
  readonly launcher: Launcher;
  readonly attempts: AttemptBook;
  readonly terminal: TerminalHost;
  readonly rigs: RigSession;
  /** The recorder over the live rig, and the sessions it has written. */
  readonly recorder: RecorderSession;
  readonly designs: DesignBook;
  readonly sweeps: SweepBook;
  readonly sweepRunner: SweepRunner;
  readonly fits: FitRunner;
  readonly search: IndexSources;
  readonly takes: TakeQueryBook;
  /** Every remote job the book knows about, by attempt identity. */
  readonly sightings: () => Promise<ReadonlyMap<string, RemoteView>>;
  /** One attempt's score, for the fit and sweep surfaces. */
  readonly score: (attemptId: string) => Promise<FitScore>;
  /** The interpreter an environment is built from, or null to let the builder choose one. */
  readonly basePython: () => string | null;
  /** How the corpus reads a rig: the records, the record for one attempt, and its checkpoint. */
  readonly corpusRigs: {
    readonly read: () => Promise<Map<string, RigRecord>>;
    readonly write: (attemptId: string) => Promise<RigRecord>;
    readonly checkpointOf: (record: Record<string, unknown> & { plan: { argv: readonly string[]; attemptId: string } }) => Promise<string | null>;
  };
  /** Where the environment's own lines go, which is the window that asked for the build. */
  readonly envProgress: (progress: EnvProgress) => void;
  /** Where a sweep's lines go, same window. */
  readonly sweepProgress: (progress: SweepProgress) => void;
  /** Where an intake's lines go, same window. */
  readonly intakeProgress: (progress: readonly IntakeProgress[]) => void;
  /**
   * The agent's code surface: reads, proposals and commands, with the record they write. One host
   * for the profile, so two windows on one folder share a session rather than racing each other.
   */
  readonly code: CodeHost;
  /**
   * The model behind the operation surface, and the ceiling its observations are held to.
   *
   * Named for the half it belongs to rather than for "the agent": two surfaces are being built at
   * once, and a field called `agent` would be the first place they collided.
   *
   * Omitted when this build has no model: the run then records that fact rather than looking idle, and
   * the catalogue is still readable because the tools do not need a provider to exist.
   */
  readonly operation?: {
    /**
     * What answers a run: the gateway's model when one is configured, this build's script when none
     * is. Resolved per call, because a key can arrive while the pane is open.
     *
     * Omitted when this build has no model path at all: the run then records that fact rather than
     * looking idle, and the catalogue is still readable because the tools do not need one to exist.
     */
    readonly model: (request: { readonly root: string | null; readonly ceiling: ProjectPolicy['ceiling'] }) => Promise<OperationModel>;
    readonly policy: ProjectPolicy;
  };
  /**
   * What the person has agreed may leave this machine.
   *
   * Supplied rather than constructed here so the gateway, the operation surface and the consent
   * channels read one file: two books would make "withdrawing restores the refusal" a promise rather
   * than a fact.
   */
  readonly consent?: {
    readonly book: ConsentBook;
    /** The ceiling the project declares before any grant, which is the agent's own setting. */
    readonly declared: () => ProjectPolicy['ceiling'];
  };
}

export function createIpcRegistrars(deps: IpcDeps): readonly IpcRegistrar[] {
  /**
   * The MCP servers this profile holds. Constructing it reads one small file and starts nothing;
   * a server's process exists only after a call that needs it.
   */
  const mcp = new McpRegistry({ profile: deps.userData });
  /**
   * The skills this profile can see: the person's folder and the twelve built-ins. The project's own
   * `.kepler/skills` is read per call against the folder a run names, because a project opens and
   * closes while the application runs.
   */
  const skills = new SkillLibrary({ user: path.join(deps.home, '.kepler', 'skills') });
  const groups: IpcRegistrar[] = [
    {
      name: 'dataset',
      register: (ipcMain) => registerDatasetIpc(ipcMain, deps.ledger),
      // The verdict group mounts from this one, so its read is declared with it rather than apart.
      tools: [...datasetTools(), ...verdictTools(deps.ledger)],
    },
    { name: 'project', register: (ipcMain) => registerProjectIpc(ipcMain) },
    { name: 'hypothesis', register: (ipcMain) => registerHypothesisIpc(ipcMain) },
    { name: 'credential', register: (ipcMain) => registerCredentialIpc(ipcMain) },
    /**
     * The model agent (phase 0b): one interface over three provider shapes, a key in the operating
     * system's store, and the meter beside the answer. It is mounted here with the same profile and
     * the same ledger every other group gets, so a turn is recorded by the same gate as everything
     * else. The code surface above is the other half of the same word: that lane owns what the agent
     * reads and proposes, this one owns which model answers and what it costs.
     */
    {
      name: 'model-agent',
      register: (ipcMain) =>
        registerModelAgentIpc(
          ipcMain,
          /** The one book, referenced at register time so the service and the gate cannot disagree. */
          createAgentService({ profile: deps.userData, ledger: deps.ledger, consent }),
        ),
    },
    { name: 'adoption', register: (ipcMain) => registerAdoptionIpc(ipcMain, deps.home) },
    // Discovery: the workspace report and the one approved executable-load path. No tools are mounted
    // here; the panel's own two buttons are the surface.
    {
      name: 'workspace',
      register: (ipcMain) =>
        registerWorkspaceIpc(ipcMain, path.join(deps.userData, WORKSPACE_CACHE_DIR)),
    },
    { name: 'overlay', register: (ipcMain) => registerOverlayIpc(ipcMain) },
    /**
     * Updates: an on-demand check and the reveal of a dmg the guard already verified. No timer and
     * no background fetch, because an unsigned beta that phones home on launch is a different
     * product from the one the docs describe.
     */
    { name: 'crash', register: (ipcMain) => registerCrashIpc(ipcMain, deps.safeMode, deps.crashNotice) },
    { name: 'feedback', register: (ipcMain) => registerFeedbackIpc(ipcMain, { userData: deps.userData, version: deps.version, commit: deps.commit, address: process.env['KEPLER_FEEDBACK'] ?? null }) },
    {
      name: 'update',
      register: (ipcMain) =>
        registerUpdateIpc(ipcMain, {
          currentVersion: deps.version,
          signed: process.env['KEPLER_SIGNED'] === '1',
          manifestUrl: process.env['KEPLER_UPDATE_FEED'] ?? null,
          publicKeyPem: readUpdateKey(deps.userData),
          reveal: (file) => shell.showItemInFolder(file),
        }),
    },
    /**
     * The diagnostics half of the same row: the channel this build is on, the log folder, and the
     * bundle. The check itself stays with the group above, because one verb has one owner and the
     * manifest is verified there.
     *
     * A signed build is the only one on the stable feed, and that fact is read from the same
     * environment the check reads rather than stored, so the channel line and the check cannot
     * disagree about what this build is.
     */
    {
      name: 'diagnostics',
      register: (ipcMain) =>
        registerDiagnosticsIpc(ipcMain, {
          userData: deps.userData,
          version: deps.version,
          commit: deps.commit,
          signed: process.env['KEPLER_SIGNED'] === '1',
          feed: (process.env['KEPLER_UPDATE_FEED'] ?? null) !== null,
          safeMode: deps.safeMode,
          platform: `${process.platform} ${process.arch}`,
          runtime: {
            electron: process.versions['electron'] ?? null,
            chrome: process.versions['chrome'] ?? null,
            node: process.versions.node,
          },
          openFolder: (directory) => {
            void shell.openPath(directory);
          },
          choosePath: async (suggestedName, startIn) => {
            const { dialog, BrowserWindow } = await import('electron');
            const parent = BrowserWindow.getAllWindows()[0] ?? null;
            const options = { defaultPath: path.join(startIn, suggestedName), filters: [{ name: 'Zip', extensions: ['zip'] }] };
            const answer = await (parent === null ? dialog.showSaveDialog(options) : dialog.showSaveDialog(parent, options));
            return answer.canceled || answer.filePath === undefined ? null : answer.filePath;
          },
        }),
    },
    {
      name: 'embodiment',
      register: (ipcMain) =>
        registerEmbodimentIpc(
          ipcMain,
          () => process.env.KEPLER_MENAGERIE ?? path.join(deps.simRoot, '.cache', 'conformance', 'mujoco-menagerie'),
        ),
    },
    { name: 'sim', register: (ipcMain) => registerSimIpc(ipcMain, { simRoot: deps.simRoot, userData: deps.userData }) },
    /** The three panels that had content and no door: attribution, the physical diff, the cross-sim. */
    { name: 'panels', register: (ipcMain) => registerPanelsIpc(ipcMain, { simRoot: deps.simRoot, userData: deps.userData }) },
    { name: 'terminal', register: (ipcMain) => registerTerminalIpc(ipcMain, deps.terminal) },
    { name: 'attempt', register: (ipcMain) => registerAttemptIpc(ipcMain, deps.launcher) },
    { name: 'rig', register: (ipcMain) => registerRigIpc(ipcMain, deps.rigs) },
    /**
     * The recorder: a live session written as the take table the gates already read. It is mounted
     * beside the rig because it is the thing that turns a rig into data, and it is given the
     * application's own data directory because that is where a session folder lives.
     */
    { name: 'recorder', register: (ipcMain) => registerRecorderIpc(ipcMain, deps.recorder, deps.userData) },
    /**
     * The run sheet: the four keys one attempt carries, and every other attempt that shares each.
     * It reads the whole book rather than one takes folder, because the question it answers is a
     * comparison, and the rigs beside the book because a rig is provenance rather than a column.
     */
    { name: 'run-sheet', register: (ipcMain) => registerRunSheetIpc(ipcMain, deps.launcher, deps.userData), tools: runSheetTools(deps.launcher, deps.userData) },
    {
      name: 'corpus',
      register: (ipcMain) =>
        registerCorpusIpc(
          ipcMain,
          deps.attempts,
          async (attemptId: string) => (await deps.launcher.takes(attemptId)).length,
          deps.sightings,
          deps.corpusRigs,
        ),
    },
    { name: 'data', register: (ipcMain) => registerDataIpc(ipcMain, deps.userData) },
    { name: 'profile', register: (ipcMain) => registerProfileIpc(ipcMain, deps.userData) },
    /** The optional Kyros Labs account: one host, only when the person presses sign in. */
    { name: 'account', register: (ipcMain) => void registerAccountIpc(ipcMain, deps.userData) },
    { name: 'search', register: (ipcMain) => registerSearchIpc(ipcMain, deps.search), tools: searchTools(deps.search) },
    { name: 'claim', register: (ipcMain) => registerClaimIpc(ipcMain), tools: claimTools() },
    { name: 'takes', register: (ipcMain) => registerTakesIpc(ipcMain, deps.ledger, deps.takes), tools: takeTools(deps.ledger) },
    /**
     * The ledger over one dataset (1.17): the take table's own rows, counted, with the folder's
     * verdicts joined on. It reads the same rows the table reads, so a summary can never disagree
     * with the table it summarises.
     */
    { name: 'take-ledger', register: (ipcMain) => registerTakeLedgerIpc(ipcMain, deps.ledger), tools: takeLedgerTools(deps.ledger) },
    /**
     * The rehearsal before the queue commits (2.8). The interpreter is the environment this
     * application built when it has one, and nothing is guessed when it has not: the row says so.
     */
    {
      name: 'preflight',
      register: (ipcMain) => registerPreflightIpc(ipcMain, () => usableEnvironment(deps.userData)),
      tools: preflightTools(() => usableEnvironment(deps.userData)),
    },
    /**
     * The checkpoint shelf (2.10): what an attempt left on disk, and whether any of it can carry a
     * resume. It reads a folder and returns a sentence instead of throwing when the folder is gone.
     */
    { name: 'shelf', register: (ipcMain) => registerShelfIpc(ipcMain, { reveal: (file) => shell.showItemInFolder(file), trash: (file) => shell.trashItem(file) }), tools: shelfTools() },
    /**
     * The reachability refusal: a scene and a task in, one sentence with its numbers out, answered
     * from geometry before any dataset, checkpoint or run exists.
     */
    { name: 'spatial', register: (ipcMain) => registerSpatialIpc(ipcMain) },
    /**
     * The bisect (2.16): one protocol across the members that bracket a change, with the pairing
     * checked at each, and the first member where an episode's outcome flipped.
     */
    { name: 'bisect', register: (ipcMain) => registerBisectIpc(ipcMain) },
    /**
     * The lanes (2.9): a run's own per-step numbers above, the machine's utilisation below, on one
     * axis, sampled only while a surface is open on them.
     */
    { name: 'lanes', register: (ipcMain) => registerLanesIpc(ipcMain) },
    /**
     * The divergence ledger (2.14): two episodes of the open folder aligned on event, with the joints
     * that left the pair's own three sigma band.
     */
    { name: 'events', register: (ipcMain) => registerEventsIpc(ipcMain) },
    /**
     * The paired trial (2.21): two arms over the same states, read from the evaluations that scored
     * them, with the paired statistic computed from the states the arms disagreed on.
     */
    { name: 'trial', register: (ipcMain) => registerTrialIpc(ipcMain) },
    /**
     * The Hub (layer 2): what exists out there, what one dataset's card says, and the fetch that
     * declares every file before writing one. Named for the hub rather than for the data layer,
     * because `dataset` is already the group that opens a folder somebody picked.
     */
    { name: 'dataset-hub', register: (ipcMain) => registerHubIpc(ipcMain), tools: hubTools() },
    /**
     * Testing a robot model (K31, M1): a Hub model on a simulation benchmark, run by LeRobot on a
     * free Kaggle T4, scored with an honest interval, faults separated, compared on the same seeds.
     */
    {
      name: 'model-test',
      register: (ipcMain) => registerModelTestIpc(ipcMain, { userData: deps.userData, simRoot: deps.simRoot, attempts: deps.attempts }),
      tools: modelTestTools({ userData: deps.userData, simRoot: deps.simRoot, attempts: deps.attempts }),
    },
    /** K31: every new checkpoint of a watched run tested against the one before, paired. */
    {
      name: 'watch',
      register: (ipcMain) => registerWatchIpc(ipcMain, { userData: deps.userData, simRoot: deps.simRoot, attempts: deps.attempts }),
      tools: watchTools({ userData: deps.userData, simRoot: deps.simRoot, attempts: deps.attempts }),
    },
    { name: 'registry', register: (ipcMain) => registerRegistryIpc(ipcMain, deps.userData) },
    { name: 'intake', register: (ipcMain) => registerIntakeIpc(ipcMain, deps.userData, deps.intakeProgress) },
    { name: 'rehearsal', register: (ipcMain) => registerRehearsalIpc(ipcMain, deps.userData) },
    { name: 'suite', register: (ipcMain) => registerSuiteIpc(ipcMain, deps.userData) },
    { name: 'env', register: (ipcMain) => registerEnvIpc(ipcMain, deps.userData, deps.basePython, deps.envProgress) },
    /**
     * The loop (phase 1): a sentence in, nine steps and a claim out, end to end. It is the one group
     * whose tool is the product's own verb, so it is mounted here with the profile every other group
     * gets and asks the machine for a person before it signs, exactly as the command line does.
     */
    {
      name: 'run-experiment',
      register: (ipcMain) => registerExperimentIpc(ipcMain, deps.userData, deps.simRoot),
      tools: experimentTools(deps.userData, deps.simRoot),
    },
    { name: 'fit', register: (ipcMain) => registerFitIpc(ipcMain, deps.fits, deps.attempts, deps.sightings, deps.score) },
    {
      name: 'sweep',
      register: (ipcMain) =>
        registerSweepIpc(ipcMain, deps.sweeps, deps.sweepRunner, deps.sweepProgress, () => readQuota(deps.attempts)),
    },
    { name: 'design', register: (ipcMain) => registerDesignIpc(ipcMain, deps.designs) },
    /**
     * The expectation (1.23): three typed columns written before the run, read back by the brief,
     * and confirmed when a person accepts the iteration beside the number that answered it.
     */
    { name: 'expectation', register: (ipcMain) => registerExpectationIpc(ipcMain, deps.userData) },
    /**
     * The agent's code surface: what it read, the diff it proposed, the command it asked to run.
     * Nothing here writes a file on its own — an accept does — so the group is one entry and the
     * pane's seven calls are behind it.
     */
    /**
     * The code surface, and the tools it contributes to the same catalogue the operations do.
     *
     * One list, one pane: a person should not have to know which of two panes a request belongs in,
     * and `toolClass` on each tool is what says which half it is. The channels mounted here are the
     * ones those tools call, so a tool cannot exist without the surface a person can press.
     */
    /**
     * The agent's catalogue. Attribution is a tool here rather than a channel of its own: it answers
     * inside this process, calls the same function a button would, and names the channel that button
     * will use. The renderer half is still open — the attribution panel has content and no station —
     * so mounting a handler the preload never invokes would be an API nobody can reach, which is what
     * `tests/channels.test.ts` exists to refuse. `proposePhysicalFix` mounts here too: it asks the
     * writer for a session per call and takes the folder from the call's own context, so a registry
     * built before any project is open still cannot propose anything into the wrong one.
     */
    {
      name: 'agent',
      register: (ipcMain) => registerAgentIpc(ipcMain, deps.code),
      tools: [...codeTools(deps.code), ...attributionTools(), ...physicalProposalTools(deps.code)],
    },
    /**
     * Git: the bar's nine channels and its clone event.
     *
     * No tools are mounted here. A commit is a person's act, and an agent tool that could make one
     * would need an approval this catalogue has no way to show; what the agent gets from git is the
     * diff it already reads through the code pane.
     */
    { name: 'git', register: (ipcMain) => registerGitIpc(ipcMain) },
    /**
     * MCP: the servers a person added and the tools they approved.
     *
     * The registry is created here rather than per channel so one set of connections serves the
     * settings list, the buttons and the agent's `mcp_call` — two registries would open two child
     * processes per server and disagree about what is approved.
     */
    { name: 'mcp', register: (ipcMain) => registerMcpIpc(ipcMain, mcp) },
    /**
     * Skills: two reads and one agent tool. The tool is listed with the group that registers its
     * channel, so the catalogue and the settings list read the same library and cannot disagree
     * about which skills exist.
     */
    { name: 'skills', register: (ipcMain) => registerSkillsIpc(ipcMain, skills), tools: skillTools(skills, SKILL_READ) },
  ];

  /**
   * The operation surface, mounted last because its catalogue is the list above.
   *
   * This is the whole "generated from the registry" claim, in one expression: every registrar that
   * declared tools contributes them, so a surface added by any lane becomes a tool the model can call
   * without anyone editing the agent. It writes the same transcript the code surface writes, which is
   * why it is handed `deps.code.transcript` rather than a store of its own.
   */
  const tools = groups.flatMap((group) => group.tools ?? []);
  /**
   * One consent book for the whole application: the gateway, the operation surface and the consent
   * channels all read the same file, because two books would make "withdrawing restores the refusal"
   * a promise rather than a fact.
   */
  const consent = deps.consent?.book ?? new ConsentBook(path.join(deps.userData, 'agent-consent.json'));
  return [...groups, consentRegistrar(deps, tools, consent), operationRegistrar(deps, tools, consent, () => mcpCallTool(mcp).then((one) => [one]))];
}

/**
 * The operation surface's group: the catalogue, the run, the stop, and the record.
 *
 * A registrar rather than a special case, so `first-launch.test.ts` proves these channels exist on a
 * first launch the same way it proves every other group's.
 */
function consentRegistrar(deps: IpcDeps, tools: readonly AgentTool[], book: ConsentBook): IpcRegistrar {
  return {
    name: 'consent',
    register: (ipcMain) =>
      registerConsentIpc(ipcMain, {
        book,
        transcript: deps.code.transcript,
        declared: () => deps.consent?.declared() ?? deps.operation?.policy.ceiling ?? 'numeric',
        policy: () => deps.operation?.policy ?? { ceiling: 'numeric', providers: [], model: '', baseUrl: null, dailyTokens: 0 },
        tools: () => tools,
        provider: () => null,
      }),
  };
}

function operationRegistrar(deps: IpcDeps, tools: readonly AgentTool[], consent: ConsentBook, dynamicTools: () => Promise<readonly AgentTool[]>): IpcRegistrar {
  /**
   * The policy as the gate applies it: the project's declaration, raised by a live consent. The
   * grant never becomes a new default — withdrawing it puts this back to the declaration.
   */
  const policy = consent.policyFor(
    deps.operation?.policy ?? { ceiling: 'numeric', providers: [], model: '', baseUrl: null, dailyTokens: 0 },
  );
  const resolve = deps.operation?.model;
  return {
    name: 'operation-agent',
    register: (ipcMain) =>
      registerOperationIpc(ipcMain, {
        transcript: deps.code.transcript,
        tools,
        dynamicTools,
        policy,
        /**
         * The model is resolved with this run's ceiling, so the gateway classifies a request at the
         * same bar the loop gates its observations at. A build with no model path says so instead:
         * the run records that fact rather than looking idle.
         */
        ...(resolve === undefined ? {} : { model: (request) => resolve({ ...request, ceiling: policy.ceiling }) }),
      }),
  };
}

/** Every registrar mounted in order, which is how `src/main/index.ts` and the first-launch test both do it. */
export function mountIpcRegistrars(ipcMain: IpcMain, deps: IpcDeps): readonly string[] {
  const registrars = createIpcRegistrars(deps);
  for (const registrar of registrars) registrar.register(ipcMain);
  return registrars.map((registrar) => registrar.name);
}

/**
 * The public key an update manifest is verified against, when a build was given one.
 *
 * Absent is the normal state for an unsigned beta: the check then reports `manual` rather than
 * pretending it can verify a download it has no key for.
 */
function readUpdateKey(userData: string): string | null {
  const file = path.join(userData, 'update-public-key.pem');
  try {
    const text = readFileSync(file, 'utf8').trim();
    return text === '' ? null : text;
  } catch {
    return null;
  }
}
