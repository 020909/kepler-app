import type { ExcludedEpisode } from '../../../../shared/exclusion';
import type { EvaluationDesign, Membership, SampleState, SampleView } from './design';

/**
 * One evaluation's design and one sample, in the shapes the panels read.
 *
 * The states are generated rather than written out forty times, because the list is a
 * list and what matters is its order: the panel sorts by how often the candidate failed,
 * and the fixture gives every state a different failure count so a wrong order is
 * visible rather than merely arguable.
 */

const FAILURES = [9, 7, 6, 5, 5, 4, 4, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1, 1, 0];
const TRIALS = 12;

function states(count: number): readonly SampleState[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `scene/${(index * 7919 + 104729).toString(16).padStart(8, '0')}`,
    index,
    failures: FAILURES[index % FAILURES.length] ?? 0,
    trials: TRIALS,
    thumbnail: null,
    frame: null,
  }));
}

const EXCLUDED: readonly ExcludedEpisode[] = [
  {
    episode: 4,
    reason: 'camera-stall',
    row: 'excl/9f1c',
    actor: 'aly',
    at: '2026-11-14',
  },
  {
    episode: 23,
    reason: 'grasp-slipped',
    row: 'excl/3b7e',
    actor: 'aly',
    at: '2026-11-14',
  },
  {
    episode: 31,
    reason: 'cut-short',
    row: 'excl/c40a',
    actor: 'aly',
    at: '2026-11-15',
  },
  {
    episode: 37,
    reason: 'task-mismatch',
    row: 'excl/7d92',
    actor: 'aly',
    at: '2026-11-15',
  },
];

const HELD_OUT_SAMPLE: SampleView = {
  id: 'libero-object-r3',
  version: 'v3',
  recordedAt: '2026-11-14',
  rig: 'A',
  instructions: 'pick the object named in the prompt and place it in the bowl',
  candidateRevision: 'kepler/pusht-20@a11f3c9',
  validity: { count: 40, heldOut: true, fromCandidateRevision: 0 },
  states: states(40),
  excluded: EXCLUDED,
};

const DESIGN: EvaluationDesign = {
  sample: { id: 'libero-object-r3', version: 'v3' },
  pairing: 'paired',
  perArm: 50,
  statistic: 'Wilson 95',
  strata: [
    { name: 'task', levels: 4 },
    { name: 'rig', levels: 2 },
  ],
  resolvesPoints: 11,
  unit: 'state',
  nesting: 'rig',
};

const MEMBERSHIP: Membership = { scored: 41, total: 50, quarantined: 4, notRun: 5 };

export interface DesignFixture {
  readonly design: EvaluationDesign | null;
  readonly sample: SampleView;
  readonly membership: Membership | null;
}

export const DESIGN_FIXTURES = {
  designed: { design: DESIGN, sample: HELD_OUT_SAMPLE, membership: MEMBERSHIP },
  // The number was scored over states the candidate trained on, which is the loud case.
  'not-held-out': {
    design: DESIGN,
    sample: { ...HELD_OUT_SAMPLE, validity: { count: 40, heldOut: false, fromCandidateRevision: 40 } },
    membership: MEMBERSHIP,
  },
  // A number from outside Kepler: no design, and a sample that cannot say either.
  unknown: {
    design: null,
    sample: { ...HELD_OUT_SAMPLE, validity: { count: 40, heldOut: null, fromCandidateRevision: null } },
    membership: { scored: 41, total: 50, quarantined: 4, notRun: 5 },
  },
  // Every field present except one: the sample's instructions were never recorded.
  'no-instructions': {
    design: DESIGN,
    sample: { ...HELD_OUT_SAMPLE, instructions: 'not recorded in this sample' },
    membership: { scored: 24, total: 50, quarantined: 4, notRun: 22 },
  },
} as const satisfies Record<string, DesignFixture>;

export type DesignFixtureName = keyof typeof DESIGN_FIXTURES;

export const DESIGN_FIXTURE_NAMES = Object.keys(DESIGN_FIXTURES) as DesignFixtureName[];

export function isDesignFixtureName(value: unknown): value is DesignFixtureName {
  return typeof value === 'string' && value in DESIGN_FIXTURES;
}

export function designFromHash(hash: string): DesignFixture | null {
  const name = new URLSearchParams(hash.replace(/^#/, '')).get('design');
  return isDesignFixtureName(name) ? DESIGN_FIXTURES[name] : null;
}
