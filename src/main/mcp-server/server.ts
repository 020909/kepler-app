/**
 * Kepler as an MCP server (K31, M8): other agents (Claude Code, Cursor, Codex) call Kepler's checks
 * over stdio instead of re-deriving them.
 *
 *   node --experimental-strip-types bin/kepler-mcp.mjs
 *
 * Every tool answers with Kepler's own record and one sentence, as the in-app agent's tools do. The
 * read tools touch nothing; kepler_test_model starts a private Kaggle job on the person's own Kaggle
 * account and spends that week's free GPU time, and its description says so.
 */
import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import path from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { AttemptBook } from '../attempts/index.ts';
import { auditDataset } from '../audit/index.ts';
import { anyDatasetQuality } from '../data/any.ts';
import { importAny } from '../import/any.ts';
import { reportMarkdown } from '../model-test/report.ts';
import { lossSeries, readTrainingLog, valueAt } from '../train/training-logs.ts';
import { createHubClient, inspectModel } from '../hub/client.ts';
import { checkCompat } from '../model-test/compat.ts';
import { KaggleModelTests } from '../model-test/kaggle-eval.ts';
import { readKernelSources } from '../model-test/kernel.ts';
import { compareModelTests, scoreRun } from '../model-test/score.ts';
import { auditSimFaults, withoutFaults } from '../model-test/sim-faults.ts';
import { KaggleDriver, readKaggleCredential } from '../remote/kaggle.ts';
import { benchmarkById, requestRefusal, type BenchmarkId } from '../../shared/model-test.ts';

export interface ServerTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: { readonly type: 'object'; readonly properties: Record<string, { readonly type: string; readonly description: string; readonly items?: { readonly type: string } }>; readonly required: readonly string[] };
  readonly call: (args: Record<string, unknown>) => Promise<unknown>;
}

export interface ServerOptions {
  /** Kepler's profile folder; the app's own by default, so tests started here appear in the app. */
  readonly profile?: string;
  /** The repository root: where sim/ and bin/ are. */
  readonly root?: string;
}

const text = (value: unknown, name: string): string => {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${name} is required`);
  return value.trim();
};
const absolute = (value: unknown, name: string): string => {
  const folder = text(value, name);
  if (!path.isAbsolute(folder)) throw new Error(`${name} must be an absolute path`);
  return folder;
};

export function serverTools(options: ServerOptions = {}): readonly ServerTool[] {
  const root = options.root ?? path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..');
  const profile = options.profile ?? path.join(homedir(), 'Library', 'Application Support', 'kepler');
  let tests: KaggleModelTests | null = null;
  const modelTests = (): KaggleModelTests =>
    (tests ??= new KaggleModelTests({
      storeFile: path.join(profile, 'model-tests.json'),
      book: new AttemptBook({ file: path.join(profile, 'attempts.db') }),
      username: async () => (await readKaggleCredential()).username,
      driverFor: (slug, kernelText) => new KaggleDriver({ slug, runner: '', kernelText, gpu: true, private: true, title: slug.split('/')[1] }),
      inspect: (id, revision) => inspectModel(createHubClient(), id, revision),
      sources: () => readKernelSources(path.join(root, 'sim')),
      outputRoot: () => path.join(profile, 'model-tests'),
    }));

  return [
    {
      name: 'kepler_data_quality',
      description: 'Rank a dataset\'s episodes worst first by idle time, frozen joints, smoothness (SPARC), shaky motion, dropped frames, clipped actions and length. Any format Kepler opens: LeRobot, a folder of ROS 2 bags (MCAP), HDF5 (robomimic, ALOHA, DROID), RLDS / Open X-Embodiment, or Zarr (Diffusion Policy, UMI). Reads only; changes nothing.',
      inputSchema: { type: 'object', properties: { root: { type: 'string', description: 'absolute path to the dataset folder (or a .zarr.zip)' } }, required: ['root'] },
      call: async (args) => {
        const quality = await anyDatasetQuality(absolute(args['root'], 'root'));
        return {
          sentence: quality.sentence,
          worst: quality.episodes.filter((entry) => entry.flags.length > 0).slice(0, 20).map((entry) => ({ episode: entry.episode, flags: entry.flags.map((flag) => flag.sentence) })),
        };
      },
    },
    {
      name: 'kepler_audit',
      description: 'Kepler\'s dataset audit: cadence, camera skew, joint range, duplicate initial states, resolution and stalls, each flag with the numbers it came from. Reads only.',
      inputSchema: { type: 'object', properties: { root: { type: 'string', description: 'absolute path to the dataset folder' } }, required: ['root'] },
      call: async (args) => auditDataset({ root: absolute(args['root'], 'root') }),
    },
    {
      name: 'kepler_check_model',
      description: 'Will a Hugging Face LeRobot model run on a simulation benchmark (pusht, libero-spatial, libero-object, libero-goal, libero-10)? Reads the model\'s card and config.json and answers in one sentence, with the camera rename map when the shapes match.',
      inputSchema: {
        type: 'object',
        properties: { model: { type: 'string', description: 'Hub model id, owner/name' }, benchmark: { type: 'string', description: 'benchmark id' } },
        required: ['model', 'benchmark'],
      },
      call: async (args) => {
        const benchmark = benchmarkById(text(args['benchmark'], 'benchmark'));
        if (benchmark === null) throw new Error(`Kepler has no benchmark called "${String(args['benchmark'])}"`);
        return checkCompat(await inspectModel(createHubClient(), text(args['model'], 'model'), null), benchmark, 'kaggle');
      },
    },
    {
      name: 'kepler_test_model',
      description: 'Start a Kepler model test: LeRobot 0.7.0 runs the model on the benchmark in a private job on the person\'s own free Kaggle T4. This SPENDS that week\'s Kaggle GPU time (Kepler refuses when its count says the week is short). Returns the run id; read the result with kepler_test_status.',
      inputSchema: {
        type: 'object',
        properties: {
          model: { type: 'string', description: 'Hub model id, owner/name' },
          benchmark: { type: 'string', description: 'benchmark id' },
          episodes: { type: 'number', description: 'episodes per task (LIBERO at most 50)' },
          compare_with: { type: 'string', description: 'a second Hub model to compare on the same episodes; optional' },
        },
        required: ['model', 'benchmark', 'episodes'],
      },
      call: async (args) => {
        const request = { modelId: text(args['model'], 'model'), revision: null, benchmark: text(args['benchmark'], 'benchmark') as BenchmarkId, episodes: Number(args['episodes']), seed: 1000, runner: 'kaggle' as const };
        const refused = requestRefusal(request);
        if (refused !== null) throw new Error(refused);
        const compare = typeof args['compare_with'] === 'string' && args['compare_with'] !== '' ? args['compare_with'] : null;
        const run = await modelTests().start(request, compare);
        return { id: run.id, state: run.state, sentence: run.sentence };
      },
    },
    {
      name: 'kepler_test_status',
      description: 'A model test\'s state; when done, its score with the 95% interval, the simulator faults separated, and for a comparison the paired verdict.',
      inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'the run id kepler_test_model returned' } }, required: ['id'] },
      call: async (args) => {
        const run = await modelTests().poll(text(args['id'], 'id'));
        if (run.state !== 'done' || run.folder === null) return { state: run.state, sentence: run.sentence };
        const score = await scoreRun(run.folder, 'a');
        const faults = await auditSimFaults(run.folder, 'a');
        const comparison = run.compareWith === null ? null : await compareModelTests({ folder: run.folder, label: 'a' }, { folder: run.folder, label: 'b' });
        return { state: 'done', score: score.sentence, faults: faults.sentence, withoutFaults: withoutFaults(score.perEpisode, faults), verdict: comparison?.sentence ?? null, folder: run.folder };
      },
    },
    {
      name: 'kepler_score',
      description: 'Score a finished model-test folder: success rate with its 95% interval (task-clustered for a suite), cross-checked against LeRobot\'s own eval_info.json, plus simulator faults.',
      inputSchema: { type: 'object', properties: { folder: { type: 'string', description: 'absolute path to the run folder' }, label: { type: 'string', description: 'a or b; a by default' } }, required: ['folder'] },
      call: async (args) => {
        const folder = absolute(args['folder'], 'folder');
        const label = args['label'] === 'b' ? 'b' : 'a';
        const score = await scoreRun(folder, label);
        return { ...score, perEpisode: score.perEpisode.length, faults: (await auditSimFaults(folder, label)).sentence };
      },
    },
    {
      name: 'kepler_compare',
      description: 'Compare two model tests episode by episode on the same seeds: Tango\'s paired interval, McNemar\'s exact test and the sequential reading. Refuses runs that differ in benchmark, LeRobot version, seeds or episodes.',
      inputSchema: {
        type: 'object',
        properties: { first: { type: 'string', description: 'absolute path to the first run folder' }, second: { type: 'string', description: 'absolute path to the second; the same folder compares its two models' } },
        required: ['first', 'second'],
      },
      call: async (args) => {
        const first = absolute(args['first'], 'first');
        const second = absolute(args['second'], 'second');
        return first === second ? compareModelTests({ folder: first, label: 'a' }, { folder: first, label: 'b' }) : compareModelTests({ folder: first }, { folder: second });
      },
    },
    {
      name: 'kepler_import_results',
      description:
        "Import results an evaluation already wrote so Kepler scores them with honest intervals: kepler_rows.jsonl from any framework or simulator (one JSON object per episode: task, episode, seed, success), an Isaac Lab-Arena experiment folder, or an Inspect Robots log (.json). Returns the run id and folder; compare two with kepler_compare or kepler_report.",
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'absolute path to the results folder or file' },
          model: { type: 'string', description: 'the checkpoint or model they are for; defaults to the folder name' },
          eval_name: { type: 'string', description: 'for kepler_rows.jsonl: the eval they come from, so runs of the same eval compare; default rows' },
        },
        required: ['path'],
      },
      call: async (args) => {
        const model = typeof args['model'] === 'string' && args['model'] !== '' ? args['model'] : undefined;
        const evalName = typeof args['eval_name'] === 'string' && args['eval_name'] !== '' ? args['eval_name'] : undefined;
        const run = await importAny(modelTests(), absolute(args['path'], 'path'), { ...(model === undefined ? {} : { model }), ...(evalName === undefined ? {} : { evalName }) });
        return { id: run.id, folder: run.folder, sentence: run.sentence, score: (await scoreRun(run.folder!, 'a')).sentence };
      },
    },
    {
      name: 'kepler_report',
      description: 'A finished model test, or two compared on the same starts, as Markdown for a pull request or a chat thread: verdict, each model with its 95% interval, the paired difference, per-task counts, failure modes and how to check it.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string', description: 'the run id' }, against: { type: 'string', description: 'another finished run id to compare against; omit for one run' } },
        required: ['id'],
      },
      call: async (args) => {
        const run = await modelTests().get(text(args['id'], 'id'));
        if (run === null) return { sentence: 'There is no model test with that id.' };
        const againstId = typeof args['against'] === 'string' ? args['against'] : '';
        const against = againstId === '' ? null : await modelTests().get(againstId);
        if (againstId !== '' && against === null) return { sentence: `There is no model test ${againstId}.` };
        return { markdown: await reportMarkdown(run, against) };
      },
    },
    {
      name: 'kepler_training_log',
      description: "A training run's own curves, read from its TensorBoard events or W&B run file without either library: every scalar tag, and the loss at the steps asked for (the last value logged at or before each).",
      inputSchema: {
        type: 'object',
        properties: { run: { type: 'string', description: 'absolute path to the training run folder' }, steps: { type: 'array', items: { type: 'number' }, description: 'checkpoint steps to read the loss at' } },
        required: ['run'],
      },
      call: async (args) => {
        const log = await readTrainingLog(absolute(args['run'], 'run'));
        if (log === null) return { sentence: 'No TensorBoard events or W&B run file under that folder.' };
        const loss = lossSeries(log);
        const steps = Array.isArray(args['steps']) ? args['steps'].map(Number).filter(Number.isFinite) : [];
        return {
          source: log.source,
          tags: log.series.map((series) => ({ tag: series.tag, points: series.points.length, last: series.points[series.points.length - 1] ?? null })),
          loss: loss === null ? null : { tag: loss.tag, at: steps.map((step) => ({ step, value: valueAt(loss, step) })) },
        };
      },
    },
    {
      name: 'kepler_verify',
      description: 'Check a signed Kepler bundle offline with bin/kepler-verify.mjs: the manifest, the signature and the claim. Prints the verifier\'s five lines and its verdict.',
      inputSchema: { type: 'object', properties: { bundle: { type: 'string', description: 'absolute path to the bundle folder' } }, required: ['bundle'] },
      call: (args) =>
        new Promise((resolve) => {
          execFile(process.execPath, [path.join(root, 'bin', 'kepler-verify.mjs'), absolute(args['bundle'], 'bundle')], (error, stdout, stderr) => {
            resolve({ ok: error === null, output: `${stdout}${stderr}`.trim() });
          });
        }),
    },
  ];
}

/** The server over any transport; `bin/kepler-mcp.mjs` connects it to stdio. */
export function keplerMcpServer(options: ServerOptions = {}): Server {
  const tools = serverTools(options);
  const server = new Server({ name: 'kepler', version: '0.9.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = tools.find((entry) => entry.name === request.params.name);
    if (tool === undefined) return { isError: true, content: [{ type: 'text', text: `Kepler has no tool called ${request.params.name}` }] };
    try {
      const answer = await tool.call((request.params.arguments ?? {}) as Record<string, unknown>);
      return { content: [{ type: 'text', text: JSON.stringify(answer, null, 2) }] };
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }] };
    }
  });
  return server;
}
