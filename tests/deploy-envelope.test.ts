// @vitest-environment node
/**
 * The deployment gate: an envelope wider than the model, a slow watchdog, a clamped command and a
 * dry run that stays simulated. The mock controller is not run here; these are the decisions.
 */
import { describe, expect, it } from 'vitest';
import { clampCommand, compatibility, dryRun, latencyHistogram, validateEnvelope, watchdogHalt } from '../src/main/deploy/envelope.ts';
import { parseMjcf } from '../src/shared/embodiment/from-mjcf.ts';

const embodiment = parseMjcf({ file: 'robot.xml', text: '<mujoco model="d"><worldbody><body name="b"><joint name="j" type="hinge" range="-1 1"/><geom type="box" size="0.1 0.1 0.1"/></body></worldbody><actuator><position joint="j" ctrlrange="-1 1"/></actuator></mujoco>' }).embodiment;
const envelope = {
  version: 1 as const,
  limits: [{ joint: 'j', lower: -1, upper: 1, velocity: 2, torque: 5 }],
  watchdogMs: 50,
  geofence: { min: [-1, -1, 0] as const, max: [1, 1, 2] as const },
  softStopLatched: false,
};

describe('the safety envelope', () => {
  it('accepts an envelope inside the model and refuses a wider one', () => {
    expect(validateEnvelope(envelope, embodiment)).toEqual([]);
    const wider = validateEnvelope({ ...envelope, limits: [{ ...envelope.limits[0]!, lower: -2 }] }, embodiment);
    expect(wider.map((finding) => finding.code)).toContain('ENVELOPE_WIDER_THAN_MODEL');
    expect(validateEnvelope({ ...envelope, watchdogMs: 500 }, embodiment).map((finding) => finding.code)).toContain('WATCHDOG_TOO_SLOW');
    expect(validateEnvelope({ ...envelope, geofence: { min: [1, 0, 0], max: [1, 1, 1] } }, embodiment).map((finding) => finding.code)).toContain('GEOFENCE_INVERTED');
  });

  it('halts past the watchdog and clamps a command outside the range', () => {
    expect(watchdogHalt(60, 50).halt).toBe(true);
    expect(watchdogHalt(40, 50).halt).toBe(false);
    expect(clampCommand(1.5, -1, 1)).toEqual({ value: 1, clamped: true });
    expect(clampCommand(0.5, -1, 1)).toEqual({ value: 0.5, clamped: false });
  });

  it('reports a compatibility mismatch and a simulated dry run', () => {
    expect(compatibility({ actionDimension: 1, unit: 'rad', rateHz: 30 }, embodiment).ok).toBe(true);
    expect(compatibility({ actionDimension: 2, unit: 'rad', rateHz: 30 }, embodiment).ok).toBe(false);
    const run = dryRun([10, 20, 30, 40, 50], 5);
    expect(run.simulated).toBe(true);
    expect(run.p95Ms).toBeGreaterThan(0);
    expect(run.sentence).toContain('nothing applied');
    expect(latencyHistogram([])).toEqual({ p50: 0, p95: 0, p99: 0 });
  });
});
