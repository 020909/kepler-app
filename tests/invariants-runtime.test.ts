// @vitest-environment node
/**
 * The runtime checks against the lie corpus.
 *
 * One case per check, each changing one fact from the healthy input; the healthy input must produce
 * nothing. A check that fires on both is noise, and a check that fires on neither is absent.
 */
import { describe, expect, it } from 'vitest';
import { checkRuntime } from '../src/shared/invariants/runtime.ts';
import { healthyInput, lieCases } from '../src/shared/invariants/lies.ts';

describe('the runtime invariants', () => {
  it('catches each crafted lie and stays quiet on the healthy input', () => {
    const healthyCodes = checkRuntime(healthyInput()).map((finding) => finding.code);
    for (const lie of lieCases()) {
      const codes = checkRuntime(lie.input).map((finding) => finding.code);
      expect(codes, `${lie.code} was not caught`).toContain(lie.code);
      expect(healthyCodes, `${lie.code} fires on the healthy input`).not.toContain(lie.code);
    }
    expect(checkRuntime(healthyInput())).toEqual([]);
    for (const lie of lieCases()) {
      for (const finding of checkRuntime(lie.input)) {
        expect(finding.code).toMatch(/^[A-Z][A-Z0-9_]+$/);
        expect(['error', 'warning']).toContain(finding.severity);
      }
    }
  });
});
describe('the runtime checker has a bound', () => {
  it('checks a hundred thousand frames in under ten seconds', () => {
    const base = healthyInput();
    const trace = { ...base.trace!, frames: Array.from({ length: 100_000 }, (_, index) => ({ t: index / 1000, qpos: [0], qvel: [0], ctrl: [0.1], contactDepth: 0, contactCount: 0 })) };
    const started = Date.now();
    checkRuntime({ ...base, trace });
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});
