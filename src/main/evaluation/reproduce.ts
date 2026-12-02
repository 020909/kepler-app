/**
 * Reproducing a sealed comparison from its bundle, in a folder that holds nothing else.
 *
 * The point of exporting a bundle is that somebody who was not here can check the number. That makes
 * the claim's per-episode vector the unit of proof: the two arms' outcome on every paired scene is
 * enough to rebuild the 2x2 table, the paired interval and the exact test, and a claim whose stated
 * numbers disagree with its own vector is caught by arithmetic rather than by trust.
 *
 * Nothing here reads a project, a log or a live process. It reads one `claim.json` and calls the same
 * statistics the run called, which is what makes it a reproduction rather than a second opinion.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { mcnemar, newcombe } from '../stats/index.ts';
import type { Claim, ClaimComparison, ComparisonEpisode } from '../../shared/claim.ts';

/** The 2x2 a vector folds into, counted rather than quoted. */
export interface ReproducedTable {
  readonly pairs: number;
  readonly both: number;
  readonly baselineOnly: number;
  readonly candidateOnly: number;
  readonly neither: number;
  readonly baselineRate: number;
  readonly candidateRate: number;
}

export interface ReproducedNumbers {
  readonly table: ReproducedTable;
  readonly difference: number;
  readonly low: number;
  readonly high: number;
  readonly p: number;
}

export interface Reproduction {
  /** True only when every claimed number was rebuilt to within the tolerance below. */
  readonly ok: boolean;
  readonly numbers: ReproducedNumbers | null;
  /** The numbers the claim states beside the ones just computed, in the order a person reads them. */
  readonly disagreements: readonly string[];
  readonly sentence: string;
}

/**
 * The tolerance is the interval arithmetic's own, not a fudge: the claim stores full precision and
 * the sidecar returns doubles, so anything above this is a disagreement and anything below it is the
 * same number printed twice.
 */
const TOLERANCE = 1e-9;

export function foldVector(episodes: readonly ComparisonEpisode[]): ReproducedTable {
  let both = 0;
  let baselineOnly = 0;
  let candidateOnly = 0;
  let neither = 0;
  for (const episode of episodes) {
    if (episode.baseline && episode.candidate) both += 1;
    else if (episode.baseline) baselineOnly += 1;
    else if (episode.candidate) candidateOnly += 1;
    else neither += 1;
  }
  const pairs = episodes.length;
  return {
    pairs,
    both,
    baselineOnly,
    candidateOnly,
    neither,
    baselineRate: pairs === 0 ? 0 : (both + baselineOnly) / pairs,
    candidateRate: pairs === 0 ? 0 : (both + candidateOnly) / pairs,
  };
}

/** The interval and the exact test, recomputed from the vector alone. */
export async function recomputeNumbers(episodes: readonly ComparisonEpisode[]): Promise<ReproducedNumbers> {
  const table = foldVector(episodes);
  if (table.pairs === 0) throw new Error('a comparison with no paired episodes has no interval to reproduce');
  const interval = await newcombe(
    { successes: table.both + table.candidateOnly, trials: table.pairs },
    { successes: table.both + table.baselineOnly, trials: table.pairs },
  );
  const test = await mcnemar(table.baselineOnly, table.candidateOnly);
  return { table, difference: interval.difference, low: interval.low, high: interval.high, p: test.p };
}

const percent = (value: number): string => `${(value * 100).toFixed(1)}%`;

/** Recompute one comparison and compare it against the numbers the claim states. */
export async function reproduceComparison(comparison: ClaimComparison): Promise<Reproduction> {
  const numbers = await recomputeNumbers(comparison.episodes);
  const disagreements: string[] = [];
  if (Math.abs(numbers.difference - comparison.difference) > TOLERANCE) {
    disagreements.push(
      `the claim says a difference of ${percent(comparison.difference)} and its vector gives ${percent(numbers.difference)}`,
    );
  }
  if (Math.abs(numbers.low - comparison.low) > TOLERANCE || Math.abs(numbers.high - comparison.high) > TOLERANCE) {
    disagreements.push(
      `the claim says [${percent(comparison.low)}, ${percent(comparison.high)}] and its vector gives [${percent(numbers.low)}, ${percent(numbers.high)}]`,
    );
  }
  if (Math.abs(numbers.p - comparison.p) > TOLERANCE) {
    disagreements.push(`the claim says p = ${comparison.p} and its vector gives p = ${numbers.p}`);
  }
  if (numbers.table.pairs !== comparison.eligibility.pairs) {
    disagreements.push(
      `the claim's eligibility proof counts ${comparison.eligibility.pairs} pairs and its vector holds ${numbers.table.pairs}`,
    );
  }
  const ok = disagreements.length === 0;
  const sentence = ok
    ? `reproduced · ${numbers.table.pairs} paired scenes · ${percent(numbers.difference)} [${percent(numbers.low)}, ${percent(numbers.high)}] · p ${numbers.p.toFixed(4)}`
    : `not reproduced · ${disagreements.join('; ')}`;
  return { ok, numbers, disagreements, sentence };
}

/**
 * Reproduce the comparison inside an exported bundle, from the claim file alone.
 *
 * The folder is resolved and read; nothing beside `claim.json` is opened, so a copy of the claim in
 * an empty directory reproduces exactly what the original does. A single-arm claim is not a failure
 * here — it is a document with no comparison in it — and says so rather than reporting `ok`, because
 * a verification that passes on a document it did not check is the thing this file exists to avoid.
 */
export async function reproduceBundle(directory: string): Promise<Reproduction> {
  const file = path.join(path.resolve(directory), 'claim.json');
  let claim: Claim;
  try {
    claim = JSON.parse(await readFile(file, 'utf8')) as Claim;
  } catch (error) {
    return {
      ok: false,
      numbers: null,
      disagreements: [`${file} cannot be read: ${String((error as Error).message ?? error)}`],
      sentence: `nothing to reproduce: ${file} cannot be read`,
    };
  }
  const comparison = claim.comparison ?? null;
  if (comparison === null) {
    return {
      ok: false,
      numbers: null,
      disagreements: [],
      sentence: 'this claim carries no comparison, so there is no interval or p value in it to reproduce',
    };
  }
  return reproduceComparison(comparison);
}
