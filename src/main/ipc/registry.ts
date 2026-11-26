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
import { registerDatasetIpc } from './dataset.ts';
import { usableEnvironment } from '../env/index.ts';
import { registerAdoptionIpc } from './adoption.ts';
import { registerAttemptIpc } from './attempt.ts';
import { registerClaimIpc } from './claim.ts';
import { registerCorpusIpc } from './corpus.ts';
import { registerCredentialIpc } from './credential.ts';
import { registerDataIpc } from './data.ts';
import { registerDesignIpc } from './designs.ts';
import { registerEnvIpc } from './env.ts';
import { registerFitIpc } from './fit.ts';
import { registerHypothesisIpc } from './hypothesis.ts';
import { registerPreflightIpc } from './preflight.ts';
import { registerProjectIpc } from './project.ts';
import { registerRehearsalIpc } from './rehearsal.ts';
import { registerRegistryIpc } from './bundle-registry.ts';
import { registerRigIpc } from './rig.ts';
import { registerSearchIpc } from './search.ts';
import { registerSuiteIpc } from './suite.ts';
import { registerSweepIpc } from './sweep.ts';
import { registerTakesIpc } from './takes.ts';
import { registerTerminalIpc } from './terminal.ts';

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
}

export function createIpcRegistrars(deps: IpcDeps): readonly IpcRegistrar[] {
  return [
    { name: 'dataset', register: (ipcMain) => registerDatasetIpc(ipcMain, deps.ledger) },
    { name: 'project', register: (ipcMain) => registerProjectIpc(ipcMain) },
    { name: 'hypothesis', register: (ipcMain) => registerHypothesisIpc(ipcMain) },
    { name: 'credential', register: (ipcMain) => registerCredentialIpc(ipcMain) },
    { name: 'adoption', register: (ipcMain) => registerAdoptionIpc(ipcMain, deps.home) },
    { name: 'terminal', register: (ipcMain) => registerTerminalIpc(ipcMain, deps.terminal) },
    { name: 'attempt', register: (ipcMain) => registerAttemptIpc(ipcMain, deps.launcher) },
    { name: 'rig', register: (ipcMain) => registerRigIpc(ipcMain, deps.rigs) },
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
    { name: 'registry', register: (ipcMain) => registerRegistryIpc(ipcMain, deps.userData) },
    { name: 'rehearsal', register: (ipcMain) => registerRehearsalIpc(ipcMain, deps.userData) },
    { name: 'suite', register: (ipcMain) => registerSuiteIpc(ipcMain, deps.userData) },
    {
      name: 'preflight',
      register: (ipcMain) =>
        registerPreflightIpc(ipcMain, () => usableEnvironment(deps.userData)),
    },
    { name: 'env', register: (ipcMain) => registerEnvIpc(ipcMain, deps.userData, deps.basePython, deps.envProgress) },
    { name: 'fit', register: (ipcMain) => registerFitIpc(ipcMain, deps.fits, deps.attempts, deps.sightings, deps.score) },
    { name: 'sweep', register: (ipcMain) => registerSweepIpc(ipcMain, deps.sweeps, deps.sweepRunner, deps.sweepProgress) },
    { name: 'design', register: (ipcMain) => registerDesignIpc(ipcMain, deps.designs) },
  ];
}

/** Every registrar mounted in order, which is how `src/main/index.ts` and the first-launch test both do it. */
export function mountIpcRegistrars(ipcMain: IpcMain, deps: IpcDeps): readonly string[] {
  const registrars = createIpcRegistrars(deps);
  for (const registrar of registrars) registrar.register(ipcMain);
  return registrars.map((registrar) => registrar.name);
}
