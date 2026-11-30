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
import { CHANGE_COMPOSE } from '../src/main/ipc.ts';
import { mountIpcRegistrars } from '../src/main/ipc/registry.ts';
import { FitRunner } from '../src/main/fit/index.ts';
import { SweepBook, type SweepRunner } from '../src/main/sweep/index.ts';
import { SearchIndex } from '../src/main/search/index.ts';
import { DesignBook } from '../src/main/designs/index.ts';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { TakeQueryBook } from '../src/main/takes/index.ts';
import { TerminalHost } from '../src/main/terminal/index.ts';
import { Launcher } from '../src/main/launch/index.ts';
import { RigSession } from '../src/main/rig/session.ts';
import { CodeHost } from '../src/main/code/host.ts';

const PRELOAD = 'src/preload/index.ts';

let workspace: string;
let ledger: Ledger;
let registered: string[];
let groups: readonly string[];
let attempts: AttemptBook;
let designs: DesignBook;
let code: CodeHost;

/**
 * The whole bridge, mounted the way the application mounts it: one list of registrars from
 * `src/main/ipc/registry.ts` and one bag of collaborators. The test supplies its own collaborators
 * (a temporary profile, a launcher that never launches, a rig that never connects) and mounts the
 * same list, so a channel added to the application is covered here without anyone editing this file.
 *
 * The assertion that matters is the last one: every channel the preload invokes has a handler. That
 * is the contract between the two processes, and it is written once, in the preload.
 */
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

  attempts = new AttemptBook({ file: path.join(workspace, 'profile', 'attempts.db') });
  designs = new DesignBook({ file: path.join(workspace, 'profile', 'designs.db') });
  const launcher = new Launcher({ book: attempts });
  const takes = new TakeQueryBook(path.join(workspace, 'profile', 'take-queries.json'));
  const sweeps = new SweepBook(path.join(workspace, 'profile', 'sweeps.db'));
  const search = new SearchIndex({ file: path.join(workspace, 'profile', 'search.db') });

  /**
   * The glue pane. A first launch opens no shell, so the spawn refuses: registering the channels
   * touches no pty, exactly as the keychain is only read when it is called.
   */
  const terminal = new TerminalHost({
    file: path.join(workspace, 'profile', 'terminal.db'),
    spawn: () => {
      throw new Error('a first launch opens no shell');
    },
  });
  /**
   * The rig, which a first launch has not connected to: registering it opens no process, because the
   * session spawns nothing until a surface asks it to connect.
   */
  const rigs = new RigSession({
    userData: path.join(workspace, 'profile'),
    open: async () => ({ ok: false, refusal: 'a first launch connects no rig' }),
  });
  /**
   * Fits and the queue. The driver is built when somebody submits, so this registration touches no
   * network: a first launch that has never heard of Kaggle still has a queue to show.
   */
  const fits = new FitRunner({
    book: attempts,
    driverFor: async () => {
      throw new Error('a first launch registers the fit channels without submitting anything');
    },
  });
  /**
   * The agent's code surface. Registering it opens no session and starts no process: a session is
   * made when a folder is asked about, which a first launch has not done.
   */
  code = new CodeHost({
    file: path.join(workspace, 'profile', 'kepler.db'),
    rulesFile: path.join(workspace, 'profile', 'agent-rules.json'),
    emit: () => undefined,
  });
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

  groups = mountIpcRegistrars(stub, {
    userData: workspace,
    simRoot: workspace,
    home: workspace,
    ledger,
    code,
    launcher,
    attempts,
    terminal,
    rigs,
    designs,
    sweeps,
    sweepRunner,
    fits,
    search: { index: search, rows: async () => [], verdictsAt: () => [], cwdOf: () => null },
    takes,
    sightings: async () => new Map(),
    score: async () => {
      throw new Error('a first launch has no checkpoint to measure');
    },
    basePython: () => null,
    corpusRigs: {
      read: async () => new Map(),
      write: async () => {
        throw new Error('a first launch records no rig');
      },
      checkpointOf: async () => null,
    },
    envProgress: () => undefined,
    sweepProgress: () => undefined,
    intakeProgress: () => undefined,
  });
  search.close();
  sweeps.close();
});

afterEach(async () => {
  code.close();
  designs.close();
  attempts.close();
  ledger.close();
  await rm(workspace, { recursive: true, force: true });
});

describe('a first launch', () => {
  it('creates the profile its ledger lives in rather than throwing on it', async () => {
    expect(ledger.repairCounts('config-repair').cases).toBe(0);
  });

  it('mounts every registrar the application mounts, and names them', () => {
    expect(groups).toContain('dataset');
    expect(groups).toContain('sweep');
    expect(registered).toContain(CHANGE_COMPOSE);
  });

  it('registers no channel twice, so one handler cannot shadow another', () => {
    const seen = new Set<string>();
    const doubled = registered.filter((channel) => (seen.has(channel) ? true : (seen.add(channel), false)));
    expect(doubled).toEqual([]);
  });

  it('registers every channel the preload invokes, so no call is missing a handler', async () => {
    const preload = await readFile(PRELOAD, 'utf8');
    const invoked = [...preload.matchAll(/ipcRenderer\.invoke\('([^']+)'/g)].map((match) => match[1]!);
    expect(invoked.length).toBeGreaterThan(5);
    const missing = invoked.filter((channel) => !registered.includes(channel));
    expect(missing, `registered late or not at all: ${missing.join(', ')}`).toEqual([]);
  });
});
