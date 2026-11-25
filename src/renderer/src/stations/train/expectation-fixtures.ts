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
  attemptId: '413',
  expectedRate: 68,
  tolerancePoints: 4,
  episodes: [4, 5],
};

const NOTE = 'wrong about the wrist camera';

function answer(overrides: {
  entry?: Partial<EntryInput>;
  observed?: { rate: number; low: number; high: number } | null;
  state?: 'running' | 'finished' | 'abandoned';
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
    nowMs: overrides.nowMs ?? Date.parse('2026-11-25T12:00:00Z'),
  });
}

/** Twelve hours after it was written, so the overdue rule is not in play. */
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
  overdue: answer({ observed: null, state: 'running', nowMs: WRITTEN + 8 * 86_400_000 }),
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

export function expectationFromHash(hash: string): ExpectationAnswer | null {
  const name = new URLSearchParams(hash.replace(/^#/, '')).get('expectation');
  return isExpectationFixtureName(name) ? EXPECTATION_FIXTURES[name] : null;
}
