import { iterationsOf, useKeplerStore, type KeplerState } from './store.ts';
import type { Iteration } from '../../../shared/iteration.ts';

/**
 * The one rule for what the window is viewing.
 *
 * Every station is a view of the selected iteration, so "the selected iteration" cannot be a
 * question each surface answers for itself — that is how the strip came to highlight a row while
 * the stations behind it showed something else. A selection is resolved here and nowhere else:
 *
 *  - the stored id when it still names an iteration in the record,
 *  - otherwise the newest iteration, because a folder that holds evaluations has a view before
 *    anybody clicks, and the strip's first row is the one a reader assumes is in view,
 *  - otherwise nothing, and a surface that has nothing states it rather than showing the last
 *    thing it had.
 *
 * The fallback is deliberately silent about *why* it applied: a stale id is an id from a folder
 * that has since been re-read, and printing that the record forgot a selection would blame the
 * reader for a bookkeeping detail.
 */
export interface Selection {
  /** Newest first, as the record builds them. */
  readonly iterations: readonly Iteration[];
  readonly selected: Iteration | null;
  /** The stored id, whether or not it resolved. Surfaces echo what they are viewing. */
  readonly chosenId: string | null;
}

export function selectionOf(
  state: Pick<KeplerState, 'fossils' | 'claims' | 'runs' | 'iterationId'>,
): Selection {
  const iterations = iterationsOf(state);
  const chosen = iterations.find((iteration) => iteration.id === state.iterationId) ?? iterations[0] ?? null;
  return { iterations, selected: chosen, chosenId: state.iterationId };
}

export function useSelection(): Selection {
  const fossils = useKeplerStore((state) => state.fossils);
  const claims = useKeplerStore((state) => state.claims);
  const runs = useKeplerStore((state) => state.runs);
  const iterationId = useKeplerStore((state) => state.iterationId);
  return selectionOf({ fossils, claims, runs, iterationId });
}

/**
 * The line a station carries so a reader can see which iteration the body is about without
 * looking up at the strip. Deliberately the same three facts the strip's row carries, in the
 * same order, so the two cannot describe the selection differently.
 *
 * Both states are a noun phrase, because every station reads this inside one: `the episodes of
 * …, `the brief over …`, `two evaluations of …`. The empty case used to be the clause `no
 * iteration is in view`, which concatenated into `the episodes of no iteration is in view` — the
 * first sentence a person read on every station of a fresh install.
 */
export function scopeLine(one: Iteration | null): string {
  if (one === null) return 'no iteration selected';
  const rate = one.rate === null ? 'no rate' : `${Math.round(one.rate.value * 100)}%`;
  return `${one.id} \u00b7 ${one.rollouts} ${one.rollouts === 1 ? 'rollout' : 'rollouts'} \u00b7 ${rate}`;
}
