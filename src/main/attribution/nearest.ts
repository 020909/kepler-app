/**
 * Which training demonstrations a rollout episode most resembles.
 *
 * The question a failed rollout raises is not only "what went wrong" but "did this robot ever see
 * anything like it". A policy that fails inside the training distribution points at noisy or
 * inconsistent demonstrations; one that fails far outside it points at a task the data never
 * covered. Answering that needs no model and no GPU: every episode is a path through the same
 * state and action space, so the closest paths are a distance over that space.
 *
 * The comparison is deliberately simple and deterministic. Each episode's state and action rows are
 * joined into one vector per frame, both paths are resampled to a fixed number of points over
 * normalised time so a 200-frame demo and a 900-frame one are comparable, and each dimension is
 * standardised with the training set's own mean and median absolute deviation. The distance is the
 * root mean square difference over every resampled point and dimension. A dimension whose training
 * values never move contributes nothing rather than dividing by zero.
 *
 * What it is not: a learned embedding, a policy rollout, or a claim about causation. A close demo
 * means the data contains something like this path, not that the demo caused the failure. The
 * sentence that comes back says exactly that, and the out-of-distribution answer is a comparison
 * with the training set's own spread, not a model's confidence.
 */
import { readEpisodeSignals, type EpisodeSignal } from '../data/quality.ts';

/** The number of points both paths are resampled to; enough for a seam to show, cheap to compute. */
const DEFAULT_POINTS = 64;

export interface NearestCandidate {
  readonly episode: number;
  /** Root mean square standardised difference; smaller is closer. */
  readonly distance: number;
  /**
   * Signed mean difference per dimension over the resampled path, query minus training, in the
   * data's own units. Positive means the query's value was larger. The files here do not name the
   * dimensions, so the panel labels them by position (`d0`, `d1`).
   */
  readonly deltas: readonly number[];
  /** Points compared after resampling. */
  readonly points: number;
  /** True when both episodes had the same frame count, so nothing was interpolated away. */
  readonly sameLength: boolean;
  /** The suspect episode's resampled path (state dimensions then action dimensions) for the replay. */
  readonly queryPath: readonly (readonly number[])[];
  /** The closest demo's path, resampled to the same points in the same order. */
  readonly demoPath: readonly (readonly number[])[];
  readonly queryFrames: number;
  readonly demoFrames: number;
  /** Episode length in seconds, from the recording's own timestamps. */
  readonly querySeconds: number;
  readonly demoSeconds: number;
}

export interface NearestInput {
  readonly query: EpisodeSignal;
  readonly training: readonly EpisodeSignal[];
  /** How many candidates to return, closest first. Defaults to three. */
  readonly top?: number;
  /** How many robust deviations above the demos' own nearest-neighbour spacing counts as out of distribution. */
  readonly oodZ?: number;
  /** Resampled points per path. Defaults to 64; a test may ask for fewer. */
  readonly points?: number;
}

export interface NearestAnswer {
  readonly query: number;
  readonly candidates: readonly NearestCandidate[];
  /** True when the closest distance is far outside the training set's own spread. */
  readonly ood: boolean;
  /** The closest distance, or null when there was nothing to compare against. */
  readonly closest: number | null;
  /** One sentence naming the closest demo and what the comparison can and cannot support. */
  readonly sentence: string;
}

/** The width both a state row and an action row are read to, so two episodes are comparable. */
function widthsOf(signals: readonly EpisodeSignal[]): { state: number; action: number } {
  let state = Number.POSITIVE_INFINITY;
  let action = Number.POSITIVE_INFINITY;
  let sawState = false;
  let sawAction = false;
  for (const signal of signals) {
    for (const row of signal.states) {
      if (row.length === 0) continue;
      sawState = true;
      state = Math.min(state, row.length);
    }
    for (const row of signal.actions) {
      if (row.length === 0) continue;
      sawAction = true;
      action = Math.min(action, row.length);
    }
  }
  return {
    state: sawState ? state : 0,
    action: sawAction ? action : 0,
  };
}

/** One frame as one vector: the state row then the action row, each cut to its common width. */
function frameVector(signal: EpisodeSignal, index: number, widths: { state: number; action: number }): number[] {
  const out: number[] = [];
  const state = signal.states[index] ?? [];
  const action = signal.actions[index] ?? [];
  for (let d = 0; d < widths.state; d += 1) out.push(state[d] ?? 0);
  for (let d = 0; d < widths.action; d += 1) out.push(action[d] ?? 0);
  return out;
}

/** A signal's frames as vectors, using the shared widths. */
function pathOf(signal: EpisodeSignal, widths: { state: number; action: number }): number[][] {
  const frames = Math.max(signal.states.length, signal.actions.length);
  const path: number[][] = [];
  for (let index = 0; index < frames; index += 1) path.push(frameVector(signal, index, widths));
  return path;
}

/** Linear interpolation of a path to `points` samples over normalised time. */
function secondsOf(signal: EpisodeSignal): number {
  const first = signal.timestamps[0];
  const last = signal.timestamps[signal.timestamps.length - 1];
  return first === undefined || last === undefined ? 0 : Math.max(0, last - first);
}

function resample(path: readonly number[][], points: number): number[][] {
  if (path.length === 0) return [];
  if (path.length === 1) return Array.from({ length: points }, () => [...path[0]!]);
  const out: number[][] = [];
  for (let k = 0; k < points; k += 1) {
    const at = (k * (path.length - 1)) / Math.max(1, points - 1);
    const low = Math.floor(at);
    const high = Math.min(path.length - 1, low + 1);
    const fraction = at - low;
    const a = path[low]!;
    const b = path[high]!;
    const row: number[] = [];
    for (let d = 0; d < a.length; d += 1) row.push(a[d]! + (b[d]! - a[d]!) * fraction);
    out.push(row);
  }
  return out;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

interface Standardiser {
  readonly mean: readonly number[];
  readonly scale: readonly number[];
}

/**
 * The training set's own mean and spread per dimension.
 *
 * Median absolute deviation, scaled to compare with a standard deviation, is the spread because one
 * wild demonstration should not set the scale for every other. A dimension with no spread falls back
 * to the mean absolute deviation and then to 1, so a constant joint is neutral rather than infinite.
 */
function standardiserOf(paths: readonly (readonly (readonly number[])[])[]): Standardiser {
  const width = paths[0]?.[0]?.length ?? 0;
  const mean: number[] = [];
  const scale: number[] = [];
  for (let d = 0; d < width; d += 1) {
    const values = paths.flatMap((path) => path.map((row) => row[d] ?? 0));
    const centre = values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
    let mad = median(values.map((value) => Math.abs(value - centre))) * 1.4826;
    if (mad <= 1e-12) mad = values.length === 0 ? 0 : values.reduce((sum, value) => sum + Math.abs(value - centre), 0) / values.length;
    mean.push(centre);
    scale.push(mad <= 1e-12 ? 1 : mad);
  }
  return { mean, scale };
}

/** A resampled path in standardised units, paired with the raw values for the per-dimension delta. */
function standardise(path: readonly number[][], standard: Standardiser): number[][] {
  return path.map((row) => row.map((value, d) => (value - (standard.mean[d] ?? 0)) / (standard.scale[d] ?? 1)));
}

/** Root mean square difference over every resampled point and dimension. */
function distanceBetween(a: readonly (readonly number[])[], b: readonly (readonly number[])[]): number {
  const points = Math.min(a.length, b.length);
  if (points === 0) return 0;
  const width = Math.min(a[0]?.length ?? 0, b[0]?.length ?? 0);
  if (width === 0) return 0;
  let total = 0;
  for (let p = 0; p < points; p += 1) {
    for (let d = 0; d < width; d += 1) {
      const difference = (a[p]![d] ?? 0) - (b[p]![d] ?? 0);
      total += difference * difference;
    }
  }
  return Math.sqrt(total / (points * width));
}

/** Signed mean raw difference per dimension, query minus training: positive means the query is larger. */
function deltasBetween(query: readonly (readonly number[])[], training: readonly (readonly number[])[]): number[] {
  const points = Math.min(query.length, training.length);
  const width = query[0]?.length ?? 0;
  const deltas: number[] = [];
  for (let d = 0; d < width; d += 1) {
    let sum = 0;
    for (let p = 0; p < points; p += 1) sum += (query[p]![d] ?? 0) - (training[p]![d] ?? 0);
    deltas.push(points === 0 ? 0 : sum / points);
  }
  return deltas;
}

/**
 * The closest training demonstrations to a query path, and whether the query sits outside their
 * spread. Deterministic: the same signals always produce the same order and the same numbers.
 */
export function nearestDemonstrations(input: NearestInput): NearestAnswer {
  const points = Math.max(4, Math.floor(input.points ?? DEFAULT_POINTS));
  const top = Math.max(1, Math.floor(input.top ?? 3));
  const oodZ = input.oodZ ?? 3;
  const widths = widthsOf([input.query, ...input.training]);
  const queryPath = resample(pathOf(input.query, widths), points);
  const training = input.training
    .map((signal) => ({
      signal,
      path: resample(pathOf(signal, widths), points),
      frames: Math.max(signal.states.length, signal.actions.length),
    }))
    .filter((entry) => entry.path.length > 0);

  if (queryPath.length === 0 || training.length === 0) {
    return {
      query: input.query.episode,
      candidates: [],
      ood: false,
      closest: null,
      sentence: `Episode ${input.query.episode} has no comparable training demonstration in this folder, so there is nothing to place it against.`,
    };
  }

  const standard = standardiserOf(training.map((entry) => entry.path));
  const queryStandard = standardise(queryPath, standard);
  const standardised = training.map((entry) => standardise(entry.path, standard));

  const scored = training
    .map((entry, index) => ({
      episode: entry.signal.episode,
      distance: distanceBetween(queryStandard, standardised[index]!),
      deltas: deltasBetween(queryPath, entry.path),
      points,
      sameLength: entry.frames === Math.max(input.query.states.length, input.query.actions.length),
      queryPath,
      demoPath: entry.path,
      queryFrames: Math.max(input.query.states.length, input.query.actions.length),
      demoFrames: entry.frames,
      querySeconds: secondsOf(input.query),
      demoSeconds: secondsOf(entry.signal),
    }))
    .sort((a, b) => a.distance - b.distance || a.episode - b.episode);

  /**
   * What a normal distance looks like in this dataset: each demo's distance to its own nearest other
   * demo, a leave-one-out measure of the set's own spread.
   *
   * This is the comparison that can recognise an out-of-distribution rollout. Comparing the closest
   * query distance with the median of all query distances cannot: a rollout far from every demo is
   * far from the median too, so it would read as typical. Measuring against the spacing the demos
   * already have means "closer than any two demos are to each other" is the normal case, and "three
   * typical spacings away from the nearest demo" is the outlier.
   *
   * The sample is capped so a thousand-episode dataset stays cheap; the cap is every k-th demo, so
   * it is deterministic rather than random.
   */
  const typicalNearest = (() => {
    const stride = Math.max(1, Math.ceil(standardised.length / 200));
    const sample = standardised.filter((_path, index) => index % stride === 0);
    return sample.map((path, index) => {
      let nearest = Number.POSITIVE_INFINITY;
      for (let other = 0; other < sample.length; other += 1) {
        if (other === index) continue;
        nearest = Math.min(nearest, distanceBetween(path, sample[other]!));
      }
      return Number.isFinite(nearest) ? nearest : 0;
    });
  })();
  const centre = median(typicalNearest);
  const spread = median(typicalNearest.map((value) => Math.abs(value - centre))) * 1.4826;
  const closest = scored[0]!.distance;
  const z = spread > 1e-12 ? (closest - centre) / spread : closest > centre + 1e-12 ? Number.POSITIVE_INFINITY : 0;
  /*
   * With fewer than three demos there is no spacing to compare against: leave-one-out spacing is the
   * distance between the only pair, and the robust spread collapses to zero, so every query would be
   * called out of distribution. The panel still ranks; it just does not make that claim yet.
   */
  /** Three demos can still sit at identical leave-one-out distances, which collapses the spread. */
  const enoughDemos = standardised.length >= 3 && spread > 1e-12;
  const ood = enoughDemos && z > oodZ;
  const candidates = scored.slice(0, top);

  const best = candidates[0]!;
  const away = Number.isFinite(z) ? `${z.toFixed(1)} robust deviations above` : 'far beyond';
  const sentence = !enoughDemos
    ? `Episode ${input.query.episode} is closest to training demo ${best.episode} (distance ${best.distance.toFixed(2)}); with ${String(standardised.length)} training demo${standardised.length === 1 ? '' : 's'} and no measurable spread between them, there is not enough evidence to say whether it is out of distribution.`
    : ood
      ? `Episode ${input.query.episode} is closest to training demo ${best.episode} (distance ${best.distance.toFixed(2)}), ${away} the spacing between demos themselves, so this rollout looks out of distribution: the data may not cover it.`
      : `Episode ${input.query.episode} is closest to training demo ${best.episode} (distance ${best.distance.toFixed(2)}), inside the training set's own spread, so this rollout is one the data does cover; a failure here is more likely the demonstration than the task.`;

  return { query: input.query.episode, candidates, ood, closest, sentence };
}

export interface AttributeOptions {
  /** How long the reader may spend on the dataset's parquet. Defaults to the quality reader's 20 s. */
  readonly budgetMs?: number;
  readonly top?: number;
  readonly oodZ?: number;
  readonly points?: number;
  /** Injected by a test so it never needs a dataset on disk. */
  readonly read?: typeof readEpisodeSignals;
}

export interface AttributeAnswer extends NearestAnswer {
  /** The folder the comparison was made in, so a surface can say where the demos came from. */
  readonly root: string;
  /** Training episodes that were available to compare against. */
  readonly compared: number;
}

/**
 * Attribute one rollout episode inside a dataset folder to its closest training demonstrations.
 *
 * Every other episode in the folder is training data: the reader returns the dataset's own rows, and
 * this file never guesses which episodes a model saw. That is the honest reading for a demonstration
 * dataset, where the split is the folder's own; a caller with a recorded split can pass the training
 * signals to `nearestDemonstrations` directly.
 */
export async function attributeRollout(root: string, episode: number, options: AttributeOptions = {}): Promise<AttributeAnswer> {
  if (!Number.isInteger(episode) || episode < 0) throw new Error(`${String(episode)} is not an episode number; use zero or more.`);
  const read = options.read ?? readEpisodeSignals;
  const { signals } = await read(root, options.budgetMs ?? 20_000);
  const query = signals.find((signal) => signal.episode === episode);
  if (query === undefined) {
    const listed = signals.length === 0 ? 'no episodes could be read' : `it holds ${signals.map((signal) => signal.episode).slice(0, 8).join(', ')}${signals.length > 8 ? ', …' : ''}`;
    throw new Error(`There is no episode ${episode} in ${root}: ${listed}, so there is nothing to attribute.`);
  }
  const training = signals.filter((signal) => signal.episode !== episode);
  const answer = nearestDemonstrations({
    query,
    training,
    ...(options.top === undefined ? {} : { top: options.top }),
    ...(options.oodZ === undefined ? {} : { oodZ: options.oodZ }),
    ...(options.points === undefined ? {} : { points: options.points }),
  });
  return { ...answer, root, compared: training.length };
}
