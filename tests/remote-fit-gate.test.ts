// @vitest-environment node
/**
 * K10.25, the gate: a fit runs, resumes after a dropped connection, and its checkpoint evaluates.
 *
 * Three claims, and each is measured rather than restated:
 *
 * 1. **A fit runs.** `sim/train.py` is executed on a folder of takes, on this machine, and writes a
 *    checkpoint with its statistics beside it. No GPU, no quota, no service.
 * 2. **A resume.** Those bytes go through the Kaggle driver against the stub service with the
 *    connection pulled part way, and the collection finishes from where it stopped.
 * 3. **The checkpoint evaluates.** The collected file is read by the application's own policy reader,
 *    and driven over the data it was fitted on, and its error is compared with the error of predicting
 *    the mean. A checkpoint that predicts nothing useful fails this, which is the only thing that makes
 *    "evaluates" mean anything.
 *
 * What this gate is not: a fit on Kaggle. The weekly quota is exhausted until 5 December, so K10.16
 * and K10.17 stay blocked and `docs/training.md` says so in the same words as this comment.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { RemoteLauncher, remoteFolder } from '../src/main/remote/index.ts';
import { KaggleDriver } from '../src/main/remote/kaggle.ts';
import { readPolicy } from '../src/main/experiment/policy.ts';
import { digestOf } from '../src/shared/artefact.ts';
import type { RemoteJob } from '../src/shared/remote.ts';

const ROOT = path.resolve(__dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const hasPython = existsSync(PYTHON) && (() => {
  try {
    execFileSync(PYTHON, ['-c', 'import numpy'], { timeout: 20_000, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const SECRET = 'kg-secret-gate-0123456789';
const ENDPOINT = 'https://gate.stub/api/v1';

const workspace = mkdtempSync(path.join(tmpdir(), 'kepler-fit-gate-'));
afterAll(() => rmSync(workspace, { recursive: true, force: true }));

/** Twelve steps over six episodes of two joints, written the shape a rollout writes. */
function writeTakes(dir: string): { states: number[][]; actions: number[][] } {
  mkdirSync(dir, { recursive: true });
  const states: number[][] = [];
  const actions: number[][] = [];
  for (let episode = 0; episode < 6; episode += 1) {
    const episodeStates: number[][] = [];
    const episodeActions: number[][] = [];
    for (let step = 0; step < 12; step += 1) {
      const phase = (step + episode) / 6;
      episodeStates.push([Math.sin(phase) * 0.4, Math.cos(phase) * 0.2]);
      episodeActions.push([Math.sin(phase) * 0.9, Math.cos(phase) * 0.9]);
    }
    states.push(...episodeStates);
    actions.push(...episodeActions);
    writeFileSync(
      path.join(dir, `episode-${String(episode).padStart(4, '0')}.json`),
      JSON.stringify({ episode, seed: 1000 + episode, env: 'gym_pusht/PushT-v0', policy: 'expert', params: {}, success: false, coverage: 0.2, bestCoverage: 0.3, steps: 12, reward: 0.2, states: episodeStates, actions: episodeActions }),
      'utf8',
    );
  }
  return { states, actions };
}

const sha = (bytes: Uint8Array): string => digestOf('sha256', createHash('sha256').update(bytes).digest('hex'));

/** The stub again, trimmed to what this gate needs: a listing and a cable that can be pulled. */
class StubService {
  cable = Number.POSITIVE_INFINITY;
  private served = 0;
  constructor(private readonly files: readonly { name: string; bytes: Uint8Array }[]) {}

  get fetchCount(): number {
    return this.served;
  }

  readonly fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith('https://gate-files.stub/')) {
      const name = url.replace('https://gate-files.stub/', '');
      const found = this.files.find((file) => file.name === name);
      if (found === undefined) return answer(404, 'no such file');
      if (this.served >= this.cable) throw new Error('network is gone: fetch failed (ECONNRESET)');
      if (new Headers(init?.headers).get('authorization') !== `Bearer ${SECRET}`) throw new Error('uncredentialed fetch');
      this.served += 1;
      return new Response(found.bytes, { status: 200 });
    }
    const route = url.slice(ENDPOINT.length).split('?')[0] ?? '';
    if (route === '/kernels/push') return answer(200, { ref: '/code/keplerdemo/kepler-fit-gate' });
    if (route === '/kernels/status') return answer(200, { status: 'complete' });
    if (route === '/kernels/output') return answer(200, { files: this.files.map((file) => ({ fileName: file.name, url: `https://gate-files.stub/${file.name}` })) });
    return answer(404, { message: `no route ${route}` });
  };
}

const answer = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** The network's own arithmetic, in the convention `sim/rollout.py` and `readPolicy` both use. */
function forward(policy: { scale: number; shapes: readonly (readonly number[])[]; weights: readonly (readonly number[])[] }, row: readonly number[]): number[] {
  const [w1, b1, w2, b2] = policy.weights as [readonly number[], readonly number[], readonly number[], readonly number[]];
  /** The four blocks are weights, bias, weights, bias, and so are their shapes. */
  const [s1, , s3] = policy.shapes as [readonly number[], readonly number[], readonly number[], readonly number[]];
  const inputs = s1[0] ?? 0;
  const hidden = s1[1] ?? 0;
  const outputs = s3[1] ?? 0;
  const x = row.map((value) => value / policy.scale);
  const h = Array.from({ length: hidden }, (_, index) => {
    let sum = b1[index] ?? 0;
    for (let column = 0; column < inputs; column += 1) sum += x[column]! * (w1[column * hidden + index] ?? 0);
    return Math.max(0, sum);
  });
  return Array.from({ length: outputs }, (_, index) => {
    let sum = b2[index] ?? 0;
    for (let unit = 0; unit < hidden; unit += 1) sum += h[unit]! * (w2[unit * outputs + index] ?? 0);
    return sum * policy.scale;
  });
}

const meanError = (rows: readonly (readonly number[])[], predicted: readonly (readonly number[])[]): number => {
  let total = 0;
  let count = 0;
  rows.forEach((row, index) => {
    row.forEach((value, column) => {
      total += (value - (predicted[index]?.[column] ?? 0)) ** 2;
      count += 1;
    });
  });
  return count === 0 ? Number.NaN : total / count;
};

describe('K10.25 the gate', () => {
  it('runs a fit, resumes the collection after a drop, and evaluates the collected checkpoint', async () => {
    if (!hasPython) {
      console.log(`not judged: no interpreter with numpy at ${PYTHON}`);
      return;
    }
    /** 1. The fit runs here, on takes this machine wrote. */
    const takes = path.join(workspace, 'takes');
    const rows = writeTakes(takes);
    const fitDir = path.join(workspace, 'fit');
    mkdirSync(fitDir, { recursive: true });
    const checkpointPath = path.join(fitDir, 'checkpoint.json');
    execFileSync(PYTHON, [path.join(ROOT, 'sim', 'train.py'), '--takes', takes, '--epochs', '4000', '--lr', '0.02', '--out', checkpointPath, '--run-record', path.join(fitDir, 'run.json'), '--code-revision', 'gate-revision'], { encoding: 'utf8' });
    expect(existsSync(checkpointPath)).toBe(true);
    const run = JSON.parse(readFileSync(path.join(fitDir, 'run.json'), 'utf8')) as { lastLoss: number; firstLoss: number; ranEpochs: number; codeRevision: string };
    expect(run.ranEpochs).toBe(4000);
    expect(run.lastLoss).toBeLessThan(run.firstLoss);

    /** 2. Those bytes go out through the remote path, and the cable is pulled part way. */
    const declared = ['checkpoint.json', 'norm_stats.json', 'run.json']
      .filter((name) => existsSync(path.join(fitDir, name)))
      .map((name) => ({ name, bytes: new Uint8Array(readFileSync(path.join(fitDir, name))) }));
    const declaration = {
      name: 'artefact.json',
      bytes: new TextEncoder().encode(
        JSON.stringify({
          version: 1,
          run: 'fit-gate',
          layout: 'kepler-fit',
          /**
           * LeRobot's own layout: the artefact is a `checkpoint-<step>/` folder. The same bytes also
           * arrive as takes at the root, which is what a fit writes, so the collection is a separate
           * set of fetches and the drop can land inside it.
           */
          entries: declared.map((file) => ({ path: `checkpoint-400/${file.name}`, bytes: file.bytes.length, digest: sha(file.bytes) })),
        }),
      ),
    };
    const stub = new StubService([declaration, ...declared]);
    /**
     * The three takes and the declaration arrive, then the collection fetches one artefact file and
     * the cable is pulled: the weights came home and the statistics and the record did not.
     */
    stub.cable = 5;
    const book = new AttemptBook({ file: path.join(workspace, 'attempts.db') });
    const driver = new KaggleDriver({
      slug: 'keplerdemo/kepler-fit-gate',
      runner: readFileSync(path.join(ROOT, 'sim', 'rollout.py'), 'utf8'),
      trainer: readFileSync(path.join(ROOT, 'sim', 'train.py'), 'utf8'),
      credential: async () => ({ username: 'keplerdemo', key: SECRET }),
      fetch: stub.fetch,
      endpoint: ENDPOINT,
      gpu: true,
    });
    const launcher = new RemoteLauncher({ book, driver, secrets: [SECRET] });
    const out = remoteFolder(workspace, 'fit-gate');
    const job: RemoteJob = { env: 'gym_pusht/PushT-v0', episodes: 6, seed: 1000, policy: 'expert', params: { epochs: 400 }, gpu: true };
    await launcher.submit('fit-gate', job, out, path.join(workspace, 'fit.json'));
    const ended = await launcher.poll('fit-gate');
    expect(ended.state).toBe('exited');
    expect(launcher.view('fit-gate').artefact?.state).toBe('partial');

    stub.cable = Number.POSITIVE_INFINITY;
    await launcher.collect('fit-gate');
    const collected = launcher.view('fit-gate').artefact;
    expect(collected?.state).toBe('complete');
    expect(readdirSync(out)).toEqual(expect.arrayContaining(['checkpoint.json', 'norm_stats.json', 'cost.json']));
    expect(readdirSync(path.join(out, 'checkpoint-400')).sort()).toEqual(['checkpoint.json', 'norm_stats.json', 'run.json']);

    /** 3. The collected checkpoint is read by the application's own reader and driven over the data. */
    const reading = readPolicy(readFileSync(path.join(out, 'checkpoint-400', 'checkpoint.json'), 'utf8'));
    expect(reading.ok).toBe(true);
    if (!reading.ok) return;
    expect(reading.policy.inputs).toBe(2);
    expect(reading.policy.outputs).toBe(2);

    const predicted = rows.states.map((row) => forward(reading.policy, row));
    const meanA = [0, 1].map((column) => rows.actions.reduce((sum, row) => sum + row[column]!, 0) / rows.actions.length);
    const constant = rows.actions.map(() => meanA);
    const learnedError = meanError(rows.actions, predicted);
    const constantError = meanError(rows.actions, constant);
    /** Better than the mean, by a margin, on the rows it was fitted on — a real number, not a claim. */
    expect(learnedError).toBeLessThan(constantError * 0.5);
    expect(Number.isFinite(learnedError)).toBe(true);
    console.log(`gate: fit mse ${learnedError.toFixed(6)} against a mean predictor's ${constantError.toFixed(6)} over ${rows.states.length} rows`);

    /** The record the fit wrote names the revision and the statistics it carried. */
    const record = JSON.parse(readFileSync(path.join(out, 'checkpoint-400', 'run.json'), 'utf8')) as { codeRevision: string; normalization: string };
    expect(record.codeRevision).toBe('gate-revision');
    expect(record.normalization).toContain('norm_stats.json');
    book.close();
  });
});
