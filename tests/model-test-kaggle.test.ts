// @vitest-environment node
/**
 * Model tests on Kaggle, without Kaggle (K31 Task 1.3).
 *
 * The stub service runs the job it was pushed: when it reports `complete` it has executed the
 * built kernel against the LeRobot stand-in, so the files Kepler collects, verifies and scores are
 * the files a job really writes. Models are read from the Hub answers recorded on 4 Dec 2026.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { createHubClient, inspectModel, type HubTransport } from '../src/main/hub/client.ts';
import { KaggleModelTests, requestKey, type ModelTestDeps } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import type { ArtefactManifest } from '../src/shared/artefact.ts';
import type { ModelTestRequest } from '../src/shared/model-test.ts';
import type { RemoteDriver, RemoteReport } from '../src/shared/remote.ts';

const ROOT = path.join(__dirname, '..');
const HUB = path.join(ROOT, 'fixtures', 'model-test', 'hub');
const FAKE = path.join(ROOT, 'fixtures', 'model-test', 'fake-lerobot');

const recorded: HubTransport = async (request) => {
  const url = new URL(request.url);
  const card = /^\/api\/models\/lerobot\/([^/]+)$/.exec(url.pathname);
  const config = /^\/lerobot\/([^/]+)\/resolve\/[0-9a-f]{40}\/config\.json$/.exec(url.pathname);
  const name = card?.[1] ?? config?.[1];
  const file = name === undefined ? null : path.join(HUB, `${name}.${card !== null ? 'model' : 'config'}.json`);
  const text = file !== null && existsSync(file) ? readFileSync(file, 'utf8') : null;
  const body = new TextEncoder().encode(text ?? '{}');
  return { status: text === null ? 404 : 200, headers: {}, body, bytesRead: body.byteLength };
};
const hub = createHubClient({ transport: recorded });

/** A Kaggle that runs what it is pushed, here, when its script says the job completed. */
class StubKaggle {
  readonly pushed = new Map<string, string>();
  readonly remote = new Map<string, string>();
  states: RemoteReport['state'][] = ['running', 'complete'];
  tamper: string | null = null;

  driverFor = (slug: string, kernelText?: string): RemoteDriver => ({
    name: 'kaggle',
    submit: async () => {
      if (kernelText === undefined) throw new Error('nothing to push');
      this.pushed.set(slug, kernelText);
      return { foreignId: slug, report: { state: 'queued', note: `pushed ${slug} to Kaggle` } };
    },
    poll: async (foreignId) => {
      const state = this.states.shift() ?? 'complete';
      if (state !== 'complete') return { state, note: `Kaggle says ${state}` };
      const out = this.run(foreignId);
      const manifest = JSON.parse(readFileSync(path.join(out, 'artefact.json'), 'utf8')) as ArtefactManifest;
      return { state: 'complete', note: 'the job finished', artefact: manifest };
    },
    readArtefact: async (foreignId, entry) => {
      const file = path.join(this.remote.get(foreignId)!, entry.path);
      if (!existsSync(file)) return null;
      const bytes = new Uint8Array(readFileSync(file));
      if (this.tamper === entry.path) bytes[0] = bytes[0]! ^ 1;
      return bytes;
    },
  });

  private run(slug: string): string {
    const existing = this.remote.get(slug);
    if (existing !== undefined) return existing;
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-stub-kaggle-'));
    const kernel = path.join(folder, 'kernel.py');
    writeFileSync(kernel, this.pushed.get(slug)!);
    const out = path.join(folder, 'working');
    const done = spawnSync('python3', [kernel], {
      env: { ...process.env, PYTHONPATH: FAKE, KEPLER_OUT: out, KEPLER_WORK: path.join(folder, 'tmp'), KEPLER_SKIP_INSTALL: '1', KEPLER_PYTHON: 'python3' },
      encoding: 'utf8',
    });
    if (done.status !== 0) throw new Error(done.stderr);
    this.remote.set(slug, out);
    return out;
  }
}

const request: ModelTestRequest = {
  modelId: 'lerobot/smolvla_libero',
  revision: null,
  benchmark: 'libero-spatial',
  episodes: 4,
  seed: 1000,
  runner: 'kaggle',
};

function setup(options: { now?: Date; book?: AttemptBook } = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-model-tests-'));
  const kaggle = new StubKaggle();
  const book = options.book ?? new AttemptBook({ file: path.join(folder, 'attempts.db') });
  const deps: ModelTestDeps = {
    storeFile: path.join(folder, 'model-tests.json'),
    book,
    username: async () => 'aly',
    driverFor: kaggle.driverFor,
    inspect: (id, revision) => inspectModel(hub, id, revision),
    sources: () => readKernelSources(path.join(ROOT, 'sim')),
    outputRoot: () => path.join(folder, 'project'),
    ...(options.now === undefined ? {} : { now: () => options.now! }),
  };
  return { folder, kaggle, book, deps, tests: new KaggleModelTests(deps) };
}

describe('starting a model test', () => {
  it('reads the model, pins its commit, pushes a private job and counts the GPU session', async () => {
    const { tests, kaggle, book, deps } = setup();
    const run = await tests.start(request);
    expect(run.state).toBe('queued');
    expect(run.revisions).toEqual(['1611e7bf8e0769ca05e39c7604fdee32a96dd82d']);
    expect(run.kaggle?.slug).toMatch(/^aly\/kepler-mt-\d{8}-\d{6}-[0-9a-f]{6}$/);
    expect(run.folder).toMatch(/project\/outputs\/eval\/\d{4}-\d{2}-\d{2}\/\d{2}-\d{2}-\d{2}_kepler-mt-/);
    expect(run.verified).toBe(false);
    expect(kaggle.pushed.get(run.kaggle!.slug)).toContain('1611e7bf8e0769ca05e39c7604fdee32a96dd82d');
    expect(book.gpuRecords()).toHaveLength(1);
    expect(JSON.parse(readFileSync(deps.storeFile, 'utf8')).runs[0].id).toBe(run.id);
  });

  it('returns the running test when the same request is started twice', async () => {
    const { tests, kaggle } = setup();
    const first = await tests.start(request);
    const second = await tests.start(request);
    expect(second.id).toBe(first.id);
    expect(kaggle.pushed.size).toBe(1);
    expect(requestKey(request, null)).not.toBe(requestKey(request, 'lerobot/pi05_libero_finetuned_v044'));
  });

  it('refuses an incompatible model in one sentence, before anything is pushed', async () => {
    const { tests, kaggle } = setup();
    const run = await tests.start({ ...request, modelId: 'lerobot/act_aloha_sim_transfer_cube_human' });
    expect(run.state).toBe('refused');
    expect(run.line).toBe('Expects a 14-number state');
    expect(kaggle.pushed.size).toBe(0);
  });

  it('refuses when the week is spent by Kepler’s count, naming the hours', async () => {
    const now = new Date('2026-12-04T23:00:00Z');
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-quota-'));
    const book = new AttemptBook({ file: path.join(folder, 'attempts.db'), clock: () => new Date('2026-11-28T12:00:00Z') });
    book.plan({ attemptId: 'earlier', argv: ['kaggle:fit'], cwd: folder, configFile: path.join(folder, 'x.json'), gpu: true });
    book.observed('earlier', 'running', null);
    const { tests, kaggle } = setup({ now, book });
    const run = await tests.start(request);
    expect(run.state).toBe('refused');
    expect(run.line).toBe('Not enough Kaggle time this week');
    expect(run.sentence).toMatch(/0\.0 h left until 2026-12-05/);
    expect(kaggle.pushed.size).toBe(0);
  });
});

describe('the store under concurrent writes', () => {
  it('keeps every run when many writes land together', async () => {
    const { tests } = setup();
    const base = await tests.start(request);
    const put = (tests as unknown as { put: (run: typeof base) => Promise<typeof base> }).put.bind(tests);
    await Promise.all(Array.from({ length: 12 }, (_, index) => put({ ...base, id: `mt-${String(index)}` })));
    const ids = (await tests.list()).map((run) => run.id).sort();
    expect(ids).toEqual([base.id, ...Array.from({ length: 12 }, (_, index) => `mt-${String(index)}`)].sort());
  });
});

describe('following a model test', () => {
  it('goes running, then collects, verifies every file and is done', async () => {
    const { tests } = setup();
    const run = await tests.start(request);
    expect((await tests.poll(run.id)).state).toBe('running');
    const done = await tests.poll(run.id);
    expect(done.state, done.sentence).toBe('done');
    /** lock.txt is written by the install, which the stand-in skips. */
    for (const file of ['kepler_episodes.json', 'run.json', 'artefact.json']) {
      expect(existsSync(path.join(done.folder!, file)), file).toBe(true);
    }
    const rows = (JSON.parse(readFileSync(path.join(done.folder!, 'kepler_episodes.json'), 'utf8')) as { rows: unknown[] }).rows;
    expect(rows).toHaveLength(8);
    expect(done.finishedAt).not.toBeNull();
  });

  it('refuses a run whose files changed on the way home: a partial run is never scored', async () => {
    const { tests, kaggle } = setup();
    const run = await tests.start(request);
    kaggle.states = ['complete'];
    kaggle.tamper = 'kepler_episodes.json';
    const failed = await tests.poll(run.id);
    expect(failed.state).toBe('failed');
    expect(failed.sentence).toMatch(/kepler_episodes\.json arrived with a different digest/);
  });

  it('picks up an open run after the app restarts, from the record alone', async () => {
    const { tests, deps, kaggle } = setup();
    const run = await tests.start(request);
    kaggle.states = ['complete'];
    const afterRestart = new KaggleModelTests(deps);
    const [resumed] = await afterRestart.resumeAll();
    expect(resumed?.id).toBe(run.id);
    expect(resumed?.state).toBe('done');
  });

  it('says a cancelled job may still run on Kaggle, and never polls it again', async () => {
    const { tests } = setup();
    const run = await tests.start(request);
    const cancelled = await tests.cancel(run.id);
    expect(cancelled.state).toBe('cancelled');
    expect(cancelled.sentence).toMatch(/may keep using GPU time/);
    expect((await tests.poll(run.id)).state).toBe('cancelled');
    expect(await tests.resumeAll()).toHaveLength(0);
  });

  it('shares one Kaggle question between two polls that arrive together', async () => {
    const { tests } = setup();
    const run = await tests.start(request);
    const [one, two] = await Promise.all([tests.poll(run.id), tests.poll(run.id)]);
    expect(one).toEqual(two);
  });
});
