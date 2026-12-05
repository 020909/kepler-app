// @vitest-environment node
/**
 * K31: any model, through the protocols teams already serve with. Stand-in servers speak openpi's
 * WebSocket wire and GR00T's ZeroMQ wire; Kepler's whole model-test path runs against them on a
 * gymnasium simulator: the job built, sent over (stand-in) SSH, rounds with the sequential check,
 * rows and eval_info written by kepler_policy_eval.py, files checked, scored and compared.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { KaggleModelTests } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import { compareModelTests, scoreRun } from '../src/main/model-test/score.ts';
import { SshDriver } from '../src/main/remote/ssh.ts';
import { FINAL_STATES, modelLabel, requestRefusal, type ModelTestRequest } from '../src/shared/model-test.ts';

const ROOT = path.join(__dirname, '..');
const PY = path.join(ROOT, '.venv', 'bin', 'python');
const SERVERS = path.join(ROOT, 'fixtures', 'policy-servers');
const FAKE_SSH = path.join(ROOT, 'fixtures', 'ssh', 'fake-ssh');
const ready =
  existsSync(PY) && spawnSync(PY, ['-c', 'import gymnasium, msgpack, msgpack_numpy, websockets, zmq'], { encoding: 'utf8' }).status === 0;

const started: ChildProcess[] = [];
const saved: Record<string, string | undefined> = {};

function server(script: string, port: number, extra: string[] = []): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(PY, [path.join(SERVERS, script), '--port', String(port), ...extra], { stdio: ['ignore', 'pipe', 'pipe'] });
    started.push(child);
    child.stdout.on('data', (chunk: Buffer) => chunk.toString().includes('ready') && resolve());
    child.on('error', reject);
    setTimeout(() => reject(new Error(`${script} did not start`)), 15_000);
  });
}

beforeAll(async () => {
  if (!ready) return;
  const set = { FAKE_SSH_HOME: mkdtempSync(path.join(tmpdir(), 'kepler-served-host-')), PYTHONPATH: SERVERS, KEPLER_SKIP_INSTALL: '1', KEPLER_PYTHON: PY };
  for (const [key, value] of Object.entries(set)) {
    saved[key] = process.env[key];
    process.env[key] = value;
  }
  await Promise.all([server('stub_openpi.py', 18781), server('stub_openpi.py', 18782, ['--skill', 'bad']), server('stub_gr00t.py', 18783)]);
}, 30_000);

afterAll(() => {
  for (const child of started) child.kill();
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function service() {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-served-'));
  return new KaggleModelTests({
    storeFile: path.join(folder, 'model-tests.json'),
    book: new AttemptBook({ file: path.join(folder, 'attempts.db') }),
    username: async () => 'nobody',
    driverFor: () => {
      throw new Error('this test never uses Kaggle');
    },
    sshDriverFor: (host, kernelText, uploads) => new SshDriver({ host, ssh: FAKE_SSH, ...(kernelText === undefined ? {} : { kernelText }), ...(uploads === undefined ? {} : { uploads }) }),
    inspect: () => {
      throw new Error('a served model is never read from the Hub');
    },
    sources: () => readKernelSources(path.join(ROOT, 'sim')),
    outputRoot: () => path.join(folder, 'out'),
  });
}

async function finish(tests: ReturnType<typeof service>, request: ModelTestRequest, compareWith: string | null = null) {
  let run = await tests.start(request, compareWith);
  expect(run.state, run.sentence).toBe('running');
  const deadline = Date.now() + 90_000;
  while (!FINAL_STATES.includes(run.state) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    run = await tests.poll(run.id);
  }
  expect(run.state, run.sentence).toBe('done');
  return run;
}

const OPENPI_MAP = { obsMap: { 'observation/state': 'agent_pos', 'observation/goal': 'goal' }, replanEvery: 4 };
const base: ModelTestRequest = {
  modelId: 'served:openpi:ws://127.0.0.1:18781',
  revision: null,
  benchmark: 'gym:kepler-toy-env/KeplerReach-v0',
  episodes: 20,
  seed: 1000,
  runner: 'ssh',
  host: 'lab-gpu',
  policyConfig: OPENPI_MAP,
};

describe('a served model on any gymnasium simulator', () => {
  it('pairs served models with gym simulators, and names them shortly', () => {
    expect(requestRefusal(base)).toBeNull();
    expect(requestRefusal({ ...base, benchmark: 'pusht' })).toMatch(/A served model runs on a gymnasium simulator/);
    expect(requestRefusal({ ...base, modelId: 'lerobot/diffusion_pusht' })).toMatch(/A gymnasium simulator runs a served model/);
    expect(requestRefusal({ ...base, modelId: 'served:triton:ws://x:1' })).not.toBeNull();
    expect(modelLabel(base.modelId)).toBe('openpi at 127.0.0.1:18781');
  });

  it.skipIf(!ready)('compares two openpi servers on the same seeds and stops when the answer is clear', async () => {
    const tests = service();
    const run = await finish(tests, base, 'served:openpi:ws://127.0.0.1:18782');
    const a = await scoreRun(run.folder!, 'a');
    const b = await scoreRun(run.folder!, 'b');
    expect(a.successes).toBe(a.episodes);
    expect(b.successes).toBe(0);
    const compared = await compareModelTests({ folder: run.folder!, label: 'a' }, { folder: run.folder!, label: 'b' });
    expect(compared.ok && compared.highPoints < 0).toBe(true);
    /** The sequential rule decided before all 20, so the job saved the rest. */
    expect(run.line).toMatch(/^Stopped early at \d+ of 20$/);
    expect(run.verified).toBe(false);
  }, 120_000);

  it.skipIf(!ready)('tests a GR00T server over ZeroMQ the same way', async () => {
    const tests = service();
    const run = await finish(tests, {
      ...base,
      modelId: 'served:gr00t:tcp://127.0.0.1:18783',
      episodes: 10,
      policyConfig: { obsMap: { 'state.pos': 'agent_pos', 'state.goal': 'goal' }, replanEvery: 4 },
    });
    const score = await scoreRun(run.folder!, 'a');
    expect([score.successes, score.episodes]).toEqual([10, 10]);
  }, 120_000);

  it.skipIf(!ready)('shapes camera images and nests inputs the way openpi models expect', () => {
    const script = [
      'import sys, json, numpy as np',
      `sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'sim'))})`,
      'from kepler_policy_eval import policy_input',
      'obs = {"agent_pos": np.zeros(14), "pixels": {"top": np.full((480, 640, 3), 200, np.uint8)}}',
      'cfg = {"obsMap": {"state": "agent_pos", "images/cam_high": "pixels/top|resize:224|uint8|chw"}, "nest": True, "prompt": "transfer the cube"}',
      'out = policy_input(obs, cfg)',
      'img = out["images"]["cam_high"]',
      'print(json.dumps({"keys": sorted(out), "shape": list(img.shape), "dtype": str(img.dtype), "pad": int(img[0, 0, 112]), "inside": int(img[0, 112, 112]), "prompt": out["prompt"]}))',
    ].join('\n');
    const run = spawnSync(PY, ['-c', script], { encoding: 'utf8' });
    expect(run.status, run.stderr).toBe(0);
    const result = JSON.parse(run.stdout) as { keys: string[]; shape: number[]; dtype: string; pad: number; inside: number; prompt: string };
    expect(result.keys).toEqual(['images', 'prompt', 'state']);
    expect([result.shape, result.dtype]).toEqual([[3, 224, 224], 'uint8']);
    /** 640×480 into 224×224 keeps the aspect ratio: 224×168 centred, black bands above and below. */
    expect([result.pad, result.inside]).toEqual([0, 200]);
  });
});
