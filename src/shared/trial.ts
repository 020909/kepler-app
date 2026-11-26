/**
 * The paired trial (spec 2.21).
 *
 * Runs the candidate and the baseline over the same sample, one state at a time, with the arm label
 * hidden until the outcome is scored. Three things here are the point, and none of them is decoration:
 *
 *  1. **Interleaving.** The order alternates arm by state, so drift in lighting, temperature and the
 *     operator's own fatigue is shared between the arms rather than attached to whichever ran second.
 *     A trial that runs every A then every B measures the afternoon as much as the policy.
 *  2. **Blinding.** A row reads `A` or `B` until it is scored, and only then flips to `cand` or `base`.
 *     The label cannot be known while the episode is being judged, or the judgement is of the label.
 *  3. **The shape.** One row per state per arm, because that is the only shape a paired statistic can
 *     be computed from: a rate per arm throws away which states the two arms disagreed on, and the
 *     disagreement is the entire measurement.
 */

/** One state the trial runs both arms over. */
export interface TrialState {
  /** The state's own identity: an episode index, a captured pose id, a simulator state hash. */
  readonly id: string;
  /** What the state is, in the sample's words, so a row can be read without a second table. */
  readonly label: string;
}

/** The arm: which side of the pair this is. Named for the policy, never for the outcome. */
export type Arm = 'candidate' | 'baseline';

/** The two letters a row wears while it is blind. Fixed, so the letters cannot leak the arms. */
export const ARM_LETTER: Readonly<Record<Arm, 'A' | 'B'>> = { candidate: 'A', baseline: 'B' };

/** One side of one row: the arm, and the outcome when it has been scored. */
export interface TrialCell {
  readonly arm: Arm;
  /** True or false once scored, null while the episode has not been run or has no outcome. */
  readonly success: boolean | null;
}

export interface TrialRow {
  readonly state: TrialState;
  readonly cells: readonly TrialCell[];
}

/**
 * The plan: for each state, both arms, alternating which goes first.
 *
 * Even states run the candidate first and odd states the baseline, so the first-move advantage is
 * spread evenly across the arms instead of sitting on one of them for the whole trial.
 */
export function planOf(states: readonly TrialState[]): readonly { readonly state: TrialState; readonly arm: Arm }[] {
  const plan: { state: TrialState; arm: Arm }[] = [];
  states.forEach((state, at) => {
    const order: readonly Arm[] = at % 2 === 0 ? ['candidate', 'baseline'] : ['baseline', 'candidate'];
    for (const arm of order) plan.push({ state, arm });
  });
  return plan;
}

/** The label a row wears: its letter while blind, its arm once the row is scored. */
export function labelOf(cell: TrialCell, revealed: boolean): string {
  if (!revealed) return ARM_LETTER[cell.arm];
  return cell.arm === 'candidate' ? 'cand' : 'base';
}

/** A row is resolved when both of its cells have an outcome, and only then can its labels be shown. */
export function resolved(row: TrialRow): boolean {
  return row.cells.length === 2 && row.cells.every((cell) => cell.success !== null);
}

/** A row only one arm has run: hatched in the surface, and never counted in the statistic. */
export function halfRun(row: TrialRow): boolean {
  const scored = row.cells.filter((cell) => cell.success !== null).length;
  return scored > 0 && scored < row.cells.length;
}

/** The paired counts: the cells where the arms agreed, and the ones where they did not. */
export interface PairCounts {
  readonly pairs: number;
  /** Candidate succeeded where the baseline did not. */
  readonly candidateOnly: number;
  /** Baseline succeeded where the candidate did not. */
  readonly baselineOnly: number;
  /** Both succeeded. */
  readonly both: number;
  /** Neither succeeded. */
  readonly neither: number;
  /** Rows with only one arm scored, which are excluded from every count above. */
  readonly halfRun: number;
}

export function countsOf(rows: readonly TrialRow[]): PairCounts {
  let pairs = 0;
  let candidateOnly = 0;
  let baselineOnly = 0;
  let both = 0;
  let neither = 0;
  let half = 0;
  for (const row of rows) {
    if (halfRun(row)) {
      half += 1;
      continue;
    }
    if (!resolved(row)) continue;
    const candidate = row.cells.find((cell) => cell.arm === 'candidate')?.success ?? null;
    const baseline = row.cells.find((cell) => cell.arm === 'baseline')?.success ?? null;
    if (candidate === null || baseline === null) continue;
    pairs += 1;
    if (candidate && baseline) both += 1;
    else if (candidate) candidateOnly += 1;
    else if (baseline) baselineOnly += 1;
    else neither += 1;
  }
  return { pairs, candidateOnly, baselineOnly, both, neither, halfRun: half };
}

/**
 * The paired statistic: McNemar's exact test over the discordant pairs.
 *
 * Only the rows where the arms disagreed carry information about which policy is better; the rows
 * where both succeeded and both failed say the state was easy or impossible and say nothing about
 * the difference. That is why the discordant counts are the whole test, and why a trial reported as
 * two rates cannot answer the question it was run to answer.
 */
export interface PairVerdict {
  /** The two-tailed exact p value, or null when there is nothing discordant to test. */
  readonly p: number | null;
  readonly discordant: number;
  /** The difference in success rate across the paired rows, candidate minus baseline. */
  readonly delta: number;
  readonly sentence: string;
}

function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let at = 1; at <= k; at += 1) result = (result * (n - k + at)) / at;
  return result;
}

export function verdictOf(counts: PairCounts, alpha = 0.05): PairVerdict {
  const discordant = counts.candidateOnly + counts.baselineOnly;
  const delta = counts.pairs === 0 ? 0 : (counts.candidateOnly - counts.baselineOnly) / counts.pairs;
  if (discordant === 0) {
    return {
      p: null,
      discordant: 0,
      delta,
      sentence:
        counts.pairs === 0
          ? 'no state has both arms scored, so there is no pair to compare'
          : `${counts.pairs} pairs and no disagreement: the two arms did not differ on a single state, so nothing here distinguishes them`,
    };
  }
  const tail = (at: number): number => choose(discordant, at) * 0.5 ** discordant;
  const extreme = Math.min(counts.candidateOnly, counts.baselineOnly);
  let p = 0;
  for (let at = 0; at <= extreme; at += 1) p += tail(at);
  p = Math.min(1, p * 2);
  const direction =
    counts.candidateOnly > counts.baselineOnly
      ? 'the candidate won more of the states the arms disagreed on'
      : counts.candidateOnly < counts.baselineOnly
        ? 'the baseline won more of the states the arms disagreed on'
        : 'the disagreements split evenly';
  return {
    p,
    discordant,
    delta,
    sentence: `${counts.pairs} pairs, ${discordant} discordant: ${direction}, exact p ${p.toFixed(3)} against ${alpha}`,
  };
}

/** The line the trial's head carries: `14 of 40 · paired · 7 and 7 failures`. */
export function trialLine(rows: readonly TrialRow[], counts: PairCounts): string {
  const scored = rows.filter((row) => resolved(row)).length;
  const failures = counts.neither + counts.candidateOnly + counts.baselineOnly;
  return `${scored} of ${rows.length} \u00b7 paired \u00b7 ${failures} ${
    failures === 1 ? 'disagreement or shared failure' : 'disagreements or shared failures'
  }`;
}

/** What a caller asks: the folder, the sample's own name, and the two evaluations that scored it. */
export interface TrialRequest {
  readonly root?: string;
  readonly sample: string;
  readonly arms: { readonly candidate: string; readonly baseline: string };
}

/** One read of the trial: the rows, the paired counts, the statistic and the interleaving plan. */
export interface TrialReport {
  readonly sample: string;
  readonly rows: readonly TrialRow[];
  readonly counts: PairCounts;
  readonly verdict: PairVerdict;
  readonly line: string;
  /** The order a live trial would run these in: the interleaving, arm by state. */
  readonly plan: readonly { readonly state: string; readonly arm: string }[];
  /** Why there is nothing to pair, when there is none. */
  readonly refusal: string | null;
}
