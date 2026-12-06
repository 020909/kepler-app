/**
 * Model tests on a free Kaggle T4 (K31 Task 1.3).
 *
 *   start ──► checking ──► queued ──► running ──► collecting ──► done
 *                │            │          │             │
 *                └─ refused   └─ failed  └─ failed     └─ failed (a file missing or changed)
 *   cancel from queued or running ──► cancelled (Kaggle has no delete; the job may run on)
 *
 * Every run is written to `<userData>/model-tests.json` the moment its state changes, so a closed
 * app resumes polling on launch from the record rather than forgetting a job that is spending the
 * week's quota. The GPU session goes in the same attempt book the app counts the week from.
 *
 * What lands is a LeRobot-style folder, `<project>/outputs/eval/<date>/<time>_kepler-<run>/`, with
 * every file the job declared verified against its size and sha256 before the run is called done.
 */
import { FAILURE_MODE } from '../../shared/failures.ts';
import { writeFailures } from './failures.ts';
import { writeRowsFolder } from '../import/rows.ts';
import { arenaBenchmark, arenaSentence, writeArenaFolder } from '../import/isaac-arena.ts';
import type { SlurmOptions } from '../../shared/slurm.ts';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile, symlink } from 'node:fs/promises';
import path from 'node:path';
import type { AttemptBook } from '../attempts/index.ts';
import { readQuota } from '../quota/index.ts';
import { collectArtefact } from '../remote/collect.ts';
import { readModelTestFolder, scoreRun } from './score.ts';
import { checkCompat } from './compat.ts';
import { buildEvalKernel, type FineTuneSpec, type KernelModel, type KernelSources } from './kernel.ts';
import { formatHours } from '../../shared/quota.ts';
import type { RemoteDriver, RemoteReport } from '../../shared/remote.ts';
import {
  benchmarkById,
  estimateGpuMinutes,
  FINAL_STATES,
  requestRefusal,
  type Compatibility,
  type ModelInspection,
  type ModelTestRequest,
  type ModelTestRun,
  type ModelTestState,
  isVerified,
  isLocalCheckpoint,
  isServedModel,
  SERVED_ID,
  type PolicyConfig,
  type BenchmarkId,
} from '../../shared/model-test.ts';

/**
 * K31: a served model has no weights for Kepler to read. The job asks the server, which reports
 * its own metadata; the run is pinned by that metadata's digest, written by the driver.
 */
function servedInspection(id: string): ModelInspection {
  return { id, revision: 'served', gated: false, private: false, licence: null, downloads: 0, policyType: 'served', inputs: [], outputs: [], weightBytes: 0, configProblem: null };
}

function servedSpec(id: string, config: PolicyConfig | undefined): { protocol: 'openpi' | 'gr00t'; url: string } & PolicyConfig {
  const match = SERVED_ID.exec(id)!;
  return { protocol: match[1] as 'openpi' | 'gr00t', url: match[2]!, ...(config ?? {}) };
}
import { checkpointFolder, inspectLocalCheckpoint } from './local-checkpoint.ts';
import { importSentence, writeInspectFolder } from '../import/inspect-robots.ts';
import { COMMAND_BENCHMARK, runCommandEval, type CommandEval } from '../watch/command-eval.ts';
import { localLerobotSupport } from '../../shared/environment.ts';

/**
 * K31: how long a Kaggle job has waited for a T4, in the words a person needs. A wait of hours is
 * not an error Kaggle reports: the queue simply holds the job. After half an hour the sentence says
 * the two likely reasons (T4s busy, or the account's weekly GPU quota spent in notebooks Kepler
 * cannot see) and what else can run it, rather than "waiting" forever.
 */
export function queuedFor(startedAt: string, now: Date): { readonly line: string; readonly sentence: string } {
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(startedAt).getTime()) / 60_000));
  const span = minutes < 60 ? `${String(minutes)} min` : `${String(Math.floor(minutes / 60))} h ${String(minutes % 60)} min`;
  if (minutes < 30) {
    return { line: `Waiting for a Kaggle GPU · ${span}`, sentence: `Kaggle accepted the job ${span} ago; it starts when a free T4 is available, usually within minutes.` };
  }
  return {
    line: `Waiting for a Kaggle GPU · ${span}`,
    sentence:
      `Kaggle has held this job for ${span} without starting it. Kaggle reports no error for this: either its free T4s are busy, or this account's weekly GPU quota was spent in notebooks outside Kepler, which Kepler cannot see (check kaggle.com, Settings). ` +
      'It will start on its own if a T4 frees up; to run it now, cancel it and choose Your machine (SSH or Slurm) or This Mac.',
  };
}

/** A run as the store keeps it: what the screen shows, plus how to find the job again. */
export interface ModelTestRecord extends ModelTestRun {
  /** The model compared against the first, when this is a comparison. */
  readonly compareWith: string | null;
  /** Whether every model ran on Kepler's verified list (D4); an unverified run cannot be signed. */
  readonly verified: boolean;
  readonly kaggle: { readonly slug: string; readonly foreignId: string | null; readonly attemptId: string } | null;
  /** The request with its commits resolved, which is what the job was actually told. */
  readonly revisions: readonly string[];
}

/**
 * A run recorded before its pair joined the verified list is verified now: the list is checked at
 * every read, by the commits the job actually ran.
 */
export function reverified(run: ModelTestRecord): ModelTestRecord {
  if (run.verified) return run;
  const models = [run.request.modelId, ...(run.compareWith === null ? [] : [run.compareWith])];
  const now = models.length === run.revisions.length && models.every((model, index) => isVerified(model, run.revisions[index] ?? null, run.request.benchmark));
  return now ? { ...run, verified: true } : run;
}

export interface ModelTestDeps {
  readonly storeFile: string;
  readonly book: AttemptBook;
  /** The Kaggle account name the job's slug lives under. */
  readonly username: () => Promise<string>;
  /** A driver for one job; `kernelText` is absent when only polling a job already pushed. */
  readonly driverFor: (slug: string, kernelText?: string) => RemoteDriver;
  /** K31: a machine of your own over SSH; absent means this build offers no SSH runner. */
  readonly sshDriverFor?: (host: string, kernelText?: string, uploads?: readonly { label: string; folder: string }[], slurm?: SlurmOptions | null) => RemoteDriver;
  readonly inspect: (id: string, revision: string | null) => Promise<ModelInspection>;
  readonly sources: () => Promise<KernelSources>;
  /** Where results land: the open project's folder, or Kepler's own when none is open. */
  readonly outputRoot: () => string;
  readonly now?: () => Date;
  /**
   * Running on this machine (Task 1.4): its platform, an interpreter with LeRobot 0.7.0 (built the
   * first time, with the extras the test needs), and a way to run the job's file with it.
   */
  readonly local?: {
    readonly platform: string;
    readonly prepare: (extras: readonly string[]) => Promise<string>;
    readonly run: (python: string, kernelFile: string, env: Readonly<Record<string, string>>) => Promise<number>;
  };
}

/** What `check` answers before anything is spent: each model read, each judged against the benchmark. */
export interface ModelTestCheck {
  readonly models: readonly ModelInspection[];
  readonly compat: readonly Compatibility[];
  /** GPU minutes the run would hold, or null when the benchmark has not been timed. */
  readonly gpuMinutes: number | null;
  /** The line under Run: minutes and what the week has left, by Kepler's count. */
  readonly budgetLine: string;
  /** Whether "This Mac" can run it, with the sentence the disabled option shows on hover. */
  readonly local: { readonly ok: true } | { readonly ok: false; readonly line: string; readonly sentence: string };
}

const pad = (value: number): string => String(value).padStart(2, '0');

function stamp(date: Date): { day: string; time: string } {
  return {
    day: `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`,
  };
}

/** The key two identical requests share, so a second click returns the run the first one started. */
export function requestKey(request: ModelTestRequest, compareWith: string | null): string {
  return [request.modelId, request.revision ?? 'head', compareWith ?? '', request.benchmark, request.episodes, request.seed, request.runner].join('|');
}

export class KaggleModelTests {
  private readonly deps: ModelTestDeps;
  private readonly now: () => Date;
  /** Polls in flight per run, so two timers never collect the same job twice. */
  private readonly busy = new Map<string, Promise<ModelTestRecord>>();

  constructor(deps: ModelTestDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => new Date());
  }

  // The store ------------------------------------------------------------------------------------

  async list(): Promise<ModelTestRecord[]> {
    const text = await readFile(this.deps.storeFile, 'utf8').catch(() => null);
    if (text === null) return [];
    try {
      const parsed = JSON.parse(text) as { runs?: ModelTestRecord[] };
      return Array.isArray(parsed.runs) ? parsed.runs.map(reverified) : [];
    } catch {
      /** Read once more: another process may have been replacing it. Then a store that does not parse is kept aside, never overwritten blind. */
      const again = await readFile(this.deps.storeFile, 'utf8').catch(() => null);
      try {
        const parsed = JSON.parse(again ?? '') as { runs?: ModelTestRecord[] };
        if (Array.isArray(parsed.runs)) return parsed.runs;
      } catch {
        /* falls through */
      }
      await rename(this.deps.storeFile, `${this.deps.storeFile}.unreadable-${String(Date.now())}`).catch(() => undefined);
      return [];
    }
  }

  async get(id: string): Promise<ModelTestRecord | null> {
    return (await this.list()).find((run) => run.id === id) ?? null;
  }

  /** Writes one at a time: two polls finishing together must not interleave a read-modify-write. */
  #writing: Promise<unknown> = Promise.resolve();

  private put(run: ModelTestRecord): Promise<ModelTestRecord> {
    const next = this.#writing.then(() => this.#put(run));
    this.#writing = next.catch(() => undefined);
    return next;
  }

  async #put(run: ModelTestRecord): Promise<ModelTestRecord> {
    const runs = (await this.list()).filter((entry) => entry.id !== run.id);
    runs.unshift(run);
    await mkdir(path.dirname(this.deps.storeFile), { recursive: true });
    const partial = `${this.deps.storeFile}.${String(process.pid)}.${String(Date.now())}.part`;
    await writeFile(partial, `${JSON.stringify({ version: 1, runs }, null, 2)}\n`);
    await rename(partial, this.deps.storeFile);
    return run;
  }

  private async update(run: ModelTestRecord, change: Partial<ModelTestRecord>): Promise<ModelTestRecord> {
    const next = { ...run, ...change };
    const final = FINAL_STATES.includes(next.state);
    return this.put({ ...next, finishedAt: final ? (next.finishedAt ?? this.now().toISOString()) : null });
  }

  // Before anything is spent ---------------------------------------------------------------------

  async check(request: ModelTestRequest, compareWith: string | null = null): Promise<ModelTestCheck> {
    const benchmark = benchmarkById(request.benchmark);
    if (benchmark === null) throw new Error(`Kepler has no benchmark called "${request.benchmark}"`);
    const ids = compareWith === null ? [request.modelId] : [request.modelId, compareWith];
    /** K31: a checkpoint on this machine is read from its folder; a Hub id from the Hub. */
    const models = await Promise.all(
      ids.map((id, index) =>
        isServedModel(id)
          ? Promise.resolve(servedInspection(id))
          : isLocalCheckpoint(id)
            ? inspectLocalCheckpoint(id)
            : this.deps.inspect(id, index === 0 ? request.revision : null),
      ),
    );
    const compat = models.map((model) => checkCompat(model, benchmark, request.runner));
    const gpuMinutes = estimateGpuMinutes(benchmark, request.episodes, ids.length);
    const quota = readQuota(this.deps.book, this.now());
    const left = `${formatHours(quota.remainingHours)} h left this week by Kepler's count`;
    const budgetLine =
      gpuMinutes === null ? `GPU time not measured yet for ${benchmark.title} · ${left}` : `About ${String(gpuMinutes)} GPU minutes · ${left}`;
    /** K31: served models need no PyTorch here, so this machine can always run their simulator. */
    const local = ids.every((id) => isServedModel(id)) ? ({ ok: true } as const) : localLerobotSupport(this.deps.local?.platform ?? `${process.platform}-${process.arch}`);
    return { models, compat, gpuMinutes, budgetLine, local };
  }

  // Start ----------------------------------------------------------------------------------------

  /** `outputRoot` overrides where results land, for a start that names the open project. */
  async start(request: ModelTestRequest, compareWith: string | null = null, outputRoot?: string, train?: FineTuneSpec): Promise<ModelTestRecord> {
    const refusedFor = requestRefusal(request);
    if (refusedFor !== null) throw new Error(refusedFor);
    /** K31: a served model needs no PyTorch here, so even a machine LeRobot can't run on can test it. */
    const servedOnly = isServedModel(request.modelId) && (compareWith === null || isServedModel(compareWith));
    if (request.runner === 'local' && !servedOnly) {
      const support = localLerobotSupport(this.deps.local?.platform ?? `${process.platform}-${process.arch}`);
      if (!support.ok) throw new Error(support.sentence);
      if (this.deps.local === undefined) throw new Error('This build has no local runner; use Kaggle.');
    }
    if (request.runner === 'local' && this.deps.local === undefined) throw new Error('This build has no local runner; use Kaggle.');
    /** M3: a fine-tune is the base against itself fine-tuned, named so in the list. */
    if (train !== undefined) compareWith = `${request.modelId.split('/').pop() ?? request.modelId} fine-tuned on ${train.dataset}`;
    const key = requestKey(request, compareWith);
    const open = (await this.list()).find(
      (run) => !FINAL_STATES.includes(run.state) && requestKey(run.request, run.compareWith) === key,
    );
    if (open !== undefined) return open;

    const now = this.now();
    const { day, time } = stamp(now);
    const id = `mt-${day.replaceAll('-', '')}-${time.replaceAll('-', '')}-${createHash('sha256').update(key + now.toISOString()).digest('hex').slice(0, 6)}`;
    const folder = path.join(outputRoot ?? this.deps.outputRoot(), 'outputs', 'eval', day, `${time}_kepler-${id}`);
    let run: ModelTestRecord = await this.put({
      id,
      request,
      compareWith,
      state: 'checking',
      folder,
      startedAt: now.toISOString(),
      finishedAt: null,
      line: 'Checking the model',
      sentence: `Reading ${request.modelId} from the Hugging Face Hub and checking it fits the benchmark.`,
      verified: false,
      kaggle: null,
      revisions: [],
    });

    let check: ModelTestCheck;
    try {
      check = await this.check(request, train !== undefined ? null : compareWith);
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error);
      return this.update(run, { state: 'refused', line: "Couldn't read the model", sentence: `${said}.` });
    }
    const refusal = check.compat.find((answer) => !answer.ok);
    if (refusal !== undefined) return this.update(run, { state: 'refused', line: refusal.line, sentence: refusal.sentence });

    const quota = readQuota(this.deps.book, now);
    /** Launch: a checkpoint sweep tests the base plus every saved checkpoint, so its time scales with them. */
    const tested = train?.checkpointsEvery ? Math.floor(train.steps / train.checkpointsEvery) + 1 : 1;
    const minutes = (check.gpuMinutes ?? quota.hoursPerRun * 60) * tested;
    if (request.runner === 'kaggle' && quota.remainingHours * 60 < minutes) {
      return this.update(run, {
        state: 'refused',
        line: 'Not enough Kaggle time this week',
        sentence: `This test needs about ${String(Math.ceil(minutes))} GPU minutes and Kepler counts ${formatHours(quota.remainingHours)} h left until ${quota.resetsAt.slice(0, 10)}.`,
      });
    }

    const benchmark = benchmarkById(request.benchmark)!;
    const models: KernelModel[] = check.models.map((model, index) => {
      const answer = check.compat[index]!;
      return {
        label: index === 0 ? 'a' : 'b',
        id: model.id,
        revision: model.revision,
        renameMap: answer.ok ? answer.renameMap : {},
        ...(isLocalCheckpoint(model.id) ? { local: true } : {}),
        ...(isServedModel(model.id) ? { served: servedSpec(model.id, request.policyConfig) } : {}),
      };
    });
    const extras = [...new Set(check.compat.flatMap((answer) => (answer.ok ? answer.extras : [])))];
    const verified = check.compat.every((answer) => answer.ok && answer.verified);
    const kernelText = buildEvalKernel(
      {
        runId: id,
        models,
        benchmark,
        episodesPerTask: request.episodes,
        seed: request.seed,
        extras: train === undefined ? extras : [...new Set([...extras, 'training'])],
        /** Kaggle is always a T4; this machine and an SSH host may be CUDA, Apple or CPU, so the job picks. */
        device: request.runner === 'kaggle' ? 'cuda' : 'auto',
        ...(train === undefined ? {} : { train }),
      },
      await this.deps.sources(),
    );
    /** K31: checkpoints from this machine travel with the job, under their model's label. */
    const uploads = await Promise.all(models.filter((model) => model.local === true).map(async (model) => ({ label: model.label, folder: await checkpointFolder(model.id) })));
    if (request.runner === 'local') {
      return this.startLocal(run, { kernelText, extras, folder, verified, revisions: models.map((model) => model.revision), title: benchmark.title, uploads, servedOnly: models.every((model) => model.served !== undefined) });
    }
    if (request.runner === 'ssh') {
      return this.startSsh(run, { kernelText, folder, verified, revisions: models.map((model) => model.revision), title: benchmark.title, host: request.host ?? '', id, uploads });
    }
    const slug = `${await this.deps.username()}/kepler-${id}`;
    const attemptId = `model-test-${id}`;
    await mkdir(folder, { recursive: true });
    const configFile = path.join(folder, 'request.json');
    await writeFile(configFile, `${JSON.stringify({ request, compareWith, revisions: models.map((model) => model.revision), slug }, null, 2)}\n`);
    this.deps.book.plan({ attemptId, argv: ['kaggle:model-test', id, '--out', folder], cwd: folder, configFile, gpu: true });
    run = await this.update(run, {
      verified,
      revisions: models.map((model) => model.revision),
      kaggle: { slug, foreignId: null, attemptId },
      line: 'Sending to Kaggle',
      sentence: `Pushing a private Kaggle job for ${models.map((model) => model.id).join(' vs ')} on ${benchmark.title}.`,
    });

    try {
      const pushed = await this.deps.driverFor(slug, kernelText).submit(
        { env: benchmark.envType, episodes: request.episodes, seed: request.seed, policy: request.modelId, params: {}, gpu: true },
        folder,
      );
      this.deps.book.observed(attemptId, 'starting', pushed.report.note ?? null);
      return this.update(run, {
        state: 'queued',
        kaggle: { slug, foreignId: pushed.foreignId, attemptId },
        line: 'Waiting for a Kaggle GPU',
        sentence: `Kaggle accepted the job (${pushed.foreignId}); it starts when a free T4 is available.`,
      });
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error);
      this.deps.book.refused(attemptId, said);
      return this.update(run, { state: 'failed', line: 'Kaggle refused the job', sentence: `${said}.` });
    }
  }

  // Imported results (K31) -------------------------------------------------------------------------

  /** An Inspect Robots log, scored by Kepler: it lands as a finished test beside the person's own. */
  /**
   * A finished run's own folder, opened here as a record, so the sweep it already saved can be read
   * on screen. This is the way back for a job whose results exist but whose record says failed:
   * Kaggle may not have the files any more, while this folder does. Nothing is scored by hand — the
   * same reader the score view uses validates it, and a partial run is refused by its own sentence.
   */
  async importKeplerRun(folder: string): Promise<ModelTestRecord> {
    /** The score view's own reader: it refuses a partial folder, a missing run.json and bad rows. */
    const run = await readModelTestFolder(folder);
    const config = run.receipt.config;
    if (benchmarkById(config.benchmark.id) === null) throw new Error(`That run used a benchmark Kepler does not know (${String(config.benchmark.id)}).`);
    const base = config.models.find((model) => model.label === 'a') ?? config.models[0];
    if (base === undefined) throw new Error('That folder names no models, so there is nothing to score.');
    /**
     * The honesty gate: the base is scored now, against LeRobot's own counts, with the same rules
     * the result panel uses. A folder whose numbers cannot be checked is refused here rather than
     * imported as done and drawn blank.
     */
    const scored = await scoreRun(folder, base.label);
    const now = this.now();
    const { day, time } = stamp(now);
    const named = config.runId !== undefined && /^mt-[A-Za-z0-9._-]{1,60}$/.test(config.runId) ? config.runId : null;
    const id = named ?? `op-${day.replaceAll('-', '')}-${time.replaceAll('-', '')}-${createHash('sha256').update(folder + now.toISOString()).digest('hex').slice(0, 6)}`;
    const existing = await this.get(id);
    if (existing !== null && !FINAL_STATES.includes(existing.state)) {
      throw new Error('Kepler is still following this run, so open its folder once it stops.');
    }
    const dataset = config.train?.dataset ?? run.receipt.training?.dataset ?? null;
    const baseName = base.id.split('/').filter(Boolean).pop() ?? 'the base model';
    const compareWith = dataset !== null && config.models.length >= 3 ? `${baseName} fine-tuned on ${dataset}` : null;
    return this.put({
      id,
      request: {
        modelId: base.id,
        revision: base.revision,
        benchmark: config.benchmark.id,
        episodes: scored.episodes,
        seed: config.seed,
        /** Nothing ran here; the `run:` revision makes the surfaces say "Imported" rather than guess. */
        runner: 'local',
      },
      compareWith,
      state: 'done',
      folder,
      startedAt: now.toISOString(),
      finishedAt: now.toISOString(),
      line: 'Imported from a folder',
      sentence: `This run's own folder was opened and read again: ${String(config.models.length)} checkpoint${config.models.length === 1 ? '' : 's'} across ${String(run.rows.length)} episode${run.rows.length === 1 ? '' : 's'}, scored from the rows and LeRobot's own counts. Nothing was re-run.`,
      verified: false,
      kaggle: null,
      revisions: [`run:${path.basename(folder)}`],
    });
  }

  async importInspect(file: string, outputRoot?: string): Promise<ModelTestRecord> {
    const now = this.now();
    const { day, time } = stamp(now);
    const id = `ir-${day.replaceAll('-', '')}-${time.replaceAll('-', '')}-${createHash('sha256').update(file + now.toISOString()).digest('hex').slice(0, 6)}`;
    const into = path.join(outputRoot ?? this.deps.outputRoot(), 'outputs', 'eval', day);
    const { folder, reading } = await writeInspectFolder(file, into, `${time}_kepler-${id}`);
    const said = importSentence(reading);
    return this.put({
      id,
      request: { modelId: reading.policy, revision: null, benchmark: `inspect:${reading.task}` as BenchmarkId, episodes: reading.rows.length, seed: 0, runner: 'local' },
      compareWith: null,
      state: 'done',
      folder,
      startedAt: now.toISOString(),
      finishedAt: now.toISOString(),
      line: said.line,
      sentence: said.sentence,
      verified: false,
      kaggle: null,
      revisions: [reading.checkpoint ?? `log:${reading.sha256.slice(0, 16)}`],
    });
  }

  /** K31: an Isaac Lab-Arena experiment's episode results, scored like any other finished test. */
  async importArena(target: string, outputRoot?: string, modelName?: string): Promise<ModelTestRecord> {
    const now = this.now();
    const { day, time } = stamp(now);
    const id = `ar-${day.replaceAll('-', '')}-${time.replaceAll('-', '')}-${createHash('sha256').update(target + now.toISOString()).digest('hex').slice(0, 6)}`;
    const into = path.join(outputRoot ?? this.deps.outputRoot(), 'outputs', 'eval', day);
    const { folder, reading } = await writeArenaFolder(target, into, `${time}_kepler-${id}`, modelName ?? null);
    const said = arenaSentence(reading);
    return this.put({
      id,
      request: { modelId: modelName ?? reading.experiment, revision: null, benchmark: arenaBenchmark(reading) as BenchmarkId, episodes: reading.rows.length, seed: reading.seed, runner: 'local' },
      compareWith: null,
      state: 'done',
      folder,
      startedAt: now.toISOString(),
      finishedAt: now.toISOString(),
      line: said.line,
      sentence: said.sentence,
      verified: false,
      kaggle: null,
      revisions: [`results:${reading.sha256.slice(0, 16)}`],
    });
  }

  /** K31: rows any eval wrote (kepler_rows.jsonl), filed under the eval's name so its runs compare. */
  async importRows(file: string, names: { readonly model: string; readonly evalName: string }, outputRoot?: string): Promise<ModelTestRecord> {
    const now = this.now();
    const { day, time } = stamp(now);
    const id = `rw-${day.replaceAll('-', '')}-${time.replaceAll('-', '')}-${createHash('sha256').update(file + now.toISOString()).digest('hex').slice(0, 6)}`;
    const into = path.join(outputRoot ?? this.deps.outputRoot(), 'outputs', 'eval', day);
    const written = await writeRowsFolder(file, into, `${time}_kepler-${id}`, names);
    return this.put({
      id,
      request: { modelId: names.model, revision: null, benchmark: `custom:${names.evalName}` as BenchmarkId, episodes: written.episodes, seed: 0, runner: 'local' },
      compareWith: null,
      state: 'done',
      folder: written.folder,
      startedAt: now.toISOString(),
      finishedAt: now.toISOString(),
      line: `Imported rows · ${String(written.successes)} of ${String(written.episodes)}`,
      sentence: `${String(written.episodes)} episodes across ${String(written.tasks)} task${written.tasks === 1 ? '' : 's'} read from ${path.basename(file)} and scored by Kepler, each task a cluster.`,
      verified: false,
      kaggle: null,
      revisions: [`rows:${path.basename(path.dirname(file))}`],
    });
  }

  // Real-robot trials (K31) ------------------------------------------------------------------------

  /**
   * Trials an operator scored on the real robot, saved as a finished test: one row per (task, seed),
   * skipped trials left out and counted. Two real runs with the same task set and seeds compare
   * trial by trial; a real run and a simulation run on the same seeds tighten the real rate (PPI).
   */
  async recordReal(input: {
    readonly modelName: string;
    readonly taskSet: string;
    readonly seed: number;
    readonly trials: readonly { readonly task: string; readonly seed: number; readonly success: boolean | null; readonly mode?: string | null }[];
    readonly outputRoot?: string;
  }): Promise<ModelTestRecord> {
    if (!/^[\w.:-]{1,64}$/.test(input.taskSet)) throw new Error('Name the task set with letters, digits, dots, colons or dashes.');
    if (input.modelName.trim() === '' || input.modelName.length > 200) throw new Error('Name the checkpoint or model these trials ran.');
    const scored = input.trials.filter((trial) => trial.success !== null);
    if (scored.length === 0) throw new Error('No trial was scored.');
    /** Checked before anything is written, so a refused sheet leaves no folder behind. */
    const badMode = scored.find((trial) => typeof trial.mode === 'string' && trial.mode.trim() !== '' && !FAILURE_MODE.test(trial.mode.trim()));
    if (badMode !== undefined) throw new Error(`"${badMode.mode!}" is not a failure mode Kepler will record: keep it to 40 letters, digits or spaces`);
    const now = this.now();
    const { day, time } = stamp(now);
    const id = `rt-${day.replaceAll('-', '')}-${time.replaceAll('-', '')}-${createHash('sha256').update(input.modelName + now.toISOString()).digest('hex').slice(0, 6)}`;
    const folder = path.join(input.outputRoot ?? this.deps.outputRoot(), 'outputs', 'eval', day, `${time}_kepler-${id}`);
    await mkdir(path.join(folder, 'runs', 'a', 'round-0'), { recursive: true });
    const rows = scored.map((trial, episode) => ({ label: 'a', task_group: trial.task, task_id: 0, episode, seed: trial.seed, success: trial.success === true, sum_reward: trial.success ? 1 : 0, max_reward: trial.success ? 1 : 0, video: null }));
    const successes = rows.filter((row) => row.success).length;
    const benchmark = `real:${input.taskSet}`;
    await writeFile(
      path.join(folder, 'run.json'),
      `${JSON.stringify({ run: id, status: 'done', config: { pin: 'real', seed: input.seed, episodesPerTask: rows.length, benchmark: { id: benchmark }, models: [{ label: 'a', id: input.modelName, revision: 'real-robot', name: input.modelName }] }, stop: null, source: { kind: 'real-robot', scoredAt: now.toISOString(), skipped: input.trials.length - scored.length } }, null, 2)}\n`,
    );
    await writeFile(path.join(folder, 'kepler_episodes.json'), `${JSON.stringify({ version: 1, run: id, rows }, null, 2)}\n`);
    await writeFile(path.join(folder, 'runs', 'a', 'round-0', 'eval_info.json'), `${JSON.stringify({ overall: { n_success: successes, n_episodes: rows.length }, source: 'real-robot' }, null, 2)}\n`);
    /** Why each failure happened, when the operator said; a success carries no mode. */
    const explained = scored.filter((trial) => trial.success === false && typeof trial.mode === 'string' && trial.mode.trim() !== '');
    if (explained.length > 0) await writeFailures(folder, explained.map((trial) => ({ task: trial.task, seed: trial.seed, mode: trial.mode!.trim() })));
    const skipped = input.trials.length - scored.length;
    return this.put({
      id,
      request: { modelId: input.modelName, revision: null, benchmark: benchmark as BenchmarkId, episodes: rows.length, seed: input.seed, runner: 'local' },
      compareWith: null,
      state: 'done',
      folder,
      startedAt: now.toISOString(),
      finishedAt: now.toISOString(),
      line: `Real robot · ${String(successes)} of ${String(rows.length)}`,
      sentence: `Scored by an operator on the real robot: ${String(successes)} of ${String(rows.length)} trials succeeded${skipped === 0 ? '' : `; ${String(skipped)} were skipped and left out`}.`,
      verified: false,
      kaggle: null,
      revisions: ['real-robot'],
    });
  }

  // A team's own eval command (K31) ----------------------------------------------------------------

  /** Run the team's eval for one checkpoint, here or over SSH; Kepler scores the rows it writes. */
  async startCommand(spec: CommandEval, checkpoint: string, modelName: string, outputRoot?: string): Promise<ModelTestRecord> {
    const now = this.now();
    const { day, time } = stamp(now);
    const id = `ce-${day.replaceAll('-', '')}-${time.replaceAll('-', '')}-${createHash('sha256').update(checkpoint + now.toISOString()).digest('hex').slice(0, 6)}`;
    const folder = path.join(outputRoot ?? this.deps.outputRoot(), 'outputs', 'eval', day, `${time}_kepler-${id}`);
    const where = spec.host ?? 'this machine';
    const started = await this.put({
      id,
      request: { modelId: modelName, revision: null, benchmark: COMMAND_BENCHMARK(spec.name) as BenchmarkId, episodes: spec.episodes, seed: spec.seed, runner: spec.host === null ? 'local' : 'ssh', ...(spec.host === null ? {} : { host: spec.host }) },
      compareWith: null,
      state: 'running',
      folder,
      startedAt: now.toISOString(),
      finishedAt: null,
      line: `Running your eval on ${where}`,
      sentence: `Kepler is running your eval command for ${modelName} on ${where} and will score the rows it writes.`,
      verified: false,
      kaggle: null,
      revisions: [`checkpoint:${checkpoint}`],
    });
    const work = (async (): Promise<ModelTestRecord> => {
      try {
        const { rows } = await runCommandEval(spec, checkpoint, folder, id, modelName);
        const current = (await this.get(id)) ?? started;
        if (current.state === 'cancelled') return current;
        return this.update(current, { state: 'done', line: 'Done', sentence: `Your eval wrote ${String(rows.length)} episodes; Kepler scored them.` });
      } catch (error) {
        const current = (await this.get(id)) ?? started;
        return this.update(current, { state: 'failed', line: 'Your eval failed', sentence: `${error instanceof Error ? error.message : String(error)}.` });
      }
    })();
    this.localRuns.set(id, work);
    return started;
  }

  // On a machine of your own, over SSH (K31) ------------------------------------------------------

  private async startSsh(
    run: ModelTestRecord,
    job: { kernelText: string; folder: string; verified: boolean; revisions: readonly string[]; title: string; host: string; id: string; uploads: readonly { label: string; folder: string }[] },
  ): Promise<ModelTestRecord> {
    if (this.deps.sshDriverFor === undefined) return this.update(run, { state: 'refused', line: 'No SSH runner in this build', sentence: 'This build cannot run a test over SSH; use Kaggle.' });
    const slug = `ssh:${job.host}`;
    const attemptId = `model-test-${job.id}`;
    await mkdir(job.folder, { recursive: true });
    const configFile = path.join(job.folder, 'request.json');
    await writeFile(configFile, `${JSON.stringify({ request: run.request, compareWith: run.compareWith, revisions: job.revisions, host: job.host }, null, 2)}\n`);
    /** Your own machine spends no Kaggle quota, so the attempt is not counted as GPU time. */
    this.deps.book.plan({ attemptId, argv: ['ssh:model-test', job.id, '--host', job.host], cwd: job.folder, configFile, gpu: false });
    const sending = await this.update(run, {
      verified: job.verified,
      revisions: job.revisions,
      kaggle: { slug, foreignId: null, attemptId },
      line: `Sending to ${job.host}`,
      sentence: `Copying the job to ${job.host} and ${run.request.slurm ? "submitting it to Slurm's queue" : 'starting it there'}; it builds its own LeRobot 0.7.0 environment the first time.`,
    });
    try {
      const slurm = run.request.slurm ?? null;
      const pushed = await this.deps.sshDriverFor(job.host, job.kernelText, job.uploads, slurm).submit(
        { env: run.request.benchmark, episodes: run.request.episodes, seed: run.request.seed, policy: run.request.modelId, params: {}, gpu: false },
        job.folder,
      );
      const queued = pushed.report.state === 'queued';
      this.deps.book.observed(attemptId, queued ? 'starting' : 'running', pushed.report.note ?? null);
      return this.update(sending, {
        state: queued ? 'queued' : 'running',
        kaggle: { slug, foreignId: pushed.foreignId, attemptId },
        line: queued ? `Queued on ${job.host}` : `Running on ${job.host}`,
        sentence: `${pushed.report.note ?? `Started on ${job.host}`}; Kepler checks on it every minute and brings the files home when it ends.`,
      });
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error);
      this.deps.book.refused(attemptId, said);
      return this.update(sending, { state: 'failed', line: `${job.host} refused the job`, sentence: `${said}.` });
    }
  }

  /** The driver that follows a job already sent, by where it was sent. */
  private followerFor(slug: string): RemoteDriver {
    if (slug.startsWith('ssh:')) {
      if (this.deps.sshDriverFor === undefined) throw new Error('this build has no SSH runner to follow the job with');
      return this.deps.sshDriverFor(slug.slice('ssh:'.length));
    }
    return this.deps.driverFor(slug);
  }

  // On this machine (Task 1.4) ---------------------------------------------------------------------

  private readonly localRuns = new Map<string, Promise<ModelTestRecord>>();

  /** Resolves when a local run ends; a test waits on it, the page just lists. */
  async settled(id: string): Promise<ModelTestRecord | null> {
    return (await this.localRuns.get(id)) ?? this.get(id);
  }

  private async startLocal(
    run: ModelTestRecord,
    job: { kernelText: string; extras: readonly string[]; folder: string; verified: boolean; revisions: readonly string[]; title: string; uploads: readonly { label: string; folder: string }[]; servedOnly: boolean },
  ): Promise<ModelTestRecord> {
    const local = this.deps.local!;
    await mkdir(job.folder, { recursive: true });
    const started = await this.update(run, {
      state: 'running',
      verified: job.verified,
      revisions: job.revisions,
      line: 'Running on this machine',
      sentence: `Running on this machine with LeRobot 0.7.0 on ${job.title}; the first run installs LeRobot once.`,
    });
    const work = (async (): Promise<ModelTestRecord> => {
      try {
        /** K31: served models bring only the simulator and the wire; the job builds that light venv itself. */
        const python = job.servedOnly ? 'python3' : await local.prepare(job.extras);
        const kernelFile = path.join(job.folder, 'kepler-job.py');
        await writeFile(kernelFile, job.kernelText);
        /** K31: a local checkpoint is used where it lies, through a link under its label. */
        const modelsDir = path.join(job.folder, '.models');
        await mkdir(modelsDir, { recursive: true });
        for (const upload of job.uploads) await symlink(upload.folder, path.join(modelsDir, upload.label)).catch(() => undefined);
        await local.run(python, kernelFile, {
          KEPLER_OUT: job.folder,
          KEPLER_WORK: path.join(job.folder, '.work'),
          ...(job.servedOnly ? {} : { KEPLER_SKIP_INSTALL: '1', KEPLER_PYTHON: python }),
          KEPLER_MODELS: modelsDir,
        });
        const receipt = JSON.parse(await readFile(path.join(job.folder, 'run.json'), 'utf8')) as { status?: string; reason?: string };
        const current = (await this.get(run.id)) ?? started;
        if (current.state === 'cancelled') return current;
        return receipt.status === 'done'
          ? this.update(current, { state: 'done', line: 'Done', sentence: 'Every episode ran on this machine.' })
          : this.update(current, { state: 'failed', line: 'The run failed', sentence: `${receipt.reason ?? 'The job did not finish'}; its logs are in the run folder under logs/.` });
      } catch (error) {
        const current = (await this.get(run.id)) ?? started;
        return this.update(current, { state: 'failed', line: 'The run failed', sentence: `${error instanceof Error ? error.message : String(error)}.` });
      }
    })();
    this.localRuns.set(run.id, work);
    return started;
  }

  // Poll and collect -----------------------------------------------------------------------------

  /** Ask Kaggle once about a run, and collect it if it has finished. Concurrent calls share one ask. */
  async poll(id: string): Promise<ModelTestRecord> {
    const inFlight = this.busy.get(id);
    if (inFlight !== undefined) return inFlight;
    const work = this.pollOnce(id).finally(() => this.busy.delete(id));
    this.busy.set(id, work);
    return work;
  }

  /** Poll every run that is not finished, which is what the app does on launch. */
  async resumeAll(): Promise<ModelTestRecord[]> {
    const runs = await this.list();
    /** A local run this process did not start was cut off when Kepler closed; it cannot be resumed. */
    const orphans = runs.filter((run) => !FINAL_STATES.includes(run.state) && (run.request.runner === 'local' || run.id.startsWith('ce-')) && !this.localRuns.has(run.id));
    for (const run of orphans) {
      await this.update(run, { state: 'failed', line: 'Stopped when Kepler closed', sentence: 'This test ran on this machine and Kepler was closed before it finished; start it again.' });
    }
    const open = runs.filter((run) => !FINAL_STATES.includes(run.state) && run.kaggle?.foreignId != null);
    return Promise.all(open.map((run) => this.poll(run.id)));
  }

  /**
   * Ask again about a run that ended in a failure. A job can finish after Kepler stopped watching,
   * and a file that did not arrive can arrive later; collection skips whatever is already on disk,
   * so a second pass costs only the difference. Only a run with a remote job can be retried, and
   * only one that is not already complete: those two refusals are terminal, not bad timing.
   */
  async retry(id: string): Promise<ModelTestRecord> {
    const run = await this.get(id);
    if (run === null) throw new Error(`there is no model test ${id}`);
    /** Still moving: the poll loop already has it, so asking again would only duplicate the ask. */
    if (!FINAL_STATES.includes(run.state)) return run;
    if (run.kaggle === null || run.kaggle.foreignId === null) {
      throw new Error('This test did not run on a remote machine, so there is nothing to fetch again. Open the folder it saved instead.');
    }
    if (run.state === 'done') throw new Error('This test is already complete; there is nothing to fetch.');
    if (run.folder === null) throw new Error('This test has no folder to collect into, so it cannot be fetched again.');
    const where = run.kaggle.slug.startsWith('ssh:') ? run.kaggle.slug.slice('ssh:'.length) : 'Kaggle';
    const asking = await this.update(run, {
      state: 'collecting',
      line: `Asking ${where} again`,
      sentence: `Kepler is asking ${where} whether the job finished and will keep every file that is already here, so only what is missing is fetched.`,
    });
    try {
      return await this.pollOnce(asking.id);
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error);
      return this.update(asking, { state: 'failed', line: "Couldn't ask again", sentence: `${said}.` });
    }
  }

  async cancel(id: string): Promise<ModelTestRecord> {
    const run = await this.get(id);
    if (run === null) throw new Error(`there is no model test ${id}`);
    if (FINAL_STATES.includes(run.state)) return run;
    if (run.kaggle !== null) this.deps.book.observed(run.kaggle.attemptId, 'unknown', 'cancelled in Kepler');
    return this.update(run, {
      state: 'cancelled',
      line: 'Cancelled',
      sentence: 'Kepler stopped following this job. Kaggle has no way to delete it from here, so it may keep using GPU time until it ends; stop it on kaggle.com to be sure.',
    });
  }

  private async pollOnce(id: string): Promise<ModelTestRecord> {
    const run = await this.get(id);
    if (run === null) throw new Error(`there is no model test ${id}`);
    if (FINAL_STATES.includes(run.state) || run.kaggle === null || run.kaggle.foreignId === null || run.folder === null) return run;
    const { foreignId, attemptId } = run.kaggle;
    const driver = this.followerFor(run.kaggle.slug);
    /** Where the job runs, in the lines a person reads: Kaggle, or the host's name. */
    const where = run.kaggle.slug.startsWith('ssh:') ? run.kaggle.slug.slice('ssh:'.length) : 'Kaggle';
    let report: RemoteReport;
    try {
      report = await driver.poll(foreignId, run.folder);
    } catch (error) {
      report = { state: 'lost', note: error instanceof Error ? error.message : String(error) };
    }
    const at = this.now();
    const clock = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
    if (report.state === 'lost') {
      return this.update(run, { line: `${where} unreachable at ${clock}`, sentence: `Kepler could not ask ${where} about the job at ${clock}: ${report.note ?? 'no answer'}. It will ask again.` });
    }
    if (report.state === 'queued' || report.state === 'running') {
      this.deps.book.observed(attemptId, report.state === 'queued' ? 'starting' : 'running', report.note ?? null);
      const state: ModelTestState = report.state;
      if (state === 'queued' && where === 'Kaggle') {
        const waited = queuedFor(run.startedAt, at);
        return this.update(run, { state, line: waited.line, sentence: waited.sentence });
      }
      return this.update(run, {
        state,
        line: state === 'queued' ? `Queued on ${where} · seen ${clock}` : `Running on ${where} · seen ${clock}`,
        sentence: report.note ?? (state === 'queued' ? 'The job is queued for a free T4.' : 'The job is running on a free T4.'),
      });
    }
    if (report.state === 'failed') {
      this.deps.book.exited(attemptId, 1);
      return this.update(run, { state: 'failed', line: 'The run failed', sentence: `${report.note ?? `${where} reported an error`}.` });
    }

    const collecting = await this.update(run, { state: 'collecting', line: 'Bringing the results home', sentence: 'The job finished; Kepler is downloading and checking every file it declared.' });
    if (report.artefact === undefined) {
      this.deps.book.exited(attemptId, 1);
      return this.update(collecting, { state: 'failed', line: 'The job declared no files', sentence: `The job finished without an artefact.json, so there is nothing Kepler can verify. ${report.note ?? ''}`.trim() });
    }
    const read = driver.readArtefact;
    const collected = await collectArtefact({
      folder: run.folder,
      manifest: report.artefact,
      read: async (entry) => (read === undefined ? null : read.call(driver, foreignId, entry)),
    });
    if (collected.refusals.length > 0) {
      this.deps.book.exited(attemptId, 1);
      const first = collected.refusals[0]!;
      return this.update(collecting, {
        state: 'failed',
        line: `${String(collected.refusals.length)} file${collected.refusals.length === 1 ? '' : 's'} did not arrive intact`,
        sentence: `Kepler refused the results because ${first.path} ${first.kind === 'missing' ? 'never arrived' : `arrived with a different ${first.kind}`}; a partial run is never scored.`,
      });
    }
    const receipt = JSON.parse(await readFile(path.join(run.folder, 'run.json'), 'utf8')) as {
      status?: string;
      reason?: string;
      stop?: { episodesPerTask: number; budget: number } | null;
    };
    if (receipt.status !== 'done') {
      this.deps.book.exited(attemptId, 1);
      return this.update(collecting, {
        state: 'failed',
        line: 'The run failed',
        sentence: `${receipt.reason ?? 'The job did not finish'}; its logs are in the run folder under logs/.`,
      });
    }
    this.deps.book.exited(attemptId, 0);
    const stopped = receipt.stop ?? null;
    return this.update(collecting, {
      state: 'done',
      line: stopped === null ? 'Done' : `Stopped early at ${String(stopped.episodesPerTask)} of ${String(stopped.budget)}`,
      sentence:
        stopped === null
          ? 'Every episode ran and every file arrived intact.'
          : `The comparison was decided after ${String(stopped.episodesPerTask)} of ${String(stopped.budget)} episodes per task, so the job stopped and saved the rest of the GPU time.`,
    });
  }
}
