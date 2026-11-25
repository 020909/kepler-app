import type { ComposedChange, TextChange } from '../../../../shared/change';

/**
 * The composed change, as the panel reads it.
 *
 * The four bands are computed by the main process and arrive over one call
 * (`window.kepler.change`), so nothing here derives a band: band two prints the
 * sentence the resolver produced and band four prints the words of its verdict,
 * because a panel that recomputed a consequence would be a second opinion about
 * the thing this product exists to state once.
 *
 * What lives here is presentation: the diff a person reads from `TextChange[]`, the
 * four bands in reading order, and the two sentences a disposition prints.
 */

export interface DiffLine {
  readonly kind: 'context' | 'add' | 'remove';
  /** One-based line in the file the change is against. */
  readonly line: number;
  readonly text: string;
}

/**
 * A line that moved, as the lines an editor shows.
 *
 * `before` and `after` are whole lines rather than a character range, so a moved
 * line reads as one removal and one addition, and a line that came out identical
 * on both sides is context rather than a change nobody made.
 */
export function diffLines(text: readonly TextChange[]): DiffLine[] {
  const lines: DiffLine[] = [];
  for (const change of text) {
    if (change.before === change.after) {
      if (change.after !== null) {
        lines.push({ kind: 'context', line: change.line, text: change.after });
      }
      continue;
    }
    if (change.before !== null) {
      lines.push({ kind: 'remove', line: change.line, text: change.before });
    }
    if (change.after !== null) {
      lines.push({ kind: 'add', line: change.line, text: change.after });
    }
  }
  return lines;
}

/** The four bands, in the order a person reads them, with the composed one emphasised. */
export const BANDS = [
  {
    index: 1,
    id: 'text',
    label: 'the text',
    role: 'What an editor shows: the lines that moved, and their numbers.',
    emphasis: 'supporting',
  },
  {
    index: 2,
    id: 'composition',
    label: 'the composition',
    role: 'What the launcher would use, and which flag or interpolation decided it.',
    emphasis: 'composed',
  },
  {
    index: 3,
    id: 'vocabulary',
    label: 'the consequences',
    role: 'What this does to joint names, state indices and the dataset schema.',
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

/** A model's edit that cited nothing, refused by name before any band is computed. */
export const UNREFERENCED = 'unreferenced-model-edit';

/**
 * Whether a person can accept this change here.
 *
 * Only one refusal belongs to the surface: a model's edit with no reference, which
 * the resolver rejects before it computes anything, so the panel prints the
 * resolver's own sentence and disables the button rather than inventing a wording.
 * A change that would fail at load is not refused here — reading it and refusing it
 * yourself is the whole point of band four.
 */
export function panelRefusal(change: ComposedChange | null, refusal: string | null): string | null {
  if (change === null) {
    return refusal;
  }
  return refusal;
}

/**
 * The resolver's own sentence, out of what a rejected IPC call actually arrives in.
 *
 * A refusal crosses the bridge as `Error invoking remote method '<channel>':
 * ChangeRefusal: <sentence>`, and printing that verbatim puts the transport in front
 * of the judgement. The sentence is the part a person reads, so it is unwrapped
 * here rather than reworded anywhere else.
 */
export function refusalSentence(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const withoutCall = message.replace(/^Error invoking remote method '[^']*':\s*/, '');
  return withoutCall.replace(/^[A-Za-z]*Refusal:\s*/, '');
}

/** Where a change stands once a person has read it. */
export type ChangeDisposition = 'accepted' | 'refused';

/**
 * What happened, in the words the panel prints under it.
 *
 * An accepted change that was not written says so: the product's accept applies the
 * text, so a build without an apply path is a preview, and a preview that reads like
 * an applied change is the one lie this panel must not tell.
 */
export function dispositionLine(disposition: ChangeDisposition, applied: boolean): string {
  if (disposition === 'refused') {
    return 'refused: the file is untouched and nothing about this change was kept';
  }
  return applied
    ? 'accepted: the text was applied and the composition above is the new baseline'
    : 'accepted as a preview: this build has no apply path, so the file is untouched';
}
