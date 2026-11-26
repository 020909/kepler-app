/**
 * A change, as a person composes it: the file, the text it would leave, who wrote it, and what the
 * launch overrides.
 *
 * Every refusal is a sentence naming its field, because the composer's whole job is to hand the
 * resolver something that can be answered: a change with no file has no bands, and a change a model
 * proposed without the line it read is a proposal nobody can check.
 *
 * Nothing here computes a band. The four bands come from `window.kepler.change`, which is the same
 * resolver the main process uses, so a surface cannot have an opinion about a consequence.
 */
import type { ComposedChangeRequest } from '../../../../shared/change';

export interface ComposeDraft {
  /** The config file the change lands in, relative to the open folder. */
  readonly file: string;
  /** The file's text as the edit would leave it. */
  readonly after: string;
  readonly author: 'human' | 'model';
  /** Where a model's edit read it, when a model wrote it. */
  readonly reference: string;
  /** The launch's overrides, as they are typed on the command line. */
  readonly cli: string;
  /** The effect this change is meant to find, in success-rate points. */
  readonly effectPoints: string;
}

export const EMPTY_COMPOSE: ComposeDraft = {
  file: '',
  after: '',
  author: 'human',
  reference: '',
  cli: '',
  effectPoints: '',
};

/**
 * The words a launch command line is made of, quoted forms included.
 *
 * Quotes are read as characters rather than as a pattern, because a flag carries one in the middle
 * of it: `--name="two words"` is one word, and a reader that only understood whole quoted words
 * would hand the launcher `--name="two` and `words"`.
 */
export function parseCli(text: string): string[] {
  const words: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let started = false;
  for (const character of text) {
    if (quote === null) {
      if (character === '"' || character === "'") {
        quote = character;
        started = true;
        continue;
      }
      if (/\s/.test(character)) {
        if (started) {
          words.push(current);
          current = '';
          started = false;
        }
        continue;
      }
      current += character;
      started = true;
      continue;
    }
    if (character === quote) {
      quote = null;
      continue;
    }
    current += character;
  }
  if (started) words.push(current);
  return words;
}

/** Why this draft would not compose, or null when it would. */
export function composeRefusal(draft: ComposeDraft): string | null {
  if (draft.file.trim() === '') {
    return 'a change needs the file it lands in: the four bands are computed from that file and the text it would leave';
  }
  if (draft.after.trim() === '') {
    return `no text was given for ${JSON.stringify(draft.file.trim())}, and the bands are computed from the file as the edit would leave it: load the file, then edit it here`;
  }
  if (draft.author === 'model' && draft.reference.trim() === '') {
    return 'a change a model proposed has to say where it read it, or nobody can check the proposal against the log line it came from: give the file and line';
  }
  const points = draft.effectPoints.trim();
  if (points === '') {
    return 'a change needs the effect it is meant to find, in success-rate points, because that is what the bill prices';
  }
  const effect = Number(points);
  if (!Number.isFinite(effect) || effect <= 0) {
    return `the effect says ${JSON.stringify(points)}, and an effect has to be a number of points above zero: a bill for an effect nobody could see is a bill for nothing`;
  }
  return null;
}

/** The request the resolver takes. Only call it on a draft that passed its refusal. */
export function composeRequest(draft: ComposeDraft, dataset?: string): ComposedChangeRequest {
  const cli = parseCli(draft.cli);
  return {
    file: draft.file.trim(),
    after: draft.after,
    author:
      draft.author === 'model'
        ? { kind: 'model', reference: draft.reference.trim() }
        : { kind: 'human' },
    ...(cli.length === 0 ? {} : { cli }),
    ...(dataset === undefined ? {} : { dataset }),
  };
}

/** The effect a draft names in points, or null when it names none. */
export function effectPointsOf(draft: ComposeDraft): number | null {
  const value = Number(draft.effectPoints.trim());
  return draft.effectPoints.trim() === '' || !Number.isFinite(value) || value <= 0 ? null : value;
}

/** The line a person reads above the bands, so the surface says what it handed the resolver. */
export function composeLine(draft: ComposeDraft): string {
  const cli = parseCli(draft.cli);
  const overrides = cli.length === 0 ? 'no command-line overrides' : `overrides: ${cli.join(' ')}`;
  const author = draft.author === 'model' ? `a model's edit${draft.reference.trim() === '' ? '' : `, citing ${draft.reference.trim()}`}` : 'your edit';
  return `${author} of ${draft.file.trim()} · ${overrides}`;
}
