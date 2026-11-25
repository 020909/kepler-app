/**
 * What invalidates what.
 *
 * One table, declared once, in one direction: a fact changes, and every value that reads it
 * recomputes, in an order where a value never runs before something it reads. The alternative
 * — a callback per consumer — is how a surface ends up right on the recorded path and wrong on
 * the second click, because two people wired two dependencies and one of them forgot.
 *
 * A value that reads another value is written the same way as a value that reads a fact, so
 * there is one kind of edge and no special case for a chain.
 */

/**
 * Things that change because a person did something, and that something else reads.
 *
 * A composed change is deliberately not a fact: it writes nothing, its four bands are the
 * value the action returns, so nothing downstream goes stale when one is composed.
 */
export type FactId =
  /** An exclusion row was appended, or a restore was. */
  | 'exclusion'
  /** A reference set was pinned or re-pinned. */
  | 'pin'
  /** The audit report was written for this folder. */
  | 'scan';

export const FACT_IDS: readonly FactId[] = ['exclusion', 'pin', 'scan'];

/** Values the product computes from facts, each cheap enough to recompute in a second. */
export type DerivedId =
  /** The set as it stands: the pin minus the rows in force. */
  | 'reference-view'
  /** The n a claim would carry and the sentence naming what left the set. */
  | 'claim-number'
  /** The audit's tally with the excluded episodes' flags taken out of the count. */
  | 'audit-tally';

/** An edge, in the direction the invalidation travels. */
export type LoopNode = FactId | DerivedId;

export interface DerivedValue {
  readonly id: DerivedId;
  /** Everything this value reads. Changing any of them makes this value stale. */
  readonly dependsOn: readonly LoopNode[];
  /** What the value is, in the words a reader needs when it is shown as recomputed. */
  readonly why: string;
}

/**
 * The table. An edge added here is the only way a value becomes dependent on something, and a
 * missing edge is a stale value rather than a missing callback, which is the failure that can
 * be tested.
 */
export const DERIVED: readonly DerivedValue[] = [
  {
    id: 'reference-view',
    dependsOn: ['pin', 'exclusion'],
    why: 'the episodes a number is measured over',
  },
  {
    id: 'claim-number',
    dependsOn: ['reference-view'],
    why: 'the n and the sentence a claim carries',
  },
  {
    id: 'audit-tally',
    dependsOn: ['scan', 'reference-view'],
    why: 'the flag count, with excluded episodes taken out of it',
  },
];

export const DERIVED_IDS: readonly DerivedId[] = DERIVED.map((value) => value.id);

/**
 * The values a change makes stale, in an order where each one runs after everything it reads.
 * A value reached twice is listed once: the second path is the same recompute, not a second one.
 */
export function affectedBy(changed: LoopNode): DerivedId[] {
  const stale = new Set<DerivedId>();
  const reach = (node: LoopNode): void => {
    for (const value of DERIVED) {
      if (!value.dependsOn.includes(node)) continue;
      if (stale.has(value.id)) continue;
      stale.add(value.id);
      reach(value.id);
    }
  };
  reach(changed);
  return order([...stale]);
}

/**
 * A topological order over the derived values, so the loop never asks for a value before it
 * has recomputed what that value reads. The table is small and checked at test time for a
 * cycle, because a cycle here would make the order silently wrong rather than fail.
 */
export function order(ids: readonly DerivedId[]): DerivedId[] {
  const want = new Set(ids);
  const done: DerivedId[] = [];
  const visiting = new Set<DerivedId>();

  const visit = (id: DerivedId): void => {
    if (done.includes(id) || !want.has(id)) return;
    if (visiting.has(id)) throw new Error(`the dependency table has a cycle through ${id}`);
    visiting.add(id);
    const value = DERIVED.find((entry) => entry.id === id);
    if (value === undefined) throw new Error(`${id} is not a value this product computes`);
    for (const dependency of value.dependsOn) {
      if ((DERIVED_IDS as readonly string[]).includes(dependency)) visit(dependency as DerivedId);
    }
    visiting.delete(id);
    done.push(id);
  };

  for (const id of DERIVED_IDS) visit(id);
  return done;
}

/** Everything that reads a value, transitively: what a surface must refresh when it changes. */
export function readersOf(id: DerivedId): DerivedId[] {
  return affectedBy(id).filter((entry) => entry !== id);
}

/** What the loop returns to a surface: each stale value recomputed, with its sentence and its cost. */
export interface Recomputed {
  readonly id: DerivedId;
  /** One line a surface can print, in the product's words. */
  readonly sentence: string;
  readonly value: unknown;
  readonly ms: number;
}

export interface LoopResult {
  /** The fact that changed. */
  readonly changed: FactId;
  /** What that fact made stale, in the order it was recomputed. */
  readonly stale: readonly DerivedId[];
  readonly recomputed: readonly Recomputed[];
  /** The whole loop, measured. The budget is asserted against this, not against a log line. */
  readonly totalMs: number;
  /** The set the values describe, when one was named. */
  readonly setRoot: string | null;
}

export interface RecomputeRequest {
  readonly root: string;
  /** The reference set the values are about. Null or absent when none is open. */
  readonly setRoot?: string | null;
  readonly changed: FactId;
}
