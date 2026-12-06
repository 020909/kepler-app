/**
 * The honest score (K31 Task 1.5).
 *
 * A model test's folder holds Kepler's own rows (`kepler_episodes.json`, one per episode with its
 * task and seed) and LeRobot's own result per round (`runs/<label>/round-<n>/eval_info.json`). The
 * score is computed from the rows, and refused if the rows and LeRobot's counts disagree, so the
 * number on screen can always be checked against the tool that produced it.
 *
 * The interval is the one the design calls for (outside review O5):
 *   - one task (PushT): Wilson over the episodes;
 *   - several tasks (LIBERO): cluster-robust Wilson with the task as the cluster, because ten
 *     episodes of one task are not ten independent trials of the suite.
 *
 * A comparison pairs episodes by `(task group, task, seed)`, never by seed alone (LIBERO reuses
 * seeds across tasks), and uses Tango's paired interval with McNemar's exact test (O6).
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { clusterWilson, mcnemar, ppi, sequence, tango, wilson } from '../stats/index.ts';
import { benchmarkById, type BenchmarkId } from '../../shared/model-test.ts';

export interface EpisodeRow {
  readonly label: string;
  readonly task_group: string | null;
  readonly task_id: number | null;
  readonly episode: number;
  readonly seed: number | null;
  readonly success: boolean;
  readonly sum_reward: number;
  readonly max_reward: number;
  /** Relative to the run folder, or null when the video was not kept. */
  readonly video: string | null;
}

interface Receipt {
  readonly run: string;
  readonly status: string;
  readonly config: {
    readonly pin: string;
    readonly seed: number;
    readonly episodesPerTask: number;
    readonly benchmark: { readonly id: BenchmarkId };
    readonly models: readonly { readonly label: string; readonly id: string; readonly revision: string | null; readonly name?: string }[];
    /** Written by the job; absent from receipts older than this reader. */
    readonly runId?: string;
    readonly train?: { readonly dataset?: string } | null;
  };
  /** The trainer's own record, when the job fine-tuned first. */
  readonly training?: { readonly dataset?: string } | null;
  readonly stop: { readonly episodesPerTask: number; readonly budget: number; readonly side: string } | null;
  readonly episodesPerTask?: number;
}

export interface ModelTestFolder {
  readonly folder: string;
  readonly receipt: Receipt;
  readonly rows: readonly EpisodeRow[];
}

export interface TaskScore {
  readonly task: string;
  readonly successes: number;
  readonly episodes: number;
}

export interface Score {
  readonly label: string;
  readonly modelId: string;
  readonly revision: string;
  readonly benchmark: BenchmarkId;
  readonly successes: number;
  readonly episodes: number;
  readonly rate: number;
  readonly low: number;
  readonly high: number;
  /** `wilson` for one task, `cluster-robust-wilson` (clustered by task) for a suite. */
  readonly method: string;
  readonly perTask: readonly TaskScore[];
  /** Failures first, then by task and seed, which is the order the screen shows them in. */
  readonly perEpisode: readonly EpisodeRow[];
  readonly line: string;
  readonly sentence: string;
}

export type Comparison =
  | {
      readonly ok: true;
      readonly first: Score;
      readonly second: Score;
      readonly pairs: number;
      /** Pairs only the first model solved, only the second, and both or neither. */
      readonly aOnly: number;
      readonly bOnly: number;
      readonly ties: number;
      /** Second minus first, in percentage points, with Tango's paired interval. */
      readonly deltaPoints: number;
      readonly lowPoints: number;
      readonly highPoints: number;
      readonly p: number;
      /** The sequential reading on the discordant pairs: decided, and which way. */
      readonly decided: boolean;
      readonly side: 'ahead' | 'behind' | null;
      readonly stoppedEarly: { readonly episodesPerTask: number; readonly budget: number } | null;
      readonly line: string;
      readonly sentence: string;
    }
  | { readonly ok: false; readonly line: string; readonly sentence: string };

const percent = (value: number): string => `${(value * 100).toFixed(0)}%`;
const points = (value: number): string => `${value >= 0 ? '+' : ''}${value.toFixed(0)}`;

function taskName(row: EpisodeRow): string {
  return row.task_group === null ? 'task' : `${row.task_group} ${String(row.task_id ?? 0)}`;
}

export function episodeKey(row: EpisodeRow): string {
  return `${row.task_group ?? ''}/${String(row.task_id ?? '')}/${String(row.seed ?? row.episode)}`;
}

/** LeRobot's own counts for one model: every round's `eval_info.json` added up. */
async function lerobotCounts(folder: string, label: string): Promise<{ successes: number; episodes: number } | null> {
  const base = path.join(folder, 'runs', label);
  const rounds = await readdir(base).catch(() => null);
  if (rounds === null) return null;
  let successes = 0;
  let episodes = 0;
  for (const round of rounds.filter((name) => name.startsWith('round-'))) {
    const text = await readFile(path.join(base, round, 'eval_info.json'), 'utf8').catch(() => null);
    if (text === null) return null;
    const overall = (JSON.parse(text) as { overall?: { n_success?: number; n_episodes?: number } }).overall;
    if (typeof overall?.n_success !== 'number' || typeof overall.n_episodes !== 'number') return null;
    successes += overall.n_success;
    episodes += overall.n_episodes;
  }
  return { successes, episodes };
}

export async function readModelTestFolder(folder: string): Promise<ModelTestFolder> {
  const receiptText = await readFile(path.join(folder, 'run.json'), 'utf8').catch(() => null);
  if (receiptText === null) throw new Error('this folder has no run.json, so it is not a finished model test');
  const receipt = JSON.parse(receiptText) as Receipt;
  if (receipt.status !== 'done') throw new Error(`this run did not finish (${receipt.status}), and a partial run is never scored`);
  const rowsText = await readFile(path.join(folder, 'kepler_episodes.json'), 'utf8').catch(() => null);
  if (rowsText === null) throw new Error('this folder has no kepler_episodes.json, so there are no episodes to score');
  const rows = (JSON.parse(rowsText) as { rows?: EpisodeRow[] }).rows ?? [];
  const seen = new Set<string>();
  for (const row of rows) {
    const key = `${row.label}|${episodeKey(row)}`;
    if (seen.has(key)) throw new Error(`episode ${episodeKey(row)} of model ${row.label} appears twice, so it would be counted twice`);
    seen.add(key);
  }
  return { folder, receipt, rows };
}

export async function scoreRun(folder: string, label = 'a'): Promise<Score> {
  const run = await readModelTestFolder(folder);
  const model = run.receipt.config.models.find((entry) => entry.label === label);
  if (model === undefined) throw new Error(`this run has no model ${label}`);
  const benchmark = benchmarkById(run.receipt.config.benchmark.id);
  if (benchmark === null) throw new Error(`this run used a benchmark Kepler does not know (${run.receipt.config.benchmark.id})`);
  const rows = run.rows.filter((row) => row.label === label);
  if (rows.length === 0) throw new Error(`this run has no episodes for ${model.id}`);
  const successes = rows.filter((row) => row.success).length;

  /** The honesty check: Kepler's rows and LeRobot's own counts are the same numbers. */
  const lerobot = await lerobotCounts(folder, label);
  if (lerobot === null) throw new Error("LeRobot's own eval_info.json is missing for a round, so the rows cannot be checked against it");
  if (lerobot.successes !== successes || lerobot.episodes !== rows.length) {
    throw new Error(
      `Kepler's rows say ${String(successes)} of ${String(rows.length)} and LeRobot's own eval_info.json says ${String(lerobot.successes)} of ${String(lerobot.episodes)}, so neither is shown`,
    );
  }

  const byTask = new Map<string, { successes: number; episodes: number }>();
  for (const row of rows) {
    const entry = byTask.get(taskName(row)) ?? { successes: 0, episodes: 0 };
    entry.episodes += 1;
    if (row.success) entry.successes += 1;
    byTask.set(taskName(row), entry);
  }
  const perTask = [...byTask.entries()].map(([task, counts]) => ({ task, ...counts }));

  /**
   * A suite is clustered by task. The clustered interval needs at least four tasks to estimate the
   * spread between them; below that the episode-level Wilson interval is shown and said to be one.
   */
  let clustered = false;
  let low: number;
  let high: number;
  let method: string;
  const clusteredAnswer =
    perTask.length > 1
      ? await clusterWilson({
          unit: 'episode',
          nesting: 'scene',
          clusters: perTask.map((task) => ({ label: task.task, successes: task.successes, trials: task.episodes })),
        })
      : null;
  if (clusteredAnswer !== null && clusteredAnswer.low !== null && clusteredAnswer.high !== null) {
    clustered = true;
    low = clusteredAnswer.low;
    high = clusteredAnswer.high;
    method = clusteredAnswer.method;
  } else {
    const interval = await wilson(successes, rows.length);
    low = interval.low;
    high = interval.high;
    method = interval.method;
  }

  const rate = successes / rows.length;
  const perEpisode = [...rows].sort(
    (a, b) => Number(a.success) - Number(b.success) || (a.task_id ?? 0) - (b.task_id ?? 0) || (a.seed ?? 0) - (b.seed ?? 0),
  );
  const tasks = perTask.length > 1 ? `, ${String(perTask.length)} tasks` : '';
  /** A fine-tuned checkpoint is a path inside the job; its name is what a person reads. */
  const modelName = model.name ?? model.id;
  return {
    label,
    modelId: modelName,
    revision: model.revision ?? '',
    benchmark: benchmark.id,
    successes,
    episodes: rows.length,
    rate,
    low,
    high,
    method,
    perTask,
    perEpisode,
    line: `${percent(rate)} · ${percent(low)}–${percent(high)}`,
    sentence: `${modelName} solved ${String(successes)} of ${String(rows.length)} episodes of ${benchmark.title}${tasks}: ${percent(rate)}, and the 95% interval is ${percent(low)} to ${percent(high)}${
      clustered
        ? ', counting each task as one cluster because episodes of one task are not independent'
        : perTask.length > 1
          ? ', counted per episode because there are too few tasks to estimate the spread between them'
          : ''
    }.`,
  };
}

/** Why two scored runs cannot be compared episode by episode, or null when they can. */
function comparabilityRefusal(a: ModelTestFolder, b: ModelTestFolder, first: string, second: string): string | null {
  const ca = a.receipt.config;
  const cb = b.receipt.config;
  if (ca.benchmark.id !== cb.benchmark.id) return `they ran different benchmarks (${ca.benchmark.id} and ${cb.benchmark.id})`;
  if (ca.pin !== cb.pin) return `they ran on different LeRobot versions (${ca.pin} and ${cb.pin})`;
  if (ca.seed !== cb.seed) return `they started from different seeds (${String(ca.seed)} and ${String(cb.seed)})`;
  const keysA = new Set(a.rows.filter((row) => row.label === first).map(episodeKey));
  const keysB = new Set(b.rows.filter((row) => row.label === second).map(episodeKey));
  const missing = [...keysA].filter((key) => !keysB.has(key)).length + [...keysB].filter((key) => !keysA.has(key)).length;
  /**
   * K31: imported Inspect Robots logs may each leave out errored trials; they are paired on the
   * trials both scored, and the sentence says how many were left out. So are real-robot trials, where
   * an operator may skip a start on one checkpoint. Kepler's own simulated runs stay strict.
   */
  const imported = (ca.pin === cb.pin && (ca.pin === 'inspect-robots' || ca.pin === 'isaac-lab-arena')) || (ca.pin === 'real' && cb.pin === 'real');
  const shared = [...keysA].filter((key) => keysB.has(key)).length;
  if (imported && shared > 0) return null;
  if (missing > 0) return `${String(missing)} episodes ran in one and not the other (${String(keysA.size)} and ${String(keysB.size)} episodes)`;
  return null;
}

/**
 * Compare two models episode by episode: both labels of one comparison folder, or two single runs
 * that share benchmark, LeRobot version, seeds and episodes. Anything else is refused by name.
 */
export async function compareModelTests(
  firstRun: { readonly folder: string; readonly label?: string },
  secondRun: { readonly folder: string; readonly label?: string },
): Promise<Comparison> {
  const firstLabel = firstRun.label ?? 'a';
  const secondLabel = secondRun.label ?? (firstRun.folder === secondRun.folder ? 'b' : 'a');
  const a = await readModelTestFolder(firstRun.folder);
  const b = firstRun.folder === secondRun.folder ? a : await readModelTestFolder(secondRun.folder);
  const refused = comparabilityRefusal(a, b, firstLabel, secondLabel);
  if (refused !== null) return { ok: false, line: "Can't compare these runs", sentence: `These two runs can't be compared episode by episode: ${refused}.` };

  const [first, second] = await Promise.all([scoreRun(firstRun.folder, firstLabel), scoreRun(secondRun.folder, secondLabel)]);
  const outcome = new Map(a.rows.filter((row) => row.label === firstLabel).map((row) => [episodeKey(row), row.success]));
  let aOnly = 0;
  let bOnly = 0;
  let ties = 0;
  for (const row of b.rows.filter((entry) => entry.label === secondLabel)) {
    const theirs = outcome.get(episodeKey(row));
    /** An episode only one side has is not a pair, never a tie. */
    if (theirs === undefined) continue;
    if (row.success && theirs === false) bOnly += 1;
    else if (!row.success && theirs === true) aOnly += 1;
    else ties += 1;
  }
  const pairs = aOnly + bOnly + ties;
  const [difference, test, reading] = await Promise.all([
    tango({ aOnly, bOnly, pairs }),
    mcnemar(aOnly, bOnly),
    sequence({ wins: bOnly, losses: aOnly, ties, budget: pairs }),
  ]);
  const stop = a.receipt.stop;
  const stoppedEarly = firstRun.folder === secondRun.folder && stop !== null ? { episodesPerTask: stop.episodesPerTask, budget: stop.budget } : null;
  const delta = difference.difference * 100;
  const lowPoints = difference.low * 100;
  const highPoints = difference.high * 100;
  const verdict =
    difference.low > 0 ? `${second.modelId} is better by ${delta.toFixed(0)} points` : difference.high < 0 ? `${first.modelId} is better by ${(-delta).toFixed(0)} points` : 'No clear difference yet';
  const short = (id: string): string => id.split('/').pop() ?? id;
  const winner = difference.low > 0 ? short(second.modelId) : difference.high < 0 ? short(first.modelId) : null;
  const line =
    stoppedEarly !== null && winner !== null
      ? `${winner} is better · stopped at ${String(stoppedEarly.episodesPerTask)} per task`
      : winner !== null
        ? `${winner} is better by ${Math.abs(delta).toFixed(0)} points`
        : 'No clear difference yet';
  return {
    ok: true,
    first,
    second,
    pairs,
    aOnly,
    bOnly,
    ties,
    deltaPoints: delta,
    lowPoints,
    highPoints,
    p: test.p,
    decided: reading.decided,
    side: reading.side,
    stoppedEarly,
    line,
    sentence: `${verdict} on the same ${String(pairs)} episodes (${points(delta)} points, 95% paired interval ${points(lowPoints)} to ${points(highPoints)}, McNemar p = ${test.p.toPrecision(2)}). ${String(bOnly)} episodes only ${second.modelId} solved and ${String(aOnly)} only ${first.modelId} solved; the other ${String(ties)} went the same way for both.${stoppedEarly !== null ? ` The job stopped after ${String(stoppedEarly.episodesPerTask)} of ${String(stoppedEarly.budget)} episodes per task because the answer was already clear.` : ''}`,
  };
}

/**
 * K31: the real robot's success rate, tightened by a simulation run of the same model on the same
 * seeds. The real run's episodes are paired with the simulation's by (task, seed); the simulation's
 * other episodes are the cheap, many trials. Unbiased however wrong the simulator is.
 */
export async function realFromSimulation(simFolder: string, realFolder: string, labels: { sim?: string; real?: string } = {}): Promise<{
  readonly estimate: number;
  readonly low: number;
  readonly high: number;
  readonly realOnlyLow: number;
  readonly realOnlyHigh: number;
  readonly gain: number;
  readonly lambda: number;
  readonly paired: number;
  readonly simOnly: number;
  readonly line: string;
  readonly sentence: string;
}> {
  const sim = (await readModelTestFolder(simFolder)).rows.filter((row) => row.label === (labels.sim ?? 'a'));
  const real = (await readModelTestFolder(realFolder)).rows.filter((row) => row.label === (labels.real ?? 'a'));
  const simByKey = new Map(sim.map((row) => [episodeKey(row), row.success ? 1 : 0]));
  const pairs = real.filter((row) => simByKey.has(episodeKey(row)));
  if (pairs.length < 2) throw new Error('fewer than two real episodes share a task and seed with the simulation run, so there is nothing to pair');
  const used = new Set(pairs.map(episodeKey));
  const unlabeled = sim.filter((row) => !used.has(episodeKey(row))).map((row) => (row.success ? 1 : 0));
  const answer = await ppi({ real: pairs.map((row) => (row.success ? 1 : 0)), pairedSim: pairs.map((row) => simByKey.get(episodeKey(row))!), unlabeledSim: unlabeled });
  const pct = (value: number): string => `${(value * 100).toFixed(0)}%`;
  return {
    estimate: answer.estimate,
    low: answer.low,
    high: answer.high,
    realOnlyLow: answer.realOnlyLow,
    realOnlyHigh: answer.realOnlyHigh,
    gain: answer.gain,
    lambda: answer.lambda,
    paired: pairs.length,
    simOnly: unlabeled.length,
    line: `Real ${pct(answer.estimate)} · ${pct(answer.low)}–${pct(answer.high)}`,
    sentence: `On the real robot: ${pct(answer.estimate)}, 95% interval ${pct(answer.low)} to ${pct(answer.high)}, from ${String(pairs.length)} real episodes paired with simulation and ${String(unlabeled.length)} more in simulation. The real episodes alone give ${pct(answer.realOnlyLow)} to ${pct(answer.realOnlyHigh)}; the simulation made the interval ${answer.gain.toFixed(1)}× narrower and is weighted ${answer.lambda.toFixed(2)} (0 means it was not trusted). The estimate stays unbiased however wrong the simulator is.`,
  };
}

/**
 * K31: does simulation rank checkpoints the way the real robot does? For checkpoints tested in
 * both, Kendall's tau-b between the two success rates, the share of checkpoint pairs simulation
 * orders as the robot does, and whether simulation would have picked the robot's best. The answer
 * to "how far can we trust our simulator for choosing what ships".
 */
export function simRealAgreement(entries: readonly { readonly name: string; readonly sim: number; readonly real: number }[]): {
  readonly tau: number;
  readonly orderedAlike: number;
  readonly pairs: number;
  readonly samePick: boolean;
  readonly line: string;
  readonly sentence: string;
} {
  if (entries.length < 2) throw new Error('agreement needs at least two checkpoints tested both in simulation and on the robot');
  let concordant = 0;
  let discordant = 0;
  let tiesSim = 0;
  let tiesReal = 0;
  let pairs = 0;
  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      const a = entries[i]!;
      const b = entries[j]!;
      const ds = Math.sign(a.sim - b.sim);
      const dr = Math.sign(a.real - b.real);
      pairs += 1;
      if (ds === 0 && dr === 0) continue;
      if (ds === 0) tiesSim += 1;
      else if (dr === 0) tiesReal += 1;
      else if (ds === dr) concordant += 1;
      else discordant += 1;
    }
  }
  const denominator = Math.sqrt((concordant + discordant + tiesSim) * (concordant + discordant + tiesReal));
  const tau = denominator === 0 ? 0 : (concordant - discordant) / denominator;
  const decided = concordant + discordant;
  const orderedAlike = decided === 0 ? 1 : concordant / decided;
  const best = (key: 'sim' | 'real'): string => [...entries].sort((x, y) => y[key] - x[key])[0]!.name;
  const samePick = best('sim') === best('real');
  return {
    tau,
    orderedAlike,
    pairs,
    samePick,
    line: `Sim ranks like the robot · τ ${tau.toFixed(2)}`,
    sentence: `Across ${String(entries.length)} checkpoints tested in simulation and on the robot, simulation orders ${String(concordant)} of ${String(decided)} pairs the way the robot does (Kendall's tau-b ${tau.toFixed(2)}), and ${samePick ? `would have picked the same best checkpoint (${best('real')})` : `would have picked ${best('sim')} where the robot's best was ${best('real')}`}.`,
  };
}
