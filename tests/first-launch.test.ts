// @vitest-environment node
/**
 * The bridge is complete on a first launch.
 *
 * Every channel is registered in one call after the ledger opens, so anything that throws
 * before it — a profile folder that does not exist yet on a machine, a database that cannot
 * be created — leaves the window with half a bridge and the renderer reporting "no handler
 * registered" for whichever call it happened to need first. This test registers the whole
 * set the way the application does and asserts that the last channel to be registered is
 * there, on a profile path that does not exist yet.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import type { IpcMain } from 'electron';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ledger } from '../src/main/ai/ledger.ts';
import { CHANGE_COMPOSE, registerAdoptionIpc, registerAttemptIpc, registerClaimIpc, registerCorpusIpc, registerCredentialIpc, registerDataIpc, registerDatasetIpc, registerDesignIpc, registerEnvIpc, registerFitIpc, registerHypothesisIpc, registerIntakeIpc, registerProjectIpc, registerRegistryIpc, registerRehearsalIpc, registerRigIpc, registerSearchIpc, registerSuiteIpc, registerSweepIpc, registerTakesIpc, registerTerminalIpc } from '../src/main/ipc.ts';
import { FitRunner } from '../src/main/fit/index.ts';
import { SweepBook, type SweepRunner } from '../src/main/sweep/index.ts';
import { SearchIndex } from '../src/main/search/index.ts';
import { DesignBook } from '../src/main/designs/index.ts';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { TakeQueryBook } from '../src/main/takes/index.ts';
import { TerminalHost } from '../src/main/terminal/index.ts';
import { Launcher } from '../src/main/launch/index.ts';
import { RigSession } from '../src/main/rig/session.ts';


const PRELOAD = 'src/preload/index.ts';

let workspace: string;
let ledger: Ledger;
let registered: string[];
let attempts: AttemptBook;
let designs: DesignBook;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-first-launch-'));
  /** Deliberately a folder that does not exist: the first launch of a packaged application. */
  ledger = new Ledger(path.join(workspace, 'profile', 'kepler.db'));
  registered = [];
  const stub = {
    handle: (channel: string) => {
      registered.push(channel);
    },
  } as unknown as IpcMain;
  registerDatasetIpc(stub, ledger);
  /** The attempts are their own registration, because they need a book and a launcher. */
  attempts = new AttemptBook({ file: path.join(workspace, 'profile', 'attempts.db') });
  registerAttemptIpc(stub, new Launcher({ book: attempts }));
  designs = new DesignBook({ file: path.join(workspace, 'profile', 'designs.db') });
  registerDesignIpc(stub, designs);
  /** The scan is its own registration too: a first launch asks it before anything else. */
  registerAdoptionIpc(stub, workspace);
  /** And the environment, which a first launch may have to build before it can run anything. */
  registerEnvIpc(stub, workspace, () => null, () => undefined);
  /** The claim ledger, which an iteration reads to see whether a claim can be attached. */
  registerClaimIpc(stub);
  // The workbench's own three: a tree, a file, and a save.
  registerProjectIpc(stub);
  /** The hypotheses: a folder is read only when a surface asks for one. */
  registerHypothesisIpc(stub);
  /**
   * The glue pane. A first launch opens no shell, so the spawn refuses: registering the
   * channels touches no pty, exactly as the keychain is only read when it is called.
   */
  registerTerminalIpc(
    stub,
    new TerminalHost({
      file: path.join(workspace, 'profile', 'terminal.db'),
      spawn: () => {
        throw new Error('a first launch opens no shell');
      },
    }),
  );
  /** The take table and the questions saved against it, which sit beside the ledger. */
  registerTakesIpc(stub, ledger, new TakeQueryBook(path.join(workspace, 'profile', 'take-queries.json')));
  // The pins a folder holds, read for the data diff.
  registerDataIpc(stub);
  // The registry, which lives in the profile a first launch is creating right now.
  registerRegistryIpc(stub, workspace);
  // The rehearsal, which writes only inside the profile's scratch folder and reads nothing until a
  // surface asks: registering it here is what keeps the coverage check below honest.
  registerRehearsalIpc(stub, workspace);
  // And the task suites and their gate, which read that registry back.
  registerSuiteIpc(stub, workspace);
  /** The corpus, which answers what this machine has tried across every record it holds. */
  registerCorpusIpc(
    stub,
    attempts,
    async () => 0,
    async () => new Map(),
  );
  /**
   * Fits and the queue. The driver is built when somebody submits, so this registration touches no
   * network: a first launch that has never heard of Kaggle still has a queue to show.
   */
  registerFitIpc(
    stub,
    new FitRunner({
      book: attempts,
      driverFor: async () => {
        throw new Error('a first launch registers the fit channels without submitting anything');
      },
    }),
    attempts,
    async () => new Map(),
    async () => {
      throw new Error('a first launch has no checkpoint to measure');
    },
  );
  /**
   * Sweeps register here too, and touch nothing until somebody runs one: a first launch has a
   * definition list to show and no planning to do.
   */
  const sweeps = new SweepBook(path.join(workspace, 'profile', 'sweeps.db'));
  const sweepRunner: SweepRunner = {
    submit: async () => {
      throw new Error('a first launch runs no sweep');
    },
    poll: async () => {
      throw new Error('a first launch runs no sweep');
    },
    score: async () => {
      throw new Error('a first launch measures nothing');
    },
  };
  registerSweepIpc(stub, sweeps, sweepRunner, () => undefined);
  /**
   * The index registers like everything else and reads nothing until it is asked: a first launch has
   * an empty book and still owes the channel a handler.
   */
  const search = new SearchIndex({ file: path.join(workspace, 'profile', 'search.db') });
  registerSearchIpc(stub, {
    index: search,
    rows: async () => [],
    verdictsAt: () => [],
    cwdOf: () => null,
  });
  search.close();
  sweeps.close();
  /**
   * The credential, which a first launch offers because a fit is useless without one. Registering it
   * touches no keychain: the handler reads when it is called, not when it is wired.
   */
  registerCredentialIpc(stub);
  /**
   * And the rig, which a first launch has not connected to and does not need to. Registering it
   * opens no process: the session spawns nothing until a surface asks it to connect.
   */
  registerRigIpc(
    stub,
    new RigSession({
      userData: path.join(workspace, 'profile'),
      open: async () => ({ ok: false, refusal: 'a first launch connects no rig' }),
    }),
  );
  /**
   * And the intake ladder, which a first launch has not been pointed at a foreign folder with.
   * Registering it reads nothing: the detection runs when a folder is named, not when it is wired.
   */
  registerIntakeIpc(stub, workspace, () => undefined);
});

afterEach(async () => {
  designs.close();
  attempts.close();
  ledger.close();
  await rm(workspace, { recursive: true, force: true });
});

describe('a first launch', () => {
  it('creates the profile its ledger lives in rather than throwing on it', async () => {
    expect(ledger.repairCounts('config-repair').cases).toBe(0);
  });

  it('registers the last channel, which is the one a half bridge loses first', () => {
    expect(registered).toContain(CHANGE_COMPOSE);
  });

  it('registers every channel the preload invokes, so no call is missing a handler', async () => {
    const preload = await readFile(PRELOAD, 'utf8');
    const invoked = [...preload.matchAll(/ipcRenderer\.invoke\('([^']+)'/g)].map((match) => match[1]!);
    expect(invoked.length).toBeGreaterThan(5);
    const missing = invoked.filter((channel) => !registered.includes(channel));
    expect(missing, `registered late or not at all: ${missing.join(', ')}`).toEqual([]);
  });
});
