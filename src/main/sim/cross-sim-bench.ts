/**
 * The rate measurement the cross-simulator document quotes: how fast each solver regime steps each
 * of the four published models.
 *
 * This is a measurement, not a benchmark harness: it steps a fixed number of steps per configuration
 * and divides by the wall clock it saw. The record it returns carries the load average and the core
 * count beside the numbers, because a step rate on a shared laptop is a property of the machine as
 * much as of the solver, and a row that hides that is a row that cannot be read a week later.
 *
 * It is not in the gate. `docs/simulators-rate.json` is the record and `tests/cross-sim-rate.test.ts`
 * checks it; running this again is how the record is refreshed.
 */
import os from 'node:os';
import { MujocoWorker } from './mujoco.ts';
import type { SolverConfig } from '../../shared/simulator-cross-sim.ts';

export interface RateRow {
  readonly model: string;
  readonly config: string;
  readonly solver: string;
  readonly integrator: string;
  readonly iterations: number;
  readonly steps: number;
  readonly wallMs: number;
  /** Steps per second of wall clock for the stepping call alone. */
  readonly rate: number;
}

export interface RateRecord {
  readonly measuredAt: string;
  readonly loadAverage: readonly number[];
  readonly cores: number;
  readonly model: string;
  readonly steps: number;
  readonly rows: readonly RateRow[];
  readonly note: string;
}

export interface RateEnvironment {
  readonly python: string;
  readonly script: string;
  readonly models: readonly { readonly id: string; readonly path: string }[];
  readonly steps?: number;
  readonly configs?: readonly SolverConfig[];
  readonly now?: () => number;
}

export const RATE_CONFIGS: readonly SolverConfig[] = [
  { name: 'newton-euler', solver: 'newton', integrator: 'euler', iterations: 100, timestep: 0.002 },
  { name: 'cg-rk4', solver: 'cg', integrator: 'rk4', iterations: 20, timestep: 0.002 },
];

export async function measureRates(environment: RateEnvironment): Promise<RateRecord> {
  const steps = environment.steps ?? 500;
  const configs = environment.configs ?? RATE_CONFIGS;
  const clock = environment.now ?? (() => Date.now());
  const rows: RateRow[] = [];
  for (const model of environment.models) {
    for (const config of configs) {
      const worker = new MujocoWorker({ python: environment.python, script: environment.script });
      try {
        await worker.load(model.path, 120_000, {
          solver: config.solver,
          integrator: config.integrator,
          iterations: config.iterations,
          timestep: config.timestep,
        });
        const started = clock();
        await worker.run(steps, steps, { timeoutMs: 120_000 });
        const wallMs = Math.max(1, clock() - started);
        rows.push({
          model: model.id,
          config: config.name,
          solver: config.solver,
          integrator: config.integrator,
          iterations: config.iterations,
          steps,
          wallMs,
          rate: Math.round((steps / wallMs) * 1000),
        });
      } finally {
        await worker.close();
      }
    }
  }
  return {
    measuredAt: new Date(clock()).toISOString(),
    loadAverage: os.loadavg().map((value) => Math.round(value * 100) / 100),
    cores: os.cpus().length,
    model: `${rows[0]?.model ?? 'none'}:${steps} steps per configuration, one process per run`,
    steps,
    rows,
    note: 'Measured on the development laptop for docs/cross-sim.md. A step rate is a property of the machine as well as the solver, so the load average and core count travel with the numbers; nothing in the gate asserts against them.',
  };
}
