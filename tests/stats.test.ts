// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  fisher,
  mcnemar,
  newcombe,
  power,
  runStats,
  sampleSize,
  wilson,
} from '../src/main/stats/index.ts';
import { renderDifference, renderEstimate, renderP } from '../src/shared/stats.ts';

const TOLERANCE = 0.001;

describe('Wilson', () => {
  it('gives 0.596 to 0.982 on nine of ten', async () => {
    const estimate = await wilson(9, 10);
    expect(estimate.value).toBeCloseTo(0.9, 6);
    expect(Math.abs(estimate.low - 0.596)).toBeLessThan(TOLERANCE);
    expect(Math.abs(estimate.high - 0.982)).toBeLessThan(TOLERANCE);
    expect(estimate.method).toBe('wilson-score');
  });

  it('matches the published diffusion_pusht fixture at 500 and at 50', async () => {
    const full = await wilson(327, 500);
    expect(full.value * 100).toBeCloseTo(65.4, 1);
    expect(full.low * 100).toBeCloseTo(61.1, 1);
    expect(full.high * 100).toBeCloseTo(69.4, 1);

    const firstFifty = await wilson(37, 50);
    expect(firstFifty.value * 100).toBeCloseTo(74.0, 1);
    expect(firstFifty.low * 100).toBeCloseTo(60.4, 1);
    expect(firstFifty.high * 100).toBeCloseTo(84.1, 1);
  });

  it('widens when the sample shrinks', async () => {
    const wide = await wilson(6, 10);
    const narrow = await wilson(600, 1000);
    expect(wide.high - wide.low).toBeGreaterThan(narrow.high - narrow.low);
  });

  it('is the whole interval on no trials rather than a failure', async () => {
    const estimate = await wilson(0, 0);
    expect(estimate.low).toBe(0);
    expect(estimate.high).toBe(1);
  });
});

describe('Fisher', () => {
  it('gives 0.141 on nine of ten against five of ten', async () => {
    const value = await fisher({ successes: 9, trials: 10 }, { successes: 5, trials: 10 });
    expect(Math.abs(value.p - 0.141)).toBeLessThan(TOLERANCE);
    expect(value.method).toBe('fisher-exact-two-sided');
  });

  it('is symmetric in its two arms', async () => {
    const one = await fisher({ successes: 3, trials: 12 }, { successes: 9, trials: 12 });
    const two = await fisher({ successes: 9, trials: 12 }, { successes: 3, trials: 12 });
    expect(one.p).toBeCloseTo(two.p, 10);
  });
});

describe('Newcombe', () => {
  it('reproduces the four published Table II rows', async () => {
    const first = await newcombe({ successes: 56, trials: 70 }, { successes: 48, trials: 80 });
    expect(first.difference).toBeCloseTo(0.2, 6);
    expect(Math.abs(first.low - 0.0524)).toBeLessThan(1e-4);
    expect(Math.abs(first.high - 0.3339)).toBeLessThan(1e-4);

    const second = await newcombe({ successes: 9, trials: 10 }, { successes: 3, trials: 10 });
    expect(Math.abs(second.low - 0.1705)).toBeLessThan(1e-4);
    expect(Math.abs(second.high - 0.809)).toBeLessThan(1e-4);

    const third = await newcombe({ successes: 6, trials: 7 }, { successes: 2, trials: 7 });
    expect(Math.abs(third.low - 0.0582)).toBeLessThan(1e-4);
    expect(Math.abs(third.high - 0.8062)).toBeLessThan(1e-4);

    const fourth = await newcombe({ successes: 5, trials: 56 }, { successes: 0, trials: 29 });
    expect(Math.abs(fourth.low + 0.0381)).toBeLessThan(1e-4);
    expect(Math.abs(fourth.high - 0.1926)).toBeLessThan(1e-4);
    expect(fourth.method).toBe('newcombe-hybrid-score');
  });
});

describe('McNemar', () => {
  it('is exact on the discordant cells and symmetric', async () => {
    const one = await mcnemar(5, 12);
    const two = await mcnemar(12, 5);
    expect(one.p).toBeCloseTo(two.p, 12);
    expect(one.p).toBeCloseTo(0.1435, 3);
    expect(one.method).toBe('mcnemar-exact');
  });

  it('cannot decide when nobody disagreed', async () => {
    const nothing = await mcnemar(0, 0);
    expect(nothing.p).toBe(1);
  });
});

describe('the sample size solver', () => {
  it('says what five points costs unpaired', async () => {
    const answer = await sampleSize(0.65, 0.7);
    expect(answer.resolvable).toBe(true);
    expect(answer.perArm).toBeGreaterThan(1300);
    expect(answer.perArm).toBeLessThan(1450);
    expect(answer.design).toBe('unpaired');
  });

  it('costs less when the arms are paired', async () => {
    const unpaired = await sampleSize(0.65, 0.7);
    const paired = await sampleSize(0.65, 0.7, { design: 'paired', discordantShare: 0.15 });
    expect(paired.perArm).not.toBeNull();
    expect(paired.perArm ?? Infinity).toBeLessThan((unpaired.perArm ?? 0) / 3);
  });

  it('refuses when the effect is nothing, in words', async () => {
    const answer = await sampleSize(0.65, 0.65);
    expect(answer.resolvable).toBe(false);
    expect(answer.perArm).toBeNull();
    expect(answer.reason).toMatch(/same number/);
  });

  it('refuses an effect that would need a million rollouts rather than returning the joke', async () => {
    const answer = await sampleSize(0.65, 0.6502);
    expect(answer.resolvable).toBe(false);
    expect(answer.perArm).toBeNull();
    expect(answer.reason).toMatch(/million/);
  });

  it('reports power at a sample size', async () => {
    const answer = await power(0.6, 0.7, 20);
    expect(answer.power).toBeGreaterThan(0.05);
    expect(answer.power).toBeLessThan(0.15);
    expect(answer.method).toBe('normal-approximation');
  });
});

describe('a number never travels without its method', () => {
  it('prints the method beside every estimate', async () => {
    const estimate = await wilson(327, 500);
    expect(renderEstimate(estimate)).toBe('65.4% [61.1, 69.4] \u00b7 wilson-score');

    const difference = await newcombe({ successes: 56, trials: 70 }, { successes: 48, trials: 80 });
    expect(renderDifference(difference)).toContain('newcombe-hybrid-score');
    expect(renderDifference(difference)).toMatch(/^\+20\.0 pp \[/);

    const p = await mcnemar(5, 12);
    expect(renderP(p)).toBe('p 0.143 \u00b7 mcnemar-exact');
  });

  it('refuses a method it does not have, by name', async () => {
    await expect(runStats({ method: 'wilson' as never })).rejects.toThrow(/successes/);
  });
});
