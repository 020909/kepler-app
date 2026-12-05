// @vitest-environment node
/**
 * K31: a model test on a Slurm cluster, through its login node over SSH.
 *
 * `fixtures/ssh/fake-ssh` runs the remote command here, and `fixtures/ssh/fake-slurm` plays sbatch,
 * squeue and sacct: a job waits as PENDING, runs as RUNNING, and leaves a record of how it ended.
 * Everything else is the real path the direct SSH runner takes, files checked by digest on the way
 * home.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { createHubClient, inspectModel, type HubTransport } from '../src/main/hub/client.ts';
import { KaggleModelTests } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import { scoreRun } from '../src/main/model-test/score.ts';
import { SshDriver } from '../src/main/remote/ssh.ts';
import type { ModelTestRecord } from '../src/main/model-test/kaggle-eval.ts';
import { FINAL_STATES, requestRefusal, type ModelTestRequest } from '../src/shared/model-test.ts';
import { slurmRefusal } from '../src/shared/slurm.ts';

const ROOT = path.join(__dirname, '..');
const FAKE_SSH = path.join(ROOT, 'fixtures', 'ssh', 'fake-ssh');
const FAKE_SLURM = path.join(ROOT, 'fixtures', 'ssh', 'fake-slurm');
const FAKE_LEROBOT = path.join(ROOT, 'fixtures', 'model-test', 'fake-lerobot');
const HUB = path.join(ROOT, 'fixtures', 'model-test', 'hub');

const recorded: HubTransport = async (asked) => {
  const url = new URL(asked.url);
  const card = /^\/api\/models\/lerobot\/([^/]+)$/.exec(url.pathname);
  const config = /^\/lerobot\/([^/]+)\/resolve\/[0-9a-f]{40}\/config\.json$/.exec(url.pathname);
  const name = card?.[1] ?? config?.[1];
  let text: string | null = null;
  try {
    text = name === undefined ? null : readFileSync(path.join(HUB, `${name}.${card !== null ? 'model' : 'config'}.json`), 'utf8');
  } catch {
    text = null;
  }
  const body = new TextEncoder().encode(text ?? '{}');
  return { status: text === null ? 404 : 200, headers: {}, body, bytesRead: body.byteLength };
};
const hub = createHubClient({ transport: recorded });

const saved: Record<string, string | undefined> = {};
let home: string;
beforeAll(() => {
  home = mkdtempSync(path.join(tmpdir(), 'kepler-fake-cluster-'));
  const set: Record<string, string> = {
    FAKE_SSH_HOME: home,
    PATH: `${FAKE_SLURM}:${process.env['PATH'] ?? ''}`,
    PYTHONPATH: FAKE_LEROBOT,
    KEPLER_SKIP_INSTALL: '1',
    KEPLER_PYTHON: 'python3',
    FAKE_TASKS: '2',
    FAKE_SKILL_smolvla_libero: '3',
  };
  for (const [key, value] of Object.entries(set)) {
    saved[key] = process.env[key];
    process.env[key] = value;
  }
});
afterAll(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function service() {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-slurm-tests-'));
  return new KaggleModelTests({
    storeFile: path.join(folder, 'model-tests.json'),
    book: new AttemptBook({ file: path.join(folder, 'attempts.db') }),
    username: async () => 'nobody',
    driverFor: () => {
      throw new Error('this test never uses Kaggle');
    },
    sshDriverFor: (host, kernelText, uploads, slurm) =>
      new SshDriver({ host, ssh: FAKE_SSH, ...(kernelText === undefined ? {} : { kernelText }), ...(uploads === undefined ? {} : { uploads }), ...(slurm ? { slurm } : {}) }),
    inspect: (id, revision) => inspectModel(hub, id, revision),
    sources: () => readKernelSources(path.join(ROOT, 'sim')),
    outputRoot: () => path.join(folder, 'outputs-root'),
  });
}

const request: ModelTestRequest = {
  modelId: 'lerobot/smolvla_libero',
  revision: null,
  benchmark: 'libero-spatial',
  episodes: 3,
  seed: 1000,
  runner: 'ssh',
  host: 'cluster-login',
  slurm: { partition: 'gpu', gpus: 1, time: '1:00:00', account: 'robotics' },
};

async function follow(tests: KaggleModelTests, run: ModelTestRecord): Promise<{ last: ModelTestRecord; seen: Set<string> }> {
  const seen = new Set<string>([run.state]);
  let last = run;
  const deadline = Date.now() + 60_000;
  while (!FINAL_STATES.includes(last.state) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    last = await tests.poll(last.id);
    seen.add(last.state);
  }
  return { last, seen };
}

describe('a model test on a Slurm cluster', () => {
  it('refuses resources Slurm would not take, before anything runs', () => {
    expect(slurmRefusal({ partition: 'gpu; rm -rf ~', gpus: 1, time: '1:00:00' })).toMatch(/not a Slurm partition/);
    expect(slurmRefusal({ partition: 'gpu', gpus: 9, time: '1:00:00' })).toMatch(/0 to 8/);
    expect(slurmRefusal({ partition: 'gpu', gpus: 1, time: 'an hour' })).toMatch(/not a Slurm time limit/);
    expect(slurmRefusal({ partition: 'gpu', gpus: 0, time: '2-00:00' })).toBeNull();
    expect(slurmRefusal({ partition: 'gpu', gpus: 2, time: '90' })).toBeNull();
    expect(requestRefusal({ ...request, runner: 'kaggle', host: null })).toMatch(/Slurm runs through a cluster's login node/);
    expect(() => new SshDriver({ host: 'login', slurm: { partition: '$(id)', gpus: 1, time: '10' } })).toThrow(/partition/);
  });

  it('queues the job with sbatch, follows it through squeue, and brings every file home checked', async () => {
    const tests = service();
    const run = await tests.start(request);
    expect(run.state, run.sentence).toBe('queued');
    expect(run.line).toBe('Queued on cluster-login');
    expect(run.sentence).toMatch(/gpu partition \(Slurm job \d+\)/);
    const { last, seen } = await follow(tests, run);
    expect(last.state, last.sentence).toBe('done');
    expect(seen.has('running')).toBe(true);
    const score = await scoreRun(last.folder!);
    expect([score.successes, score.episodes]).toEqual([4, 6]);
    const flags = readFileSync(path.join(home, '.fake-slurm-flags'), 'utf8');
    expect(flags).toContain('--partition=gpu');
    expect(flags).toContain('--gres=gpu:1');
    expect(flags).toContain('--time=1:00:00');
    expect(flags).toContain('--account=robotics');
  }, 90_000);

  it('says a job hit its time limit, in Slurm’s terms', async () => {
    process.env['FAKE_SLURM_END'] = 'TIMEOUT';
    try {
      const tests = service();
      const run = await tests.start({ ...request, slurm: { partition: 'gpu', gpus: 0, time: '5' } });
      const { last } = await follow(tests, run);
      expect(last.state).toBe('failed');
      expect(last.sentence).toMatch(/Slurm job on cluster-login hit its time limit/);
      expect(last.sentence).toMatch(/CANCELLED DUE TO TIME LIMIT/);
    } finally {
      delete process.env['FAKE_SLURM_END'];
    }
  }, 90_000);

  it('a job already started directly still follows by its pid', async () => {
    const tests = service();
    const { slurm: _unused, ...direct } = request;
    const run = await tests.start(direct);
    expect(run.state, run.sentence).toBe('running');
    const { last } = await follow(tests, run);
    expect(last.state, last.sentence).toBe('done');
  }, 90_000);
});
