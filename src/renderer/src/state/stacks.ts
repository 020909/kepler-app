/**
 * What this person works with, as one store both Home and the first launch can see.
 *
 * `readStacks` reads local storage, and Home used to call it once on mount. That was correct until
 * the welcome started writing the answer while Home was already mounted behind it: the picks landed
 * in storage and Home kept the answer it read before they existed, so they only appeared after a
 * restart. A store with one refresh gives the overlay and the page one answer.
 */
import { create } from 'zustand';
import { readStacks, type StackId } from '../design/stacks';

export interface StacksState {
  /** The saved answer, or null when the question has not been answered. */
  readonly stacks: readonly StackId[] | null;
  /** Read the answer again after the welcome, or anything else, writes it. */
  refresh: () => void;
}

function read(): readonly StackId[] | null {
  if (typeof globalThis.localStorage === 'undefined') return null;
  return readStacks(globalThis.localStorage);
}

export const useStacks = create<StacksState>((set) => ({
  stacks: read(),
  refresh: () => set({ stacks: read() }),
}));
