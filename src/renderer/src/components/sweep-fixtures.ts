/**
 * What a capture of the sweep surface shows, and why it is a fixture.
 *
 * A hidden window has no sweeps in its book and no GPU to spend, so a render of this panel would be
 * the empty frame that proves nothing. The definition here is the shape the product writes — a base
 * fit, one knob with three values, a metric with a direction and a cap — and its three runs carry
 * the three things a sweep's rows have to survive: two answers, and a run that produced no
 * checkpoint at all and therefore no metric.
 *
 * The paired counts are the typed inputs; the boundary beside them is what the sidecar's arithmetic
 * returns for those counts, and `tests/seq-fixture.test.ts` asks the sidecar for it again and fails
 * when the two disagree. So a frame's "stopped at 30 of 90" is a number this product computed, not
 * one typed onto a picture.
 *
 * The numbers are fixture values, not a measurement of anything. Every sentence on the frame is
 * computed from these records by the same helpers the live panel uses, so the arithmetic on screen
 * is the arithmetic the product does; only the inputs are typed.
 */
import type { SweepDefinition, SweepRecord } from '../../../shared/sweep';
import type { SequenceState } from '../../../shared/seq';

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

const CONTINUING: SequenceState = {
  method: 'hedged-capital-betting-sequence',
  confidence: 0.95,
  budget: 70,
  pairs: 26,
  wins: 19,
  losses: 7,
  ties: 4,
  rate: 19 / 26,
  low: 0.4375,
  high: 1,
  decided: false,
  side: null,
  crossedAt: null,
  resolvesAt: 45,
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
      probes: null,
      paired: { wins: 7, losses: 2, ties: 1 },
    },
    {
      attemptId: 'fit-act-20261125t2041b',
      values: { episodes: 20 },
      state: 'ended',
      metric: 0.577,
      reason: null,
      recordedAt: '2026-11-25T20:49:00.000Z',
      gpu: true,
      probes: null,
      paired: { wins: 12, losses: 5, ties: 3 },
    },
    {
      attemptId: 'fit-act-20261125t2041c',
      values: { episodes: 40 },
      state: 'failed',
      metric: null,
      reason: 'the checkpoint never appeared: the job exited 1 after six minutes with no output bundle',
      recordedAt: '2026-11-25T20:52:00.000Z',
      gpu: true,
      probes: null,
      paired: null,
    },
  ],
  stoppedEarly: null,
  sequence: CONTINUING,
  sequenceAbsence: null,
};

/**
 * A loss sweep across two knobs, with the three states a polished strip has to survive: a trial that
 * measured, a trial the pruning rule abandoned at step two, and a trial that measured nothing at all.
 *
 * The metric is loss, so the axes are read against an incumbent and each trial's line is coloured by
 * where its loss sits between the worst and the best of the trials that measured one. The probes are
 * the fit's own training history — the same array `sim/train.py` writes into its checkpoint — which
 * is why this sweep can prune and the coverage sweep above cannot.
 */
export const FIXTURE_POLISH_SWEEP: SweepDefinition = {
  id: 'sweep-loss-polish-fixture',
  name: 'loss over episodes and epochs',
  base: {
    takes: '/Users/alymaknojiya/.capy/work/kepler-datasets/libero',
    episodes: 20,
    epochs: 10,
    slug: 'lerobot/act',
    gpu: false,
  },
  knobs: [
    { name: 'episodes', values: [10, 20, 40] },
    { name: 'epochs', values: [5, 10] },
  ],
  metric: { name: 'loss', direction: 'lower' },
  stop: { kind: 'max-runs', runs: 4 },
  prune: { kind: 'below-incumbent', at: 2 },
  createdAt: '2026-11-25T22:02:00.000Z',
};

export const FIXTURE_POLISH_RECORD: SweepRecord = {
  definition: FIXTURE_POLISH_SWEEP,
  runs: [
    {
      attemptId: 'fit-act-polish-a',
      values: { episodes: 10, epochs: 5 },
      state: 'exited',
      metric: 0.0712,
      reason: null,
      recordedAt: '2026-11-25T22:06:00.000Z',
      gpu: false,
      probes: [
        { step: 1, value: 0.0982 },
        { step: 2, value: 0.0811 },
        { step: 5, value: 0.0712 },
      ],
      paired: null,
    },
    {
      attemptId: 'fit-act-polish-b',
      values: { episodes: 20, epochs: 5 },
      state: 'exited',
      metric: 0.0604,
      reason: null,
      recordedAt: '2026-11-25T22:11:00.000Z',
      gpu: false,
      probes: [
        { step: 1, value: 0.0801 },
        { step: 2, value: 0.0699 },
        { step: 5, value: 0.0604 },
      ],
      paired: null,
    },
    {
      attemptId: 'fit-act-polish-c',
      values: { episodes: 40, epochs: 5 },
      state: 'exited',
      metric: 0.0665,
      reason: null,
      recordedAt: '2026-11-25T22:16:00.000Z',
      gpu: false,
      probes: [
        { step: 1, value: 0.0905 },
        { step: 2, value: 0.0700 },
        { step: 5, value: 0.0665 },
      ],
      paired: null,
    },
    {
      attemptId: 'fit-act-polish-d',
      values: { episodes: 10, epochs: 10 },
      state: 'failed',
      metric: null,
      reason: 'the checkpoint never appeared: the job exited 1 after six minutes with no output bundle',
      recordedAt: '2026-11-25T22:21:00.000Z',
      gpu: false,
      probes: null,
      paired: null,
    },
  ],
  stoppedEarly: null,
  sequence: null,
  sequenceAbsence: null,
};

const STOPPED_AT = '2026-11-25T21:12:00.000Z';

/**
 * The sweep the sequential stop actually stopped, which is the frame that shows the rule doing its
 * job: one run of thirty paired episodes came out 24 to 6, the boundary crossed above one half, and
 * the second plan was never asked.
 */
export const FIXTURE_STOPPED_SWEEP: SweepDefinition = {
  id: 'sweep-episodes-stopped-fixture',
  name: 'episodes, stopped by the boundary',
  base: {
    takes: '/Users/alymaknojiya/.capy/work/kepler-datasets/libero',
    episodes: 30,
    epochs: 10,
    slug: 'lerobot/act',
    gpu: true,
  },
  knobs: [{ name: 'episodes', values: [30, 60] }],
  metric: { name: 'coverage', direction: 'higher' },
  stop: { kind: 'max-runs', runs: 2 },
  createdAt: STOPPED_AT,
};

const STOPPED: SequenceState = {
  method: 'hedged-capital-betting-sequence',
  confidence: 0.95,
  budget: 90,
  pairs: 30,
  wins: 24,
  losses: 6,
  ties: 0,
  rate: 0.8,
  low: 0.528,
  high: 1,
  decided: true,
  side: 'ahead',
  crossedAt: 30,
  resolvesAt: null,
};

export const FIXTURE_STOPPED_RECORD: SweepRecord = {
  definition: FIXTURE_STOPPED_SWEEP,
  runs: [
    {
      attemptId: 'fit-act-20261125t2112a',
      values: { episodes: 30 },
      state: 'exited',
      metric: 0.641,
      reason: null,
      recordedAt: '2026-11-25T21:16:00.000Z',
      gpu: true,
      probes: null,
      paired: { wins: 24, losses: 6, ties: 0 },
    },
  ],
  stoppedEarly: 'the betting confidence sequence crossed at 30 of 90 pairs with the rate above one half',
  sequence: STOPPED,
  sequenceAbsence: null,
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
    definitions: [FIXTURE_SWEEP, FIXTURE_POLISH_SWEEP, FIXTURE_STOPPED_SWEEP, FIXTURE_SECOND],
    records: {
      [FIXTURE_SWEEP.id]: FIXTURE_RECORD,
      [FIXTURE_POLISH_SWEEP.id]: FIXTURE_POLISH_RECORD,
      [FIXTURE_STOPPED_SWEEP.id]: FIXTURE_STOPPED_RECORD,
      [FIXTURE_SECOND.id]: null,
    },
  };
}
