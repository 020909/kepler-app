// @vitest-environment node
/**
 * K31: a model test on a machine of your own, over SSH, end to end.
 *
 * No GPU box is needed: `fixtures/ssh/fake-ssh` stands in for `ssh` and runs the remote command on
 * this machine with its own HOME, and the job runs against the fake LeRobot the kernel tests use.
 * Everything else is the real path: the job file copied over stdin, started detached with nohup,
 * polled by its pid and manifest, every declared file read back with `cat` and checked by digest.
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { createHubClient, inspectModel, type HubTransport } from '../src/main/hub/client.ts';
import { KaggleModelTests } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import { scoreRun } from '../src/main/model-test/score.ts';
import { SshDriver, sshRefusal } from '../src/main/remote/ssh.ts';
import { benchmarkById, FINAL_STATES, modelLabel, requestRefusal, type ModelTestRequest } from '../src/shared/model-test.ts';

const ROOT = path.join(__dirname, '..');
const FAKE_SSH = path.join(ROOT, 'fixtures', 'ssh', 'fake-ssh');
const FAKE_LEROBOT = path.join(ROOT, 'fixtures', 'model-test', 'fake-lerobot');

const HUB = path.join(ROOT, 'fixtures', 'model-test', 'hub');
/** The recorded Hub answers the Kaggle tests use: real cards and configs, no network. */
const recorded: HubTransport = async (asked) => {
  const url = new URL(asked.url);
  const card = /^\/api\/models\/lerobot\/([^/]+)$/.exec(url.pathname);
  const config = /^\/lerobot\/([^/]+)\/resolve\/[0-9a-f]{40}\/config\.json$/.exec(url.pathname);
  const name = card?.[1] ?? config?.[1];
  const file = name === undefined ? null : path.join(HUB, `${name}.${card !== null ? 'model' : 'config'}.json`);
  const text = file !== null && existsSync(file) ? readFileSync(file, 'utf8') : null;
  const body = new TextEncoder().encode(text ?? '{}');
  return { status: text === null ? 404 : 200, headers: {}, body, bytesRead: body.byteLength };
};
const hub = createHubClient({ transport: recorded });

const saved: Record<string, string | undefined> = {};
const set = { PYTHONPATH: FAKE_LEROBOT, KEPLER_SKIP_INSTALL: '1', KEPLER_PYTHON: 'python3', FAKE_TASKS: '2', FAKE_SKILL_smolvla_libero: '3', FAKE_SKILL_a: '3' } as const;
let home: string;

beforeAll(() => {
  home = mkdtempSync(path.join(tmpdir(), 'kepler-fake-host-'));
  saved['FAKE_SSH_HOME'] = process.env['FAKE_SSH_HOME'];
  process.env['FAKE_SSH_HOME'] = home;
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

function service(folder: string) {
  return new KaggleModelTests({
    storeFile: path.join(folder, 'model-tests.json'),
    book: new AttemptBook({ file: path.join(folder, 'attempts.db') }),
    username: async () => 'nobody',
    driverFor: () => {
      throw new Error('this test never uses Kaggle');
    },
    sshDriverFor: (host, kernelText) => new SshDriver({ host, ssh: FAKE_SSH, ...(kernelText === undefined ? {} : { kernelText }) }),
    inspect: (id, revision) => inspectModel(hub, id, revision),
    sources: () => readKernelSources(path.join(ROOT, 'sim')),
    outputRoot: () => path.join(folder, 'outputs-root'),
  });
}

const request: ModelTestRequest = { modelId: 'lerobot/smolvla_libero', revision: null, benchmark: 'libero-spatial', episodes: 3, seed: 1000, runner: 'ssh', host: 'lab-gpu' };

describe('a model test over SSH', () => {
  it('refuses a host that is not an ssh name, before anything runs', () => {
    expect(requestRefusal({ ...request, host: 'lab gpu; rm -rf ~' })).toMatch(/Name the machine/);
    expect(requestRefusal({ ...request, host: '' })).toMatch(/Name the machine/);
    expect(sshRefusal('aly@campus-gpu.example.edu')).toBeNull();
    expect(() => new SshDriver({ host: '$(whoami)' })).toThrow(/not an SSH host/);
  });

  it('copies the job, runs it detached, and brings every file home checked', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-ssh-tests-'));
    const tests = service(folder);
    let run = await tests.start(request);
    expect(run.state, run.sentence).toBe('running');
    expect(run.kaggle?.slug).toBe('ssh:lab-gpu');
    expect(run.line).toBe('Running on lab-gpu');
    const deadline = Date.now() + 60_000;
    while (!FINAL_STATES.includes(run.state) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      run = await tests.poll(run.id);
    }
    expect(run.state, run.sentence).toBe('done');
    const score = await scoreRun(run.folder!);
    /** Two fake tasks of three episodes; the stand-in fails starting scene 0 of each. */
    expect([score.successes, score.episodes]).toEqual([4, 6]);
    expect(JSON.parse(readFileSync(path.join(run.folder!, 'request.json'), 'utf8')).host).toBe('lab-gpu');
  }, 90_000);

  it('says when the machine cannot be reached, in its own words', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-ssh-tests-'));
    const run = await service(folder).start({ ...request, host: 'unreachable' });
    expect(run.state).toBe('failed');
    expect(run.line).toBe('unreachable refused the job');
    expect(run.sentence).toMatch(/Connection refused/);
  });

  it('tests a checkpoint from this machine: pinned by its bytes, shipped with the job', async () => {
    const checkpoint = mkdtempSync(path.join(tmpdir(), 'kepler-run-'));
    const model = path.join(checkpoint, 'checkpoints', '020000', 'pretrained_model');
    mkdirSync(model, { recursive: true });
    copyFileSync(path.join(HUB, 'smolvla_libero.config.json'), path.join(model, 'config.json'));
    writeFileSync(path.join(model, 'model.safetensors'), Buffer.alloc(1024, 7));
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-ssh-tests-'));
    const tests = service(folder);
    /** The parent of pretrained_model is enough; Kepler finds the folder lerobot-eval loads. */
    const given = path.join(checkpoint, 'checkpoints', '020000');
    expect(requestRefusal({ ...request, modelId: given, runner: 'kaggle', host: null })).toMatch(/Kaggle can't see a checkpoint/);
    let run = await tests.start({ ...request, modelId: given });
    expect(run.state, run.sentence).toBe('running');
    expect(run.revisions[0]).toMatch(/^sha256:[0-9a-f]{64}$/);
    const deadline = Date.now() + 60_000;
    while (!FINAL_STATES.includes(run.state) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      run = await tests.poll(run.id);
    }
    expect(run.state, run.sentence).toBe('done');
    /** The stand-in names the model by the last part of --policy.path, which is the label folder. */
    const receipt = JSON.parse(readFileSync(path.join(run.folder!, 'run.json'), 'utf8')) as { steps: { argv: string[] }[] };
    expect(receipt.steps.find((step) => step.argv.some((arg) => arg.startsWith('--policy.path=')))?.argv.find((arg) => arg.startsWith('--policy.path='))).toMatch(/\/models\/a$/);
    expect(receipt.steps.flatMap((step) => step.argv).some((arg) => arg.startsWith('--policy.pretrained_revision'))).toBe(false);
    expect(modelLabel(given)).toBe(`${path.basename(checkpoint)}/020000`);
  }, 90_000);

  it("runs a lab's own simulator from EnvHub, pinned, only with consent", async () => {
    const env = `envhub:acme/warehouse-pick@${'a'.repeat(40)}` as const;
    expect(benchmarkById(env)?.hubPath).toBe(`acme/warehouse-pick@${'a'.repeat(40)}`);
    expect(benchmarkById('envhub:acme/warehouse-pick@main')).toBeNull();
    expect(requestRefusal({ ...request, benchmark: env })).toMatch(/runs that repository's own Python code/);
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-ssh-tests-'));
    const tests = service(folder);
    let run = await tests.start({ ...request, benchmark: env, trustRemoteCode: true, episodes: 3 });
    expect(run.state, run.sentence).toBe('running');
    expect(run.verified).toBe(false);
    const deadline = Date.now() + 60_000;
    while (!FINAL_STATES.includes(run.state) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      run = await tests.poll(run.id);
    }
    expect(run.state, run.sentence).toBe('done');
    const argv = (JSON.parse(readFileSync(path.join(run.folder!, 'run.json'), 'utf8')) as { steps: { argv: string[] }[] }).steps.flatMap((step) => step.argv);
    expect(argv).toContain('--env.type=envhub');
    expect(argv).toContain(`--env.hub_path=acme/warehouse-pick@${'a'.repeat(40)}`);
    expect(argv).toContain('--trust_remote_code=true');
  }, 90_000);
});
