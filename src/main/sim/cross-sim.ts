/**
 * The solver-variant comparison: one model, two physics configurations, one trajectory.
 *
 * This is the labelled fallback for K8, not a second engine. PyBullet cannot install on this Intel
 * Mac (no cp311 wheel, and the sdist fails in its bundled zlib), so the honest comparison available
 * is the same MuJoCo model under a different solver, integrator and iteration count. It shows how
 * much a result depends on numerical choices; it does not prove two engines agree, and the report
 * says so in its own field.
 */
import type { MujocoFrame } from '../../shared/mujoco.ts';
import { MujocoWorker } from './mujoco.ts';

export interface SolverConfig {
  readonly name: string;
  readonly solver: 'newton' | 'cg';
  readonly integrator: 'euler' | 'rk4';
  readonly iterations: number;
  readonly timestep: number;
}

export interface CrossSimReport {
  readonly kind: 'solver-variant';
  readonly model: string;
  readonly left: SolverConfig;
  readonly right: SolverConfig;
  readonly seconds: number;
  readonly frames: number;
  readonly tolerance: number;
  readonly maxDivergence: number;
  readonly firstDivergenceT: number | null;
  readonly leftHash: string;
  readonly rightHash: string;
  readonly sentence: string;
}

export interface CrossSimOptions {
  readonly python: string;
  readonly script: string;
  readonly modelPath: string;
  readonly left: SolverConfig;
  readonly right: SolverConfig;
  readonly seconds?: number;
  readonly tolerance?: number;
}

async function runConfig(options: CrossSimOptions, config: SolverConfig): Promise<{ frames: MujocoFrame[]; hash: string }> {
  const worker = new MujocoWorker({ python: options.python, script: options.script });
  try {
    await worker.load(options.modelPath, 60_000, config);
    const seconds = options.seconds ?? 2;
    const steps = Math.max(1, Math.round(seconds / config.timestep));
    const every = Math.max(1, Math.round(0.01 / config.timestep));
    const run = await worker.run(steps, every, { timeoutMs: 60_000 });
    return { frames: [...run.frames], hash: run.hash };
  } finally {
    await worker.close();
  }
}

function divergence(left: MujocoFrame, right: MujocoFrame): number {
  const count = Math.min(left.qpos.length, right.qpos.length);
  let worst = 0;
  for (let index = 0; index < count; index += 1) {
    worst = Math.max(worst, Math.abs((left.qpos[index] ?? 0) - (right.qpos[index] ?? 0)));
  }
  return worst;
}

export async function compareSolvers(options: CrossSimOptions): Promise<CrossSimReport> {
  const [left, right] = [await runConfig(options, options.left), await runConfig(options, options.right)];
  const frames = Math.min(left.frames.length, right.frames.length);
  const tolerance = options.tolerance ?? 1e-4;
  let maxDivergence = 0;
  let firstDivergenceT: number | null = null;
  for (let index = 0; index < frames; index += 1) {
    const value = divergence(left.frames[index]!, right.frames[index]!);
    maxDivergence = Math.max(maxDivergence, value);
    if (firstDivergenceT === null && value > tolerance) firstDivergenceT = left.frames[index]!.t;
  }
  const sentence = firstDivergenceT === null
    ? `solver variant, not a second engine: ${options.left.name} and ${options.right.name} stay within ${tolerance} for ${frames} frames`
    : `solver variant, not a second engine: ${options.left.name} and ${options.right.name} first differ past ${(tolerance * 1000).toFixed(2)} mm at t=${firstDivergenceT.toFixed(3)} s`;
  return {
    kind: 'solver-variant',
    model: options.modelPath,
    left: options.left,
    right: options.right,
    seconds: options.seconds ?? 2,
    frames,
    tolerance,
    maxDivergence,
    firstDivergenceT,
    leftHash: left.hash,
    rightHash: right.hash,
    sentence,
  };
}
