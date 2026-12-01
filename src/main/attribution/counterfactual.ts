/**
 * Counterfactual ranking: which single change, if removed, flips the outcome?
 *
 * A divergence says when two runs parted; it does not say why. The ablation set is the causal test:
 * repeat the failed episode with one factor removed, count how often the outcome flips, and rank by
 * that rate with a Wilson interval. A factor with no flips is not a cause. If no factor flips, the
 * failure is reported as coupled rather than assigned to whichever ablation was tried first, and a
 * factor with one trial is reported as insufficient rather than ranked.
 */
import { wilson } from '../../shared/stats.ts';
import type { DivergenceResult } from './align.ts';

export interface AblationResult {
  readonly factor: string;
  readonly trials: number;
  readonly flips: number;
}

export interface RankedCause {
  readonly factor: string;
  readonly trials: number;
  readonly flips: number;
  readonly rate: number;
  readonly low: number;
  readonly high: number;
  readonly rank: number;
}

export type AttributionVerdict = 'cause' | 'coupled' | 'insufficient';

export interface AttributionReport {
  readonly divergence: DivergenceResult;
  readonly causes: readonly RankedCause[];
  readonly verdict: AttributionVerdict;
  readonly sentence: string;
}

export interface AttributionOptions {
  readonly minimumTrials?: number;
  readonly limit?: number;
}

export function rankCauses(ablations: readonly AblationResult[], options: AttributionOptions = {}): { causes: readonly RankedCause[]; verdict: AttributionVerdict } {
  const minimum = options.minimumTrials ?? 2;
  const eligible = ablations.filter((ablation) => ablation.trials >= minimum && ablation.flips > 0);
  const causes: RankedCause[] = [];
  for (const ablation of eligible) {
    const estimate = wilson(ablation.flips, ablation.trials);
    if (estimate === null) continue;
    causes.push({ factor: ablation.factor, trials: ablation.trials, flips: ablation.flips, rate: estimate.value, low: estimate.low, high: estimate.high, rank: 0 });
  }
  causes.sort((left, right) => (right.rate === left.rate ? right.trials - left.trials : right.rate - left.rate));
  const ranked = causes.map((cause, index) => ({ ...cause, rank: index + 1 }));
  const anyEligible = ablations.some((ablation) => ablation.trials >= minimum);
  const verdict: AttributionVerdict = ranked.length > 0 ? 'cause' : anyEligible ? 'coupled' : 'insufficient';
  const limited = options.limit === undefined ? ranked : ranked.slice(0, options.limit);
  return { causes: limited, verdict };
}

export function attributionReport(divergence: DivergenceResult, ablations: readonly AblationResult[], options: AttributionOptions = {}): AttributionReport {
  const { causes, verdict } = rankCauses(ablations, options);
  const lead = causes[0];
  const sentence = verdict === 'cause' && lead !== undefined
    ? `${divergence.sentence}; the leading cause is ${lead.factor}, which flipped ${lead.flips} of ${lead.trials} (${(lead.rate * 100).toFixed(0)}%, ${(lead.low * 100).toFixed(0)}-${(lead.high * 100).toFixed(0)}%)`
    : verdict === 'coupled'
      ? `${divergence.sentence}; no single ablation flipped an outcome, so the failure is coupled and this report does not name one cause`
      : `${divergence.sentence}; fewer than ${options.minimumTrials ?? 2} trials per ablation, so no cause can be ranked`;
  return { divergence, causes, verdict, sentence };
}
