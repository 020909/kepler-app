// @vitest-environment node
/**
 * The recorded step rates: eight rows, two solver regimes each on four models, with the load they
 * were measured under.
 *
 * This file does not measure anything. A step rate measured inside the gate would be a rate measured
 * on whatever else the machine was doing, and this laptop runs five lanes at once; the record is
 * produced by `measureRates` when a person runs it, and this test holds it to its shape and its own
 * arithmetic. The numbers in `docs/cross-sim.md` are read from the same file.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');
const RECORD = path.join(ROOT, 'docs', 'simulators-rate.json');

interface RateRow {
  model: string;
  config: string;
  solver: string;
  integrator: string;
  iterations: number;
  steps: number;
  wallMs: number;
  rate: number;
}

const record = JSON.parse(readFileSync(RECORD, 'utf8')) as {
  measuredAt: string;
  loadAverage: number[];
  cores: number;
  steps: number;
  rows: RateRow[];
  note: string;
};

describe('the recorded step rates', () => {
  it('carries the machine as well as the numbers', () => {
    expect(Number.isFinite(Date.parse(record.measuredAt))).toBe(true);
    expect(record.loadAverage).toHaveLength(3);
    for (const value of record.loadAverage) expect(value).toBeGreaterThanOrEqual(0);
    expect(record.cores).toBeGreaterThan(0);
    expect(record.note).toContain('load average');
  });

  it('measures both solver regimes on all four published models', () => {
    expect(record.rows).toHaveLength(8);
    const models = new Set(record.rows.map((row) => row.model));
    expect([...models].sort()).toEqual(['crazyflie', 'g1', 'panda', 'stretch']);
    for (const model of models) {
      const configs = record.rows.filter((row) => row.model === model).map((row) => row.config);
      expect(configs.sort()).toEqual(['cg-rk4', 'newton-euler']);
    }
  });

  it('states a rate its own wall clock supports', () => {
    for (const row of record.rows) {
      expect(row.steps).toBe(record.steps);
      expect(row.wallMs).toBeGreaterThan(0);
      expect(row.rate).toBeGreaterThan(0);
      const recomputed = Math.round((row.steps / row.wallMs) * 1000);
      expect(Math.abs(row.rate - recomputed)).toBeLessThanOrEqual(1);
      expect(['newton', 'cg']).toContain(row.solver);
      expect(['euler', 'rk4']).toContain(row.integrator);
    }
  });

  it('is the file the cross-simulator document reads its rates from', () => {
    const document = readFileSync(path.join(ROOT, 'docs', 'cross-sim.md'), 'utf8');
    expect(document).toContain('docs/simulators-rate.json');
  });
});
