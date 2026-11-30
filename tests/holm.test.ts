// @vitest-environment node
/**
 * Holm–Bonferroni over a family the caller declared.
 *
 * The property this file exists for is not "a function corrects p-values". It is that the
 * correction cannot be printed without the family it belongs to, that a family of one is
 * refused rather than adjusted to 1, and that a family the correction actually changes the
 * verdict of still prints both numbers.
 */
import { describe, expect, it } from 'vitest';
import { correctFamily } from '../src/main/family/index.ts';
import { holm } from '../src/main/stats/index.ts';
import { correctionSentence, memberOf, pText } from '../src/shared/family.ts';

describe('the correction reproduces the published arithmetic', () => {
  it('gives Holm its own worked example back, in the input order', async () => {
    const answer = await holm({
      family: 'the worked example',
      tests: [
        { label: 'a', p: 0.01 },
        { label: 'b', p: 0.04 },
        { label: 'c', p: 0.03 },
        { label: 'd', p: 0.005 },
      ],
    });
    expect(answer.method).toBe('holm-bonferroni');
    expect(answer.applicable).toBe(true);
    expect(answer.count).toBe(4);
    expect(answer.survivors).toBe(2);
    const adjusted = answer.tests.map((test) => test.adjusted);
    expect(adjusted[0]).toBeCloseTo(0.03, 12);
    expect(adjusted[1]).toBeCloseTo(0.06, 12);
    expect(adjusted[2]).toBeCloseTo(0.06, 12);
    expect(adjusted[3]).toBeCloseTo(0.02, 12);
    expect(answer.tests.map((test) => test.rank)).toEqual([2, 4, 3, 1]);
  });

  it('never reports an adjusted value below its raw one, and never below the value beside it', async () => {
    const raw = [0.0004, 0.002, 0.011, 0.02, 0.049, 0.05, 0.2, 0.9];
    const answer = await holm({
      family: 'a spread family',
      tests: raw.map((p, at) => ({ label: `t${String(at)}`, p })),
    });
    const byRank = [...answer.tests].sort((left, right) => left.rank - right.rank);
    for (const test of answer.tests) {
      expect(test.adjusted).not.toBeNull();
      expect(test.adjusted as number).toBeGreaterThanOrEqual(test.raw - 1e-12);
      expect(test.adjusted as number).toBeLessThanOrEqual(1);
    }
    for (let at = 1; at < byRank.length; at += 1) {
      expect(byRank[at]!.adjusted as number).toBeGreaterThanOrEqual(byRank[at - 1]!.adjusted as number);
    }
  });
});

describe('a correction that changes the verdict reports both numbers and the family', () => {
  it('keeps one of the three findings three raw p-values would have claimed', async () => {
    const family = 'LIBERO-4 suites \u00d7 4 policies, main checkpoint';
    const answer = await correctFamily({
      name: family,
      members: [
        { label: 'object / candidate', p: 0.01 },
        { label: 'goal / candidate', p: 0.03 },
        { label: 'spatial / candidate', p: 0.04 },
      ],
    });
    // Three raw p-values under five percent; one survives Holm at the same alpha.
    expect(answer.tests.every((test) => test.raw < 0.05)).toBe(true);
    expect(answer.survivors).toBe(1);

    const member = memberOf(answer, 'object / candidate');
    const line = correctionSentence(member);
    expect(line).toContain(pText(0.03));
    expect(line).toContain('raw 0.010');
    expect(line).toContain('Holm\u2013Bonferroni over 3');
    expect(line).toContain(family);

    const refused = memberOf(answer, 'goal / candidate');
    expect(refused.adjusted).not.toBeNull();
    expect(refused.rejected).toBe(false);
    expect(correctionSentence(refused)).toContain('raw 0.030');

    // The family's own header, which the report above its table prints.
    expect(answer.survivors).toBe(1);
    expect(answer.count).toBe(3);
    expect(answer.family).toBe(family);
  });

  it('refuses to attach a correction to a comparison the family does not name', async () => {
    const answer = await holm({ family: 'one suite', tests: [{ label: 'object', p: 0.2 }] });
    expect(() => memberOf(answer, 'goal')).toThrow(/has no comparison called "goal"/);
  });
});

describe('a family of one is not corrected and is not printed as a p of 1', () => {
  it('says no correction applies, and names the family', async () => {
    const answer = await holm({
      family: 'the only comparison',
      tests: [{ label: 'object / candidate', p: 0.012 }],
    });
    expect(answer.applicable).toBe(false);
    expect(answer.survivors).toBeNull();
    const member = memberOf(answer, 'object / candidate');
    expect(member.adjusted).toBeNull();

    const line = correctionSentence(member);
    expect(line).toContain('no correction');
    expect(line).toContain('one comparison');
    expect(line).toContain('the only comparison');
    expect(line).not.toMatch(/\bp 1\b/);
    expect(answer.refusal as string).toContain('nothing to correct');
  });
});

describe('the family is declared, never guessed', () => {
  it('refuses a correction with no family name', async () => {
    await expect(holm({ family: '   ', tests: [{ label: 'a', p: 0.1 }] })).rejects.toThrow(/family name/);
  });

  it('refuses an empty family and a family that names the same comparison twice', async () => {
    await expect(correctFamily({ name: 'nothing declared', members: [] })).rejects.toThrow(/declares no comparison/);
    await expect(
      correctFamily({
        name: 'twice',
        members: [
          { label: 'object', p: 0.01 },
          { label: 'object', p: 0.02 },
        ],
      }),
    ).rejects.toThrow(/names two comparisons "object"/);
  });

  it('refuses a p that is not a probability', async () => {
    await expect(correctFamily({ name: 'bad p', members: [{ label: 'object', p: 1.4 }] })).rejects.toThrow(
      /not a probability/,
    );
  });
});
