/**
 * Fairness with the statistics the gate does not compute itself.
 *
 * `assessFairness` is deliberately synchronous and cheap: it decides eligibility, not intervals. The
 * cluster-robust interval and the anytime-valid stop come from the sidecar, which is async, so they
 * live here and are attached to the same report rather than being recomputed by a surface.
 */
import { clusterWilson, sequence } from '../stats/index.ts';
import type { ClusterAnswer, ClusterDeclaration } from '../../shared/cluster.ts';
import type { SequenceAnswer } from '../../shared/seq.ts';
import { assessFairness, type FairnessInput, type FairnessReport } from './fairness.ts';

export interface FairnessStatsInput extends FairnessInput {
  /** The clusters over the paired scenes, when the caller knows the nesting. */
  readonly clusters?: ClusterDeclaration;
  /** The pair budget the sequential stop is a fraction of. */
  readonly sequentialBudget?: number;
  readonly confidence?: number;
}

export interface FairnessStatsReport extends FairnessReport {
  readonly cluster: ClusterAnswer | null;
  readonly sequential: SequenceAnswer | null;
}

export async function assessWithStats(input: FairnessStatsInput): Promise<FairnessStatsReport> {
  const report = assessFairness(input);
  const pairs = input.baseline.paired.pairs;
  const wins = pairs.filter((pair) => pair.trained && !pair.baseline).length;
  const losses = pairs.filter((pair) => !pair.trained && pair.baseline).length;
  const ties = pairs.length - wins - losses;
  const cluster = input.clusters === undefined || pairs.length === 0
    ? null
    : await clusterWilson({
        unit: input.clusters.unit,
        nesting: input.clusters.nesting,
        clusters: input.clusters.groups.map((group) => {
          const inside = pairs.filter((pair) => group.seeds.includes(pair.scene));
          return { label: group.label, successes: inside.filter((pair) => pair.trained).length, trials: inside.length };
        }),
        ...(input.confidence === undefined ? {} : { confidence: input.confidence }),
      });
  const sequential = input.sequentialBudget === undefined
    ? null
    : await sequence({ wins, losses, ties, budget: input.sequentialBudget, ...(input.confidence === undefined ? {} : { confidence: input.confidence }) });
  return { ...report, cluster, sequential };
}
