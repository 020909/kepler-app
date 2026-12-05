/**
 * Two datasets, or two versions of one, side by side (K31, M2).
 *
 * What changed between them, in the terms a training run feels:
 *   - episodes only on one side, matched by content (length plus a fingerprint of the first and
 *     last actions), so a re-indexed copy is not reported as everything removed and re-added;
 *   - per action and state dimension, the shift in mean as a standardised difference (Cohen's d with
 *     the pooled spread), flagged at |d| ≥ 0.5, the conventional "medium" shift;
 *   - how many episodes the quality check flags on each side.
 */
import { rankQuality, type EpisodeSignal } from './quality.ts';

export interface FeatureShift {
  readonly feature: string;
  readonly leftMean: number;
  readonly rightMean: number;
  /** Standardised mean difference, right minus left. */
  readonly d: number;
  readonly flagged: boolean;
}

export interface DatasetDiff {
  readonly left: { readonly root: string; readonly episodes: number; readonly flagged: number };
  readonly right: { readonly root: string; readonly episodes: number; readonly flagged: number };
  readonly onlyLeft: number;
  readonly onlyRight: number;
  readonly shared: number;
  readonly shifts: readonly FeatureShift[];
  readonly line: string;
  readonly sentence: string;
}

function fingerprint(signal: EpisodeSignal): string {
  const first = signal.actions[0] ?? [];
  const last = signal.actions[signal.actions.length - 1] ?? [];
  const round = (values: readonly number[]) => values.map((value) => value.toFixed(4)).join(',');
  return `${String(signal.actions.length)}|${round(first)}|${round(last)}`;
}

function moments(signals: readonly EpisodeSignal[], pick: (signal: EpisodeSignal) => readonly (readonly number[])[]): { mean: number[]; variance: number[]; count: number } {
  const width = pick(signals[0] ?? { episode: 0, timestamps: [], states: [], actions: [] })[0]?.length ?? 0;
  const sum = new Array<number>(width).fill(0);
  const squares = new Array<number>(width).fill(0);
  let count = 0;
  for (const signal of signals) {
    for (const row of pick(signal)) {
      for (let d = 0; d < width; d += 1) {
        sum[d]! += row[d] ?? 0;
        squares[d]! += (row[d] ?? 0) ** 2;
      }
      count += 1;
    }
  }
  const mean = sum.map((value) => (count === 0 ? 0 : value / count));
  const variance = squares.map((value, d) => (count < 2 ? 0 : Math.max(0, value / count - mean[d]! ** 2)));
  return { mean, variance, count };
}

export function diffSignals(leftRoot: string, left: readonly EpisodeSignal[], rightRoot: string, right: readonly EpisodeSignal[], fps: number): DatasetDiff {
  const leftPrints = new Map<string, number>();
  for (const signal of left) leftPrints.set(fingerprint(signal), (leftPrints.get(fingerprint(signal)) ?? 0) + 1);
  let shared = 0;
  for (const signal of right) {
    const key = fingerprint(signal);
    const remaining = leftPrints.get(key) ?? 0;
    if (remaining > 0) {
      shared += 1;
      leftPrints.set(key, remaining - 1);
    }
  }
  const shifts: FeatureShift[] = [];
  for (const [name, pick] of [
    ['action', (signal: EpisodeSignal) => signal.actions],
    ['state', (signal: EpisodeSignal) => signal.states],
  ] as const) {
    const a = moments(left, pick);
    const b = moments(right, pick);
    for (let d = 0; d < Math.min(a.mean.length, b.mean.length); d += 1) {
      const pooled = Math.sqrt((a.variance[d]! + b.variance[d]!) / 2);
      const dValue = pooled <= 1e-12 ? 0 : (b.mean[d]! - a.mean[d]!) / pooled;
      shifts.push({ feature: `${name}[${String(d)}]`, leftMean: a.mean[d]!, rightMean: b.mean[d]!, d: dValue, flagged: Math.abs(dValue) >= 0.5 });
    }
  }
  shifts.sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
  const flaggedOf = (signals: readonly EpisodeSignal[]) => rankQuality(signals, fps).filter((entry) => entry.flags.length > 0).length;
  const onlyLeft = left.length - shared;
  const onlyRight = right.length - shared;
  const moved = shifts.filter((shift) => shift.flagged);
  return {
    left: { root: leftRoot, episodes: left.length, flagged: flaggedOf(left) },
    right: { root: rightRoot, episodes: right.length, flagged: flaggedOf(right) },
    onlyLeft,
    onlyRight,
    shared,
    shifts,
    line: `${String(onlyRight)} added · ${String(onlyLeft)} removed · ${String(moved.length)} features shifted`,
    sentence: `${String(shared)} episodes are in both; ${String(onlyRight)} only in the second and ${String(onlyLeft)} only in the first. ${moved.length === 0 ? 'No action or state dimension moved by half a standard deviation or more.' : `${moved.map((shift) => `${shift.feature} moved ${shift.d.toFixed(2)} sd`).slice(0, 4).join(', ')}${moved.length > 4 ? ` and ${String(moved.length - 4)} more` : ''}.`}`,
  };
}

export async function diffDatasets(leftRoot: string, rightRoot: string): Promise<DatasetDiff> {
  /** K31: any format on either side (LeRobot, ROS 2 bags, HDF5, RLDS, Zarr), read as the ranking reads it. */
  const { anyEpisodeSignals } = await import('./any.ts');
  const [a, b] = await Promise.all([anyEpisodeSignals(leftRoot), anyEpisodeSignals(rightRoot)]);
  return diffSignals(leftRoot, a.signals, rightRoot, b.signals, a.fps || b.fps);
}
