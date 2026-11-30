/**
 * The interval for a rate whose observations are nested, over the unit the caller declares.
 *
 * Wilson and McNemar both assume independent observations, and a robot corpus almost never
 * has them. Two hundred episodes driven in one scene are not two hundred independent trials;
 * thirty frames of one object are not thirty trials. The research's through-line is that the
 * unit of replication changes at every layer and computing the interval over the wrong one is
 * the most common way a robot number inflates — so this interval is computed over the clusters
 * the caller names, and the sentence a person reads says which unit it used and how many
 * clusters it saw.
 *
 * The arithmetic is in the sidecar (`sidecar/src/intervals.rs`), beside Wilson and Newcombe, and
 * it reuses the same Wilson function at an effective sample size. This module is the vocabulary,
 * the refusal sentence, and the line; it is not a second implementation of anything.
 */
import type { NestingName, UnitName } from './design.ts';
import { pluralOf } from './design.ts';

/** The method's own name, which every cluster-robust interval carries. */
export const CLUSTER_METHOD = 'cluster-robust-wilson';

/** One cluster: the successes and trials inside it, summed because its rows are not independent. */
export interface ClusterCount {
  readonly label?: string;
  readonly successes: number;
  readonly trials: number;
}

/** A cluster, named by the seeds (or episodes) inside it, as a caller declares it before the run. */
export interface ClusterGroup {
  readonly label: string;
  readonly seeds: readonly number[];
}

/**
 * The clusters over a comparison's shared seeds, declared by the caller.
 *
 * The counts are not declared: they are read off the two arms over the seeds in each group,
 * because a count a caller typed is a count nobody can check against the rollouts.
 */
export interface ClusterDeclaration {
  readonly unit: UnitName;
  readonly nesting: NestingName;
  readonly groups: readonly ClusterGroup[];
}

/** A cluster declaration: the unit, what it is nested in, and the clusters themselves. */
export interface ClusterRequest {
  readonly unit: UnitName;
  readonly nesting: NestingName;
  readonly clusters: readonly ClusterCount[];
  readonly confidence?: number;
}

/** The interval, or the refusal that says how many clusters it would need. */
export interface ClusterAnswer {
  readonly method: string;
  readonly confidence: number;
  readonly unit: UnitName;
  readonly nesting: NestingName;
  readonly clusters: number;
  readonly episodes: number;
  readonly point: number | null;
  readonly low: number | null;
  readonly high: number | null;
  /** The effective sample size the interval was computed at. */
  readonly effective: number | null;
  /** The robust variance over the independent one; one or more means the clustering costs information. */
  readonly designEffect: number | null;
  /** The intra-cluster correlation implied by the design effect. */
  readonly icc: number | null;
  readonly refusal: string | null;
  /** How many clusters the interval would need, when it was refused for too few. */
  readonly needed: number | null;
}

/**
 * `71.0% [64.1, 77.0] · cluster-robust-wilson 95 · 200 episodes nested in 8 scenes · design effect 3.4 · icc 0.30`
 *
 * The unit and the nesting are in the line because an interval that is robust over a unit
 * nobody named is not checkable: a reader has to be able to see that the 200 trials were
 * eight scenes, not 200.
 */
export function clusterSentence(answer: ClusterAnswer): string {
  if (answer.refusal !== null) return answer.refusal;
  if (answer.point === null || answer.low === null || answer.high === null) {
    return 'no interval: the answer carries no bounds and no refusal, which is a bug rather than a number';
  }
  const percent = (value: number): string => (value * 100).toFixed(1);
  const confidence = Math.round(answer.confidence * 100);
  const parts = [
    `${percent(answer.point)}% [${percent(answer.low)}, ${percent(answer.high)}]`,
    `${answer.method} ${String(confidence)}`,
    `${String(answer.episodes)} ${pluralOf(answer.unit)} nested in ${String(answer.clusters)} ${pluralOf(answer.nesting)}`,
  ];
  if (answer.designEffect !== null) parts.push(`design effect ${answer.designEffect.toFixed(1)}`);
  if (answer.icc !== null) parts.push(`icc ${answer.icc.toFixed(2)}`);
  return parts.join(' \u00b7 ');
}
