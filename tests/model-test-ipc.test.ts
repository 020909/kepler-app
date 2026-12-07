// @vitest-environment node
/**
 * Model tests over IPC and as agent tools (K31 Task 1.7): every channel answers only Kepler's own
 * page, the request is checked field by field before anything runs, and the agent's tools carry the
 * arguments the skill uses.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import {
  defaultEpisodes,
  MODEL_TEST_CANCEL,
  MODEL_TEST_CHECK,
  MODEL_TEST_COMPARE,
  MODEL_TEST_EXAMPLES,
  EXAMPLE_DATASETS,
  MODEL_TEST_IMPORT,
  MODEL_TEST_FINETUNE,
  MODEL_TEST_RETRY,
  MODEL_TEST_LIST,
  MODEL_TEST_REAL,
  MODEL_TEST_PPI,
  MODEL_TEST_AGREEMENT,
  MODEL_TEST_REAL_LIVE,
  MODEL_TEST_REPORT,
  MODEL_TEST_EXPORT_HTML,
  SAMPLE_DATASET,
  MODEL_TEST_SHARE,
  MODEL_TEST_SCORE,
  MODEL_TEST_SEARCH,
  MODEL_TEST_SIGN,
  MODEL_TEST_START,
  MODEL_TEST_SWEEP,
  MODEL_TEST_SWEEP,
  TEAM_FOLDER,
  modelTestTools,
  parseRequest,
  registerModelTestIpc,
  reportInto,
  reportIsReadOnly,
} from '../src/main/ipc/model-test.ts';
import { guardedIpc } from '../src/main/ipc/trusted.ts';
import { BUILTIN_SKILLS } from '../src/main/skills/builtin.ts';

const folder = mkdtempSync(path.join(tmpdir(), 'kepler-model-test-ipc-'));
const deps = { userData: folder, simRoot: path.join(__dirname, '..'), attempts: new AttemptBook({ file: path.join(folder, 'attempts.db') }) };

describe('the model-test channels', () => {
  it('mounts all twenty-three, and each refuses a page that is not Kepler’s', async () => {
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    const ipc = { handle: (channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) => handlers.set(channel, fn), on: vi.fn() };
    registerModelTestIpc(guardedIpc(ipc as never, (url) => url === 'kepler'), deps);
    expect([...handlers.keys()].sort()).toEqual(
      [EXAMPLE_DATASETS, MODEL_TEST_CANCEL, MODEL_TEST_CHECK, MODEL_TEST_COMPARE, MODEL_TEST_EXAMPLES, MODEL_TEST_FINETUNE, MODEL_TEST_IMPORT, MODEL_TEST_LIST, MODEL_TEST_REAL, MODEL_TEST_PPI, MODEL_TEST_AGREEMENT, MODEL_TEST_REAL_LIVE, MODEL_TEST_REPORT, MODEL_TEST_EXPORT_HTML, SAMPLE_DATASET, MODEL_TEST_RETRY, MODEL_TEST_SCORE, MODEL_TEST_SEARCH, MODEL_TEST_SHARE, MODEL_TEST_SIGN, MODEL_TEST_START, MODEL_TEST_SWEEP, TEAM_FOLDER].sort(),
    );
    for (const handler of handlers.values()) {
      expect(() => handler({ senderFrame: { url: 'https://example.com' } }, {})).toThrow(/refused/);
    }
    await expect(handlers.get(MODEL_TEST_LIST)!({ senderFrame: { url: 'kepler' } })).resolves.toEqual([]);
  });

  it('writes an example report beside user data, never inside the app bundle', () => {
    const example = { id: 'example-pusht', folder: '/Applications/Kepler.app/Contents/Resources/app/examples/model-tests/pusht' } as never;
    expect(reportIsReadOnly(example)).toBe(true);
    expect(reportInto(example, '/tmp/kepler-user')).toBe('/tmp/kepler-user/reports');
    const own = { id: 'rt-2', folder: '/tmp/kepler-own' } as never;
    expect(reportIsReadOnly(own)).toBe(false);
    expect(reportInto(own, '/tmp/kepler-user')).toBe('/tmp/kepler-own');
  });

  it('refuses a malformed start before reading the Hub or touching Kaggle', async () => {
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    const ipc = { handle: (channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) => handlers.set(channel, fn), on: vi.fn() };
    registerModelTestIpc(ipc as never, deps);
    const start = handlers.get(MODEL_TEST_START)!;
    await expect(start({}, { request: { modelId: 'not an id', benchmark: 'pusht', episodes: 10 } })).rejects.toThrow(/not a Hugging Face model id/);
    await expect(start({}, { request: { modelId: 'lerobot/smolvla_libero', benchmark: 'libero-spatial', episodes: 200 } })).rejects.toThrow(
      /50 different starting scenes/,
    );
  });
});

describe('the request a page or the agent sends', () => {
  it('defaults the seed to 1000 and the runner to Kaggle', () => {
    expect(parseRequest({ modelId: 'lerobot/diffusion_pusht', benchmark: 'pusht', episodes: 50 })).toEqual({
      modelId: 'lerobot/diffusion_pusht',
      revision: null,
      benchmark: 'pusht',
      episodes: 50,
      seed: 1000,
      runner: 'kaggle',
    });
  });

  it('refuses an unknown benchmark and a revision that is not a commit', () => {
    expect(() => parseRequest({ modelId: 'lerobot/x', benchmark: 'aloha', episodes: 5 })).toThrow(/no benchmark called "aloha"/);
    expect(() => parseRequest({ modelId: 'lerobot/x', benchmark: 'pusht', episodes: 5, revision: 'main' })).toThrow(/not a Hub commit/);
  });

  it('asks for 50 episodes on PushT and 5 per task on a ten-task LIBERO suite', () => {
    expect(defaultEpisodes('pusht')).toBe(50);
    expect(defaultEpisodes('libero-spatial')).toBe(5);
  });
});

describe('the agent tools and the skill over them', () => {
  it('declares test_model with model and benchmark required, and model_test_status', () => {
    const tools = modelTestTools(deps);
    const test = tools.find((entry) => entry.spec.name === 'test_model')!;
    expect(test.spec.input.required).toEqual(['model', 'benchmark']);
    expect(Object.keys(test.spec.input.properties).sort()).toEqual(['benchmark', 'compare_with', 'episodes', 'host', 'model', 'slurm']);
    expect(test.spec.channel).toBe(MODEL_TEST_START);
    expect(tools.map((entry) => entry.spec.name)).toEqual(['test_model', 'fine_tune_and_test', 'model_test_status', 'import_results', 'sim_to_real', 'model_test_report']);
  });

  it('refuses a bad tool call in one sentence without starting anything', async () => {
    const test = modelTestTools(deps).find((entry) => entry.spec.name === 'test_model')!;
    await expect(test.call({ model: 'lerobot/smolvla_libero', benchmark: 'libero-spatial', episodes: 99 }, { root: null, signal: new AbortController().signal })).rejects.toThrow(
      /episodes per task must be 1 to 50/,
    );
  });

  it('ships /test-model, which names only its three tools', () => {
    const skill = BUILTIN_SKILLS.find((one) => one.id === 'test-model')!;
    expect(skill.text).toMatch(/^tools: test_model, model_test_status, model_test_report$/m);
  });
});
