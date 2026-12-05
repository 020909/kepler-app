/**
 * Checkpoint regression watch (K31): every new checkpoint of a training run is tested against the
 * one before it, on the same benchmark episodes, and a regression is called only when the paired
 * interval says so, never from one noisy number.
 *
 * A watch names a training run's folder (the one holding `checkpoints/<step>/pretrained_model`),
 * a benchmark and where to run (this machine, or a machine of your own over SSH; Kaggle cannot see
 * local checkpoints). Its first test is the newest checkpoint alone, the baseline; history is not
 * back-filled. After that each new checkpoint is a comparison, previous (a) against new (b), so the
 * difference reads new minus old. One test per watch runs at a time.
 */
import { lossSeries, readTrainingLog, valueAt } from '../train/training-logs.ts';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { FINAL_STATES, isLocalCheckpoint, requestRefusal, type BenchmarkId, type ModelTestRequest } from '../../shared/model-test.ts';
import type { KaggleModelTests, ModelTestRecord } from '../model-test/kaggle-eval.ts';
import { compareModelTests, scoreRun } from '../model-test/score.ts';
import { commandRefusal } from './command-eval.ts';

export interface WatchSpec {
  readonly runDir: string;
  readonly benchmark: BenchmarkId;
  readonly episodes: number;
  readonly runner: 'local' | 'ssh';
  readonly host: string | null;
  readonly trustRemoteCode?: boolean;
  /**
   * K31: where checkpoints appear under the run, with `{step}` marking the step number and `*` any
   * name: `checkpoints/{step}/pretrained_model` (LeRobot, the default), `ckpt/step_{step}`,
   * `runs/<any>/model_{step}.pt`. Scanned over SSH when the eval command runs on a host.
   */
  readonly pattern?: string;
  /** K31: the team's own eval command (see command-eval.ts); absent means a Kepler model test. */
  readonly command?: string;
  /** K31: the command's evaluation name, which is what makes two checkpoints' results comparable. */
  readonly evalName?: string;
}

export interface WatchedTest {
  readonly step: string;
  readonly testId: string;
  /** The step it was compared against; null for the baseline. */
  readonly against: string | null;
}

export interface CheckpointWatch extends WatchSpec {
  readonly id: string;
  readonly createdAt: string;
  readonly tested: readonly WatchedTest[];
}

export type StepVerdict = 'baseline' | 'better' | 'same' | 'regression' | 'running' | 'failed';

export interface WatchRow {
  readonly step: string;
  readonly against: string | null;
  readonly verdict: StepVerdict;
  readonly line: string;
  readonly sentence: string;
  readonly testId: string;
  /** Launch, moment 3: this checkpoint's task success (0..1) and its 95% interval, when scored. */
  readonly rate?: number;
  readonly low?: number;
  readonly high?: number;
  /** The run's training loss at this checkpoint's step, when its log was read. */
  readonly loss?: number;
}

export interface WatchView extends CheckpointWatch {
  readonly name: string;
  readonly rows: readonly WatchRow[];
  /**
   * K31: the run's own training log (TensorBoard or W&B) beside the task results: which loss was
   * read, and a sentence when training loss kept falling while task success fell.
   */
  readonly training?: { readonly line: string; readonly sentence: string } | null;
  /** Launch, moment 3: the loss curve, thinned to at most 200 points, and its tag. */
  readonly lossCurve?: { readonly tag: string; readonly points: readonly { readonly step: number; readonly value: number }[] } | null;
  /** The step where loss fell while success fell, when that happened. */
  readonly diverged?: string | null;
  /** The newest checkpoint on disk that has no test yet, if any. */
  readonly waiting: string | null;
}

/**
 * K31: each tested checkpoint's training loss from the run's own log, on its row, and the one
 * sentence that matters when they disagree: loss still falling while the robot got worse means the
 * model is fitting the data rather than the task (overfitting, or a data problem), which no loss
 * curve shows on its own. Runs on a remote host are not read here.
 */
type LossBeside = { rows: WatchRow[]; training: { line: string; sentence: string } | null; lossCurve?: WatchView['lossCurve']; diverged?: string | null };

/** At most `limit` points, evenly spaced, the last always kept, so a chart draws a long run quickly. */
export function thin<T>(points: readonly T[], limit = 200): T[] {
  if (points.length <= limit) return [...points];
  const every = points.length / limit;
  const kept: T[] = [];
  for (let i = 0; i < limit - 1; i += 1) kept.push(points[Math.floor(i * every)]!);
  kept.push(points[points.length - 1]!);
  return kept;
}

async function lossBeside(watch: CheckpointWatch, rows: readonly WatchRow[]): Promise<LossBeside> {
  if (watch.host !== null) return { rows: [...rows], training: null };
  const log = await readTrainingLog(watch.runDir).catch(() => null);
  const loss = log === null ? null : lossSeries(log);
  if (log === null || loss === null) return { rows: [...rows], training: null };
  const lossCurve = { tag: loss.tag, points: thin(loss.points) };
  const at = (step: string): number | null => (Number.isFinite(Number(step)) ? valueAt(loss, Number(step)) : null);
  const short = (value: number): string => (Math.abs(value) >= 0.01 ? value.toFixed(3) : value.toPrecision(2));
  const next = rows.map((row) => {
    const value = at(row.step);
    return value === null ? row : { ...row, loss: value, line: `${row.line} · loss ${short(value)}`, sentence: `${row.sentence} Training ${loss.tag} at step ${row.step}: ${short(value)}.` };
  });
  const diverged = rows.find((row) => {
    if (row.verdict !== 'regression' || row.against === null) return false;
    const now = at(row.step);
    const before = at(row.against);
    return now !== null && before !== null && now < before;
  });
  const source = log.source === 'wandb' ? 'W&B' : 'TensorBoard';
  if (diverged === undefined) {
    return { rows: next, lossCurve, diverged: null, training: { line: `${source} · ${loss.tag}`, sentence: `Kepler read ${loss.tag} from the run's ${source} log (${String(loss.points.length)} points) and shows it beside each checkpoint's task result.` } };
  }
  const before = at(diverged.against!)!;
  const now = at(diverged.step)!;
  return {
    rows: next,
    lossCurve,
    diverged: diverged.step,
    training: {
      line: `Loss fell, success fell · step ${diverged.step}`,
      sentence: `From step ${diverged.against!} to ${diverged.step}, training ${loss.tag} fell from ${short(before)} to ${short(now)} while task success got worse on the same episodes. The model is fitting the training data better and the task worse: look for overfitting, or for a problem in the newest data.`,
    },
  };
}

/** The checkpoints a training run has written, oldest first, by numeric step. */
export const DEFAULT_PATTERN = 'checkpoints/{step}/pretrained_model';

/** The pattern as a regular expression on a relative path; the step is the captured number. */
export function patternRegex(pattern: string): RegExp {
  const parts = pattern.split('/').map((part) =>
    part
      .split(/(\{step\}|\*)/)
      .map((piece) => (piece === '{step}' ? '(\\d+)' : piece === '*' ? '[^/]*' : piece.replace(/[.+?^${}()|[\]\\]/g, '\\$&')))
      .join(''),
  );
  return new RegExp(`^${parts.join('/')}$`);
}

export function patternRefusal(pattern: string): string | null {
  if ((pattern.match(/\{step\}/g) ?? []).length !== 1) return 'The checkpoint pattern needs exactly one {step}, where the step number is.';
  if (pattern.startsWith('/') || pattern.split('/').includes('..') || /[\n\0'"`$\\]/.test(pattern)) return 'The checkpoint pattern is a path inside the run folder, such as checkpoints/{step}/pretrained_model.';
  return null;
}

/** The checkpoints a training run has written, oldest first, by numeric step. */
export async function checkpointsIn(
  runDir: string,
  options: { readonly pattern?: string; readonly requireConfig?: boolean; readonly host?: string | null; readonly ssh?: string } = {},
): Promise<{ readonly step: string; readonly folder: string }[]> {
  const pattern = options.pattern ?? DEFAULT_PATTERN;
  const regex = patternRegex(pattern);
  const glob = pattern.replace('{step}', '*');
  let relative: string[];
  if (options.host !== undefined && options.host !== null) {
    /** On the host that holds the run: the shell expands the pattern, Kepler reads the step from each match. */
    const listed = await new Promise<string>((resolve) => {
      const child = spawn(options.ssh ?? 'ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', options.host!, `cd '${runDir.replace(/'/g, `'\\''`)}' 2>/dev/null && for p in ${glob}; do [ -e "$p" ] && echo "$p"; done`], { stdio: ['ignore', 'pipe', 'ignore'] });
      let out = '';
      child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString('utf8')));
      child.on('close', () => resolve(out));
      child.on('error', () => resolve(''));
    });
    relative = listed.split('\n').filter((line) => line !== '');
  } else {
    relative = [];
    const walk = async (folder: string, parts: readonly string[], prefix: string): Promise<void> => {
      if (parts.length === 0) {
        relative.push(prefix);
        return;
      }
      const [head, ...rest] = parts;
      const one = patternRegex(head!);
      for (const name of await readdir(folder).catch(() => [] as string[])) {
        if (!one.test(name)) continue;
        const full = path.join(folder, name);
        if (rest.length > 0 && (await stat(full).catch(() => null))?.isDirectory() !== true) continue;
        await walk(full, rest, prefix === '' ? name : `${prefix}/${name}`);
      }
    };
    await walk(runDir, pattern.split('/'), '');
  }
  const found: { step: string; folder: string }[] = [];
  for (const entry of relative) {
    const match = regex.exec(entry);
    if (match === null) continue; // `last` and other names that are not a step
    const folder = options.host ? `${runDir.replace(/\/+$/, '')}/${entry}` : path.join(runDir, entry);
    if (options.requireConfig !== false && !options.host) {
      const config = await stat(path.join(folder, 'config.json')).catch(() => null);
      if (config?.isFile() !== true) continue;
    }
    found.push({ step: match[1]!, folder });
  }
  /** The same step under two names keeps the first; steps sort by number, not by text. */
  const unique = [...new Map(found.map((one) => [one.step, one])).values()];
  return unique.sort((left, right) => Number(left.step) - Number(right.step));
}

export function watchRefusal(spec: WatchSpec): string | null {
  if (!isLocalCheckpoint(spec.runDir)) return `"${spec.runDir}" is not an absolute training run folder`;
  if (spec.pattern !== undefined) {
    const refused = patternRefusal(spec.pattern);
    if (refused !== null) return refused;
  }
  /** K31: the team's own eval runs any framework; Kepler checks the command, not a model or benchmark. */
  if (spec.command !== undefined) return commandRefusal({ command: spec.command, host: spec.runner === 'ssh' ? spec.host : null, name: spec.evalName ?? '' });
  const probe: ModelTestRequest = {
    modelId: spec.runDir,
    revision: null,
    benchmark: spec.benchmark,
    episodes: spec.episodes,
    seed: 1000,
    runner: spec.runner,
    ...(spec.host === null ? {} : { host: spec.host }),
    ...(spec.trustRemoteCode === true ? { trustRemoteCode: true } : {}),
  };
  return requestRefusal(probe);
}

export interface WatcherDeps {
  readonly storeFile: string;
  readonly tests: KaggleModelTests;
  readonly now?: () => Date;
  /** The `ssh` program for scanning a host; a test passes the stand-in. */
  readonly ssh?: string;
}

export class CheckpointWatcher {
  #writing: Promise<unknown> = Promise.resolve();

  private readonly deps: WatcherDeps;

  /** A plain field, not a parameter property: Node's type stripping (the MCP server) cannot read those. */
  constructor(deps: WatcherDeps) {
    this.deps = deps;
  }

  /** A watch's checkpoints: by its pattern, on the host when its own eval runs there. */
  private scan(watch: WatchSpec): Promise<{ readonly step: string; readonly folder: string }[]> {
    const remote = watch.command !== undefined && watch.runner === 'ssh' ? watch.host : null;
    return checkpointsIn(watch.runDir, {
      ...(watch.pattern === undefined ? {} : { pattern: watch.pattern }),
      requireConfig: watch.command === undefined,
      host: remote,
      ...(this.deps.ssh === undefined ? {} : { ssh: this.deps.ssh }),
    });
  }

  async list(): Promise<CheckpointWatch[]> {
    const text = await readFile(this.deps.storeFile, 'utf8').catch(() => null);
    if (text === null) return [];
    try {
      const parsed = JSON.parse(text) as { watches?: CheckpointWatch[] };
      return Array.isArray(parsed.watches) ? parsed.watches : [];
    } catch {
      return [];
    }
  }

  private save(change: (watches: CheckpointWatch[]) => CheckpointWatch[]): Promise<CheckpointWatch[]> {
    const next = this.#writing.then(async () => {
      const watches = change(await this.list());
      await mkdir(path.dirname(this.deps.storeFile), { recursive: true });
      const partial = `${this.deps.storeFile}.${String(process.pid)}.${String(Date.now())}.part`;
      await writeFile(partial, `${JSON.stringify({ version: 1, watches }, null, 2)}\n`);
      await rename(partial, this.deps.storeFile);
      return watches;
    });
    this.#writing = next.catch(() => undefined);
    return next;
  }

  async add(spec: WatchSpec): Promise<CheckpointWatch> {
    const refused = watchRefusal(spec);
    if (refused !== null) throw new Error(refused);
    if ((await this.scan(spec)).length === 0) {
      throw new Error(`${spec.runDir} has no ${spec.pattern ?? DEFAULT_PATTERN} yet; Kepler watches it once the first one is written`);
    }
    const at = (this.deps.now?.() ?? new Date()).toISOString();
    const watch: CheckpointWatch = {
      ...spec,
      id: `watch-${createHash('sha256').update(`${spec.runDir}|${spec.benchmark}|${at}`).digest('hex').slice(0, 10)}`,
      createdAt: at,
      tested: [],
    };
    await this.save((watches) => [...watches.filter((one) => !(one.runDir === spec.runDir && one.benchmark === spec.benchmark)), watch]);
    return watch;
  }

  async remove(id: string): Promise<void> {
    await this.save((watches) => watches.filter((one) => one.id !== id));
  }

  /** Start the next test for every watch that has a new checkpoint and nothing running. */
  async tick(): Promise<CheckpointWatch[]> {
    for (const watch of await this.list()) {
      const last = watch.tested[watch.tested.length - 1];
      if (last !== undefined) {
        const run = await this.deps.tests.get(last.testId);
        if (run !== null && !FINAL_STATES.includes(run.state)) continue;
      }
      const steps = await this.scan(watch);
      const newest = steps[steps.length - 1];
      if (newest === undefined || watch.tested.some((one) => one.step === newest.step)) continue;
      /** The baseline is the newest checkpoint at the first tick; then each new one against the last that finished. */
      const previous = [...watch.tested].reverse().find((one) => Number(one.step) < Number(newest.step));
      if (watch.command !== undefined) {
        /** K31: each checkpoint runs the team's eval on its own; the comparison pairs it with the previous one's rows. */
        const run = await this.deps.tests.startCommand(
          { command: watch.command, host: watch.runner === 'ssh' ? watch.host : null, episodes: watch.episodes, seed: 1000, name: watch.evalName ?? 'eval', ...(this.deps.ssh === undefined ? {} : { ssh: this.deps.ssh }) },
          newest.folder,
          `${path.basename(watch.runDir)} step ${newest.step}`,
        );
        await this.save((watches) =>
          watches.map((one) => (one.id === watch.id ? { ...one, tested: [...one.tested, { step: newest.step, testId: run.id, against: previous?.step ?? null }] } : one)),
        );
        continue;
      }
      const previousFolder = previous === undefined ? null : (steps.find((one) => one.step === previous.step)?.folder ?? null);
      const request: ModelTestRequest = {
        modelId: previousFolder ?? newest.folder,
        revision: null,
        benchmark: watch.benchmark,
        episodes: watch.episodes,
        seed: 1000,
        runner: watch.runner,
        ...(watch.host === null ? {} : { host: watch.host }),
        ...(watch.trustRemoteCode === true ? { trustRemoteCode: true } : {}),
      };
      const run = await this.deps.tests.start(request, previousFolder === null ? null : newest.folder);
      await this.save((watches) =>
        watches.map((one) =>
          one.id === watch.id ? { ...one, tested: [...one.tested, { step: newest.step, testId: run.id, against: previousFolder === null ? null : (previous?.step ?? null) }] } : one,
        ),
      );
    }
    return this.list();
  }

  /** Each watch with a verdict per tested checkpoint, for the screen and the agent. */
  async views(): Promise<WatchView[]> {
    const views: WatchView[] = [];
    for (const watch of await this.list()) {
      const scored: WatchRow[] = [];
      for (const tested of watch.tested) scored.push(await this.row(tested, watch));
      const withLoss = await lossBeside(watch, scored);
      const steps = await this.scan(watch);
      const newest = steps[steps.length - 1];
      views.push({
        ...watch,
        name: path.basename(watch.runDir),
        rows: withLoss.rows,
        training: withLoss.training,
        lossCurve: withLoss.lossCurve ?? null,
        diverged: withLoss.diverged ?? null,
        waiting: newest !== undefined && !watch.tested.some((one) => one.step === newest.step) ? newest.step : null,
      });
    }
    return views;
  }

  private async row(tested: WatchedTest, watch: CheckpointWatch): Promise<WatchRow> {
    const run: ModelTestRecord | null = await this.deps.tests.get(tested.testId);
    const base = { step: tested.step, against: tested.against, testId: tested.testId };
    if (run === null) return { ...base, verdict: 'failed', line: 'Test missing', sentence: 'Kepler has no record of this test any more.' };
    if (!FINAL_STATES.includes(run.state)) return { ...base, verdict: 'running', line: run.line, sentence: run.sentence };
    if (run.state !== 'done' || run.folder === null) return { ...base, verdict: 'failed', line: run.line, sentence: run.sentence };
    if (tested.against === null) {
      const score = await scoreRun(run.folder, 'a');
      return { ...base, verdict: 'baseline', line: `Baseline · ${score.line}`, sentence: score.sentence, rate: score.rate, low: score.low, high: score.high };
    }
    /** A Kepler model test holds both checkpoints in one folder; the team's own eval holds one per folder. */
    const previousRun = watch.command === undefined ? null : await this.deps.tests.get(watch.tested.find((one) => one.step === tested.against)?.testId ?? '');
    if (watch.command !== undefined && (previousRun === null || previousRun.state !== 'done' || previousRun.folder === null)) {
      return { ...base, verdict: 'failed', line: `No result for ${tested.against} to compare with`, sentence: `Step ${tested.against}'s eval did not finish, so step ${tested.step} has nothing to be paired with.` };
    }
    const compared =
      previousRun === null
        ? await compareModelTests({ folder: run.folder, label: 'a' }, { folder: run.folder, label: 'b' })
        : await compareModelTests({ folder: previousRun.folder! }, { folder: run.folder });
    if (!compared.ok) return { ...base, verdict: 'failed', line: 'Could not compare', sentence: compared.sentence };
    const scored = { ...base, rate: compared.second.rate, low: compared.second.low, high: compared.second.high };
    const points = `${compared.deltaPoints >= 0 ? '+' : ''}${compared.deltaPoints.toFixed(0)} points`;
    const range = `${compared.lowPoints.toFixed(0)} to ${compared.highPoints.toFixed(0)}`;
    if (compared.highPoints < 0) {
      return { ...scored, verdict: 'regression', line: `Regression · ${points} vs ${tested.against}`, sentence: `Step ${tested.step} is worse than ${tested.against} on the same episodes: ${points}, paired 95% interval ${range}. ${compared.sentence}` };
    }
    if (compared.lowPoints > 0) {
      return { ...scored, verdict: 'better', line: `Better · ${points} vs ${tested.against}`, sentence: `Step ${tested.step} is better than ${tested.against} on the same episodes: ${points}, paired 95% interval ${range}.` };
    }
    return { ...scored, verdict: 'same', line: `No clear change · ${points} vs ${tested.against}`, sentence: compared.sentence };
  }
}
