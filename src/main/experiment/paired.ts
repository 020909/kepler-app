import type { PairedResult } from '../../shared/paired.ts';
import { wilson } from '../../shared/stats.ts';
import { mcnemar } from '../stats/index.ts';

/** The two fields pairing needs; a full episode satisfies it without a cast at the call site. */
export interface PairArm {
  readonly scene: number;
  readonly success: boolean;
  readonly notRun: string | null;
}

const Z = 1.959963984540054;

/**
 * Newcombe's paired score interval, method 10.
 *
 * Two Wilson intervals are computed separately, then joined by the phi coefficient estimated from
 * the same 2×2 table. Treating the arms as independent would be the wrong interval: the same scene
 * appears on both sides, and the correlation is what makes the paired interval narrower than two
 * unpaired ones — which is the entire reason to pair.
 */
export function newcombePaired(a: number, b: number, c: number, d: number): { difference: number; low: number; high: number; method: string } {
  const n = a + b + c + d;
  if (n === 0) return { difference: 0, low: -1, high: 1, method: 'newcombe-paired-score' };
  const p1 = (a + b) / n;
  const p2 = (a + c) / n;
  const first = wilson(a + b, n, Z);
  const second = wilson(a + c, n, Z);
  if (first === null || second === null) return { difference: p1 - p2, low: -1, high: 1, method: 'newcombe-paired-score' };
  const denominator = Math.sqrt((a + b) * (c + d) * (a + c) * (b + d));
  const phi = denominator === 0 ? 0 : (a * d - b * c) / denominator;
  const lowerTerm = (p1 - first.low) ** 2 + (second.high - p2) ** 2 - 2 * phi * (p1 - first.low) * (second.high - p2);
  const upperTerm = (first.high - p1) ** 2 + (p2 - second.low) ** 2 - 2 * phi * (first.high - p1) * (p2 - second.low);
  const difference = p1 - p2;
  return {
    difference,
    low: Math.max(-1, difference - Math.sqrt(Math.max(0, lowerTerm))),
    high: Math.min(1, difference + Math.sqrt(Math.max(0, upperTerm))),
    method: 'newcombe-paired-score',
  };
}

export function pairedSentence(result: Omit<PairedResult, 'sentence'>): string {
  const points = (value: number): string => `${value >= 0 ? '+' : ''}${(value * 100).toFixed(1)} pp`;
  const percent = (value: number): string => `${(value * 100).toFixed(1)}%`;
  const excluded = result.excluded === 0 ? '' : ` · ${result.excluded} excluded because an arm did not run`;
  return `trained ${result.trained.successes}/${result.scenes} (${percent(result.trained.rate)}) vs scripted ${result.baseline.successes}/${result.scenes} (${percent(result.baseline.rate)}): ${points(result.difference)} [${points(result.low)}, ${points(result.high)}] ${result.method} ${Math.round(result.confidence * 100)}% · McNemar p ${result.p.toFixed(4)} over ${result.trainedOnly + result.baselineOnly} discordant (${result.trainedOnly} trained-only, ${result.baselineOnly} scripted-only)${excluded}`;
}

/** Both arms, joined by scene. Scenes either arm did not run are excluded rather than counted as failures. */
export async function pairedOf(baseline: readonly PairArm[], trained: readonly PairArm[]): Promise<PairedResult | null> {
  const baselineByScene = new Map(baseline.map((episode) => [episode.scene, episode]));
  const arms = new Map(trained.map((episode) => [episode.scene, episode]));
  let both = 0;
  let trainedOnly = 0;
  let baselineOnly = 0;
  let neither = 0;
  let excluded = 0;
  let scenes = 0;
  const pairs: { scene: number; baseline: boolean; trained: boolean }[] = [];
  for (const [scene, arm] of arms) {
    const other = baselineByScene.get(scene);
    if (other === undefined) {
      excluded += 1;
      continue;
    }
    if (arm.notRun !== null || other.notRun !== null) {
      excluded += 1;
      continue;
    }
    scenes += 1;
    pairs.push({ scene, baseline: other.success, trained: arm.success });
    if (arm.success && other.success) both += 1;
    else if (arm.success) trainedOnly += 1;
    else if (other.success) baselineOnly += 1;
    else neither += 1;
  }
  if (scenes === 0) return null;
  const interval = newcombePaired(both, trainedOnly, baselineOnly, neither);
  const test = await mcnemar(trainedOnly, baselineOnly);
  const baselineSuccesses = both + baselineOnly;
  const trainedSuccesses = both + trainedOnly;
  const summary = {
    scenes,
    pairs,
    excluded,
    both,
    trainedOnly,
    baselineOnly,
    neither,
    baseline: { successes: baselineSuccesses, rate: baselineSuccesses / scenes },
    trained: { successes: trainedSuccesses, rate: trainedSuccesses / scenes },
    difference: interval.difference,
    low: interval.low,
    high: interval.high,
    confidence: 0.95,
    method: interval.method,
    p: test.p,
    pMethod: test.method,
  };
  return { ...summary, sentence: pairedSentence(summary) };
}
