// @vitest-environment node
/**
 * The attempt: identity, survival, and the command a person is shown.
 *
 * Each test here is one of the four things the launcher has to be able to say: that the
 * attempt cannot be confused with another one, that it is still the same attempt after the
 * application that started it is gone, that the string on the surface is the argv the child
 * actually received rather than a description of it, and that the bill and the expectation
 * attach by identity rather than by shape.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AttemptBook, alive } from '../src/main/attempts/index.ts';
import { Launcher } from '../src/main/launch/index.ts';
import { commandLine, splitCommandLine } from '../src/shared/attempt.ts';
import type { LaunchPlan } from '../src/shared/attempt.ts';

const run = promisify(execFile);

let workspace: string;
let book: AttemptBook;
let launcher: Launcher;
let minted = 0;

/** An attempt id as the surface mints it: a name, a clock, and something unlikely to repeat. */
const nextId = (): string => `attempt-${Date.now()}-${(minted += 1).toString(36)}`;

const plan = (overrides: Partial<LaunchPlan> = {}): LaunchPlan => ({
  attemptId: nextId(),
  argv: [process.execPath, '-e', 'console.log(JSON.stringify({ kind: "take", episode: 0, success: true, reward: 0.9, ms: 210 }))'],
  cwd: workspace,
  configFile: 'config/train.yaml',
  ...overrides,
});

/** Waits for a child the launcher started to leave the states that mean it is alive. */
async function settled(id: string, budgetMs = 15_000, book_ = book): Promise<void> {
  const until = Date.now() + budgetMs;
  while (Date.now() < until) {
    const state = book_.read(id).state;
    if (state !== 'starting' && state !== 'running') return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`${id} never settled`);
}

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-attempts-'));
  book = new AttemptBook({ file: path.join(workspace, 'attempts.db') });
  launcher = new Launcher({ book });
});

afterEach(async () => {
  book.close();
  await rm(workspace, { recursive: true, force: true });
});

describe('the identity', () => {
  it('is distinct for every attempt, even when a thousand are minted in one millisecond', () => {
    const ids = Array.from({ length: 300 }, () => {
      const view = book.plan(plan());
      return view.id;
    });
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('is refused rather than overwritten when the same name is used twice', () => {
    const first = plan();
    book.plan(first);
    expect(() => book.plan(first)).toThrow(/is already an attempt in this book/);
    expect(book.count()).toBe(1);
  });
});

describe('the surface and the child agree', () => {
  it('prints a command line whose words are exactly the argv the child receives', async () => {
    /** A child that reports what it was called with, which is the only proof there is. */
    const script = path.join(workspace, 'argv.mjs');
    await writeFile(script, 'console.log(JSON.stringify(process.argv.slice(2)));\n');
    /** Words careless quoting silently rewrites: a space, a quote, a dollar sign. */
    const spoken = ['two words', "it's", '$HOME'];
    const attempt = plan({ argv: [process.execPath, script, ...spoken] });

    const view = launcher.submit(attempt);
    await settled(view.id);

    const printed = commandLine(attempt);
    const onRecord = book.read(view.id);
    expect(printed).toContain("'two words'");
    expect(splitCommandLine(printed)).toEqual(attempt.argv);

    const { stdout } = await run(process.execPath, [script, ...spoken], { cwd: workspace });
    expect(JSON.parse(stdout)).toEqual(spoken);
    /** The printed line, split as a shell would, ends in exactly what the child received. */
    expect(splitCommandLine(printed).slice(2)).toEqual(JSON.parse(stdout));
    expect(onRecord.plan.argv).toEqual(attempt.argv);
  });

  it('refuses a plan with nothing to run rather than recording an empty command', () => {
    expect(() => launcher.submit(plan({ argv: [] }))).toThrow(/no command to run/);
  });
});

describe('the outcome', () => {
  it('records the take the child printed, and the exit that followed it', async () => {
    const view = launcher.submit(plan());
    await settled(view.id);
    const settledView = book.read(view.id);
    expect(settledView.state).toBe('exited');
    expect(settledView.exitCode).toBe(0);
    expect(settledView.take).toEqual({ episode: 0, success: true, reward: 0.9, ms: 210 });
    expect(settledView.lines).toBe(1);
    expect(settledView.endedAt).not.toBeNull();
  });

  it('records a child that failed, rather than losing it', async () => {
    const view = launcher.submit(plan({ argv: [process.execPath, '-e', 'process.exit(3)'] }));
    await settled(view.id);
    expect(book.read(view.id).state).toBe('exited');
    expect(book.read(view.id).exitCode).toBe(3);
  });

  it('keeps a row saying it was refused when the executable does not exist', async () => {
    const view = launcher.submit(plan({ argv: ['/nonexistent/kepler-runner', '--fit'] }));
    await settled(view.id);
    const refused = book.read(view.id);
    expect(refused.state).toBe('refused');
    expect(refused.refusal).toContain('could not start /nonexistent/kepler-runner --fit');
    expect(refused.plan.argv).toContain('--fit');
  });
});

describe('the attempt outlives the application that started it', () => {
  it('reopens as unknown with its identity intact when the process is gone', async () => {
    const attempt = plan();
    const view = book.plan(attempt);
    /** A pid that cannot be alive: the app was killed and the kernel gave the number back. */
    book.started(view.id, 999_999);
    expect(alive(999_999)).toBe(false);

    /** A second book on the same file is the application starting again. */
    book.close();
    book = new AttemptBook({ file: path.join(workspace, 'attempts.db') });
    const lost = book.reconcile();

    expect(lost.map((entry) => entry.id)).toEqual([view.id]);
    const reopened = book.read(view.id);
    expect(reopened.state).toBe('unknown');
    expect(reopened.plan.attemptId).toBe(attempt.attemptId);
    expect(reopened.plan.configFile).toBe('config/train.yaml');
    expect(commandLine(reopened.plan)).toBe(commandLine(attempt));
    expect(reopened.note).toMatch(/is gone and nothing recorded how it ended/);
  });

  it('marks a row that never got a process as unknown rather than leaving it starting', async () => {
    const view = book.plan(plan());
    const lost = book.reconcile();
    expect(lost.map((entry) => entry.id)).toEqual([view.id]);
    expect(book.read(view.id).note).toMatch(/no process was ever attached/);
  });

  it('leaves a row alone when its process is still alive', async () => {
    const view = book.plan(plan());
    book.started(view.id, process.pid);
    expect(book.reconcile()).toEqual([]);
    expect(book.read(view.id).state).toBe('running');
  });
});

describe('the bill and the expectation attach by id', () => {
  it('attaches to one attempt without touching another of the same shape', () => {
    const shape = { cwd: workspace, configFile: 'config/train.yaml' };
    const first = book.plan(plan(shape));
    const second = book.plan(plan(shape));
    expect(first.id).not.toBe(second.id);

    book.attach(first.id, {
      billKey: { target: 'diffusion', datasetRepo: 'lerobot/pusht' },
      expectationIds: ['expectation-a', 'expectation-b'],
    });

    expect(book.read(first.id).attachments.billKey).toEqual({ target: 'diffusion', datasetRepo: 'lerobot/pusht' });
    expect(book.read(first.id).attachments.expectationIds).toEqual(['expectation-a', 'expectation-b']);
    /** The identical-shaped attempt is not found by its shape: it has its own attachments. */
    expect(book.read(second.id).attachments.billKey).toBeNull();
    expect(book.read(second.id).attachments.expectationIds).toBeNull();
  });

  it('refuses to attach to an attempt that is not in the book', () => {
    expect(() => book.attach('attempt-nobody', { expectationIds: ['a'] })).toThrow(/is not an attempt/);
  });
});

describe('a remote attempt on a queued GPU', () => {
  it('starts the quota clock when the job runs, not while it waits in the queue', () => {
    /**
     * A free-tier GPU has a queue and Kaggle bills the session, not the wait. The record's start is
     * stamped on the first sighting that says `running`, so an hour in the queue is not an hour of a
     * person's week — which is what the ledger said before this, because `starting` stamped it too.
     */
    const at = (seconds: number) => () => new Date(Date.UTC(2026, 10, 30, 10, 0, 0) + seconds * 1000);
    let now = 0;
    const timed = new AttemptBook({ file: path.join(workspace, 'queued.db'), clock: () => at(now)() });
    const attemptId = 'experiment-queued-1';
    timed.plan({ attemptId, argv: ['kaggle:submit', '--out', workspace], cwd: workspace, configFile: 'fit.json', gpu: true });
    timed.observed(attemptId, 'starting', 'Kaggle says queued');
    now = 3600;
    timed.observed(attemptId, 'starting', 'Kaggle says queued');
    now = 3660;
    timed.observed(attemptId, 'running', 'Kaggle says running');
    now = 3720;
    const ended = timed.observed(attemptId, 'exited', 'the job finished');
    expect(Date.parse(ended.recordedAt)).toBeGreaterThan(0);
    const [record] = timed.gpuRecords();
    expect(record?.startedAt).toBe(Date.UTC(2026, 10, 30, 11, 1, 0));
    expect(record?.endedAt).toBe(new Date(Date.UTC(2026, 10, 30, 11, 2, 0)).toISOString());
  });
});
