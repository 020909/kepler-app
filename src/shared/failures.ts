/**
 * K31: why a real-robot trial failed, as the operator saw it. Five common modes on keys 1 to 5;
 * a team's own words are accepted too, kept short so they read as a count on one line.
 */
export const FAILURE_MODES = ['grasp missed', 'dropped', 'collision', 'timed out', 'other'] as const;

export const FAILURE_MODE = /^[\w ,.'-]{1,40}$/;

export interface FailureCount {
  readonly mode: string;
  readonly count: number;
}

/** "4 grasp missed · 2 timed out", most frequent first. */
export function failureLine(counts: readonly FailureCount[]): string {
  return counts.map((one) => `${String(one.count)} ${one.mode}`).join(' · ');
}
