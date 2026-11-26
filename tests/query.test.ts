// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  COMPARATORS,
  EMPTY_QUERY,
  QUERY_COLUMNS,
  conditionOf,
  queryLine,
  queryRefusal,
  rowsFor,
  satisfies,
  thresholdOf,
  type QueryDraft,
} from '../src/shared/query.ts';

function draft(column: QueryDraft['column'], comparator: QueryDraft['comparator'], value: string): QueryDraft {
  return { column, comparator, value };
}

describe('the condition a person states', () => {
  it('refuses an empty number by naming what a condition compares', () => {
    const why = queryRefusal(EMPTY_QUERY);
    expect(why).not.toBeNull();
    expect(why).toContain('there is nothing to compare');
  });

  it('refuses text that is not a number, and accepts a number with space around it', () => {
    expect(queryRefusal(draft('episode_length', '>', 'lots'))).toContain('"lots"');
    expect(queryRefusal(draft('episode_length', '>', ' 240 '))).toBeNull();
    expect(thresholdOf(draft('episode_length', '>', ' 240 '))).toBe(240);
  });

  it('refuses a column nobody measured, by name', () => {
    const why = queryRefusal({ column: 'grip.force' as QueryDraft['column'], comparator: '>', value: '1' });
    expect(why).toContain('"grip.force"');
  });

  it('compares with the comparator it was given, at the boundary', () => {
    expect(satisfies(draft('episode_length', '>', '200'), 200)).toBe(false);
    expect(satisfies(draft('episode_length', '>=', '200'), 200)).toBe(true);
    expect(satisfies(draft('episode_length', '<', '200'), 199.5)).toBe(true);
    expect(satisfies(draft('episode_length', '<=', '200'), 200)).toBe(true);
  });

  it('has a phrase for every comparator, and every column', () => {
    for (const spec of QUERY_COLUMNS) {
      for (const comparator of COMPARATORS) {
        const condition = conditionOf(draft(spec.column, comparator, '12'));
        expect(condition.variable).toBe(`${spec.column} ${comparator} 12`);
        expect(condition.phrase).toContain('12');
        expect(condition.phrase).not.toContain('cannot evaluate');
      }
    }
  });

  it('says a draft it cannot evaluate rather than inventing a phrase', () => {
    expect(conditionOf(EMPTY_QUERY).phrase).toBe('a condition this build cannot evaluate');
  });

  it('writes the condition as a predicate, and leaves the threshold open when there is none', () => {
    expect(queryLine(draft('action.magnitude', '>=', '0.5'))).toBe('action.magnitude >= 0.5');
    expect(queryLine(EMPTY_QUERY)).toBe('episode_length > ?');
  });
});

describe('the rows a query produces', () => {
  const measurements = [
    { episode: 0, value: 240 },
    { episode: 1, value: 100 },
    { episode: 2, value: null },
  ];
  const outcomes = new Map<number, boolean | null>([
    [0, true],
    [1, false],
    [2, null],
  ]);

  it('holds an unknown measurement and an unknown outcome as unknown, never as false', () => {
    const rows = rowsFor(measurements, outcomes, draft('episode_length', '>', '200'));
    expect(rows).toEqual([
      { episode: 0, matched: true, failed: true },
      { episode: 1, matched: false, failed: false },
      { episode: 2, matched: null, failed: null },
    ]);
  });

  it('gives an episode the evaluation never scored an unknown outcome, not a pass', () => {
    const rows = rowsFor([{ episode: 9, value: 300 }], outcomes, draft('episode_length', '>', '200'));
    expect(rows[0]).toEqual({ episode: 9, matched: true, failed: null });
  });
});
