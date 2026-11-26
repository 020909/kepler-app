/**
 * The hypothesis and its four verdicts, held as arithmetic.
 *
 * The interesting cases are the ones that are not a yes or a no: a predicate the corpus cannot
 * measure, a comparison with nothing on one side, and a file whose evidence was computed over a
 * corpus that has since moved. Each has a verdict of its own, and counting any of them as
 * `refuted` would be the product turning "we do not know" into "no".
 */
import { describe, expect, it } from 'vitest';
import {
  ago,
  describe as describeCondition,
  evaluate,
  evaluateFresh,
  parseCondition,
  ratio,
  satisfies,
  verdictLine,
  type EpisodeRow,
  type Hypothesis,
} from '../src/shared/hypothesis.ts';

function rows(values: readonly Record<string, number | string | boolean>[]): EpisodeRow[] {
  return values.map((fields) => ({ fields }));
}

function hypothesis(overrides: Partial<Hypothesis> = {}): Hypothesis {
  return {
    id: 'H-14',
    claim: 'episodes under 45% coverage fail more often',
    scope: './takes',
    condition: { field: 'coverage', op: '<', value: 0.45 },
    discriminator: 'success',
    direction: 'lower',
    threshold: 0.2,
    evidence: null,
    ...overrides,
  };
}

/** Twelve takes under the predicate with 3 successes, twelve over it with 10. */
const TWO_SIDES = rows([
  ...Array.from({ length: 12 }, (_, index) => ({ coverage: 0.2, success: index < 3 })),
  ...Array.from({ length: 12 }, (_, index) => ({ coverage: 0.8, success: index < 10 })),
]);

describe('parseCondition', () => {
  it('reads a numeric comparison', () => {
    expect(parseCondition('coverage < 0.45')).toEqual({
      condition: { field: 'coverage', op: '<', value: 0.45 },
      refusal: null,
    });
  });

  it('does not read `>=` as `>`', () => {
    expect(parseCondition('steps >= 100').condition).toEqual({ field: 'steps', op: '>=', value: 100 });
  });

  it('reads a quoted string and a boolean', () => {
    expect(parseCondition('lamp == "off"').condition?.value).toBe('off');
    expect(parseCondition('success == true').condition?.value).toBe(true);
  });

  it('reads a dotted field, which is how a controller parameter is named', () => {
    expect(parseCondition('param.kp > 1.2').condition?.field).toBe('param.kp');
  });

  it('refuses a predicate that is not a comparison', () => {
    expect(parseCondition('the lamp was off').refusal).toMatch(/is not a comparison/);
  });

  it('refuses a comparison against nothing', () => {
    expect(parseCondition('coverage <').refusal).toMatch(/against nothing/);
  });
});

describe('satisfies', () => {
  const condition = { field: 'coverage', op: '<' as const, value: 0.45 };

  it('is false for a field the row does not carry, rather than true by accident', () => {
    expect(satisfies({ seed: 1 }, condition)).toBe(false);
  });

  it('compares a boolean as a number when the value is numeric', () => {
    expect(satisfies({ success: true }, { field: 'success', op: '==', value: 1 })).toBe(true);
  });
});

describe('evaluateFresh', () => {
  it('calls a difference that is wide and apart supported, in the direction the file states', () => {
    const result = evaluateFresh(hypothesis(), TWO_SIDES);
    expect(result.fresh).toBe('supported');
    expect(result.subset.successes).toBe(3);
    expect(result.subset.trials).toBe(12);
    expect(result.complement.successes).toBe(10);
    expect(result.reason).toMatch(/predicts less success/);
  });

  it('calls the same data refuted when the file claims the other direction', () => {
    const result = evaluateFresh(hypothesis({ direction: 'higher' }), TWO_SIDES);
    expect(result.fresh).toBe('refuted');
    expect(result.reason).toMatch(/the corpus says the opposite/);
  });

  it('is undecidable, naming the field, when the corpus measures nothing like the predicate', () => {
    const result = evaluateFresh(
      hypothesis({ condition: { field: 'lamp', op: '==', value: 'off' } }),
      TWO_SIDES,
    );
    expect(result.fresh).toBe('undecidable');
    expect(result.reason).toBe(
      'the corpus measures no `lamp`, so `episodes under 45% coverage fail more often` cannot be decided on it',
    );
    expect(result.difference).toBeNull();
  });

  it('is undecidable when one side of the comparison is empty', () => {
    const onlyLow = rows(Array.from({ length: 8 }, (_, index) => ({ coverage: 0.2, success: index < 3 })));
    expect(evaluateFresh(hypothesis(), onlyLow).reason).toMatch(/every episode satisfies/);

    const onlyHigh = rows(Array.from({ length: 8 }, (_, index) => ({ coverage: 0.8, success: index < 5 })));
    expect(evaluateFresh(hypothesis(), onlyHigh).reason).toMatch(/no episode satisfies/);
  });

  it('is undecidable when the difference is real but under the threshold the file asked for', () => {
    const narrow = rows([
      ...Array.from({ length: 40 }, (_, index) => ({ coverage: 0.2, success: index < 20 })),
      ...Array.from({ length: 40 }, (_, index) => ({ coverage: 0.8, success: index < 22 })),
    ]);
    const result = evaluateFresh(hypothesis({ threshold: 0.4 }), narrow);
    expect(result.fresh).toBe('undecidable');
    expect(result.reason).toMatch(/which does not settle/);
  });

  it('keeps two sides whose intervals overlap undecidable, however different the points look', () => {
    const tiny = rows([
      { coverage: 0.2, success: true },
      { coverage: 0.2, success: false },
      { coverage: 0.8, success: true },
      { coverage: 0.8, success: false },
    ]);
    const result = evaluateFresh(hypothesis({ threshold: 0 }), tiny);
    expect(result.fresh).toBe('undecidable');
    expect(result.reason).toMatch(/still overlap/);
  });
});

describe('evaluate', () => {
  it('reports the fresh verdict when the evidence names this corpus', () => {
    const withEvidence = hypothesis({
      evidence: { corpus: 'sha256:abc', testedAt: '2025-11-25T13:00:00.000Z', subset: '3/12', complement: '10/12', interval: [9, 53] },
    });
    expect(evaluate(withEvidence, TWO_SIDES, 'sha256:abc').verdict).toBe('supported');
  });

  it('reports stale, and still says what the corpus says now, when the evidence is about another corpus', () => {
    const withEvidence = hypothesis({
      evidence: { corpus: 'sha256:old', testedAt: '2025-11-25T13:00:00.000Z', subset: '3/12', complement: '10/12', interval: [9, 53] },
    });
    const result = evaluate(withEvidence, TWO_SIDES, 'sha256:new');
    expect(result.verdict).toBe('stale');
    expect(result.fresh).toBe('supported');
    expect(result.reason).toMatch(/the corpus moved/);
  });
});

describe('the line a person reads', () => {
  it('is the shape the specification prints', () => {
    const withEvidence = hypothesis({
      evidence: { corpus: 'sha256:abc', testedAt: '2025-11-25T11:00:00.000Z', subset: '3/12', complement: '10/12', interval: [9, 53] },
    });
    const line = verdictLine(withEvidence, evaluate(withEvidence, TWO_SIDES, 'sha256:abc'), Date.parse('2025-11-25T13:20:00.000Z'));
    expect(line).toBe('H-14 · episodes under 45% coverage fail more often · supported 3/12 v 10/12 · [9,53] · 2h20m');
  });

  it('says never tested rather than inventing an age', () => {
    expect(verdictLine(hypothesis(), evaluateFresh(hypothesis(), TWO_SIDES))).toContain('· never tested');
  });

  it('formats an age from the interval, without a locale', () => {
    const now = Date.parse('2025-11-25T13:00:00.000Z');
    expect(ago('2025-11-25T12:59:30.000Z', now)).toBe('just now');
    expect(ago('2025-11-25T12:48:00.000Z', now)).toBe('12m');
    expect(ago('2025-11-25T10:40:00.000Z', now)).toBe('2h20m');
    expect(ago('2025-11-23T13:00:00.000Z', now)).toBe('2d');
    expect(ago('not a date', now)).toBe('time unknown');
  });

  it('prints a ratio as successes over trials', () => {
    expect(ratio({ successes: 18, trials: 23 })).toBe('18/23');
  });

  it('describes the predicate the way the file wrote it', () => {
    expect(describeCondition({ field: 'coverage', op: '<', value: 0.45 })).toBe('coverage < 0.45');
  });
});
