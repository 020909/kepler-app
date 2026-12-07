/**
 * Testing a robot model, over IPC and as agent tools (K31 Task 1.7).
 *
 * Every channel is mounted through the guarded registrar, so only Kepler's own page can call it.
 * The page and the agent call the same functions: the Evaluate sheet's Run and the agent's
 * `test_model` start the same job, and `/test-model` in Home's composer is a skill over the tool.
 *
 * Open runs are polled here once a minute (and once at launch), not by the page, so a test keeps
 * moving while the page is closed and a restart picks it up from `<userData>/model-tests.json`.
 */
import { agreementFromRuns } from '../model-test/sim-real.ts';
import { failureCounts } from '../model-test/failures.ts';
import type { FailureCount } from '../../shared/failures.ts';
import { liveReal, type LiveReading } from '../model-test/live.ts';
import { importAny } from '../import/any.ts';
import { reportMarkdown, reportStandaloneHtml } from '../model-test/report.ts';

export { importAny };
import { userInfo } from 'node:os';
import { mergeWithTeam, readTeamFolder, setTeamFolder, shareResult, teamResults } from '../team/index.ts';
import { statSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { IpcMain } from 'electron';
import type { AttemptBook } from '../attempts/index.ts';
import { createHubClient, inspectModel, searchModels } from '../hub/client.ts';
import { readHubToken } from '../hub/index.ts';
import { KaggleModelTests, type ModelTestCheck, type ModelTestRecord } from '../model-test/kaggle-eval.ts';
import { readKernelSources, type FineTuneSpec } from '../model-test/kernel.ts';
import { localRunner } from '../model-test/local-eval.ts';
import { compareModelTests, realFromSimulation, scoreRun, type Comparison, type Score } from '../model-test/score.ts';
import { auditSimFaults, withoutFaults, type SimFaultAudit } from '../model-test/sim-faults.ts';
import { signModelTest, type SignedModelTest } from '../model-test/sign.ts';
import { requestHuman } from '../attestation/presence.ts';
import { signingKey } from '../envelope/index.ts';
import { findVerifier } from '../verifier/index.ts';
import { tool, stringArg, type AgentTool } from '../operation/tools.ts';
import { KaggleDriver, readKaggleCredential } from '../remote/kaggle.ts';
import { readOrgPolicy, remoteRefusal } from '../org/index.ts';
import type { SlurmOptions } from '../../shared/slurm.ts';
import { sweepView, type SweepView } from '../model-test/sweep.ts';
import { SshDriver } from '../remote/ssh.ts';
import { isExample, readExamples } from '../model-test/examples.ts';
import {
  benchmarkById,
  FINAL_STATES,
  requestRefusal,
  type BenchmarkId,
  type HubModelCard,
  type ModelTestRequest,
  type PolicyConfig,
} from '../../shared/model-test.ts';

/** A bundled example or a teammate's result is read-only: its report never goes into the bundle. */
export function reportIsReadOnly(run: ModelTestRecord): boolean {
  return 'shared' in run || isExample(run.id) || run.folder === null;
}

export function reportInto(run: ModelTestRecord, userData: string): string {
  return reportIsReadOnly(run) ? path.join(userData, 'reports') : run.folder!;
}

export const MODEL_TEST_SEARCH = 'kepler:model-test:search';
export const MODEL_TEST_CHECK = 'kepler:model-test:check';
export const MODEL_TEST_START = 'kepler:model-test:start';
export const MODEL_TEST_LIST = 'kepler:model-test:list';
/** K31: trials an operator scored on the real robot. */
export const MODEL_TEST_REAL = 'kepler:model-test:real';
/** K31: a real-robot rate tightened by a simulation run on the same starts (prediction-powered inference). */
export const MODEL_TEST_PPI = 'kepler:model-test:ppi';
/** K31: whether simulation ranks the team's checkpoints the way the robot does, from runs already there. */
export const MODEL_TEST_AGREEMENT = 'kepler:model-test:agreement';
/** K31: the Real robot sheet's reading so far: the interval, or a paired decision against an earlier run. */
export const MODEL_TEST_REAL_LIVE = 'kepler:model-test:real-live';
/** K31: a finished test (or two, compared) as Markdown for a pull request or a chat thread. */
export const MODEL_TEST_REPORT = 'kepler:model-test:report';
/** M3: a finished test as one self-contained HTML file, shown in the Finder. */
export const MODEL_TEST_EXPORT_HTML = 'kepler:model-test:export-html';
/** K31: copy a finished test into the team's shared folder (picked the first time). */
export const MODEL_TEST_SHARE = 'kepler:model-test:share';
/** K31: the team folder: `{}` reads it, `{ pick: true }` asks for one, `{ clear: true }` forgets it. */
export const TEAM_FOLDER = 'kepler:team:folder';
/** K31: an Inspect Robots log, scored with Kepler's statistics. */
export const MODEL_TEST_IMPORT = 'kepler:model-test:import';
/** K31 (DX-D3): the real results Kepler ships, shown before a person has run one. */
export const MODEL_TEST_EXAMPLES = 'kepler:model-test:examples';
/** K31: the example datasets Kepler ships (ROS 2 recordings), by absolute path, for one-click opening. */
export const EXAMPLE_DATASETS = 'kepler:examples:datasets';
/** M6: the bundled LeRobot v3 PushT sample, so a first session reaches a populated Data station in one click. */
export const SAMPLE_DATASET = 'kepler:sample:dataset';
export const MODEL_TEST_CANCEL = 'kepler:model-test:cancel';
/** Ask a failed remote run one more time: the job may have finished, or a file may arrive now. */
export const MODEL_TEST_RETRY = 'kepler:model-test:retry';
export const MODEL_TEST_SCORE = 'kepler:model-test:score';
export const MODEL_TEST_COMPARE = 'kepler:model-test:compare';
export const MODEL_TEST_SIGN = 'kepler:model-test:sign';
/** M3: fine-tune a base model on a few demonstrations, then test base and fine-tuned on the same seeds. */
export const MODEL_TEST_FINETUNE = 'kepler:model-test:finetune';
/** Launch: a fine-tune that tested every N-step checkpoint, as loss and success per checkpoint. */
export const MODEL_TEST_SWEEP = 'kepler:model-test:sweep';

export interface ModelTestScoreView {
  readonly score: Score;
  /** The `lerobot-eval` line each round ran, so anyone can reproduce it without Kepler. */
  readonly commands: readonly string[];
  readonly faults: SimFaultAudit;
  /** The score with simulator-fault episodes removed, beside the one as run; null when none were found. */
  readonly withoutFaults: { successes: number; episodes: number; removed: number; removedFailures: number } | null;
  /** K31: why trials failed, as the operator recorded them; null when no modes were recorded. */
  readonly failures?: readonly FailureCount[] | null;
}

export interface ModelTestIpcDeps {
  readonly userData: string;
  readonly simRoot: string;
  readonly attempts: AttemptBook;
}

/** One service per process, so every caller shares the store and the in-flight polls. */
let shared: KaggleModelTests | null = null;
let timer: NodeJS.Timeout | null = null;

export function modelTests(deps: ModelTestIpcDeps): KaggleModelTests {
  if (shared !== null) return shared;
  shared = new KaggleModelTests({
    storeFile: path.join(deps.userData, 'model-tests.json'),
    book: deps.attempts,
    username: async () => (await readKaggleCredential()).username,
    /** The kernel is private and on a T4; the credential is read the same way every Kaggle job reads it. */
    driverFor: (slug, kernelText) => new KaggleDriver({ slug, runner: '', kernelText, gpu: true, private: true, title: slug.split('/')[1] }),
    /** K31: a machine of your own; keys from ~/.ssh, never a password. */
    sshDriverFor: (host, kernelText, uploads, slurm) =>
      new SshDriver({ host, ...(kernelText === undefined ? {} : { kernelText }), ...(uploads === undefined ? {} : { uploads }), ...(slurm === undefined || slurm === null ? {} : { slurm }) }),
    /** The Hub token, when there is one, is used for reads from this Mac only; it never goes into a job. */
    inspect: async (id, revision) => inspectModel(createHubClient({ token: await readHubToken() }), id, revision),
    sources: () => readKernelSources(path.join(deps.simRoot, 'sim')),
    outputRoot: () => path.join(deps.userData, 'model-tests'),
    local: localRunner(deps.userData),
  });
  return shared;
}

/** A folder the page named as the open project: absolute and existing, or ignored. */
/** K31 (M9): the project's org policy may keep every job on this machine. */
export async function guardedStart(
  tests: KaggleModelTests,
  request: ModelTestRequest,
  compareWith: string | null,
  project: string | undefined,
  train?: FineTuneSpec,
): Promise<ModelTestRecord> {
  const refused = remoteRefusal((await readOrgPolicy(project ?? null)).policy, request.runner ?? 'kaggle');
  if (refused !== null) throw new Error(`${refused}.`);
  return tests.start(request, compareWith, project, train);
}

function projectFolder(value: unknown): string | undefined {
  if (typeof value !== 'string' || !path.isAbsolute(value)) return undefined;
  const found = statSync(value, { throwIfNoEntry: false });
  return found?.isDirectory() === true ? value : undefined;
}

/** K31: how a served model is asked, as the page or the agent sent it; the job builder checks it again. */
export function parsePolicyConfig(raw: unknown): PolicyConfig {
  const value = (raw ?? {}) as Record<string, unknown>;
  const map = typeof value['obsMap'] === 'object' && value['obsMap'] !== null ? (value['obsMap'] as Record<string, unknown>) : {};
  return {
    obsMap: Object.fromEntries(Object.entries(map).filter(([, from]) => typeof from === 'string').map(([to, from]) => [to, String(from)])),
    ...(typeof value['prompt'] === 'string' && value['prompt'].trim() !== '' ? { prompt: value['prompt'].slice(0, 500) } : {}),
    ...(typeof value['replanEvery'] === 'number' ? { replanEvery: value['replanEvery'] } : {}),
    ...(typeof value['actionKey'] === 'string' && value['actionKey'] !== '' ? { actionKey: value['actionKey'] } : {}),
    ...(value['nest'] === true ? { nest: true } : {}),
    /**
     * The token a served policy server asks for. It used to be dropped here and again in the
     * kernel's whitelist, which is why an authenticated server answered 401 to a test that had
     * been given the right token. Capped so a pasted paragraph cannot become a header.
     */
    ...(typeof value['apiToken'] === 'string' && value['apiToken'].trim() !== ''
      ? { apiToken: value['apiToken'].trim().slice(0, 4096) }
      : {}),
  };
}

/** An agent's `partition [gpus] [time] [account]`, in the shape parseSlurm reads. */
function slurmFromWords(text: string): Record<string, unknown> {
  const [partition, gpus, time, account] = text.trim().split(/\s+/);
  return { partition, ...(gpus === undefined ? {} : { gpus: Number(gpus) }), ...(time === undefined ? {} : { time }), ...(account === undefined ? {} : { account }) };
}

function parseSlurm(raw: unknown): SlurmOptions {
  const value = raw as Record<string, unknown>;
  const account = String(value['account'] ?? '').trim();
  return {
    partition: String(value['partition'] ?? '').trim(),
    gpus: value['gpus'] === undefined ? 1 : Number(value['gpus']),
    time: String(value['time'] ?? '2:00:00').trim(),
    ...(account === '' ? {} : { account }),
  };
}

/** The request as the page or the agent sent it, checked field by field; a refusal is thrown as a sentence. */
export function parseRequest(raw: unknown): ModelTestRequest {
  const value = (raw ?? {}) as Record<string, unknown>;
  const request: ModelTestRequest = {
    modelId: String(value['modelId'] ?? '').trim(),
    revision: typeof value['revision'] === 'string' && value['revision'] !== '' ? value['revision'] : null,
    benchmark: String(value['benchmark'] ?? '') as BenchmarkId,
    episodes: Number(value['episodes']),
    seed: value['seed'] === undefined ? 1000 : Number(value['seed']),
    runner: value['runner'] === 'local' ? 'local' : value['runner'] === 'ssh' ? 'ssh' : 'kaggle',
    ...(value['runner'] === 'ssh' ? { host: String(value['host'] ?? '').trim() } : {}),
    ...(typeof value['slurm'] === 'object' && value['slurm'] !== null ? { slurm: parseSlurm(value['slurm']) } : {}),
    ...(value['trustRemoteCode'] === true ? { trustRemoteCode: true } : {}),
    ...(typeof value['policyConfig'] === 'object' && value['policyConfig'] !== null ? { policyConfig: parsePolicyConfig(value['policyConfig']) } : {}),
  };
  const refused = requestRefusal(request);
  if (refused !== null) throw new Error(refused);
  return request;
}

async function scoreView(record: ModelTestRecord, label: string): Promise<ModelTestScoreView> {
  if (record.state !== 'done' || record.folder === null) throw new Error(`${record.request.modelId}'s test is ${record.state}, so there is no score yet`);
  const score = await scoreRun(record.folder, label);
  const faults = await auditSimFaults(record.folder, label);
  const receipt = JSON.parse(await readFile(path.join(record.folder, 'run.json'), 'utf8')) as { steps?: { name: string; argv: string[] }[] };
  /** The driver takes exactly lerobot-eval's arguments, so the reproduction is the same line without it. */
  const commands = (receipt.steps ?? [])
    .filter((step) => step.name.startsWith(`eval-${label}-`))
    .map((step) => ['lerobot-eval', ...step.argv.slice(2).filter((arg) => !arg.startsWith('--output_dir='))].join(' '));
  return { score, commands, faults, withoutFaults: withoutFaults(score.perEpisode, faults), failures: label === 'a' ? await failureCounts(record.folder) : null };
}

export function registerModelTestIpc(ipcMain: IpcMain, deps: ModelTestIpcDeps): void {
  const tests = modelTests(deps);
  const record = async (id: unknown): Promise<ModelTestRecord> => {
    const wanted = String(id ?? '');
    if (isExample(wanted)) {
      const example = (await readExamples(deps.simRoot)).find((one) => one.id === wanted);
      if (example === undefined) throw new Error('There is no example with that id.');
      return example;
    }
    const found = await tests.get(wanted);
    if (found !== null) return found;
    const team = await readTeamFolder(deps.userData);
    const shared = team === null ? undefined : (await teamResults(team)).find((one) => one.id === wanted);
    if (shared === undefined) throw new Error('There is no model test with that id.');
    return shared;
  };
  const pickTeamFolder = async (sender: Electron.WebContents): Promise<string | null> => {
    const { dialog, BrowserWindow } = await import('electron');
    const parent = BrowserWindow.fromWebContents(sender);
    const options = { title: "Choose your team's shared folder (a synced drive or a git repository)", properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] };
    const picked = await (parent === null ? dialog.showOpenDialog(options) : dialog.showOpenDialog(parent, options));
    const folder = picked.canceled ? undefined : picked.filePaths[0];
    if (folder === undefined) return null;
    await setTeamFolder(deps.userData, folder);
    return folder;
  };

  ipcMain.handle(MODEL_TEST_SEARCH, async (_event, raw: { query?: unknown; limit?: unknown }): Promise<{ results: HubModelCard[]; refusal: string | null }> =>
    searchModels({
      query: String(raw?.query ?? ''),
      limit: typeof raw?.limit === 'number' ? raw.limit : 20,
      client: createHubClient({ token: await readHubToken() }),
    }),
  );
  ipcMain.handle(MODEL_TEST_CHECK, async (_event, raw: { request?: unknown; compareWith?: unknown }): Promise<ModelTestCheck> =>
    tests.check(parseRequest(raw?.request), typeof raw?.compareWith === 'string' && raw.compareWith !== '' ? raw.compareWith : null),
  );
  ipcMain.handle(MODEL_TEST_START, async (_event, raw: { request?: unknown; compareWith?: unknown; project?: unknown }): Promise<ModelTestRecord> =>
    guardedStart(
      tests,
      parseRequest(raw?.request),
      typeof raw?.compareWith === 'string' && raw.compareWith !== '' ? raw.compareWith : null,
      projectFolder(raw?.project),
    ),
  );
  ipcMain.handle(MODEL_TEST_LIST, async (): Promise<ModelTestRecord[]> => {
    const own = await tests.list();
    const team = await readTeamFolder(deps.userData);
    return team === null ? own : mergeWithTeam(own, await teamResults(team));
  });
  ipcMain.handle(TEAM_FOLDER, async (event, raw: { pick?: unknown; clear?: unknown } | undefined): Promise<{ folder: string | null }> => {
    if (raw?.clear === true) {
      await setTeamFolder(deps.userData, null);
      return { folder: null };
    }
    if (raw?.pick === true) return { folder: (await pickTeamFolder(event.sender)) ?? (await readTeamFolder(deps.userData)) };
    return { folder: await readTeamFolder(deps.userData) };
  });
  ipcMain.handle(MODEL_TEST_PPI, async (_event, raw: { real?: unknown; sim?: unknown } | undefined): Promise<{ line: string; sentence: string }> => {
    const real = await record(raw?.real);
    const sim = await record(raw?.sim);
    if (!real.request.benchmark.startsWith('real:')) throw new Error('Choose a real-robot run to tighten.');
    if (real.folder === null || sim.folder === null || real.state !== 'done' || sim.state !== 'done') throw new Error('Both runs need to have finished.');
    const answer = await realFromSimulation(sim.folder, real.folder);
    return { line: `${answer.line} with simulation`, sentence: answer.sentence };
  });
  ipcMain.handle(MODEL_TEST_AGREEMENT, async (): Promise<{ line: string; sentence: string; checkpoints: number } | null> => {
    const own = await tests.list();
    const team = await readTeamFolder(deps.userData);
    return agreementFromRuns(team === null ? own : mergeWithTeam(own, await teamResults(team)));
  });
  ipcMain.handle(MODEL_TEST_REAL_LIVE, async (_event, raw: { trials?: unknown; against?: unknown } | undefined): Promise<LiveReading> => {
    const trials = (Array.isArray(raw?.trials) ? (raw!.trials as Record<string, unknown>[]) : []).slice(0, 5000).map((trial) => ({
      task: String(trial['task'] ?? 'task').slice(0, 100),
      seed: Number(trial['seed']),
      success: trial['success'] === true ? true : trial['success'] === false ? false : null,
    }));
    const against = typeof raw?.against === 'string' && raw.against !== '' ? await record(raw.against) : null;
    if (against !== null && (against.state !== 'done' || against.folder === null)) throw new Error('The earlier run has not finished.');
    return liveReal(trials, against === null ? null : { folder: against.folder!, modelId: against.request.modelId });
  });
  ipcMain.handle(MODEL_TEST_REPORT, async (_event, raw: { id?: unknown; against?: unknown } | undefined): Promise<{ markdown: string; file: string; htmlFile: string }> => {
    const run = await record(raw?.id);
    const against = typeof raw?.against === 'string' && raw.against !== '' && raw.against !== raw?.id ? await record(raw.against) : null;
    const markdown = await reportMarkdown(run, against);
    const html = await reportStandaloneHtml(run, against);
    if (run.folder === null) throw new Error('Only a finished test has a report.');
    const into = reportInto(run, deps.userData);
    const neutral = reportIsReadOnly(run);
    await mkdir(into, { recursive: true });
    const file = path.join(into, neutral ? `${run.id}.md` : 'kepler-report.md');
    const htmlFile = path.join(into, neutral ? `${run.id}.html` : 'kepler-report.html');
    await writeFile(file, markdown);
    await writeFile(htmlFile, html);
    return { markdown, file, htmlFile };
  });
  ipcMain.handle(MODEL_TEST_EXPORT_HTML, async (_event, raw: { id?: unknown; against?: unknown } | undefined): Promise<{ file: string; sentence: string }> => {
    const run = await record(raw?.id);
    const against = typeof raw?.against === 'string' && raw.against !== '' && raw.against !== raw?.id ? await record(raw.against) : null;
    if (run.folder === null) throw new Error('Only a finished test has a report.');
    const html = await reportStandaloneHtml(run, against);
    const into = reportInto(run, deps.userData);
    await mkdir(into, { recursive: true });
    const file = path.join(into, reportIsReadOnly(run) ? `${run.id}.html` : 'kepler-report.html');
    await writeFile(file, html);
    const { shell } = await import('electron');
    shell.showItemInFolder(file);
    return { file, sentence: `Exported a standalone HTML report to ${file}; it opens on its own, without Kepler.` };
  });
  ipcMain.handle(MODEL_TEST_SHARE, async (event, raw: { id?: unknown } | undefined): Promise<{ line: string; sentence: string; folder: string } | null> => {
    const run = await record(raw?.id);
    if (isExample(run.id)) throw new Error("This is Kepler's example; share a test of your own.");
    if ('shared' in run) throw new Error('This result is already in the team folder.');
    const team = (await readTeamFolder(deps.userData)) ?? (await pickTeamFolder(event.sender));
    if (team === null) return null;
    const by = userInfo().username.replace(/[^\w .@-]/g, '').slice(0, 64) || 'a teammate';
    const shared = await shareResult(run, team, by);
    return { line: `Shared with ${path.basename(team)}`, sentence: `Copied this result, without its videos, to ${shared.folder}; teammates who use the same folder see it in Evaluate.`, folder: shared.folder ?? team };
  });
  ipcMain.handle(MODEL_TEST_REAL, async (_event, raw: Record<string, unknown> | undefined): Promise<ModelTestRecord> => {
    const trials = Array.isArray(raw?.['trials']) ? (raw!['trials'] as Record<string, unknown>[]) : [];
    return tests.recordReal({
      modelName: String(raw?.['modelName'] ?? '').trim(),
      taskSet: String(raw?.['taskSet'] ?? '').trim(),
      seed: Number(raw?.['seed'] ?? 0),
      trials: trials.slice(0, 5000).map((trial) => ({
        task: String(trial['task'] ?? 'task').slice(0, 100),
        seed: Number(trial['seed']),
        success: trial['success'] === true ? true : trial['success'] === false ? false : null,
        mode: typeof trial['mode'] === 'string' ? trial['mode'].slice(0, 40) : null,
      })),
      ...(projectFolder(raw?.['project']) === undefined ? {} : { outputRoot: projectFolder(raw?.['project'])! }),
    });
  });
  ipcMain.handle(MODEL_TEST_IMPORT, async (event, raw: { project?: unknown; folder?: unknown } | undefined): Promise<ModelTestRecord | null> => {
    /** A folder named by a caller (the capture harness) is used as given; otherwise the person picks one. */
    const named = typeof raw?.folder === 'string' && path.isAbsolute(raw.folder) ? raw.folder : undefined;
    let file = named;
    if (file === undefined) {
      const { dialog, BrowserWindow } = await import('electron');
      const parent = BrowserWindow.fromWebContents(event.sender);
      /** One picker for all: a finished Kepler run, an Inspect Robots log, an Isaac Lab-Arena experiment, or rows. */
      const options = {
        title: 'Import results: a finished Kepler run folder, kepler_rows.jsonl from any eval, an Isaac Lab-Arena experiment, or an Inspect Robots log',
        properties: ['openFile', 'openDirectory'] as ('openFile' | 'openDirectory')[],
        filters: [{ name: 'Evaluation results', extensions: ['json', 'jsonl'] }],
      };
      const picked = await (parent === null ? dialog.showOpenDialog(options) : dialog.showOpenDialog(parent, options));
      file = picked.canceled ? undefined : picked.filePaths[0];
    }
    if (file === undefined) return null;
    return importAny(tests, file, { outputRoot: projectFolder(raw?.project) });
  });
  ipcMain.handle(MODEL_TEST_EXAMPLES, (): Promise<ModelTestRecord[]> => readExamples(deps.simRoot));
  ipcMain.handle(SAMPLE_DATASET, async (): Promise<{ path: string; sentence: string }> => {
    const sample = path.join(deps.simRoot, 'examples', 'datasets', 'sample-pusht');
    if (!statSync(sample, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error('This build has no bundled sample; open a folder instead.');
    }
    return {
      path: sample,
      sentence: 'Opened the bundled PushT sample: 206 episodes with a camera, ranked for quality on the Data station; Inspect plays an episode. No download and no GPU.',
    };
  });
  ipcMain.handle(EXAMPLE_DATASETS, async (): Promise<{ name: string; path: string }[]> => {
    const base = path.join(deps.simRoot, 'examples', 'datasets');
    const names = await readdir(base).catch(() => [] as string[]);
    return names.filter((name) => !name.startsWith('.')).sort().map((name) => ({ name, path: path.join(base, name) }));
  });
  ipcMain.handle(MODEL_TEST_CANCEL, (_event, raw: { id?: unknown }): Promise<ModelTestRecord> => tests.cancel(String(raw?.id ?? '')));
  ipcMain.handle(MODEL_TEST_RETRY, (_event, raw: { id?: unknown }): Promise<ModelTestRecord> => tests.retry(String(raw?.id ?? '')));
  ipcMain.handle(MODEL_TEST_SCORE, async (_event, raw: { id?: unknown; label?: unknown }): Promise<ModelTestScoreView> =>
    scoreView(await record(raw?.id), raw?.label === 'b' ? 'b' : 'a'),
  );
  ipcMain.handle(MODEL_TEST_COMPARE, async (_event, raw: { first?: unknown; second?: unknown }): Promise<Comparison> => {
    const first = await record(raw?.first);
    const second = raw?.second === undefined || raw.second === raw.first ? first : await record(raw.second);
    if (first.folder === null || second.folder === null) throw new Error('Both tests need to have finished to be compared.');
    return first === second ? compareModelTests({ folder: first.folder, label: 'a' }, { folder: first.folder, label: 'b' }) : compareModelTests({ folder: first.folder }, { folder: second.folder });
  });

  /**
   * Sign a finished, verified test. The machine asks for a person first (Touch ID or the password
   * dialog), exactly as an experiment's claim does; an unverified pair is refused by the signer.
   */
  ipcMain.handle(MODEL_TEST_SIGN, async (_event, raw: { id?: unknown; label?: unknown }): Promise<SignedModelTest> => {
    const run = await record(raw?.id);
    if (isExample(run.id)) throw new Error("This is Kepler's example; it ships already signed. Sign your own tests.");
    if (run.state !== 'done' || run.folder === null) throw new Error('Only a finished test can be signed.');
    if (!run.verified) {
      return signModelTest({ folder: run.folder, verified: false, key: (await signingKey()).key, human: { present: false, how: 'not asked' }, verifier: null });
    }
    const presence = await requestHuman({ what: `Kepler is about to sign ${run.request.modelId}'s test result` });
    return signModelTest({
      folder: run.folder,
      label: raw?.label === 'b' ? 'b' : 'a',
      verified: run.verified,
      key: (await signingKey()).key,
      human: { present: presence.present, how: presence.how },
      verifier: findVerifier(),
    });
  });

  ipcMain.handle(MODEL_TEST_SWEEP, async (_event, raw: { id?: unknown }): Promise<SweepView | null> => {
    const run = await record(raw?.id);
    return run.state === 'done' && run.folder !== null ? sweepView(run.folder) : null;
  });
  ipcMain.handle(MODEL_TEST_FINETUNE, async (_event, raw: { request?: unknown; train?: unknown; project?: unknown }): Promise<ModelTestRecord> =>
    guardedStart(tests, parseRequest(raw?.request), null, projectFolder(raw?.project), parseTrain(raw?.train)),
  );

  /** Keep open runs moving without the page; errors stay in each run's own line. */
  if (timer === null) {
    void tests.resumeAll().catch(() => undefined);
    timer = setInterval(() => void tests.resumeAll().catch(() => undefined), 60_000);
    timer.unref();
  }
}

/** A fine-tune as the page or the agent sent it; the builder checks every field again. */
export function parseTrain(raw: unknown): FineTuneSpec {
  const value = (raw ?? {}) as Record<string, unknown>;
  const episodes = Array.isArray(value['episodes']) ? value['episodes'].map(Number) : null;
  return {
    dataset: String(value['dataset'] ?? '').trim(),
    episodes: episodes === null || episodes.length === 0 ? null : episodes,
    steps: value['steps'] === undefined ? 2000 : Number(value['steps']),
    batchSize: value['batchSize'] === undefined ? 8 : Number(value['batchSize']),
    ...(value['checkpointsEvery'] === undefined || value['checkpointsEvery'] === null ? {} : { checkpointsEvery: Number(value['checkpointsEvery']) }),
  };
}

/** The default episodes per task: 50 for a one-task benchmark, 5 per task for a ten-task suite. */
export function defaultEpisodes(benchmark: BenchmarkId): number {
  const found = benchmarkById(benchmark);
  return found !== null && found.tasks > 1 ? 5 : 50;
}

export function modelTestTools(deps: ModelTestIpcDeps): readonly AgentTool[] {
  return [
    tool({
      name: 'test_model',
      description:
        'Test a robot policy on a simulation benchmark and optionally compare it with a second model on the same seeds. The model is a LeRobot policy on the Hugging Face Hub, a checkpoint folder on this machine, or a model the team serves (served:openpi:ws://host:port or served:gr00t:tcp://host:port); the benchmark is pusht, libero-spatial, libero-object, libero-goal, libero-10, a gymnasium env (gym:package/EnvId-v0) or an EnvHub simulator. It runs on a free Kaggle T4, or on the team\'s own machine or Slurm cluster with host. Kepler checks the model fits the benchmark first and refuses in one sentence when it does not; it starts a private Kaggle job and returns the run id and its state. A result is ready when model_test_status says done. Models not on Kepler\'s verified list are scored as unverified and cannot be signed.',
      channel: MODEL_TEST_START,
      surface: 'the Test a model sheet on the Evaluate station',
      properties: {
        model: { type: 'string', description: 'the Hub model id, such as lerobot/smolvla_libero, or the absolute path of a checkpoint folder on this machine (then give host, since Kaggle cannot see local files)' },
        benchmark: { type: 'string', description: 'pusht, libero-spatial, libero-object, libero-goal or libero-10' },
        episodes: { type: 'number', description: 'episodes per task; omit for 50 on pusht and 5 per task on LIBERO' },
        compare_with: { type: 'string', description: 'a second Hub model id to compare on the same episodes; omit for one model' },
        host: { type: 'string', description: "an SSH host (alias from ~/.ssh/config or user@name) to run on the person's own machine instead of Kaggle; omit for Kaggle" },
        slurm: { type: 'string', description: "with host, a cluster login node: submit through Slurm as 'partition [gpus] [time] [account]', such as 'gpu 1 4:00:00'; omit to run directly on the host" },
      },
      required: ['model', 'benchmark'],
      call: async (args, context) => {
        const benchmark = stringArg(args, 'benchmark') as BenchmarkId;
        const host = stringArg(args, 'host');
        const request = parseRequest({
          modelId: stringArg(args, 'model'),
          benchmark,
          episodes: typeof args['episodes'] === 'number' ? args['episodes'] : defaultEpisodes(benchmark),
          runner: host === '' ? 'kaggle' : 'ssh',
          ...(host === '' ? {} : { host }),
          ...(stringArg(args, 'slurm') === '' ? {} : { slurm: slurmFromWords(stringArg(args, 'slurm')) }),
        });
        const compare = stringArg(args, 'compare_with');
        const run = await guardedStart(modelTests(deps), request, compare === '' ? null : compare, projectFolder(context.root));
        return { id: run.id, state: run.state, line: run.line, sentence: run.sentence, folder: run.folder };
      },
      unexpected: (detail) => `the model test could not start (${detail}); nothing was sent to Kaggle`,
    }),
    tool({
      name: 'fine_tune_and_test',
      description:
        'Fine-tune a LeRobot policy from the Hub on a few demonstrations from a Hub dataset with LeRobot\'s own trainer on a free Kaggle T4, then test the base and the fine-tuned model on the same benchmark episodes, stopping early when the difference is clear. Returns the run id; read the result with model_test_status. Use a few episodes (for example 5 to 50) and a few thousand steps.',
      channel: MODEL_TEST_FINETUNE,
      surface: 'the Fine-tune sheet on the Train station',
      properties: {
        model: { type: 'string', description: 'the base Hub model id, such as lerobot/smolvla_base' },
        dataset: { type: 'string', description: 'the Hub dataset with the demonstrations, such as lerobot/libero' },
        benchmark: { type: 'string', description: 'pusht, libero-spatial, libero-object, libero-goal or libero-10' },
        episodes: { type: 'string', description: 'demonstration episodes to train on, comma separated, such as 0,1,2,3,4; omit for all' },
        steps: { type: 'number', description: 'training steps; omit for 2000' },
      },
      required: ['model', 'dataset', 'benchmark'],
      call: async (args, context) => {
        const benchmark = stringArg(args, 'benchmark') as BenchmarkId;
        const request = parseRequest({ modelId: stringArg(args, 'model'), benchmark, episodes: defaultEpisodes(benchmark), runner: 'kaggle' });
        const listed = stringArg(args, 'episodes');
        const train = parseTrain({
          dataset: stringArg(args, 'dataset'),
          episodes: listed === '' ? null : listed.split(',').map((part) => Number(part.trim())),
          ...(typeof args['steps'] === 'number' ? { steps: args['steps'] } : {}),
        });
        const run = await guardedStart(modelTests(deps), request, null, projectFolder(context.root), train);
        return { id: run.id, state: run.state, line: run.line, sentence: run.sentence };
      },
      unexpected: (detail) => `the fine-tune could not start (${detail}); nothing was sent to Kaggle`,
    }),
    tool({
      name: 'model_test_status',
      description:
        "Read a model test's state; when it is done, its score with the 95% interval, the simulator faults separated, and (for a comparison) the paired verdict. Use the id test_model returned, or omit it for the most recent test.",
      channel: MODEL_TEST_LIST,
      surface: 'the model-test result on the Evaluate station',
      properties: { id: { type: 'string', description: 'the run id test_model returned; omit for the most recent' } },
      call: async (args) => {
        const tests = modelTests(deps);
        const id = stringArg(args, 'id');
        const run = id === '' ? ((await tests.list())[0] ?? null) : await tests.get(id);
        if (run === null) return { sentence: 'There is no model test yet.' };
        const current = FINAL_STATES.includes(run.state) ? run : await tests.poll(run.id);
        if (current.state !== 'done') return { id: current.id, state: current.state, line: current.line, sentence: current.sentence };
        const first = await scoreView(current, 'a');
        if (current.compareWith === null) {
          return { id: current.id, state: 'done', score: first.score.sentence, faults: first.faults.sentence, verified: current.verified };
        }
        const comparison = await compareModelTests({ folder: current.folder!, label: 'a' }, { folder: current.folder!, label: 'b' });
        return { id: current.id, state: 'done', verdict: comparison.sentence, score: first.score.sentence, verified: current.verified };
      },
      unexpected: (detail) => `could not read the model test (${detail})`,
    }),
    tool({
      name: 'import_results',
      description:
        "Import results any evaluation already wrote, so Kepler scores them with honest intervals and can compare runs episode by episode: a folder or file of kepler_rows.jsonl (one JSON object per episode with task, episode, seed, success, from any framework or simulator), an Isaac Lab-Arena experiment folder (its episode_results*.jsonl), or an Inspect Robots log (.json). Returns the run id; compare two with model_test_report's against.",
      channel: MODEL_TEST_IMPORT,
      surface: 'Import results… on the Evaluate station',
      properties: {
        path: { type: 'string', description: 'the results folder or file, absolute or relative to the project' },
        model: { type: 'string', description: 'the checkpoint or model these results are for; defaults to the folder name' },
        eval_name: { type: 'string', description: 'for kepler_rows.jsonl: the eval these rows come from, so runs of the same eval compare; default rows' },
      },
      required: ['path'],
      call: async (args, context) => {
        const given = stringArg(args, 'path');
        const target = path.isAbsolute(given) ? given : path.resolve(context.root ?? process.cwd(), given);
        const model = stringArg(args, 'model');
        const evalName = stringArg(args, 'eval_name');
        const run = await importAny(modelTests(deps), target, {
          outputRoot: projectFolder(context.root),
          ...(model === '' ? {} : { model }),
          ...(evalName === '' ? {} : { evalName }),
        });
        const score = await scoreRun(run.folder!);
        return { id: run.id, line: run.line, sentence: run.sentence, score: score.sentence };
      },
      unexpected: (detail) => `could not import those results (${detail})`,
    }),
    tool({
      name: 'sim_to_real',
      description:
        "How simulation relates to the real robot, from runs already finished. With real and sim: the real-robot success rate tightened by a simulation run on the same starts (prediction-powered inference; unbiased however wrong the simulator is). With neither: whether simulation ranks the team's checkpoints the way the robot does (Kendall's tau over checkpoints with both a real and a simulation run under the same model name).",
      channel: MODEL_TEST_AGREEMENT,
      surface: 'With simulation… on a real-robot result, and the line above Model tests',
      properties: {
        real: { type: 'string', description: 'a finished real-robot run id (Real robot… or recordReal)' },
        sim: { type: 'string', description: 'a finished simulation run id on the same tasks and seeds' },
      },
      call: async (args) => {
        const tests = modelTests(deps);
        const realId = stringArg(args, 'real');
        const simId = stringArg(args, 'sim');
        if (realId !== '' || simId !== '') {
          const real = await tests.get(realId);
          const sim = await tests.get(simId);
          if (real === null || sim === null || real.folder === null || sim.folder === null) return { sentence: 'Give a finished real-robot run and a finished simulation run.' };
          const answer = await realFromSimulation(sim.folder, real.folder);
          return { line: answer.line, sentence: answer.sentence };
        }
        const agreement = await agreementFromRuns(await tests.list());
        return agreement ?? { sentence: 'Fewer than two checkpoints have both a real-robot run and a simulation run under the same model name.' };
      },
      unexpected: (detail) => `could not relate simulation to the robot (${detail})`,
    }),
    tool({
      name: 'model_test_report',
      description:
        'A finished model test as Markdown for a pull request or a chat thread: the verdict, each model with its 95% interval, the paired difference, per-task counts and how to check it. Give against to compare two single runs on the same starts.',
      channel: MODEL_TEST_REPORT,
      surface: 'Copy report on the Evaluate station',
      properties: {
        id: { type: 'string', description: 'the run id; omit for the most recent finished test' },
        against: { type: 'string', description: 'another finished run id to compare against on the same starts; omit for one run or a comparison run' },
      },
      call: async (args) => {
        const tests = modelTests(deps);
        const id = stringArg(args, 'id');
        const run = id === '' ? ((await tests.list()).find((one) => one.state === 'done') ?? null) : await tests.get(id);
        if (run === null) return { sentence: 'There is no finished model test yet.' };
        const otherId = stringArg(args, 'against');
        const other = otherId === '' ? null : await tests.get(otherId);
        if (otherId !== '' && other === null) return { sentence: `There is no model test ${otherId}.` };
        return { id: run.id, markdown: await reportMarkdown(run, other) };
      },
      unexpected: (detail) => `could not write the report (${detail})`,
    }),
  ];
}
