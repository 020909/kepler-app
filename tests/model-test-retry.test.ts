// @vitest-environment node
/**
 * Two ways back to a finished run whose record says otherwise.
 *
 * A job can finish after Kepler stopped watching, and a file that did not arrive can arrive later.
 * A run in a final failed state can therefore be asked again: the service polls once more and the
 * collector keeps every file already on disk, so a second pass only fetches the difference. What is
 * terminal is refused by sentence instead — a run that never had a remote job, and one already done.
 * Asking again must not move the attempt's end time, or a retry the next day would be charged 20
 * hours of GPU time the person never used; that is pinned against a clock.
 *
 * And when the service cannot supply the files at all, the run's own folder is opened as a record:
 * the sweep it already saved is read from the same rows the score view uses, and the base is scored
 * against LeRobot's own counts before anything is imported. Both paths are pinned here.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { importAny } from '../src/main/import/any.ts';
import { KaggleModelTests, type ModelTestRecord } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import { readQuota } from '../src/main/quota/index.ts';
import type { RemoteDriver, RemoteReport } from '../src/shared/remote.ts';

const ROOT = path.join(__dirname, '..');
const ATTEMPT = 'model-test-1';

interface Workspace {
  readonly folder: string;
  readonly tests: KaggleModelTests;
  readonly book: AttemptBook;
  readonly runFolder: string;
  /** The service's answer to the next poll, and whether it answers at all. */
  answer: RemoteReport;
  fail: boolean;
  asks: number;
  now: Date;
}

function workspace(): Workspace {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-retry-'));
  const runFolder = path.join(folder, 'outputs', 'eval', 'kepler-mt-20261205-191758-d7a171');
  mkdirSync(runFolder, { recursive: true });
  const state = {
    folder,
    runFolder,
    answer: { state: 'failed', note: 'the job was killed' } as RemoteReport,
    fail: false,
    asks: 0,
    now: new Date('2026-12-05T20:00:00.000Z'),
    book: null as unknown as AttemptBook,
    tests: null as unknown as KaggleModelTests,
  };
  /** One clock for both, so time spent can be read the way the app reads it. */
  const book = new AttemptBook({ file: path.join(folder, 'attempts.db'), clock: () => state.now });
  book.plan({ attemptId: ATTEMPT, argv: ['kaggle:model-test'], cwd: folder, configFile: path.join(folder, 'x.json'), gpu: true });
  state.book = book;
  state.tests = new KaggleModelTests({
    storeFile: path.join(folder, 'model-tests.json'),
    book,
    username: async () => 'nobody',
    driverFor: () =>
      ({
        poll: async () => {
          state.asks += 1;
          if (state.fail) throw new Error('ECONNRESET: the service could not be reached');
          return state.answer;
        },
      }) as unknown as RemoteDriver,
    inspect: () => {
      throw new Error('no Hub here');
    },
    sources: () => readKernelSources(path.join(ROOT, 'sim')),
    outputRoot: () => path.join(folder, 'out'),
    now: () => state.now,
  });
  return state;
}

function failed(over: Partial<ModelTestRecord> = {}): ModelTestRecord {
  return {
    id: 'mt-20261205-191758-d7a171',
    request: { modelId: 'lerobot/diffusion_pusht', revision: null, benchmark: 'pusht', episodes: 50, seed: 1000, runner: 'kaggle' },
    compareWith: 'diffusion_pusht fine-tuned on lerobot/pusht',
    state: 'failed',
    folder: null,
    startedAt: '2026-12-05T19:17:58.000Z',
    finishedAt: '2026-12-05T21:00:00.000Z',
    line: '87 files did not arrive intact',
    sentence: 'Kepler refused the results because eval_info.json never arrived; a partial run is never scored.',
    verified: false,
    kaggle: { slug: 'alymaknojiya/kepler-mt-20261205-191758-d7a171', foreignId: 'alymaknojiya/kepler-mt-20261205-191758-d7a171', attemptId: ATTEMPT },
    revisions: [],
    ...over,
  };
}

function seed(space: Workspace, run: ModelTestRecord): void {
  writeFileSync(path.join(space.folder, 'model-tests.json'), `${JSON.stringify({ version: 1, runs: [run] }, null, 2)}\n`);
}

describe('retrying a failed run', () => {
  it('asks the service again and completes when the job did finish', async () => {
    const space = workspace();
    writeFileSync(path.join(space.runFolder, 'run.json'), JSON.stringify({ status: 'done', reason: '', config: {}, stop: null }));
    seed(space, failed({ folder: space.runFolder }));
    space.answer = { state: 'complete', artefact: { version: 1, run: 'j', layout: 'lerobot-checkpoint', entries: [] } };
    const after = await space.tests.retry('mt-20261205-191758-d7a171');
    expect(space.asks).toBe(1);
    expect(after.state).toBe('done');
    expect(after.sentence).toContain('every file arrived intact');
  });

  it('says the job is still failing, rather than inventing a result from what is on disk', async () => {
    const space = workspace();
    writeFileSync(path.join(space.runFolder, 'run.json'), JSON.stringify({ status: 'failed', reason: 'Unknown GPU type', config: {}, stop: null }));
    seed(space, failed({ folder: space.runFolder }));
    space.answer = { state: 'failed', note: 'Unknown GPU type' };
    const after = await space.tests.retry('mt-20261205-191758-d7a171');
    expect(space.asks).toBe(1);
    expect(after.state).toBe('failed');
    expect(after.sentence).toContain('Unknown GPU type');
  });

  it('leaves the record collecting when the service cannot be reached, so the poll loop keeps it', async () => {
    const space = workspace();
    seed(space, failed({ folder: space.runFolder }));
    space.fail = true;
    const after = await space.tests.retry('mt-20261205-191758-d7a171');
    expect(after.state).toBe('collecting');
    expect(after.sentence).toContain('could not ask Kaggle');
  });

  it('keeps the first exit time, so a retry is not charged the hours between', async () => {
    const space = workspace();
    seed(space, failed({ folder: space.runFolder }));
    writeFileSync(path.join(space.runFolder, 'run.json'), JSON.stringify({ status: 'done', config: {}, stop: null }));
    space.book.started(ATTEMPT, 4242);
    space.now = new Date('2026-12-05T20:30:00.000Z');
    space.book.exited(ATTEMPT, 1);
    const spent = readQuota(space.book, space.now).spentHours;
    expect(spent).toBeCloseTo(0.5, 2);

    space.now = new Date('2026-12-06T16:30:00.000Z');
    space.answer = { state: 'complete', artefact: { version: 1, run: 'j', layout: 'lerobot-checkpoint', entries: [] } };
    await space.tests.retry('mt-20261205-191758-d7a171');
    expect(readQuota(space.book, space.now).spentHours).toBeCloseTo(spent, 2);
  });

  it('fills in an exit code reported after the end without moving the end time', () => {
    const space = workspace();
    space.book.started(ATTEMPT, 4242);
    space.now = new Date('2026-12-05T20:30:00.000Z');
    space.book.exited(ATTEMPT, null);
    const spent = readQuota(space.book, space.now).spentHours;
    space.now = new Date('2026-12-06T16:30:00.000Z');
    const after = space.book.exited(ATTEMPT, 0);
    expect(after.exitCode).toBe(0);
    expect(readQuota(space.book, space.now).spentHours).toBeCloseTo(spent, 2);
  });

  it('refuses the two reasons that are terminal', async () => {
    const done = workspace();
    seed(done, failed({ state: 'done', line: 'Done' }));
    await expect(done.tests.retry('mt-20261205-191758-d7a171')).rejects.toThrow(/already complete/);
    expect(done.asks).toBe(0);

    const local = workspace();
    seed(local, failed({ kaggle: null }));
    await expect(local.tests.retry('mt-20261205-191758-d7a171')).rejects.toThrow(/did not run on a remote machine/);
    expect(local.asks).toBe(0);
  });

  it('leaves a run that is still being followed alone', async () => {
    const space = workspace();
    seed(space, failed({ state: 'running', sentence: 'The job is running on a free T4.' }));
    const after = await space.tests.retry('mt-20261205-191758-d7a171');
    expect(after.state).toBe('running');
    expect(space.asks).toBe(0);
  });
});

/**
 * A run folder shaped like the job's: a receipt with six labelled models, its episodes, and the
 * LeRobot eval_info the honest score checks them against.
 */
function finishedRun(parent: string, status = 'done', withCounts = true): string {
  const folder = path.join(parent, `kepler-mt-${status}-${withCounts ? 'counts' : 'bare'}`);
  mkdirSync(folder, { recursive: true });
  const models = [
    { label: 'a', id: 'lerobot/diffusion_pusht', revision: '046fc281b07dcb97b191aaf3d48b457347f3dabe' },
    { label: 's400', id: '/tmp/kepler/train/checkpoints/000400/pretrained_model', revision: null },
    { label: 'b', id: '/tmp/kepler/train/checkpoints/last/pretrained_model', revision: null },
  ];
  writeFileSync(
    path.join(folder, 'run.json'),
    JSON.stringify({
      run: 'mt-20261205-191758-d7a171',
      status,
      ...(status === 'done' ? {} : { reason: 'the job was killed' }),
      config: {
        runId: 'mt-20261205-191758-d7a171',
        pin: '0.7.0',
        seed: 1000,
        episodesPerTask: 3,
        benchmark: { id: 'pusht' },
        models,
        train: { dataset: 'lerobot/pusht' },
      },
      stop: null,
    }),
  );
  const rows = models.flatMap((model) =>
    [0, 1, 2].map((episode) => ({ label: model.label, task_group: 'push', task_id: 0, episode, seed: 1000 + episode, success: episode > 0, sum_reward: 1, max_reward: 1, video: null })),
  );
  writeFileSync(path.join(folder, 'kepler_episodes.json'), JSON.stringify({ rows }));
  if (withCounts) {
    for (const model of models) {
      mkdirSync(path.join(folder, 'runs', model.label, 'round-0'), { recursive: true });
      writeFileSync(path.join(folder, 'runs', model.label, 'round-0', 'eval_info.json'), JSON.stringify({ overall: { n_success: 2, n_episodes: 3 } }));
    }
  }
  return folder;
}

describe('opening a finished run folder', () => {
  it('reads a run Kepler already finished as a record with its fine-tune named', async () => {
    const space = workspace();
    const folder = finishedRun(space.folder);
    const run = await space.tests.importKeplerRun(folder);
    expect(run.id).toBe('mt-20261205-191758-d7a171');
    expect(run.state).toBe('done');
    expect(run.folder).toBe(folder);
    expect(run.compareWith).toBe('diffusion_pusht fine-tuned on lerobot/pusht');
    expect(run.request.episodes).toBe(3);
    expect(run.revisions[0]).toMatch(/^run:/);
    expect(run.sentence).toContain('3 checkpoints');
    expect(run.sentence).toContain('9 episodes');
  });

  it('is reached by the same Import results path as every other result', async () => {
    const space = workspace();
    const folder = finishedRun(space.folder);
    const run = await importAny(space.tests, folder);
    expect(run.state).toBe('done');
    expect(run.id).toBe('mt-20261205-191758-d7a171');
  });

  it('refuses a folder whose rows cannot be checked against LeRobot', async () => {
    const space = workspace();
    await expect(space.tests.importKeplerRun(finishedRun(space.folder, 'done', false))).rejects.toThrow(/eval_info\.json is missing/);
  });

  it('refuses a partial run and a folder that is not one, by sentence', async () => {
    const space = workspace();
    await expect(space.tests.importKeplerRun(finishedRun(space.folder, 'failed'))).rejects.toThrow(/partial run is never scored/);
    const empty = path.join(space.folder, 'not-a-run');
    mkdirSync(empty);
    await expect(space.tests.importKeplerRun(empty)).rejects.toThrow(/no run\.json/);
  });
});
