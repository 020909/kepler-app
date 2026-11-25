/**
 * What a capture of the review queue shows, and why it is a fixture.
 *
 * A hidden window has no ledger and no lab folder, so a render of this panel would be an empty
 * frame proving nothing about how a queue reads. The rows here are the four bands the record can
 * produce, one of each: a claim the record contradicts, evidence a written claim rests on, a claim
 * the ledger refused, and an episode nothing written depends on yet. It is reachable only when the
 * hash asks for it.
 */
import type { Claim } from '../../../shared/claim';
import type { Verdict } from '../../../shared/verdict';
import type { FeedAttempt, ReviewEpisode } from '../../../shared/review';

export interface ReviewFixture {
  readonly root: string;
  readonly claims: readonly Claim[];
  readonly verdicts: readonly Verdict[];
  readonly attempts: readonly FeedAttempt[];
  readonly episodes: readonly ReviewEpisode[];
}

const ROOT = '/lab/lerobot/pusht';

function claim(overrides: Partial<Claim> & Pick<Claim, 'id' | 'writtenAt'>): Claim {
  return {
    version: 1,
    pins: [],
    missing: [],
    status: 'complete',
    number: {
      metric: 'success rate',
      successes: 50,
      trials: 74,
      rate: 0.68,
      low: 0.54,
      high: 0.79,
      confidence: 0.95,
      method: 'wilson-score',
      reported: 0.68,
      recomputed: 0.68,
      agrees: true,
    },
    design: { pairing: 'unpaired', stopping: 'fixed-horizon', strata: 2, preregistered: true },
    referenceSetRoot: ROOT,
    assisted_by: null,
    proposals: [],
    incompleteReason: null,
    exclusions: [],
    exclusionsSentence: null,
    ...overrides,
  };
}

const CLAIMS: readonly Claim[] = [
  claim({ id: 'blake3-9f2c41ab77de', writtenAt: '2026-11-25T13:20:00.000Z' }),
  claim({
    id: 'blake3-1d70c3ee42a8',
    writtenAt: '2026-11-25T12:05:00.000Z',
    number: {
      metric: 'success rate',
      successes: 45,
      trials: 62,
      rate: 0.726,
      low: 0.606,
      high: 0.822,
      confidence: 0.95,
      method: 'wilson-score',
      reported: 0.79,
      recomputed: 0.726,
      agrees: false,
    },
  }),
  claim({
    id: 'blake3-64b0a8d5e902',
    writtenAt: '2026-11-25T11:40:00.000Z',
    status: 'incomplete',
    missing: ['rig', 'design'],
    number: null,
    incompleteReason: 'the rig pin is missing, and a number measured on an unnamed machine is not a claim',
  }),
];

const VERDICTS: readonly Verdict[] = [
  {
    id: 'v-1',
    target: { kind: 'episode', id: 7 },
    value: 'fail',
    reason: 'grasp-slipped',
    actor: 'aly',
    at: '2026-11-25T11:02:00.000Z',
    supersedes: null,
  },
  {
    id: 'v-2',
    target: { kind: 'episode', id: 7 },
    value: 'pass',
    reason: 'grasp-slipped',
    actor: 'aly',
    at: '2026-11-25T11:20:00.000Z',
    supersedes: 'v-1',
  },
  {
    id: 'v-3',
    target: { kind: 'episode', id: 9 },
    value: 'warn',
    reason: 'joint-lag',
    actor: 'aly',
    at: '2026-11-25T12:44:00.000Z',
    supersedes: null,
  },
];

const EPISODES: readonly ReviewEpisode[] = [
  { id: 7, attemptId: 412, rate: 68, rollouts: 50 },
  { id: 9, attemptId: 412, rate: 54, rollouts: 50 },
  { id: 11, attemptId: 413, rate: 71, rollouts: 50 },
  { id: 12, attemptId: 413, rate: null, rollouts: 40 },
];

const ATTEMPTS: readonly FeedAttempt[] = [
  { id: '413', state: 'exited', config: 'rollout.json', recordedAt: '2026-11-25T13:58:11.000Z', exitCode: 0 },
  { id: '412', state: 'unknown', config: 'rollout.json', recordedAt: '2026-11-25T13:40:02.000Z', exitCode: null },
  { id: '411', state: 'exited', config: 'train_config.json', recordedAt: '2026-11-24T22:14:37.000Z', exitCode: 1 },
];

/** `review=fixture`, or null when the hash says nothing about this panel. */
export function reviewFromHash(hash: string): ReviewFixture | null {
  const spec = new URLSearchParams(hash.replace(/^#/, ''));
  if (spec.get('review') !== 'fixture') return null;
  return { root: ROOT, claims: CLAIMS, verdicts: VERDICTS, attempts: ATTEMPTS, episodes: EPISODES };
}
