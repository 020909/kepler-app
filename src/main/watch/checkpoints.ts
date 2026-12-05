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
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { FINAL_STATES, isLocalCheckpoint, requestRefusal, type BenchmarkId, type ModelTestRequest } from '../../shared/model-test.ts';
import type { KaggleModelTests, ModelTestRecord } from '../model-test/kaggle-eval.ts';
import { compareModelTests, scoreRun } from '../model-test/score.ts';

export interface WatchSpec {
  readonly runDir: string;
  readonly benchmark: BenchmarkId;
  readonly episodes: number;
  readonly runner: 'local' | 'ssh';
  readonly host: string | null;
  readonly trustRemoteCode?: boolean;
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
}

export interface WatchView extends CheckpointWatch {
  readonly name: string;
  readonly rows: readonly WatchRow[];
  /** The newest checkpoint on disk that has no test yet, if any. */
  readonly waiting: string | null;
}

/** The checkpoints a training run has written, oldest first, by numeric step. */
export async function checkpointsIn(runDir: string): Promise<{ readonly step: string; readonly folder: string }[]> {
  const base = path.join(runDir, 'checkpoints');
  const names = await readdir(base).catch(() => [] as string[]);
  const found: { step: string; folder: string }[] = [];
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue; // `last` is a link to one of the others
    const folder = path.join(base, name, 'pretrained_model');
    const config = await stat(path.join(folder, 'config.json')).catch(() => null);
    if (config?.isFile() === true) found.push({ step: name, folder });
  }
  return found.sort((left, right) => Number(left.step) - Number(right.step));
}

export function watchRefusal(spec: WatchSpec): string | null {
  if (!isLocalCheckpoint(spec.runDir)) return `"${spec.runDir}" is not a training run folder on this machine`;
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

export class CheckpointWatcher {
  #writing: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly deps: {
      readonly storeFile: string;
      readonly tests: KaggleModelTests;
      readonly now?: () => Date;
    },
  ) {}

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
    if ((await checkpointsIn(spec.runDir)).length === 0) {
      throw new Error(`${spec.runDir} has no checkpoints/<step>/pretrained_model yet; Kepler watches it once the first one is written`);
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
      const steps = await checkpointsIn(watch.runDir);
      const newest = steps[steps.length - 1];
      if (newest === undefined || watch.tested.some((one) => one.step === newest.step)) continue;
      /** The baseline is the newest checkpoint at the first tick; then each new one against the last that finished. */
      const previous = [...watch.tested].reverse().find((one) => Number(one.step) < Number(newest.step));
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
      const rows: WatchRow[] = [];
      for (const tested of watch.tested) rows.push(await this.row(tested));
      const steps = await checkpointsIn(watch.runDir);
      const newest = steps[steps.length - 1];
      views.push({
        ...watch,
        name: path.basename(watch.runDir),
        rows,
        waiting: newest !== undefined && !watch.tested.some((one) => one.step === newest.step) ? newest.step : null,
      });
    }
    return views;
  }

  private async row(tested: WatchedTest): Promise<WatchRow> {
    const run: ModelTestRecord | null = await this.deps.tests.get(tested.testId);
    const base = { step: tested.step, against: tested.against, testId: tested.testId };
    if (run === null) return { ...base, verdict: 'failed', line: 'Test missing', sentence: 'Kepler has no record of this test any more.' };
    if (!FINAL_STATES.includes(run.state)) return { ...base, verdict: 'running', line: run.line, sentence: run.sentence };
    if (run.state !== 'done' || run.folder === null) return { ...base, verdict: 'failed', line: run.line, sentence: run.sentence };
    if (tested.against === null) {
      const score = await scoreRun(run.folder, 'a');
      return { ...base, verdict: 'baseline', line: `Baseline · ${score.line}`, sentence: score.sentence };
    }
    const compared = await compareModelTests({ folder: run.folder, label: 'a' }, { folder: run.folder, label: 'b' });
    if (!compared.ok) return { ...base, verdict: 'failed', line: 'Could not compare', sentence: compared.sentence };
    const points = `${compared.deltaPoints >= 0 ? '+' : ''}${compared.deltaPoints.toFixed(0)} points`;
    const range = `${compared.lowPoints.toFixed(0)} to ${compared.highPoints.toFixed(0)}`;
    if (compared.highPoints < 0) {
      return { ...base, verdict: 'regression', line: `Regression · ${points} vs ${tested.against}`, sentence: `Step ${tested.step} is worse than ${tested.against} on the same episodes: ${points}, paired 95% interval ${range}. ${compared.sentence}` };
    }
    if (compared.lowPoints > 0) {
      return { ...base, verdict: 'better', line: `Better · ${points} vs ${tested.against}`, sentence: `Step ${tested.step} is better than ${tested.against} on the same episodes: ${points}, paired 95% interval ${range}.` };
    }
    return { ...base, verdict: 'same', line: `No clear change · ${points} vs ${tested.against}`, sentence: compared.sentence };
  }
}
