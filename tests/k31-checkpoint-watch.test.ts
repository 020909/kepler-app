// @vitest-environment node
/**
 * K31: the checkpoint regression watch, end to end over the stand-in ssh.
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
import { CheckpointWatcher, checkpointsIn } from '../src/main/watch/checkpoints.ts';
import { SshDriver } from '../src/main/remote/ssh.ts';
import { FINAL_STATES } from '../src/shared/model-test.ts';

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
const set = { PYTHONPATH: FAKE_LEROBOT, KEPLER_SKIP_INSTALL: '1', KEPLER_PYTHON: 'python3', FAKE_TASKS: '2', FAKE_SKILL_a: '3', FAKE_SKILL_b: '1' } as const;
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


function checkpoint(run: string, step: string): void {
  const folder = path.join(run, 'checkpoints', step, 'pretrained_model');
  mkdirSync(folder, { recursive: true });
  copyFileSync(path.join(HUB, 'smolvla_libero.config.json'), path.join(folder, 'config.json'));
  writeFileSync(path.join(folder, 'model.safetensors'), Buffer.alloc(512, Number(step) % 251));
}

async function settle(tests: ReturnType<typeof service>, id: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  let run = await tests.poll(id);
  while (!FINAL_STATES.includes(run.state) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    run = await tests.poll(id);
  }
  expect(run.state, run.sentence).toBe('done');
}

describe('the checkpoint regression watch', () => {
  it('takes the newest checkpoint as the baseline, then flags a worse one from the paired interval', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-watch-'));
    const run = path.join(folder, 'train-run');
    checkpoint(run, '005000');
    checkpoint(run, '010000');
    const tests = service(folder);
    const watcher = new CheckpointWatcher({ storeFile: path.join(folder, 'watches.json'), tests });
    expect((await checkpointsIn(run)).map((one) => one.step)).toEqual(['005000', '010000']);
    await expect(watcher.add({ runDir: run, benchmark: 'libero-spatial', episodes: 10, runner: 'kaggle' as never, host: null })).rejects.toThrow(/Kaggle can't see/);
    const watch = await watcher.add({ runDir: run, benchmark: 'libero-spatial', episodes: 10, runner: 'ssh', host: 'lab-gpu' });

    /** First tick: the newest checkpoint alone, no back-fill of 005000. */
    let [state] = await watcher.tick();
    expect(state!.tested).toEqual([expect.objectContaining({ step: '010000', against: null })]);
    await settle(tests, state!.tested[0]!.testId);
    /** Nothing new on disk, nothing started. */
    [state] = await watcher.tick();
    expect(state!.tested).toHaveLength(1);

    /** A new checkpoint that fails every episode (the stand-in's skill for label b is 1). */
    checkpoint(run, '015000');
    expect((await watcher.views())[0]!.waiting).toBe('015000');
    [state] = await watcher.tick();
    expect(state!.tested[1]).toEqual(expect.objectContaining({ step: '015000', against: '010000' }));
    await settle(tests, state!.tested[1]!.testId);

    const [view] = await watcher.views();
    expect(view!.id).toBe(watch.id);
    expect(view!.rows.map((row) => row.verdict)).toEqual(['baseline', 'regression']);
    expect(view!.rows[1]!.line).toMatch(/^Regression · -\d+ points vs 010000$/);
    expect(view!.rows[1]!.sentence).toMatch(/paired 95% interval/);
  }, 180_000);
});
