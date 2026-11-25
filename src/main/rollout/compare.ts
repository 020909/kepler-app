/**
 * Two runs, and whether the difference between them can be told apart from the noise inside them.
 *
 * This is the join the loop was missing: the takes record what each episode covered and the
 * parameters that produced it, so a comparison is arithmetic over files rather than a claim typed
 * by a person. Every summary carries the per episode numbers, so a station can show the
 * distribution instead of two means standing in for it.
 */
import { meanDifference, meanEstimate, type DifferenceEstimate, type Estimate } from '../../shared/stats.ts';
import type { Take } from './index.ts';

export interface RunSummary {
  readonly attemptId: string;
  /** Which policy produced these takes: a fit and a hand written controller are different runs. */
  readonly policy: string;
  /** The parameters the takes recorded, which is what the run actually used. */
  readonly config: Readonly<Record<string, number>>;
  readonly episodes: number;
  readonly meanCoverage: Estimate | null;
  readonly meanBestCoverage: Estimate | null;
  /** Every episode's finishing coverage, so a reader can recompute or draw it. */
  readonly coverages: readonly number[];
}

export interface RunComparison {
  readonly left: RunSummary;
  readonly right: RunSummary;
  /** Parameters that differ between the two runs, by name. Empty when they were the same run. */
  readonly differing: readonly string[];
  readonly delta: DifferenceEstimate | null;
  /** True only when the interval on the difference excludes zero. */
  readonly resolved: boolean;
  /** The sentence a station shows, which never claims more than the arithmetic does. */
  readonly sentence: string;
}

const configOf = (takes: readonly Take[]): Record<string, number> => {
  const given = takes[0]?.params ?? {};
  const config: Record<string, number> = {};
  for (const [key, value] of Object.entries(given)) {
    if (typeof value === 'number') config[key] = value;
  }
  return config;
};

export function summarise(attemptId: string, takes: readonly Take[]): RunSummary {
  const ordered = [...takes].sort((left, right) => left.episode - right.episode);
  return {
    attemptId,
    policy: ordered[0]?.policy ?? '',
    config: configOf(ordered),
    episodes: ordered.length,
    meanCoverage: meanEstimate(ordered.map((take) => take.coverage)),
    meanBestCoverage: meanEstimate(ordered.map((take) => take.bestCoverage ?? take.coverage)),
    coverages: ordered.map((take) => take.coverage),
  };
}

const percent = (value: number): string => `${(value * 100).toFixed(1)} points`;

/**
 * The comparison itself.
 *
 * Two refusals are the point of it. A run with fewer than two episodes gets no interval, because
 * one episode has no spread. And two runs whose parameters do not differ get `differing: []` and a
 * sentence that says so, rather than a difference between two names for the same run.
 */
export function compareRuns(left: RunSummary, right: RunSummary): RunComparison {
  const keys = new Set([...Object.keys(left.config), ...Object.keys(right.config)]);
  const differing = [...keys].filter((key) => left.config[key] !== right.config[key]).sort();
  /** The policy is part of what a run is, so a fit compared with a controller names that first. */
  if (left.policy !== right.policy) differing.unshift('policy');
  const delta = meanDifference(left.coverages, right.coverages);
  const resolved = delta !== null && (delta.low > 0 || delta.high < 0);

  const named = differing.length === 1 ? `${differing[0]} differs` : `${differing.join(', ')} differ`;
  const sentence =
    differing.length === 0
      ? `no parameter differs between these two runs: ${left.episodes} and ${right.episodes} episodes of the same configuration`
      : delta === null
        ? `${named}, but a run with fewer than two episodes has no spread to compare`
        : resolved
          ? `${named} and the coverage moves ${percent(delta.difference)} (${percent(delta.low)} to ${percent(delta.high)}), which is more than these episodes can explain`
          : `${named} but the coverage moves ${percent(delta.difference)} (${percent(delta.low)} to ${percent(delta.high)}), which these episodes cannot separate from noise`;

  return { left, right, differing, delta, resolved, sentence };
}
