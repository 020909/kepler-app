import { billFor, type AttemptTiming, type BillKey, type BillQuestion } from '../../../../shared/bill';

/**
 * Bills priced from real arithmetic over recorded attempts.
 *
 * The numbers are not written here: `billFor` is the same function the main process
 * calls, so a fixture is a set of attempts and a question, and the strip shows what
 * that arithmetic produces. A fixture holding its own answer would let the panel and
 * the resolver disagree quietly, which is exactly what this feature exists to stop.
 */

const KEY: BillKey = { target: 'DiffusionUnetImagePolicy', datasetRepo: 'lerobot/pusht' };

function attempt(overrides: Partial<AttemptTiming> = {}): AttemptTiming {
  return {
    key: KEY,
    wallSeconds: 5 * 3600,
    devices: 1,
    rollouts: 200,
    robotSeconds: 1800,
    completed: true,
    ...overrides,
  };
}

/** Three finished attempts with a duration, the floor for any figure at all. */
const PRICED: readonly AttemptTiming[] = [
  attempt({ wallSeconds: 5 * 3600, robotSeconds: 1800 }),
  attempt({ wallSeconds: 6 * 3600, robotSeconds: 1900 }),
  attempt({ wallSeconds: 4 * 3600, robotSeconds: 1700 }),
];

/** The launcher kept no durations, so wall and gpu blank and say so. */
const NO_DURATIONS: readonly AttemptTiming[] = [
  attempt({ wallSeconds: null, robotSeconds: 1800 }),
  attempt({ wallSeconds: null, robotSeconds: 1900 }),
  attempt({ wallSeconds: null, robotSeconds: 1700 }),
];

/** Two finished attempts and one that never finished, which is not evidence. */
const SHORT: readonly AttemptTiming[] = [
  attempt(),
  attempt(),
  attempt({ completed: false, wallSeconds: null }),
];

const QUESTION: BillQuestion = {
  datasetEpisodes: 206,
  rolloutSeconds: null,
  changesVocabulary: true,
  effectPoints: 3,
  baselineRate: 0.65,
};

const NO_BASELINE: BillQuestion = { ...QUESTION, baselineRate: null };

export const BILL_FIXTURES = {
  priced: billFor(PRICED, KEY, QUESTION),
  'no-durations': billFor(NO_DURATIONS, KEY, QUESTION),
  'no-baseline': billFor(PRICED, KEY, NO_BASELINE),
  short: billFor(SHORT, KEY, QUESTION),
  unchanged: billFor(PRICED, KEY, { ...QUESTION, changesVocabulary: false }),
} as const;

export type BillFixtureName = keyof typeof BILL_FIXTURES;

export const BILL_FIXTURE_NAMES = Object.keys(BILL_FIXTURES) as BillFixtureName[];

export function isBillFixtureName(value: unknown): value is BillFixtureName {
  return typeof value === 'string' && value in BILL_FIXTURES;
}

export function billFromHash(hash: string): (typeof BILL_FIXTURES)[BillFixtureName] | null {
  const name = new URLSearchParams(hash.replace(/^#/, '')).get('bill');
  return isBillFixtureName(name) ? BILL_FIXTURES[name] : null;
}
