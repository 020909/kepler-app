// @vitest-environment node
/**
 * Model tests on this machine (K31 Task 1.4). This Intel Mac cannot install PyTorch 2.7+, so the
 * runner is tested with the platform named and the interpreter faked: the refusal on an Intel Mac,
 * the run on Apple Silicon against the LeRobot stand-in, and the environment built once and rebuilt
 * only when a test needs an extra it lacks.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { createHubClient, inspectModel, type HubTransport } from '../src/main/hub/client.ts';
import type { CommandRunner } from '../src/main/env/index.ts';
import { KaggleModelTests } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import { prepareLerobot } from '../src/main/model-test/local-eval.ts';
import { localLerobotSupport } from '../src/shared/environment.ts';
import type { ModelTestRequest } from '../src/shared/model-test.ts';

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

const request: ModelTestRequest = { modelId: 'lerobot/smolvla_libero', revision: null, benchmark: 'libero-spatial', episodes: 3, seed: 1000, runner: 'local' };

function service(platform: string) {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-local-'));
  return new KaggleModelTests({
    storeFile: path.join(folder, 'model-tests.json'),
    book: new AttemptBook({ file: path.join(folder, 'attempts.db') }),
    username: async () => 'aly',
    driverFor: () => {
      throw new Error('a local test never reaches Kaggle');
    },
    inspect: (id, revision) => inspectModel(createHubClient({ transport: recorded }), id, revision),
    sources: () => readKernelSources(path.join(ROOT, 'sim')),
    outputRoot: () => path.join(folder, 'project'),
    local: {
      platform,
      prepare: async () => 'python3',
      run: (python, kernelFile, env) =>
        new Promise((resolve) => {
          const child = spawn(python, [kernelFile], { env: { ...process.env, PYTHONPATH: FAKE, ...env }, stdio: 'ignore' });
          child.on('close', (code) => resolve(code ?? 1));
        }),
    },
  });
}

describe('which machines run LeRobot locally', () => {
  it('refuses an Intel Mac with the one sentence, and allows Apple Silicon and Linux', () => {
    expect(localLerobotSupport('darwin-x64')).toEqual({
      ok: false,
      line: 'Not on this Mac',
      sentence: "This Mac can't run current LeRobot (needs PyTorch 2.7+); use Kaggle.",
    });
    for (const platform of ['darwin-arm64', 'linux-x64', 'linux-arm64']) expect(localLerobotSupport(platform).ok).toBe(true);
  });
});

describe('a model test on this machine', () => {
  it('is refused on an Intel Mac before anything is read', async () => {
    await expect(service('darwin-x64').start(request)).rejects.toThrow("This Mac can't run current LeRobot (needs PyTorch 2.7+); use Kaggle.");
  });

  it('runs the same job on Apple Silicon and lands the same folder, with no Kaggle quota spent', async () => {
    const tests = service('darwin-arm64');
    const started = await tests.start(request);
    expect(started.state).toBe('running');
    expect(started.kaggle).toBeNull();
    const done = await tests.settled(started.id);
    expect(done?.state, done?.sentence).toBe('done');
    const receipt = JSON.parse(readFileSync(path.join(done!.folder!, 'run.json'), 'utf8')) as { device: string; status: string };
    expect(receipt.status).toBe('done');
    expect(existsSync(path.join(done!.folder!, 'kepler_episodes.json'))).toBe(true);
  });

  it('marks a local run Kepler was closed during as stopped, never as running forever', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-local-orphan-'));
    const store = path.join(folder, 'model-tests.json');
    writeFileSync(
      store,
      JSON.stringify({ version: 1, runs: [{ id: 'mt-x', request, compareWith: null, state: 'running', folder, startedAt: '2026-12-04T00:00:00Z', finishedAt: null, line: '', sentence: '', verified: false, kaggle: null, revisions: [] }] }),
    );
    const tests = new KaggleModelTests({
      storeFile: store,
      book: new AttemptBook({ file: path.join(folder, 'attempts.db') }),
      username: async () => 'aly',
      driverFor: () => {
        throw new Error('unused');
      },
      inspect: () => Promise.reject(new Error('unused')),
      sources: () => readKernelSources(path.join(ROOT, 'sim')),
      outputRoot: () => folder,
    });
    await tests.resumeAll();
    expect((await tests.get('mt-x'))?.line).toBe('Stopped when Kepler closed');
  });
});

describe('the LeRobot environment', () => {
  it('is built once with the pinned release and the extras asked for, and rebuilt only for a missing extra', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-lerobot-env-'));
    const base = path.join(root, 'python3.12');
    writeFileSync(base, '');
    const installs: string[][] = [];
    const run: CommandRunner = async (command, args, onLine) => {
      if (args[0] === '-c') return onLine(command === base ? '3 12' : '3 9');
      if (args[0] === '-m' && args[1] === 'venv') {
        mkdirSync(path.join(args[2]!, 'bin'), { recursive: true });
        writeFileSync(path.join(args[2]!, 'bin', 'python'), '');
        return;
      }
      if (args[1] === 'pip') installs.push(args.filter((arg) => arg.startsWith('lerobot')));
    };
    const options = { run, candidates: ['/nowhere/python3.13', base] };
    const python = await prepareLerobot(root, ['evaluation', 'libero', 'smolvla'], options);
    expect(python).toBe(path.join(root, 'lerobot-venv', 'bin', 'python'));
    await prepareLerobot(root, ['libero', 'smolvla'], options);
    await prepareLerobot(root, ['pusht', 'diffusion'], options);
    expect(installs).toEqual([
      ['lerobot[evaluation,libero,smolvla]==0.7.0'],
      ['lerobot[diffusion,evaluation,libero,pusht,smolvla]==0.7.0'],
    ]);
  });

  it('names every interpreter it tried when none is 3.12 or newer', async () => {
    const run: CommandRunner = async (_command, args, onLine) => {
      if (args[0] === '-c') onLine('3 11');
    };
    await expect(prepareLerobot(mkdtempSync(path.join(tmpdir(), 'kepler-no-312-')), ['pusht'], { run, candidates: ['/usr/bin/python3'] })).rejects.toThrow(
      'LeRobot 0.7.0 needs Python 3.12 or 3.13 and none was found: /usr/bin/python3 is 3.11',
    );
  });
});
