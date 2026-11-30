/**
 * Correcting a family of comparisons, which is a report's arithmetic rather than a pair's.
 *
 * A family is corrected over all of its comparisons at once — that is what a family is — so it
 * cannot be attached to one pair before the other pairs have been measured. This is the entry
 * point a report writer (or the agent's own tool) calls once it holds every comparison, and the
 * answer is the thing each comparison's line then quotes: its raw p, its adjusted p, and the
 * name of the search they were corrected within.
 *
 * The declaration is the caller's. Nothing here infers the family from whatever rows happen to
 * be in a report: an inferred family is a correction whose size nobody chose, which is how a
 * p-value ends up corrected over twelve tests in one place and four in another.
 */
import { familyRefusal, type ComparisonFamily, type FamilyAnswer } from '../../shared/family.ts';
import { holm } from '../stats/index.ts';

/** Holm–Bonferroni over the declared family, or the refusal saying why it cannot be corrected. */
export async function correctFamily(family: ComparisonFamily): Promise<FamilyAnswer> {
  const why = familyRefusal(family);
  if (why !== null) throw new Error(why);
  return holm({
    family: family.name,
    ...(family.alpha === undefined ? {} : { alpha: family.alpha }),
    tests: family.members,
  });
}
