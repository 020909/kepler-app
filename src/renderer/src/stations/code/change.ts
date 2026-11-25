import type { ConfigEntry } from '../../../../shared/config';

/**
 * The composed change: one unit of four parts, and none may be missing before it
 * lands (spec 1.22).
 *
 * A change is a unit, not a patch. The text a person or a model wrote is band one;
 * what the launcher would actually compose after defaults and interpolation is band
 * two, which is the band that matters, because it says where a value came from
 * rather than what a file says; band three is the vocabulary consequences in the
 * sentences a person reads, since a squiggle does not tell anyone that `action dim`
 * went from six to seven while the dataset still declares six; band four is the
 * verdict.
 *
 * Human and model edits produce the same unit. A model's edit carries the reference
 * that justifies it, or it is refused before anybody can accept it: the model
 * proposes, Kepler computes, and a consequence nobody can check is not a change.
 */

export type ChangeVerdict = 'would-run' | 'would-run-unchanged' | 'would-fail';

export const CHANGE_VERDICTS: readonly ChangeVerdict[] = ['would-run', 'would-run-unchanged', 'would-fail'];

/** Band four's words. Three words plus a reason, never a colour on its own. */
export const VERDICT_WORDS: Readonly<Record<ChangeVerdict, string>> = {
  'would-run': 'would run',
  'would-run-unchanged': 'would run and change nothing',
  'would-fail': 'would fail at load',
};

export type ChangeAuthor =
  | { readonly kind: 'person' }
  | {
      readonly kind: 'model';
      /** The file and line, a log line or a spec section that justifies the edit. */
      readonly reference: string | null;
    };

export interface DiffLine {
  readonly kind: 'context' | 'add' | 'remove';
  /** One-based line in the file the diff is against. */
  readonly line: number;
  readonly text: string;
}

export interface ChangeUnit {
  /** The file the change is to, as a path a person recognises. */
  readonly file: string;
  /** Band one: what an editor shows. */
  readonly diff: readonly DiffLine[];
  /** Band two: what the launcher would compose, with every value's provenance. */
  readonly composition: readonly ConfigEntry[];
  /** Band three: the vocabulary consequences, as sentences. */
  readonly consequences: readonly string[];
  /** Band four: the verdict, and the reason a person reads to know why. */
  readonly verdict: ChangeVerdict;
  readonly reason: string;
  readonly author: ChangeAuthor;
}

/** The reference sentence, which is the only prose a change carries. */
export function referenceLine(unit: ChangeUnit): string {
  if (unit.author.kind === 'person') {
    return 'a person wrote this change';
  }
  const reference = unit.author.reference?.trim();
  return reference === undefined || reference.length === 0
    ? 'a model proposed this change and cited nothing'
    : `a model proposed this change, from ${reference}`;
}

/**
 * Why this unit cannot be accepted, or null when it can.
 *
 * Two refusals, and both are about the unit rather than about what it says: a
 * model's edit with no reference has nothing to be checked against, and a unit
 * missing a band is not a unit. A change that would fail at load is not refused
 * here — a person is allowed to read the failure and refuse it themselves, which
 * is the whole point of showing band four.
 */
export function unitRefusal(unit: ChangeUnit): string | null {
  if (unit.author.kind === 'model' && (unit.author.reference?.trim() ?? '') === '') {
    return 'a model proposed this change and cited no reference, so there is nothing to check it against';
  }
  if (unit.diff.length === 0) {
    return 'a change with no diff is not a change';
  }
  if (unit.composition.length === 0 && unit.verdict !== 'would-run-unchanged') {
    return 'the composition is missing, so what the run would use is unknown';
  }
  if (unit.consequences.length === 0) {
    return 'the vocabulary consequences are missing, so an action or a schema mismatch could land unseen';
  }
  return null;
}

/** The four bands, in the order a person reads them, with the composed one emphasised. */
export const BANDS = [
  {
    index: 1,
    id: 'diff',
    label: 'the text',
    role: 'What an editor shows: the change as lines, against the file it is for.',
    emphasis: 'supporting',
  },
  {
    index: 2,
    id: 'composition',
    label: 'the composition',
    role: 'What the launcher would use, and where each value came from.',
    emphasis: 'composed',
  },
  {
    index: 3,
    id: 'consequences',
    label: 'the consequences',
    role: 'What this change does to joint names, state indices and the dataset schema.',
    emphasis: 'supporting',
  },
  {
    index: 4,
    id: 'verdict',
    label: 'the verdict',
    role: 'Whether this would run at all, said in words.',
    emphasis: 'supporting',
  },
] as const;

/** Where a change stands once a person has read it. */
export type ChangeDisposition = 'accepted' | 'refused';

/**
 * What happened, in the words the panel prints under it.
 *
 * An accepted change that was not written says so. The product's accept applies the
 * text, so a build with no apply path is a preview, and a preview that reads like an
 * applied change is the one lie this panel must not tell.
 */
export function dispositionLine(disposition: ChangeDisposition, applied: boolean): string {
  if (disposition === 'refused') {
    return 'refused: the file is untouched and nothing about this change was kept';
  }
  return applied
    ? 'accepted: the text was applied and the composition above is the new baseline'
    : 'accepted as a preview: this build has no apply path, so the file is untouched';
}
