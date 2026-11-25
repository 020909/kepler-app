/**
 * What a capture of the sweep surface shows, and why it is a fixture.
 *
 * A hidden window has no sweeps in its book and no GPU to spend, so a render of this panel would be
 * the empty frame that proves nothing. The definition here is the shape the product writes — a base
 * fit, one knob with three values, a metric with a direction and a cap — and its three runs carry
 * the three things a sweep's rows have to survive: two answers, and a run that produced no
 * checkpoint at all and therefore no metric.
 *
 * The numbers are fixture values, not a measurement of anything. Every sentence on the frame is
 * computed from these records by the same helpers the live panel uses, so the arithmetic on screen
 * is the arithmetic the product does; only the inputs are typed.
 */
import type { SweepDefinition, SweepRecord } from '../../../shared/sweep';

const AT = '2026-11-25T20:41:00.000Z';

export const FIXTURE_SWEEP: SweepDefinition = {
  id: 'sweep-coverage-by-episodes-fixture',
  name: 'coverage by episodes',
  base: {
    takes: '/Users/alymaknojiya/.capy/work/kepler-datasets/libero',
    episodes: 20,
    epochs: 10,
    slug: 'lerobot/act',
    gpu: true,
  },
  knobs: [{ name: 'episodes', values: [10, 20, 40] }],
  metric: { name: 'coverage', direction: 'higher' },
  stop: { kind: 'max-runs', runs: 3 },
  createdAt: AT,
};

export const FIXTURE_SECOND: SweepDefinition = {
  id: 'sweep-loss-by-epochs-fixture',
  name: 'loss by epochs',
  base: {
    takes: '/Users/alymaknojiya/.capy/work/kepler-datasets/libero',
    episodes: 20,
    epochs: 10,
    slug: 'lerobot/act',
    gpu: false,
  },
  knobs: [{ name: 'epochs', values: [5, 10] }],
  metric: { name: 'loss', direction: 'lower' },
  stop: { kind: 'until-worse-than-best', by: 0.02 },
  createdAt: '2026-11-24T16:05:00.000Z',
};

export const FIXTURE_RECORD: SweepRecord = {
  definition: FIXTURE_SWEEP,
  runs: [
    {
      attemptId: 'fit-act-20261125t2041a',
      values: { episodes: 10 },
      state: 'ended',
      metric: 0.421,
      reason: null,
      recordedAt: '2026-11-25T20:44:00.000Z',
      gpu: true,
    },
    {
      attemptId: 'fit-act-20261125t2041b',
      values: { episodes: 20 },
      state: 'ended',
      metric: 0.577,
      reason: null,
      recordedAt: '2026-11-25T20:49:00.000Z',
      gpu: true,
    },
    {
      attemptId: 'fit-act-20261125t2041c',
      values: { episodes: 40 },
      state: 'failed',
      metric: null,
      reason: 'the checkpoint never appeared: the job exited 1 after six minutes with no output bundle',
      recordedAt: '2026-11-25T20:52:00.000Z',
      gpu: true,
    },
  ],
  stoppedEarly: null,
};

export interface SweepFixture {
  readonly definitions: readonly SweepDefinition[];
  /** What each saved sweep has run, by id. A definition nobody has run has no record at all. */
  readonly records: Readonly<Record<string, SweepRecord | null>>;
}

/** The fixture a capture asks for by hash, or null when the window is reading the real book. */
export function sweepFromHash(hash: string): SweepFixture | null {
  if (!hash.includes('sweep=fixture')) return null;
  return {
    definitions: [FIXTURE_SWEEP, FIXTURE_SECOND],
    records: {
      [FIXTURE_SWEEP.id]: FIXTURE_RECORD,
      [FIXTURE_SECOND.id]: null,
    },
  };
}
