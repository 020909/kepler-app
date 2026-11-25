// @vitest-environment node
/**
 * The review queue and the feed, as pure functions over the record's own fields.
 *
 * The failure this guards is a queue ordered by invention. Every band here is produced by a field
 * a claim actually carries — `agrees`, `missing`, `referenceSetRoot` — and the test drives each
 * one from the record rather than from a fixture that could disagree with it.
 */
import { describe, expect, it } from 'vitest';
import type { Claim, ClaimNumber } from '../src/shared/claim.ts';
import type { Verdict } from '../src/shared/verdict.ts';
import {
  COST_BANDS,
  NOT_REVIEWED,
  SIGNATURE_ABSENCE,
  activityFeed,
  claimName,
  queueSentence,
  reviewQueue,
  stampOf,
  type ReviewEpisode,
} from '../src/shared/review.ts';

const ROOT = '/lab/lerobot/pusht';

function number(overrides: Partial<ClaimNumber> = {}): ClaimNumber {
  return {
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
    ...overrides,
  };
}

function claim(overrides: Partial<Claim> & Pick<Claim, 'id' | 'writtenAt'>): Claim {
  return {
    version: 1,
    pins: [],
    missing: [],
    status: 'complete',
    number: number(),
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

function verdict(overrides: Partial<Verdict> & Pick<Verdict, 'id' | 'target' | 'at'>): Verdict {
  return {
    value: 'pass',
    reason: 'grasp-slipped',
    actor: 'aly',
    supersedes: null,
    ...overrides,
  };
}

const EPISODES: readonly ReviewEpisode[] = [
  { id: 7, attemptId: 412, rate: 68, rollouts: 50 },
  { id: 9, attemptId: 412, rate: 54, rollouts: 50 },
];

describe('the order is the cost of being wrong', () => {
  it('puts a claim the record contradicts first, and says which number disagrees', () => {
    const contradicted = claim({
      id: 'blake3-aaa',
      writtenAt: '2026-11-25T10:00:00.000Z',
      number: number({ reported: 0.79, recomputed: 0.726, agrees: false }),
    });
    const items = reviewQueue({ claims: [contradicted], episodes: [], verdicts: [], root: ROOT });
    expect(items).toHaveLength(1);
    expect(items[0]!.cost?.band).toBe(1);
    expect(items[0]!.cost?.why).toBe('the author wrote 79.0% and this build recomputes 72.6% over the same pinned evidence');
    /** Judged or not, the row never goes blank: the sentence is what an unjudged row says. */
    expect(items[0]!.verdictAbsence).toBe(NOT_REVIEWED);
  });

  it('ranks unjudged evidence a written claim rests on above a claim nothing depends on', () => {
    const written = claim({ id: 'blake3-bbb', writtenAt: '2026-11-25T11:00:00.000Z' });
    const items = reviewQueue({ claims: [written], episodes: EPISODES, verdicts: [], root: ROOT });
    const bands = items.map((item) => [item.kind, item.cost?.band]);
    // The two episodes come from the claim that names this folder; the claim itself is settled.
    expect(bands).toEqual([
      ['episode', 2],
      ['episode', 2],
      ['claim', 4],
    ]);
    expect(items[0]!.cost?.why).toContain('names this folder as its reference set');
    expect(items[0]!.verdictAbsence).toBe(NOT_REVIEWED);
  });

  it('places a refused claim from its own missing pins rather than from a guess', () => {
    const refused = claim({
      id: 'blake3-ccc',
      writtenAt: '2026-11-25T12:00:00.000Z',
      status: 'incomplete',
      missing: ['rig', 'design'],
      number: null,
    });
    const items = reviewQueue({ claims: [refused], episodes: [], verdicts: [], root: ROOT });
    expect(items[0]!.cost?.band).toBe(3);
    expect(items[0]!.cost?.why).toBe(
      'the ledger refused this claim with rig, design missing, so it is in the record and is not a result',
    );
    expect(items[0]!.name).toBe('no number: this claim was refused');
  });

  it('drops a judged episode from the queue, because a queue of decided rows stops being read', () => {
    const judged = verdict({ id: 'v-1', target: { kind: 'episode', id: 7 }, at: '2026-11-25T11:10:00.000Z' });
    const items = reviewQueue({ claims: [], episodes: EPISODES, verdicts: [judged], root: ROOT });
    expect(items.map((item) => item.id)).toEqual(['episode:9']);
  });

  it('counts the bands in the sentence rather than describing the list as a whole', () => {
    const contradicted = claim({
      id: 'blake3-aaa',
      writtenAt: '2026-11-25T10:00:00.000Z',
      number: number({ agrees: false, reported: 0.79, recomputed: 0.726 }),
    });
    const written = claim({ id: 'blake3-bbb', writtenAt: '2026-11-25T11:00:00.000Z' });
    const sentence = queueSentence(reviewQueue({ claims: [contradicted, written], episodes: EPISODES, verdicts: [], root: ROOT }));
    expect(sentence).toBe(
      `4 waiting · 1 ${COST_BANDS[1]} · 2 ${COST_BANDS[2]} · 1 ${COST_BANDS[4]}`,
    );
    expect(queueSentence([])).toBe('nothing is waiting: every recording in this folder has a judgement');
  });
});

describe('the feed reads like a commit log with error bars', () => {
  it('prints a claim with its interval, and a refused one with what is missing', () => {
    const claims = [
      claim({ id: 'blake3-a', writtenAt: '2026-11-25T12:00:00.000Z' }),
      claim({ id: 'blake3-b', writtenAt: '2026-11-25T11:00:00.000Z', status: 'incomplete', missing: ['rig'], number: null }),
    ];
    const feed = activityFeed({ attempts: [], claims, verdicts: [] });
    expect(feed[0]!.line).toBe('claim · 68.0% [54.0%, 79.0%] · 50 of 74 · complete');
    expect(feed[1]!.line).toBe('claim refused · rig missing · no number recorded');
    // The refusal's own sentence is carried as the second line, not summarised.
    expect(feed[1]!.detail).toBeNull();
  });

  it('orders by the record time, newest first, across all three kinds', () => {
    const feed = activityFeed({
      attempts: [
        { id: '413', state: 'exited', config: 'rollout.json', recordedAt: '2026-11-25T13:58:11.000Z', exitCode: 0 },
      ],
      claims: [claim({ id: 'blake3-a', writtenAt: '2026-11-25T12:00:00.000Z' })],
      verdicts: [verdict({ id: 'v-1', target: { kind: 'episode', id: 7 }, at: '2026-11-25T14:10:00.000Z' })],
    });
    expect(feed.map((entry) => entry.kind)).toEqual(['verdict', 'attempt', 'claim']);
    expect(feed[0]!.line).toBe('verdict pass · episode 7 · grasp-slipped · aly');
    expect(feed[1]!.detail).toBe('left with exit code 0');
  });

  it('says an exit code was never recorded instead of printing a zero', () => {
    const feed = activityFeed({
      attempts: [
        { id: '412', state: 'unknown', config: null, recordedAt: '2026-11-25T13:40:02.000Z', exitCode: null },
      ],
      claims: [],
      verdicts: [],
    });
    expect(feed[0]!.line).toBe('attempt 412 · unknown');
    expect(feed[0]!.detail).toBe('no exit code was recorded');
  });

  it('states that no bundle is in the stream rather than leaving the fourth kind out', () => {
    expect(SIGNATURE_ABSENCE).toContain('no bundle is in this stream');
  });
});

describe('the name and the stamp a row shows', () => {
  it('names a claim by its number, or says it has none', () => {
    expect(claimName(claim({ id: 'blake3-a', writtenAt: '2026-11-25T12:00:00.000Z' }))).toBe('68.0% [54.0%, 79.0%] · 50 of 74');
    expect(claimName(claim({ id: 'blake3-b', writtenAt: '2026-11-25T12:00:00.000Z', number: null }))).toBe('no number recorded');
  });

  it('stamps from UTC parts, so a reader in another zone reads the same minute', () => {
    // 13:58 in New York is 18:58 UTC, and the stamp is the record's own time, not the reader's.
    expect(stampOf('2026-11-25T18:58:11.000Z')).toBe('25 Nov 18:58');
    expect(stampOf('2026-01-02T00:05:00.000Z')).toBe('2 Jan 00:05');
    expect(stampOf('')).toBe('time not recorded');
    expect(stampOf(null)).toBe('time not recorded');
    expect(stampOf('not a date')).toBe('time not recorded');
  });
});
