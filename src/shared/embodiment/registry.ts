import type { Embodiment } from './types.ts';
import { SO101_EMBODIMENT } from './so101.ts';

/**
 * The embodiment registry, as one place that knows what this build can open.
 *
 * A6 names the sample arm; A10 adds the adapter contracts. The registry is deliberately small and
 * returns a missing id as null rather than throwing: a surface that asks for an embodiment it does
 * not have needs to render the absence, not lose the window to an exception.
 */

/** The machine this build opens when nobody names one. */
export const DEFAULT_EMBODIMENT_ID = 'so101';

/** Every embodiment this build knows, frozen so a caller cannot append to it by accident. */
const EMBODIMENTS: readonly Embodiment[] = Object.freeze([SO101_EMBODIMENT]);

/** The id index, built once from the list so the two cannot disagree. */
const BY_ID = new Map(EMBODIMENTS.map((embodiment) => [embodiment.id, embodiment]));

/** Every embodiment this build knows, in the order the list declares. */
export function listEmbodiments(): readonly Embodiment[] {
  return EMBODIMENTS;
}

/**
 * The embodiment with this id, or null when this build does not know it.
 *
 * An omitted id means the default, which is the one thing a fresh surface can ask for without
 * knowing the registry's contents. An explicit unknown id still returns null rather than falling
 * back: a caller that asked for a humanoid should not silently receive the arm.
 */
export function getEmbodiment(id: string = DEFAULT_EMBODIMENT_ID): Embodiment | null {
  return BY_ID.get(id) ?? null;
}
