/**
 * What changed between two attempts, read from what both already carry.
 *
 * The corpus answers what this machine has tried; this answers the harder question a person holds
 * in their head, which is what was different about the one that worked. It is arithmetic over two
 * composed configs rather than a text diff, because two files that differ in whitespace are the
 * same run and two files that differ in one resolved `_target_` are not.
 *
 * The rule that decides every line: **a field one side cannot answer is not a difference.** Drawing
 * a diff across an absence makes a null look like a value that changed, which is the stale number
 * this product exists to catch. So a side that cannot answer is named, and the comparison for that
 * field is refused in words rather than performed over nothing.
 */
import type { ComposedConfig } from './config.ts';

export type DiffKind = 'changed' | 'only-left' | 'only-right';

export interface ConfigDifference {
  readonly key: string;
  readonly kind: DiffKind;
  /** The value on each side, as the file wrote it, or null where that side has no entry. */
  readonly left: string | null;
  readonly right: string | null;
  /** Where each side's value came from: the file, the command line, the environment, an interpol. */
  readonly leftFrom: string | null;
  readonly rightFrom: string | null;
}

/** One section of the config, and what moved inside it. */
export interface SectionDifference {
  readonly section: string;
  readonly changed: number;
  readonly added: number;
  readonly removed: number;
}

export interface AttemptComparison {
  /** The config's own differences, in file order, changed keys first. */
  readonly differences: readonly ConfigDifference[];
  /**
   * The same differences counted by section.
   *
   * Two configs of different shapes differ in a hundred and thirty one keys, and a drawer that
   * prints a hundred and thirty one lines is a drawer nobody reads. The section counts are what a
   * person needs first: which part of the config moved, and how much of it.
   */
  readonly sections: readonly SectionDifference[];
  /** Keys both sides carry with the same value, counted rather than listed. */
  readonly sameCount: number;
  /** What could not be compared, in a sentence a person reads. */
  readonly absences: readonly string[];
  /** One line: how many keys moved, and over how many. */
  readonly sentence: string;
}

function entriesOf(composed: ComposedConfig | null): Map<string, { value: string; from: string }> {
  const byKey = new Map<string, { value: string; from: string }>();
  for (const entry of composed?.entries ?? []) {
    // The value the run would actually use, not what the file alone says: two attempts that
    // resolve to the same value with different overrides are the same run at that key.
    byKey.set(entry.path, { value: entry.resolvedValue ?? '(unresolved)', from: entry.source });
  }
  return byKey;
}

/**
 * Two composed configs, and what moved between them.
 *
 * `left` is the file that was read first and `right` the one that was read second; a key only one
 * side carries is reported as such rather than as a change from an empty string, because a key
 * that was added and a key that was set to nothing are different edits.
 */
export function diffComposed(
  left: ComposedConfig | null,
  right: ComposedConfig | null,
  names = { left: 'the first attempt', right: 'the second attempt' },
): AttemptComparison {
  const absences: string[] = [];
  if (left === null) absences.push(`${names.left} names no config this build can compose, so nothing on that side can be compared`);
  if (right === null) absences.push(`${names.right} names no config this build can compose, so nothing on that side can be compared`);

  const leftEntries = entriesOf(left);
  const rightEntries = entriesOf(right);
  const keys = [...new Set([...leftEntries.keys(), ...rightEntries.keys()])];

  const differences: ConfigDifference[] = [];
  let sameCount = 0;
  for (const key of keys) {
    const before = leftEntries.get(key) ?? null;
    const after = rightEntries.get(key) ?? null;
    if (before !== null && after !== null && before.value === after.value) {
      sameCount += 1;
      continue;
    }
    differences.push({
      key,
      kind: before === null ? 'only-right' : after === null ? 'only-left' : 'changed',
      left: before?.value ?? null,
      right: after?.value ?? null,
      leftFrom: before?.from ?? null,
      rightFrom: after?.from ?? null,
    });
  }

  // A change in a value the file set is a different fact from a change in what the launcher passed,
  // so the changed keys come first and the added ones after.
  const order: Record<DiffKind, number> = { changed: 0, 'only-right': 1, 'only-left': 2 };
  differences.sort((first, second) => order[first.kind] - order[second.kind] || first.key.localeCompare(second.key));

  const sentence =
    differences.length === 0
      ? 'no key differs between these two attempts'
      : `${differences.length} ${differences.length === 1 ? 'key differs' : 'keys differ'} of ${keys.length} · ${sameCount} identical`;
  const tallies = new Map<string, { changed: number; added: number; removed: number }>();
  for (const difference of differences) {
    // The first segment is the section a person thinks in: `policy`, `dataset`, `training`.
    const section = difference.key.split('.')[0] ?? difference.key;
    const tally = tallies.get(section) ?? { changed: 0, added: 0, removed: 0 };
    if (difference.kind === 'changed') tally.changed += 1;
    else if (difference.kind === 'only-right') tally.added += 1;
    else tally.removed += 1;
    tallies.set(section, tally);
  }
  const sections = [...tallies.entries()]
    .map(([section, tally]) => ({ section, ...tally }))
    .sort((left, right) => right.changed + right.added + right.removed - (left.changed + left.added + left.removed));

  return { differences, sections, sameCount, absences, sentence };
}

/** `dataset · 40 added, 2 changed`, and the section's name alone when only one kind moved. */
export function sectionLine(section: SectionDifference): string {
  const parts: string[] = [];
  if (section.changed > 0) parts.push(`${section.changed} changed`);
  if (section.added > 0) parts.push(`${section.added} added`);
  if (section.removed > 0) parts.push(`${section.removed} removed`);
  return `${section.section} \u00b7 ${parts.join(', ')}`;
}

/** How many lines a pane shows before it says how many it left out. */
export const DIFF_LINES = 12;

/** One difference, as the line a person scans: `training.device  cpu → cuda  (from the file)`. */
export function differenceLine(difference: ConfigDifference): string {
  const where = (from: string | null): string => (from === null ? '' : `  (from ${from})`);
  if (difference.kind === 'only-left') return `${difference.key}  ${difference.left ?? ''} → removed${where(difference.leftFrom)}`;
  if (difference.kind === 'only-right') return `${difference.key}  added → ${difference.right ?? ''}${where(difference.rightFrom)}`;
  return `${difference.key}  ${difference.left ?? ''} → ${difference.right ?? ''}${where(difference.rightFrom)}`;
}

/** A field one or both records cannot answer, and the sentence saying which. */
export function fieldAbsence(field: string, left: string | null, right: string | null): string | null {
  if (left !== null && right !== null) return null;
  if (left === null && right === null) return `${field}: neither attempt names one, so there is nothing to compare`;
  return `${field}: only one of the two attempts names one, so the difference is an absence rather than a change`;
}
