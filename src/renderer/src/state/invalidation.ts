import { create } from 'zustand';

/**
 * What a write invalidated, and therefore what has to be read again.
 *
 * A confirmed exclusion changes the reference set, so the claim's n, the interval around
 * it and every audit count that depends on them are no longer what the screen says. The
 * rule this exists for is one line: a stale number presented as current is the failure
 * this product exists to catch.
 *
 * So a write publishes one counter, and each surface that can recompute does so when the
 * counter moves. A surface that cannot recompute says so, in words, rather than leaving
 * yesterday's number on screen looking like today's.
 */
export interface Invalidation {
  readonly seq: number;
  /** What happened, in the words a stale surface prints. */
  readonly reason: string | null;
  readonly at: number | null;
}

interface InvalidationState extends Invalidation {
  mark(reason: string): void;
}

export const useInvalidation = create<InvalidationState>()((set) => ({
  seq: 0,
  reason: null,
  at: null,
  mark: (reason) => set((was) => ({ seq: was.seq + 1, reason, at: Date.now() })),
}));

/** One line a surface prints when it cannot recompute what a write changed. */
export function staleLine(reason: string | null): string {
  return reason === null
    ? 'this surface cannot recompute what the last action changed, so the number above is from before it'
    : `stale: ${reason} · this surface cannot recompute what depends on it, so the number above is from before it`;
}
