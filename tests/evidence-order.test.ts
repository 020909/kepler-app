// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { orderEpisodes, positionOf, type EpisodeRow } from '../src/renderer/src/stations/episode/source.ts';
import {
  alsoFailedIn,
  evidenceOf,
  failureRank,
  headerFacts,
  successOf,
} from '../src/renderer/src/stations/episode/evidence.ts';
import type { EpisodeOutcomes, OutcomesRead } from '../src/main/fossil/outcomes.ts';

function row(index: number, length = 100): EpisodeRow {
  return { index, task: 'put the cube in the box', length, success: null, cameras: 2, initialState: null, revision: null };
}

const ROWS = [row(0), row(1), row(2), row(3), row(4, 200)];

function evaluation(id: number, attemptId: number, failed: readonly (readonly [number, boolean | null])[]): EpisodeOutcomes {
  return {
    id,
    attemptId,
    file: `outputs/eval/${attemptId}/eval_info.json`,
    rollouts: 50,
    failed,
    refusal: null,
  };
}

const READ: OutcomesRead = {
  root: '/lab/kepler-lab',
  evaluations: [
    evaluation(1, 402, [
      [1, true],
      [2, true],
      [3, false],
      [4, null],
    ]),
  ],
};

describe('the evidence order', () => {
  it('puts the episodes an evaluation failed first and keeps the dataset order inside each group', () => {
    const ordered = orderEpisodes(ROWS, 'evidence', new Set([1, 2]));
    expect(ordered.map((one) => one.index)).toEqual([1, 2, 0, 3, 4]);
  });

  it('is the dataset order when nothing failed, rather than a different order dressed as evidence', () => {
    expect(orderEpisodes(ROWS, 'evidence', new Set()).map((one) => one.index)).toEqual([0, 1, 2, 3, 4]);
  });

  it('does not touch the other two orders', () => {
    expect(orderEpisodes(ROWS, 'index').map((one) => one.index)).toEqual([0, 1, 2, 3, 4]);
    expect(orderEpisodes(ROWS, 'length').map((one) => one.index)).toEqual([4, 0, 1, 2, 3]);
  });
});

describe('the join from an evaluation to the rows', () => {
  const evidence = evidenceOf(READ, null);

  it('takes the newest evaluation when no iteration is in view, and names it', () => {
    expect(evidence.evaluation?.attemptId).toBe(402);
    expect(evidence.others).toHaveLength(0);
  });

  it('counts only episodes every rollout failed as failures', () => {
    expect([...evidence.failed].sort()).toEqual([1, 2]);
  });

  it('gives the table a verdict per scored episode, and nothing for the ones nobody scored', () => {
    const verdict = successOf(evidence);
    expect(verdict.get(1)).toBe(false);
    expect(verdict.get(3)).toBe(true);
    expect(verdict.has(0)).toBe(false);
  });

  it('prefers the selected iteration’s own evaluation over the newest', () => {
    const read: OutcomesRead = {
      root: '/lab',
      evaluations: [evaluation(1, 402, [[1, true]]), evaluation(2, 399, [[5, true]])],
    };
    expect(evidenceOf(read, { evaluations: [2] } as never).evaluation?.attemptId).toBe(399);
  });

  it('says nothing is evidence when the folder holds no evaluation', () => {
    const none = evidenceOf({ root: '/lab', evaluations: [] }, null);
    expect(none.evaluation).toBeNull();
    expect(none.failed.size).toBe(0);
  });
});

describe('the four facts the header states', () => {
  const evidence = evidenceOf(
    {
      root: '/lab',
      evaluations: [
        evaluation(2, 400, [[88, true]]),
        evaluation(1, 402, [
          [1, true],
          [2, true],
          [88, true],
        ]),
      ],
    },
    null,
  );

  it('states where the episode is, what was found, how rare it is and whether another run agreed', () => {
    const rows = [...ROWS, row(88)];
    const facts = headerFacts(row(88), rows, 30, evidence);
    expect(facts).toContain('ep 88 of 6');
    expect(facts).toContain('failed');
    expect(facts).toContain('3rd of 3 failures');
    expect(facts).toContain('same episode failed in run 400');
  });

  it('says the episode was not a failure in the evaluation it read, rather than staying silent', () => {
    const facts = headerFacts(row(0), ROWS, 30, evidence);
    expect(facts).toContain('not a failure in');
    expect(facts).toContain('3 episodes there failed in every rollout');
  });

  it('says nothing has scored the episode when the folder holds no evaluation', () => {
    const facts = headerFacts(row(0), ROWS, 30, evidenceOf(null, null));
    expect(facts).toContain('no evaluation in this folder yet');
  });

  it('ranks failures with the ordinal a reader expects, including the teens', () => {
    const many = new Set(Array.from({ length: 15 }, (_, index) => index));
    const one = evidenceOf(
      { root: '/lab', evaluations: [evaluation(1, 1, [...many].map((episode): [number, boolean | null] => [episode, true]))] },
      null,
    );
    expect(failureRank(one, 0)).toBe('1st of 15');
    expect(failureRank(one, 1)).toBe('2nd of 15');
    expect(failureRank(one, 2)).toBe('3rd of 15');
    expect(failureRank(one, 11)).toBe('12th of 15');
    expect(failureRank(one, 99)).toBeNull();
  });

  it('names another run only when that run actually failed the same episode', () => {
    // The newest evaluation (attempt 402) is the one the facts are about, so 400 is the other run.
    expect(alsoFailedIn(evidence, 88)).toEqual(['run 400']);
    expect(alsoFailedIn(evidence, 1)).toEqual([]);
  });

  it('keeps the table position in the facts, because the order on screen is part of where it is', () => {
    const ordered = orderEpisodes(ROWS, 'evidence', new Set([1, 2]));
    expect(positionOf(ordered, 2)).toBe(1);
    expect(headerFacts(row(2), ordered, 30, evidence)).toContain('2nd in this order');
  });
});
