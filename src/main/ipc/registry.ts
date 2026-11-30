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
import type { IpcMain } from 'electron';
import type { EnvProgress } from '../../shared/environment.ts';
import type { RemoteView } from '../../shared/remote.ts';
import type { IntakeProgress } from '../../shared/intake.ts';
import type { SweepProgress, SweepRunner, SweepBook } from '../sweep/index.ts';
import type { RigRecord } from '../../shared/rig.ts';
import type { RigSession } from '../rig/session.ts';
import type { TerminalHost } from '../terminal/index.ts';
import type { AttemptBook } from '../attempts/index.ts';
import type { Launcher } from '../launch/index.ts';
import type { DesignBook } from '../designs/index.ts';
import type { FitRunner } from '../fit/index.ts';
import type { FitScore } from '../fit/score.ts';
import type { Ledger } from '../ai/ledger.ts';
import type { IndexSources } from '../search/service.ts';
import type { TakeQueryBook } from '../takes/index.ts';
import { usableEnvironment } from '../env/index.ts';
import { createAgentService } from '../agent/index.ts';
import { registerExpectationIpc } from '../expectation/register.ts';
import type { CodeHost } from '../code/host.ts';
import { registerAgentIpc } from '../code/register.ts';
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
  registerEventsIpc,
  registerFitIpc,
  registerHypothesisIpc,
  registerLanesIpc,
  registerIntakeIpc,
  registerPreflightIpc,
  registerProjectIpc,
  registerRehearsalIpc,
  registerRegistryIpc,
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
} from '../ipc.ts';

export interface IpcRegistrar {
  /** The group's name, so a failure names the lane it belongs to rather than a channel number. */
  readonly name: string;
  register(ipcMain: IpcMain): void;
}

/** Everything a channel group might need, built once by whoever mounts the list. */
export interface IpcDeps {
  /** The profile folder: the ledger, the registry, the suites and the environment all live in it. */
  readonly userData: string;
  /** The home folder, which is where a first launch looks for datasets and rigs that already exist. */
  readonly home: string;
  readonly ledger: Ledger;
  readonly launcher: Launcher;
  readonly attempts: AttemptBook;
  readonly terminal: TerminalHost;
  readonly rigs: RigSession;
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
}

export function createIpcRegistrars(deps: IpcDeps): readonly IpcRegistrar[] {
  return [
    { name: 'dataset', register: (ipcMain) => registerDatasetIpc(ipcMain, deps.ledger) },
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
        registerModelAgentIpc(ipcMain, createAgentService({ profile: deps.userData, ledger: deps.ledger })),
    },
    { name: 'adoption', register: (ipcMain) => registerAdoptionIpc(ipcMain, deps.home) },
    { name: 'terminal', register: (ipcMain) => registerTerminalIpc(ipcMain, deps.terminal) },
    { name: 'attempt', register: (ipcMain) => registerAttemptIpc(ipcMain, deps.launcher) },
    { name: 'rig', register: (ipcMain) => registerRigIpc(ipcMain, deps.rigs) },
    /**
     * The run sheet: the four keys one attempt carries, and every other attempt that shares each.
     * It reads the whole book rather than one takes folder, because the question it answers is a
     * comparison, and the rigs beside the book because a rig is provenance rather than a column.
     */
    { name: 'run-sheet', register: (ipcMain) => registerRunSheetIpc(ipcMain, deps.launcher, deps.userData) },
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
    { name: 'data', register: (ipcMain) => registerDataIpc(ipcMain) },
    { name: 'search', register: (ipcMain) => registerSearchIpc(ipcMain, deps.search) },
    { name: 'claim', register: (ipcMain) => registerClaimIpc(ipcMain) },
    { name: 'takes', register: (ipcMain) => registerTakesIpc(ipcMain, deps.ledger, deps.takes) },
    /**
     * The ledger over one dataset (1.17): the take table's own rows, counted, with the folder's
     * verdicts joined on. It reads the same rows the table reads, so a summary can never disagree
     * with the table it summarises.
     */
    { name: 'take-ledger', register: (ipcMain) => registerTakeLedgerIpc(ipcMain, deps.ledger) },
    /**
     * The rehearsal before the queue commits (2.8). The interpreter is the environment this
     * application built when it has one, and nothing is guessed when it has not: the row says so.
     */
    {
      name: 'preflight',
      register: (ipcMain) => registerPreflightIpc(ipcMain, () => usableEnvironment(deps.userData)),
    },
    /**
     * The checkpoint shelf (2.10): what an attempt left on disk, and whether any of it can carry a
     * resume. It reads a folder and returns a sentence instead of throwing when the folder is gone.
     */
    { name: 'shelf', register: (ipcMain) => registerShelfIpc(ipcMain) },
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
    { name: 'registry', register: (ipcMain) => registerRegistryIpc(ipcMain, deps.userData) },
    { name: 'intake', register: (ipcMain) => registerIntakeIpc(ipcMain, deps.userData, deps.intakeProgress) },
    { name: 'rehearsal', register: (ipcMain) => registerRehearsalIpc(ipcMain, deps.userData) },
    { name: 'suite', register: (ipcMain) => registerSuiteIpc(ipcMain, deps.userData) },
    { name: 'env', register: (ipcMain) => registerEnvIpc(ipcMain, deps.userData, deps.basePython, deps.envProgress) },
    { name: 'fit', register: (ipcMain) => registerFitIpc(ipcMain, deps.fits, deps.attempts, deps.sightings, deps.score) },
    { name: 'sweep', register: (ipcMain) => registerSweepIpc(ipcMain, deps.sweeps, deps.sweepRunner, deps.sweepProgress) },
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
    { name: 'agent', register: (ipcMain) => registerAgentIpc(ipcMain, deps.code) },
  ];
}

/** Every registrar mounted in order, which is how `src/main/index.ts` and the first-launch test both do it. */
export function mountIpcRegistrars(ipcMain: IpcMain, deps: IpcDeps): readonly string[] {
  const registrars = createIpcRegistrars(deps);
  for (const registrar of registrars) registrar.register(ipcMain);
  return registrars.map((registrar) => registrar.name);
}
