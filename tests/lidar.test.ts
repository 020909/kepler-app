import os from 'node:os';
import { describe, expect, it } from 'vitest';
import {
  POINT_CAP,
  RANGE_BANDS,
  SENSOR,
  budgetReadout,
  budgetSentence,
  cellFor,
  createSweep,
  formatCount,
  thin,
  type Cell,
  type SensorSpec,
  type Sweep,
} from '../src/renderer/src/stations/spatial/lidar.ts';
import { segmentsFor } from '../src/renderer/src/stations/spatial/kinematics.ts';
import { ZERO_POSE, scriptedPose } from '../src/renderer/src/stations/spatial/so101.ts';

/** A small instrument, so a sweep in a test costs a millisecond rather than a second. */
const SMALL: SensorSpec = { ...SENSOR, beams: 16, azimuth: 128 };

function sweepFor(sensor: SensorSpec, pose = scriptedPose(1.3)): Sweep {
  const sweep = createSweep(cellFor(segmentsFor(pose)), sensor);
  while (sweep.cast < sweep.rays) {
    sweep.step(4096);
  }
  return sweep;
}

/** A sweep with ranges written by hand, for the budget tests that need exact counts. */
function synthetic(ranges: readonly number[]): Sweep {
  const rays = ranges.length;
  const sweep: Sweep = {
    rays,
    returns: 0,
    cast: rays,
    sensor: SENSOR,
    positions: new Float32Array(rays * 3),
    intensity: new Uint8Array(rays),
    ranges: Float32Array.from(ranges),
    step: () => rays,
    reset: () => undefined,
  };
  return sweep;
}

describe('the point budget', () => {
  it('is 900,000 and is not a setting', () => {
    // Spec 3.7's number. Nothing in this module takes it from the machine, the
    // window or the pose, and this assertion is what says so out loud.
    expect(POINT_CAP).toBe(900_000);
  });

  it('is smaller than a real revolution, so the cap is a rule that is exercised', () => {
    expect(SENSOR.beams).toBe(128);
    expect(SENSOR.beams * SENSOR.azimuth).toBe(2_097_152);
    expect(SENSOR.beams * SENSOR.azimuth).toBeGreaterThan(POINT_CAP);
  });

  it('drops nothing at all when the sweep fits underneath it', () => {
    const sweep = synthetic([0.3, 0.35, 0.5, 0.55, 0.9, 1.3, 2.0, 3.0]);
    const result = thin(sweep);
    expect(result.thinned).toBe(false);
    expect(result.kept).toBe(8);
    expect(result.strides.every((stride) => stride === 1)).toBe(true);
    // The ceiling is not a quota: a sweep of eight points is drawn as eight.
    expect(result.indices).toHaveLength(8);
  });

  it('thins from the outside in, and leaves the nearest band whole', () => {
    // Ten returns near, two hundred at 0.7 m and two hundred at 3 m, over a cap of
    // a hundred: the near band fits, so it must not be touched.
    const near = Array.from({ length: 10 }, () => 0.2);
    const middle = Array.from({ length: 200 }, () => 0.7);
    const far = Array.from({ length: 200 }, () => 3.0);
    const result = thin(synthetic([...near, ...middle, ...far]), 100);
    expect(result.thinned).toBe(true);
    expect(result.kept).toBeLessThanOrEqual(100);
    expect(result.strides[0]).toBe(1);
    expect(result.strides[2]!).toBeGreaterThan(result.strides[0]!);
    expect(result.kept).toBeGreaterThan(50);
  });

  it('never makes a farther band denser than a nearer one, at equal counts', () => {
    // Equal counts per band is the case the rule is about: when nothing else
    // differs, the only thing that may thin a band is how far away it is.
    const ranges: number[] = [];
    for (const metres of [0.2, 0.5, 0.7, 1.0, 1.4, 2.0, 3.0]) {
      for (let index = 0; index < 60; index += 1) ranges.push(metres);
    }
    for (const cap of [70, 140, 300, 400]) {
      const result = thin(synthetic(ranges), cap);
      expect(result.kept).toBeLessThanOrEqual(cap);
      for (let band = 1; band < result.strides.length; band += 1) {
        expect(result.strides[band]!).toBeGreaterThanOrEqual(result.strides[band - 1]!);
      }
    }
  });

  it('never exceeds the cap, whatever the sweep holds', () => {
    const huge = Array.from({ length: 40_000 }, (_, index) => 0.1 + (index % 500) * 0.006);
    const result = thin(synthetic(huge), POINT_CAP);
    expect(result.kept).toBeLessThanOrEqual(POINT_CAP);
    expect(result.raw).toBe(40_000);
  });

  it('is the same selection every time the same sweep is thinned', () => {
    const sweep = sweepFor(SMALL);
    const first = thin(sweep);
    const second = thin(sweep);
    expect(Array.from(first.indices)).toEqual(Array.from(second.indices));
    expect(first.kept).toBe(second.kept);
  });

  it('counts a miss as no point, so the denominator is returns and not rays', () => {
    const sweep = sweepFor(SMALL);
    const result = thin(sweep);
    expect(result.raw).toBe(sweep.returns);
    expect(result.rays).toBe(sweep.rays);
    expect(result.raw).toBeLessThanOrEqual(result.rays);
  });
});

describe('the count in the corner', () => {
  it('writes the two numbers the spec names', () => {
    expect(formatCount(640_000)).toBe('640k');
    expect(formatCount(2_097_152)).toBe('2.1M');
    expect(formatCount(900_000)).toBe('900k');
    expect(formatCount(913)).toBe('913');
    expect(budgetReadout(640_000, 2_097_152)).toBe('640k/2.1M');
  });

  it('states the cap beside the count, in both states', () => {
    const under = thin(synthetic([0.2, 0.3]));
    expect(budgetSentence(under)).toBe('every return drawn \u00b7 cap 900k');
    const over = thin(synthetic(Array.from({ length: 40 }, () => 2.0)), 10);
    expect(budgetSentence(over)).toContain('cap 10');
    expect(budgetSentence(over)).toContain('thinned past');
    const atCap = thin(synthetic(Array.from({ length: 4000 }, () => 1.0)));
    expect(budgetSentence(atCap)).toContain('cap 900k');
  });
});

describe('the sweep', () => {
  it('is the same cloud from the same pose, ray for ray', () => {
    const a = sweepFor(SMALL);
    const b = sweepFor(SMALL);
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    expect(a.returns).toBe(b.returns);
  });

  it('changes when the arm moves, because a cloud that ignores the pose is a wallpaper', () => {
    const a = sweepFor(SMALL, ZERO_POSE);
    const b = sweepFor(SMALL, scriptedPose(2.4));
    expect(a.returns).not.toBe(0);
    expect(Array.from(a.positions)).not.toEqual(Array.from(b.positions));
  });

  it('returns nothing past its own range ceiling, and nothing at all from an empty cell', () => {
    const sweep = sweepFor(SMALL, ZERO_POSE);
    for (let index = 0; index < sweep.rays; index += 1) {
      const range = sweep.ranges[index]!;
      if (Number.isFinite(range)) {
        expect(range).toBeGreaterThan(0);
        expect(range).toBeLessThanOrEqual(SENSOR.maxRange);
      }
    }
    const empty: Cell = { ...cellFor([]), arm: [], board: { y: 40, halfZ: 0.01, centreZ: 0 }, table: { z: -40, halfX: 0.01, halfY: 0.01 } };
    const nothing = createSweep(empty, SMALL);
    while (nothing.cast < nothing.rays) nothing.step(4096);
    expect(nothing.returns).toBe(0);
    expect(thin(nothing).kept).toBe(0);
  });

  it('discards what it cast when it is reset for a new arm', () => {
    const sweep = createSweep(cellFor(segmentsFor(ZERO_POSE)), SMALL);
    while (sweep.cast < sweep.rays) sweep.step(4096);
    const first = sweep.returns;
    sweep.reset(cellFor(segmentsFor(scriptedPose(2.4))));
    expect(sweep.cast).toBe(0);
    expect(sweep.returns).toBe(0);
    while (sweep.cast < sweep.rays) sweep.step(4096);
    expect(sweep.returns).not.toBe(0);
    expect(sweep.returns === first && first === 0).toBe(false);
  });
});

/**
 * Cost per ray is asserted whether or not the machine is busy, per this build's
 * rule: contention makes a frame late, not expensive. The ceiling is the one this
 * surface needs — a whole revolution inside a second on an idle laptop — and the
 * load and core count are printed beside the number, because a sweep on a machine
 * at load two hundred is a fact about the machine and this is a fact about the ray.
 */
describe('what a ray costs', () => {
  it('stays inside two microseconds a ray, on a machine of any load', () => {
    const sweep = createSweep(cellFor(segmentsFor(scriptedPose(1.3))), { ...SENSOR, beams: 32, azimuth: 1024 });
    const started = process.hrtime.bigint();
    while (sweep.cast < sweep.rays) sweep.step(4096);
    const spent = Number(process.hrtime.bigint() - started) / 1e6;
    const perRay = (spent * 1e6) / sweep.rays;
    const load = os.loadavg()[0]!;
    const cores = os.cpus().length;
    const verdict = load > cores ? 'not judged: the machine was busier than its cores' : 'judged';
    console.log(
      `lidar: ${perRay.toFixed(0)} ns per ray, so a full revolution of 2,097,152 rays is ${((perRay * 2_097_152) / 1e6).toFixed(0)} ms, at load ${load.toFixed(1)} on ${cores} cores (${verdict})`,
    );
    expect(perRay).toBeLessThan(2000);
  });
});

describe('the range bands', () => {
  it('are ordered and end in infinity, so every return lands in one', () => {
    expect([...RANGE_BANDS].sort((left, right) => left - right)).toEqual([...RANGE_BANDS]);
    expect(RANGE_BANDS[RANGE_BANDS.length - 1]).toBe(Number.POSITIVE_INFINITY);
  });
});
