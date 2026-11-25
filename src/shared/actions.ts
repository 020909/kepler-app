/**
 * The action surface: what exists over the folder, in one place, each with a dry run.
 *
 * The reference is a command palette and the wrong reading of it is a list of verbs. What makes
 * one work is that every entry answers "what will this do" before anybody commits, so the
 * contract here is not a description of an action but **the action itself, run with its writes
 * suppressed**. A preview therefore returns the same value the real call returns, computed by
 * the same code, and an action that cannot preview itself does not appear in the registry at
 * all — because a preview that is a sentence about the action is a preview that will drift from
 * it.
 *
 * One rule with no exception: an action that changes anything shows its preview and its refusals
 * before it runs, and afterwards reports what it actually did rather than what it meant to.
 */

import type { FactId } from './loop.ts';

export type WorkspaceActionId =
  /** Compose the repair a diagnostic asks for, and report what it would anchor. */
  | 'config-repair'
  /** Compose a change into its four bands before anything lands. */
  | 'composed-change'
  /** Re-pin the reference set the run would use. */
  | 'repin-reference'
  /** Re-scan the dataset for flags. */
  | 'rescan-audit'
  /** Take an episode out of the reference set, as a row that can be reversed. */
  | 'exclude-episode'
  /** Pin the content hashes of the episodes a person names, so a second set exists to diff. */
  | 'pin-episodes';

export const WORKSPACE_ACTION_IDS: readonly WorkspaceActionId[] = [
  'config-repair',
  'composed-change',
  'repin-reference',
  'rescan-audit',
  'exclude-episode',
  'pin-episodes',
];

/** A condition the action refuses on, with the sentence a person reads. */
export interface ActionPrecondition {
  readonly code: string;
  readonly sentence: string;
  readonly met: boolean;
}

/** What the action produced. The preview and the real call return the same type. */
export interface ActionResult {
  /** One line, in the product's words, of what this does. */
  readonly summary: string;
  /** The value the action computes. The preview's value is this, computed with writes off. */
  readonly value: unknown;
  /** Files, rows or ids the action wrote. Always empty in a preview. */
  readonly wrote: readonly string[];
}

export interface ActionPreview {
  readonly id: WorkspaceActionId;
  readonly title: string;
  readonly preconditions: readonly ActionPrecondition[];
  /** False when a precondition is unmet: the preview is still shown, with its refusal. */
  readonly runnable: boolean;
  readonly result: ActionResult | null;
  readonly refusal: { readonly code: string; readonly sentence: string } | null;
}

/** What actually happened, reported after the fact rather than intended beforehand. */
export interface ActionReceipt {
  readonly id: WorkspaceActionId;
  readonly ok: boolean;
  readonly wrote: readonly string[];
  readonly summary: string;
  readonly refusal: { readonly code: string; readonly sentence: string } | null;
}

export interface ActionRegistryEntry {
  readonly id: WorkspaceActionId;
  /** The product's words: what a person reads in the list. */
  readonly title: string;
  /**
   * Whether the real call writes anything. The preview suppresses writes by design, so this
   * is the only way a surface can know before anybody commits, and it is declared here rather
   * than guessed by a list of ids in the renderer.
   */
  readonly writes: boolean;
  /** Whether running it needs the two act gesture. Everything that writes does. */
  readonly confirms: boolean;
  /**
   * The facts this action changes, so a surface recomputes through the dependency table
   * instead of deciding for itself what to refresh. Empty for an action that writes nothing.
   */
  readonly invalidates: readonly FactId[];
}
