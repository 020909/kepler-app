/**
 * Open-loop action chunking leaves two fingerprints in a recording, and both are arithmetic.
 *
 * A policy that plans a chunk of actions and replays it without looking again can jump when the
 * next chunk starts: the action changes by more in one frame than it did in the frames around it.
 * When that happens at a constant spacing, the spacing is the chunk length, and the seam is where
 * the policy stopped looking. The first check finds those seams by their periodicity rather than
 * by their size alone, because one jerk is a correction and a jerk every sixteen frames is a
 * boundary.
 *
 * The second check is about time, not size. Cameras and proprioception are read on different
 * clocks, and a recorder that joins them badly leaves the action's speed profile matching the
 * state's at a lag other than zero. A policy trained on that pairing is being taught to react to
 * the world a few frames late, which looks like a tuning problem and is not one.
 *
 * Both checks are pure functions over numbers: no files, no model, no randomness. Each stays quiet
 * when it cannot decide, so a smooth recording raises nothing.
 */
import type { AuditFlag, EpisodeFrames } from '../../shared/audit.ts';

/** How many robust deviations above the median a speed has to be to count as a jump. */
export const SEAM_ROBUST_K = 6;

/** A seam's step has to stand out from both neighbours, not just from the median. */
export const SEAM_NEIGHBOUR_RATIO = 1.5;

/** Fewer than this many jumps is a correction, not a repeated boundary. */
export const SEAM_MIN_JUMPS = 3;

/** How far a spacing may drift from the median and still be the same chunk length. */
export const SEAM_SPACING_TOLERANCE = 2;

/** A period shorter than this is a vibration, not a chunk. */
export const SEAM_MIN_PERIOD = 4;

/** One flag per seam, but a dataset-wide listing does not need a thousand rows from one take. */
export const SEAM_FLAG_LIMIT = 12;

/** Lags searched, in either direction, when comparing the action clock with the state clock. */
export const LAG_SEARCH_FRAMES = 8;

/** A lag of one frame is a reader's rounding; two frames is a clock. */
export const LAG_MIN_FRAMES = 2;

/** The correlation at the best lag has to be strong in its own right. */
export const LAG_MIN_CORRELATION = 0.6;

/** And it has to beat in-step correlation by this much, or the episode is simply in step. */
export const LAG_MIN_GAIN = 0.15;

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Median absolute deviation, scaled so it estimates a standard deviation for normal noise. */
function spread(values: readonly number[]): number {
  const centre = median(values);
  return median(values.map((value) => Math.abs(value - centre))) * 1.4826;
}

/** Per-step speed of a vector signal: the norm of the difference, in units per second. */
export function stepSpeeds(vectors: readonly (readonly number[])[], fps: number): number[] {
  const speeds: number[] = [];
  for (let index = 1; index < vectors.length; index += 1) {
    const before = vectors[index - 1]!;
    const after = vectors[index]!;
    let sum = 0;
    for (let d = 0; d < Math.min(before.length, after.length); d += 1) sum += (after[d]! - before[d]!) ** 2;
    speeds.push(Math.sqrt(sum) * fps);
  }
  return speeds;
}

/** Pearson correlation of two equal-length series, or null when either has no variation. */
function correlation(a: readonly number[], b: readonly number[]): number | null {
  const n = Math.min(a.length, b.length);
  if (n < 3) return null;
  let meanA = 0;
  let meanB = 0;
  for (let index = 0; index < n; index += 1) {
    meanA += a[index]!;
    meanB += b[index]!;
  }
  meanA /= n;
  meanB /= n;
  let covariance = 0;
  let varianceA = 0;
  let varianceB = 0;
  for (let index = 0; index < n; index += 1) {
    const da = a[index]! - meanA;
    const db = b[index]! - meanB;
    covariance += da * db;
    varianceA += da * da;
    varianceB += db * db;
  }
  if (varianceA <= 1e-18 || varianceB <= 1e-18) return null;
  return covariance / Math.sqrt(varianceA * varianceB);
}

interface Jump {
  /** The frame the jump lands on: the step between `frame - 1` and `frame` is the large one. */
  frame: number;
  /** The speed of that step, in units per second. */
  speed: number;
  /** How far the speed changed across the jump, in units per second squared. */
  acceleration: number;
}

/**
 * Every action step that stands out from the episode's own motion and from its two neighbours.
 *
 * The neighbour test is what keeps a smooth curve out. A sinusoid's speed peaks twice a cycle and
 * its acceleration spikes where the speed crosses zero — an evenly spaced pattern that would read
 * as a chunk boundary if size were the only question. At a seam the speed itself is the outlier and
 * both neighbours are ordinary, so the ratio separates the two without a threshold that has to be
 * retuned per dataset.
 */
export function actionJumps(frames: EpisodeFrames): Jump[] {
  const { actions, fps } = frames;
  if (!(fps > 0) || actions.length < 3) return [];
  const speeds = stepSpeeds(actions, fps);
  if (speeds.length < 3) return [];
  const accelerations = speeds.slice(1).map((speed, index) => Math.abs(speed - speeds[index]!) * fps);
  const speedMedian = median(speeds);
  const speedSpread = spread(speeds);
  const accelerationMedian = median(accelerations);
  const accelerationSpread = spread(accelerations);
  const jumps: Jump[] = [];
  for (let index = 1; index < speeds.length - 1; index += 1) {
    const speed = speeds[index]!;
    const neighbours = Math.max(speeds[index - 1]!, speeds[index + 1]!);
    if (speed <= speedMedian + SEAM_ROBUST_K * speedSpread) continue;
    if (speed <= SEAM_NEIGHBOUR_RATIO * neighbours) continue;
    const acceleration = accelerations[index - 1]!;
    if (acceleration <= accelerationMedian + SEAM_ROBUST_K * accelerationSpread) continue;
    jumps.push({ frame: index + 1, speed, acceleration });
  }
  return jumps;
}

/**
 * The action-chunk seams in one episode, one flag per boundary, or nothing.
 *
 * Jumps within two frames of each other are one boundary seen twice (the step in and the step out),
 * so they are merged before the spacing is read. At least three boundaries have to be spaced by the
 * same number of frames, within a frame or two, before this calls it a chunk: two jumps are a
 * correction and a coincidence.
 */
export function chunkSeams(frames: EpisodeFrames): AuditFlag[] {
  const raw = actionJumps(frames);
  if (raw.length < SEAM_MIN_JUMPS) return [];
  const merged: Jump[] = [];
  for (const jump of raw) {
    const last = merged[merged.length - 1];
    if (last !== undefined && jump.frame - last.frame <= 2) {
      if (jump.speed > last.speed) merged[merged.length - 1] = jump;
      continue;
    }
    merged.push(jump);
  }
  if (merged.length < SEAM_MIN_JUMPS) return [];
  const gaps: number[] = [];
  for (let index = 1; index < merged.length; index += 1) gaps.push(merged[index]!.frame - merged[index - 1]!.frame);
  const period = median(gaps);
  if (period < SEAM_MIN_PERIOD) return [];
  const consistent = gaps.filter((gap) => Math.abs(gap - period) <= SEAM_SPACING_TOLERANCE).length;
  /** With three boundaries there are two gaps, and a chunk boundary has to explain all of them. */
  if (consistent < Math.max(2, gaps.length - 1)) return [];
  return merged.slice(0, SEAM_FLAG_LIMIT).map((jump, index) => ({
    kind: 'chunk-seam',
    episode: frames.episode,
    frame: jump.frame,
    detail:
      `the action jumps between frames ${jump.frame - 1} and ${jump.frame} at ${jump.speed.toFixed(2)} units/s, ` +
      `and the jumps repeat every ${period} frames: an open-loop chunk boundary (${index + 1} of ${merged.length})`,
    evidence: {
      period,
      seams: merged.length,
      speed: Number(jump.speed.toFixed(4)),
      acceleration: Number(jump.acceleration.toFixed(4)),
      frame: jump.frame,
    },
  }));
}

/**
 * Whether the action's speed profile matches the state's at a lag other than zero.
 *
 * Correlation is computed on the overlapping part of the two profiles at every lag from
 * `-LAG_SEARCH_FRAMES` to `+LAG_SEARCH_FRAMES`; a positive lag means the action at frame i matches
 * the state at frame i + lag, so the action is ahead. The check needs a strong best correlation and
 * a clear gain over lag zero: a slow trajectory's profile is almost unchanged by a two-frame shift,
 * and calling that a clock skew would be a false alarm on every smooth recording.
 */
export function actionStateLag(frames: EpisodeFrames): AuditFlag[] {
  const { actions, states, fps, episode } = frames;
  if (!(fps > 0)) return [];
  const actionSpeeds = stepSpeeds(actions, fps);
  const stateSpeeds = stepSpeeds(states, fps);
  const length = Math.min(actionSpeeds.length, stateSpeeds.length);
  if (length < 4 * LAG_SEARCH_FRAMES) return [];
  const a = actionSpeeds.slice(0, length);
  const s = stateSpeeds.slice(0, length);
  let best: { lag: number; r: number } | null = null;
  for (let lag = -LAG_SEARCH_FRAMES; lag <= LAG_SEARCH_FRAMES; lag += 1) {
    const from = Math.max(0, -lag);
    const to = Math.min(length, length - lag);
    if (to - from < 8) continue;
    const left = a.slice(from, to);
    const right = s.slice(from + lag, to + lag);
    const r = correlation(left, right);
    if (r === null) continue;
    if (best === null || r > best.r) best = { lag, r };
  }
  if (best === null || Math.abs(best.lag) < LAG_MIN_FRAMES) return [];
  if (best.r < LAG_MIN_CORRELATION) return [];
  const zero = correlation(a, s);
  if (zero !== null && best.r - zero < LAG_MIN_GAIN) return [];
  const ahead = best.lag > 0;
  return [
    {
      kind: 'action-lag',
      episode,
      frame: 0,
      detail:
        `the action's speed matches the state's best at a lag of ${Math.abs(best.lag)} frames ` +
        `(r ${best.r.toFixed(2)} against ${zero === null ? 'no in-step correlation' : zero.toFixed(2)} in step): ` +
        `the ${ahead ? 'action is ahead of the state' : 'state is ahead of the action'}, so the two clocks are ${Math.abs(best.lag)} frames apart`,
      evidence: {
        lag: best.lag,
        atLag: Number(best.r.toFixed(4)),
        atZero: zero === null ? null : Number(zero.toFixed(4)),
        frames: length,
      },
    },
  ];
}
