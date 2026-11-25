/**
 * The composed change: four bands, none optional.
 *
 * A change is a unit of four parts — the text that moved, what the config composes to once
 * flags, environment and interpolations are applied, the vocabulary consequences in
 * sentences, and a verdict — and the product refuses to show one without the other three.
 * That is the whole difference between an editor and an editor that can let a model touch a
 * config: a wrong dimension completes, the loss looks plausible, and nothing raises.
 *
 * The model proposes and Kepler computes. Nothing here takes a value from a model's word:
 * a model's edit must name the reference that justifies it, and the four bands are computed
 * from the text and the tree either way.
 */
import type { ConfigSource } from './config.ts';

/** One line that moved, as a line rather than a character range. */
export interface TextChange {
  readonly line: number;
  readonly before: string | null;
  readonly after: string | null;
}

/** One leaf whose composed value the change moves, with the band that moved it. */
export interface ComposedMove {
  readonly path: string;
  readonly before: string | null;
  readonly after: string | null;
  readonly source: ConfigSource;
  /** The flag or variable that moved it, when one did. */
  readonly origin: string | null;
  /** The sentence band two prints. */
  readonly sentence: string;
  /**
   * Whether this move changes what the run would actually use. A file edit that a flag
   * overrides is a real band-two row and not a change to the run, and the verdict turns on
   * this rather than on the file.
   */
  readonly changesRun: boolean;
}

export type ChangeVerdictKind = 'would-run' | 'would-run-change-nothing' | 'would-fail-at-load';

export interface ChangeVerdict {
  readonly kind: ChangeVerdictKind;
  /** The sentence band four prints. */
  readonly sentence: string;
  /** What produced the verdict, in one clause: a dimension, a parse error, a moved key. */
  readonly reason: string;
}

export interface ComposedChange {
  readonly file: string;
  /** Band one: what changed, in which file, on which line. */
  readonly text: readonly TextChange[];
  /** Band two: the composition after flags, environment and interpolation. */
  readonly composed: readonly ComposedMove[];
  /** Band three: vocabulary consequences, each one a sentence. */
  readonly vocabulary: readonly string[];
  /** Band four. */
  readonly verdict: ChangeVerdict;
}

export interface ChangeAuthor {
  /** Who wrote the change. A model's change carries the reference that justifies it. */
  readonly kind: 'human' | 'model';
  /** Required for a model: the proposal, paper or line the edit came from. */
  readonly reference?: string | null;
}

export interface ComposedChangeRequest {
  /** The config file the change lands in. */
  readonly file: string;
  /** The file's text as the change would leave it. The bands are computed from this, never claimed. */
  readonly after: string;
  readonly author: ChangeAuthor;
  /** The launch's overrides, so band two can name where a value really came from. */
  readonly cli?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  /** Where to look for `_target_` code. Defaults to the file's folder and two above it. */
  readonly roots?: readonly string[];
  /** The dataset the launch would read, so band three can compare dimensions. */
  readonly dataset?: string;
}
