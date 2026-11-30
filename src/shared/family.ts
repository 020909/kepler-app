/**
 * A family of comparisons, and the correction that belongs to it.
 *
 * The finding this module answers, in one sentence: a comparison of four suites against
 * four policies is twelve uncorrected tests, and the product whose whole claim is that
 * its numbers are checkable was printing twelve p-values under one heading with no
 * correction anywhere. Holm's step-down is the correction — it dominates Bonferroni at
 * every family size, which is strictly better than what the most careful published work
 * in this space applies.
 *
 * Three rules live here rather than in a surface, because a surface cannot enforce them:
 *
 * - **The family is declared by the caller, never guessed.** A correction needs to know
 *   which tests the reader treats as one search, and inferring that from whatever rows
 *   happen to be on screen is how a corrected p-value gets a family it never had.
 * - **The family is named on the output.** An adjusted number whose family is invisible
 *   is worse than a raw one: a reader cannot tell `p = 0.03` corrected over four tests
 *   from `p = 0.03` corrected over forty.
 * - **A family of one is not corrected, and it is not a p of 1.** Below two comparisons
 *   the honest output is that no correction applies, and the surface prints that
 *   sentence instead of a number a reader could mistake for a test that ran.
 *
 * The arithmetic is in the sidecar (`sidecar/src/multiplicity.rs`), which is the one
 * place this product computes a correction. This module holds the vocabulary and the
 * sentences; it deliberately does not reimplement the step-down, because two
 * implementations of one correction is how a product ends up with two answers.
 */
/** The method's own name, which every corrected number carries. */
export const HOLM_METHOD = 'holm-bonferroni';

/** The two-sided five percent alpha a family is corrected at unless the caller says otherwise. */
export const FAMILY_ALPHA = 0.05;

/** One comparison as the caller declares it: a label a reader can say, and its raw p. */
export interface FamilyMember {
  readonly label: string;
  readonly p: number;
}

/**
 * The family, declared before the correction is asked for.
 *
 * `name` is what the reader sees beside every adjusted value, so it has to say what was
 * searched — "LIBERO-4 suites × 4 policies, main checkpoint" rather than "the report".
 */
export interface ComparisonFamily {
  readonly name: string;
  readonly alpha?: number;
  readonly members: readonly FamilyMember[];
}

/**
 * A family together with which of its members the pair being evaluated is.
 *
 * The label is explicit rather than inferred from the p-value, because a row that finds
 * its own place by matching a number is a row that attaches the wrong correction the
 * moment two comparisons share a p.
 */
export interface FamilyDeclaration {
  readonly family: ComparisonFamily;
  readonly comparison: string;
}

/** One comparison's place in its family, as the sidecar returns it. */
export interface FamilyTest {
  readonly label: string;
  readonly raw: number;
  readonly adjusted: number | null;
  /** One for the smallest raw p, up to the family size. */
  readonly rank: number;
  readonly rejected: boolean;
}

/** The correction over a family, named on the output. */
export interface FamilyAnswer {
  readonly method: string;
  readonly family: string;
  readonly alpha: number;
  readonly count: number;
  /** False when the family holds fewer than two comparisons, and then `refusal` says so. */
  readonly applicable: boolean;
  readonly refusal: string | null;
  /** How many comparisons survive at `alpha`, or null when no correction was computed. */
  readonly survivors: number | null;
  readonly tests: readonly FamilyTest[];
}

/**
 * One comparison's place in its family, carried on the comparison itself.
 *
 * `adjusted` is null when the correction did not apply, which is a different fact from
 * an adjusted p of 1 and is printed as a sentence rather than as a number.
 */
export interface FamilyCorrection {
  readonly family: string;
  readonly alpha: number;
  readonly count: number;
  readonly applicable: boolean;
  readonly refusal: string | null;
  readonly survivors: number | null;
  readonly label: string;
  readonly raw: number;
  readonly adjusted: number | null;
  readonly rank: number;
  readonly rejected: boolean;
}

/** The sentence a surface prints when nothing declared a family, so nothing was corrected. */
export const NO_FAMILY_DECLARED = 'no comparison family declared, so no correction applies';

/** Why a family cannot be corrected as declared, or null when it can. */
export function familyRefusal(family: ComparisonFamily): string | null {
  if (family.name.trim() === '') {
    return 'a correction needs the family it belongs to: an adjusted p-value whose family is invisible is worse than a raw one';
  }
  if (family.members.length === 0) {
    return `the family "${family.name}" declares no comparison, so there is nothing to correct`;
  }
  const seen = new Set<string>();
  for (const member of family.members) {
    const label = member.label.trim();
    if (label === '') {
      return `a comparison in the family "${family.name}" has no label, and a correction a reader cannot name is one they cannot check`;
    }
    if (seen.has(label)) {
      return `the family "${family.name}" names two comparisons ${JSON.stringify(label)}, so a correction could not tell them apart`;
    }
    seen.add(label);
    if (!Number.isFinite(member.p) || member.p < 0 || member.p > 1) {
      return `the comparison ${JSON.stringify(label)} carries a p of ${String(member.p)}, which is not a probability`;
    }
  }
  return null;
}

/** `p 0.045`, or `p < 0.001` rather than a rounded zero. */
export function pText(p: number): string {
  if (!Number.isFinite(p)) return 'no p';
  if (p < 0.001) return 'p < 0.001';
  return `p ${p.toFixed(3)}`;
}

const quoted = (name: string): string => JSON.stringify(name);

function countOf(count: number): string {
  return count === 1 ? 'one comparison' : `${String(count)} comparisons`;
}

/**
 * One comparison's place, as the surface beside that comparison prints it.
 *
 * This is the sentence that replaces a bare `p 0.031` on a verdict line: the adjusted
 * value, the raw one it came from, how many tests the family held, and the family's
 * name. When no family applies it says so — `p 0.031` uncorrected and named as such is
 * an honest number, and `p 1` would be a fabricated one.
 */
export function correctionSentence(correction: FamilyCorrection): string {
  if (!correction.applicable) {
    return `no correction: the family ${quoted(correction.family)} holds ${countOf(correction.count)}`;
  }
  const adjusted = correction.adjusted === null ? 'no adjusted value' : pText(correction.adjusted);
  return `${adjusted} (raw ${pText(correction.raw).replace(/^p /, '')}) \u00b7 Holm\u2013Bonferroni over ${String(correction.count)} \u00b7 family ${quoted(correction.family)}`;
}

/** Which comparison in the answer is the one a caller asked about, or a refusal naming the labels. */
export function memberOf(answer: FamilyAnswer, label: string): FamilyCorrection {
  const test = answer.tests.find((entry) => entry.label === label);
  if (test === undefined) {
    const labels = answer.tests.map((entry) => JSON.stringify(entry.label)).join(', ');
    throw new Error(
      `the family "${answer.family}" has no comparison called ${JSON.stringify(label)}, so no correction can be attached to it: the family names ${labels}`,
    );
  }
  return {
    family: answer.family,
    alpha: answer.alpha,
    count: answer.count,
    applicable: answer.applicable,
    refusal: answer.refusal,
    survivors: answer.survivors,
    label: test.label,
    raw: test.raw,
    adjusted: test.adjusted,
    rank: test.rank,
    rejected: test.rejected,
  };
}
