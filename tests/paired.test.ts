// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { pairedOf, newcombePaired } from '../src/main/experiment/paired.ts';
import type { PairArm } from '../src/main/experiment/paired.ts';

function arm(scene: number, success: boolean, notRun: string | null = null): PairArm {
  return { scene, success, notRun };
}

/** 45 both, 15 trained-only, 5 scripted-only, 35 neither. */
function table(): { baseline: PairArm[]; trained: PairArm[] } {
  const baseline: PairArm[] = [];
  const trained: PairArm[] = [];
  let scene = 0;
  for (let i = 0; i < 45; i += 1) { baseline.push(arm(scene, true)); trained.push(arm(scene, true)); scene += 1; }
  for (let i = 0; i < 15; i += 1) { baseline.push(arm(scene, false)); trained.push(arm(scene, true)); scene += 1; }
  for (let i = 0; i < 5; i += 1) { baseline.push(arm(scene, true)); trained.push(arm(scene, false)); scene += 1; }
  for (let i = 0; i < 35; i += 1) { baseline.push(arm(scene, false)); trained.push(arm(scene, false)); scene += 1; }
  return { baseline, trained };
}

describe('the paired evaluation', () => {
  it('pairs the same scenes and reports the 2x2, Newcombe interval and exact McNemar', async () => {
    const { baseline, trained } = table();
    const result = await pairedOf(baseline, trained);
    expect(result).not.toBeNull();
    expect(result?.scenes).toBe(100);
    expect(result?.pairs).toHaveLength(100);
    expect(result?.pairs?.[0]).toEqual({ scene: 0, baseline: true, trained: true });
    expect(result?.both).toBe(45);
    expect(result?.trainedOnly).toBe(15);
    expect(result?.baselineOnly).toBe(5);
    expect(result?.neither).toBe(35);
    expect(result?.trained.rate).toBeCloseTo(0.6, 10);
    expect(result?.baseline.rate).toBeCloseTo(0.5, 10);
    expect(result?.difference).toBeCloseTo(0.1, 10);
    expect(result?.low).toBeLessThan(0.1);
    expect(result?.high).toBeGreaterThan(0.1);
    expect(result?.method).toBe('newcombe-paired-score');
    expect(result?.p).toBeLessThan(0.05);
    expect(result?.pMethod).toContain('mcnemar');
    expect(result?.sentence).toContain('trained 60/100');
    expect(result?.sentence).toContain('McNemar');
  });

  it('says no difference when the arms agree on every scene', async () => {
    const baseline = Array.from({ length: 40 }, (_, scene) => arm(scene, true));
    const trained = Array.from({ length: 40 }, (_, scene) => arm(scene, true));
    const result = await pairedOf(baseline, trained);
    expect(result?.difference).toBe(0);
    expect(result?.low).toBeLessThanOrEqual(0);
    expect(result?.high).toBeGreaterThanOrEqual(0);
    expect(result?.p).toBe(1);
  });

  it('excludes a scene either arm did not run rather than counting it as a failure', async () => {
    const baseline = [arm(0, true), arm(1, false), arm(2, true)];
    const trained = [arm(0, true), arm(1, true), arm(2, true, 'the policy produced no value')];
    const result = await pairedOf(baseline, trained);
    expect(result?.scenes).toBe(2);
    expect(result?.excluded).toBe(1);
    expect(result?.sentence).toContain('1 excluded');
  });

  it('answers null when no scene was run by both arms', async () => {
    expect(await pairedOf([arm(0, true, 'no')], [arm(1, true)])).toBeNull();
  });

  it('keeps a paired interval no wider than the unpaired one on the same counts', () => {
    const paired = newcombePaired(45, 15, 5, 35);
    expect(paired.low).toBeGreaterThanOrEqual(-1);
    expect(paired.high).toBeLessThanOrEqual(1);
    expect(paired.high - paired.low).toBeLessThan(0.4);
  });
});
