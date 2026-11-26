import type { ExpectationAnswer } from '../../../../shared/expectation';
import { answerFor, type EntryInput } from './expectation';

/**
 * The answers the demo shows, computed by the shared arithmetic rather than written down.
 *
 * Each fixture is an entry and an observation; `answerFor` runs the same validation and
 * comparison the main process runs, so the row a render shows is the row the product
 * produces. A fixture carrying its own sentence would let the surface and the resolver
 * disagree in silence, which is the failure this feature exists to catch.
 */

/** The first twenty initial states of the pushT reference set. */
export const REFERENCE_EPISODES = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
];

const ENTRY: EntryInput = {
  change: 'retargeted the wrist camera to the recipe view',
  attemptId: '413',
  expectedRate: 68,
  tolerancePoints: 4,
  episodes: [4, 5],
};

function answer(overrides: {
  entry?: Partial<EntryInput>;
  observed?: { rate: number; low: number; high: number } | null;
  state?: 'running' | 'finished' | 'abandoned';
  writtenAtMs?: number;
  nowMs?: number;
}): ExpectationAnswer {
  return answerFor({
    entry: { ...ENTRY, ...overrides.entry },
    referenceEpisodes: REFERENCE_EPISODES,
    observed:
      overrides.observed === undefined || overrides.observed === null
        ? null
        : { attemptId: '413', ...overrides.observed },
    state: overrides.state ?? 'finished',
    writtenAtMs: overrides.writtenAtMs ?? WRITTEN,
    nowMs: overrides.nowMs ?? WRITTEN + 3_600_000,
  });
}

/** The moment the expectation was written; everything else is relative to it. */
const WRITTEN = Date.parse('2026-11-25T12:00:00Z');

export const EXPECTATION_FIXTURES = {
  /** Overlap: the product says nothing happened, and the note still rides along. */
  consistent: answer({ observed: { rate: 71, low: 64.5, high: 77 } }),
  /** A confident miss, with nobody yet saying what surprised them. */
  'confident-miss': answer({ observed: { rate: 58, low: 55, high: 61 } }),
  /** The same miss, after the person wrote the one sentence prose is allowed for. */
  confirmed: answer({ observed: { rate: 58, low: 55, high: 61 }, entry: { note: 'the camera view was the whole effect' } }),
  /** No result yet: unconfirmed, and unacceptable until it returns. */
  waiting: answer({ observed: null, state: 'running' }),
  /** Eight days without a result: overdue, and Kepler will not close it for itself. */
  overdue: answer({ observed: null, state: 'running', writtenAtMs: WRITTEN, nowMs: WRITTEN + 8 * 86_400_000 }),
  /** Closed by a person with a reason: a recorded debt, not a gap. */
  abandoned: answer({ observed: null, state: 'abandoned' }),
  /** An episode the reference set does not hold: refused before the run. */
  refused: answer({ entry: { episodes: [4, 9999] } }),
} as const;

export type ExpectationFixtureName = keyof typeof EXPECTATION_FIXTURES;

export const EXPECTATION_FIXTURE_NAMES = Object.keys(EXPECTATION_FIXTURES) as ExpectationFixtureName[];

export function isExpectationFixtureName(value: unknown): value is ExpectationFixtureName {
  return typeof value === 'string' && value in EXPECTATION_FIXTURES;
}

/** Entries a run names, for the states that are about what a person typed rather than what came back. */
export const ENTRY_FIXTURES = {
  'box-empty': { attemptId: '413', change: '', expectedRate: 0, tolerancePoints: 0, episodes: [] },
  'box-typed': { attemptId: '413', change: 'retargeted the wrist camera', expectedRate: 68, tolerancePoints: 4, episodes: [4, 5] },
  refused: { attemptId: '413', change: 'retargeted the wrist camera', expectedRate: 68, tolerancePoints: 4, episodes: [4, 9999] },
} as const;

export type EntryFixtureName = keyof typeof ENTRY_FIXTURES;

export function entryFromHash(hash: string): (typeof ENTRY_FIXTURES)[EntryFixtureName] | null {
  const name = new URLSearchParams(hash.replace(/^#/, '')).get('entry');
  return typeof name === 'string' && name in ENTRY_FIXTURES
    ? ENTRY_FIXTURES[name as EntryFixtureName]
    : null;
}

export function expectationFromHash(hash: string): ExpectationAnswer | null {
  const name = new URLSearchParams(hash.replace(/^#/, '')).get('expectation');
  return isExpectationFixtureName(name) ? EXPECTATION_FIXTURES[name] : null;
}
