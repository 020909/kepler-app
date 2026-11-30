/**
 * The consent surface's vocabulary: what would leave, what is granted, and what covers what.
 *
 * The preview is the important type. It carries **the bytes**, not a description of them, because a
 * consent given against a summary is a consent to something nobody read.
 */
import type { PayloadClass } from './ai.ts';

/** One grant or withdrawal, as the record keeps it. */
export interface ConsentEventView {
  readonly at: string;
  readonly class: PayloadClass;
  readonly granted: boolean;
  readonly covers: string;
}

export interface ConsentStateView {
  /** The class in force, or null when nothing has been granted. */
  readonly granted: PayloadClass | null;
  /** When it was given, or null. */
  readonly at: string | null;
  readonly events: readonly ConsentEventView[];
  /** The ceiling runs are held to right now. */
  readonly ceiling: PayloadClass;
  /** The ceiling the project declares, before any grant. */
  readonly declared: PayloadClass;
}

/** The turn a person is shown before they agree to it. */
export interface ConsentPreview {
  /** The exact body that would be posted, as the provider would receive it. */
  readonly body: string;
  /** What the classifier says about those bytes. */
  readonly classification: PayloadClass;
  /** The parts that are the person's data, named: an absolute path, a user name, a hostname. */
  readonly found: readonly string[];
  /** Where the bytes would go. */
  readonly destination: string;
  /** What granting the class above this would mean, in one sentence. */
  readonly covers: string;
  /** The sentence a refusal prints when the payload is above the ceiling. */
  readonly sentence: string;
}

export interface ConsentGrantRequest {
  readonly class: PayloadClass;
}

/** The sentence a consent surface prints when the payload is a secret, whatever was granted. */
export const SECRET_REFUSAL =
  'this payload carries a credential, and no consent covers a secret: remove it from the folder rather than sending it';

/** What a grant of one class covers, in the person's own terms. */
export function coversSentence(klass: PayloadClass): string {
  if (klass === 'redacted') return 'payloads that carry paths or machine names, which the classifier calls redacted';
  if (klass === 'raw') return 'prose from this machine, which is every conversational turn';
  return 'counts, ids and metric names only';
}
