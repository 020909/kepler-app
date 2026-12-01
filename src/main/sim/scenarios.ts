/**
 * One scenario per domain, with a predicate and a negative twin.
 *
 * These are diagnostics, not policy evaluations: each one asks whether the published model steps
 * for ten seconds under a named control and whether a measurement crosses a stated line. The
 * negative twin runs the same code with the control removed, so a predicate that can never fail is
 * caught here rather than in a demo. Every number is a final MuJoCo state, never a rendered guess.
 */
import path from 'node:path';
import type { MujocoFrame, MujocoRun } from '../../shared/mujoco.ts';
import { MujocoWorker } from './mujoco.ts';

export interface ScenarioEnvironment {
  readonly python: string;
  readonly script: string;
  readonly modelsRoot: string;
}

type ControlOptions = {
  readonly ctrl?: readonly number[];
  readonly ctrlMode?: 'hold' | 'zero';
  readonly ctrlOffset?: { readonly joint: string; readonly delta: number };
};

interface ScenarioDefinition {
  readonly id: string;
  readonly label: string;
  readonly model: string;
  readonly keyframe?: number;
  readonly control: ControlOptions;
  readonly negative: ControlOptions;
  readonly steps: number;
  readonly measure: (start: MujocoFrame, end: MujocoFrame, contacts: number) => { readonly passed: boolean; readonly metric: number; readonly threshold: number; readonly detail: string };
}

const TOOL = (start: MujocoFrame, end: MujocoFrame): number => {
  const a = start.tool;
  const b = end.tool;
  if (a === undefined || b === undefined || a.length < 3 || b.length < 3) return 0;
  const [ax = 0, ay = 0, az = 0] = a;
  const [bx = 0, by = 0, bz = 0] = b;
  return Math.hypot(bx - ax, by - ay, bz - az);
};

export const SCENARIOS: readonly ScenarioDefinition[] = Object.freeze([
  {
    id: 'panda',
    label: 'Panda moves its tool',
    model: 'franka_emika_panda/scene.xml',
    control: { ctrlMode: 'hold', ctrlOffset: { joint: 'joint1', delta: 0.6 } },
    negative: { ctrlMode: 'hold' },
    steps: 5000,
    measure: (start, end) => {
      const metric = TOOL(start, end);
      return { passed: metric >= 0.15, metric, threshold: 0.15, detail: 'tool displacement in metres' };
    },
  },
  {
    id: 'g1',
    label: 'G1 holds a stand',
    model: 'unitree_g1/scene.xml',
    control: { ctrlMode: 'hold' },
    // Zero targets still stand this model, because its zero pose is a straight-legged stand. A knee
    // driven 1.2 rad past the hold pose is the negative that actually collapses the predicate.
    negative: { ctrlMode: 'hold', ctrlOffset: { joint: 'left_knee_joint', delta: 1.2 } },
    steps: 5000,
    measure: (_start, end) => {
      const metric = end.qpos[2] ?? 0;
      return { passed: metric >= 0.6, metric, threshold: 0.6, detail: 'pelvis height in metres' };
    },
  },
  {
    id: 'stretch',
    label: 'Stretch drives forward',
    model: 'hello_robot_stretch/scene.xml',
    // The forward tendon drives +x with a negative motor command on this model; +20 drove it backwards.
    control: { ctrl: [-20, 0, 0, 0, 0, 0, 0, 0] },
    negative: { ctrl: [0, 0, 0, 0, 0, 0, 0, 0] },
    steps: 5000,
    measure: (start, end) => {
      const metric = (end.qpos[0] ?? 0) - (start.qpos[0] ?? 0);
      return { passed: metric >= 1.0, metric, threshold: 1.0, detail: 'base x travel in metres' };
    },
  },
  {
    id: 'crazyflie',
    label: 'Crazyflie hovers',
    model: 'bitcraze_crazyflie_2/scene.xml',
    keyframe: 0,
    control: {},
    negative: { ctrlMode: 'zero' },
    steps: 5000,
    measure: (start, end, contacts) => {
      const metric = Math.abs((end.qpos[2] ?? 0) - (start.qpos[2] ?? 0));
      // A fallen drone is within 10 cm of the floor it started 10 cm above, so height alone cannot
      // tell a hover from a landing. Contact with the floor is the part that distinguishes them.
      return { passed: metric <= 0.05 && contacts === 0, metric, threshold: 0.05, detail: 'height drift with no contact' };
    },
  },
]);

export interface ScenarioResult {
  readonly id: string;
  readonly label: string;
  readonly negative: boolean;
  readonly passed: boolean;
  readonly metric: number;
  readonly threshold: number;
  readonly detail: string;
  readonly steps: number;
  readonly frames: number;
  readonly contacts: number;
  readonly ms: number;
  readonly hash: string;
  readonly startHash: string;
  readonly startZ: number;
  readonly endZ: number;
}

function lastFrame(run: MujocoRun): MujocoFrame {
  const frame = run.frames.at(-1);
  if (frame === undefined) throw new Error('the simulator answered a run with no frames');
  return frame;
}

export async function runScenario(id: string, environment: ScenarioEnvironment, options: { readonly negative?: boolean } = {}): Promise<ScenarioResult> {
  const definition = SCENARIOS.find((candidate) => candidate.id === id);
  if (definition === undefined) throw new Error(`no scenario named ${id}`);
  const worker = new MujocoWorker({ python: environment.python, script: environment.script, cwd: path.dirname(environment.script) });
  try {
    const loaded = await worker.load(path.join(environment.modelsRoot, definition.model), 60_000);
    const control = options.negative === true ? definition.negative : definition.control;
    if ((control.ctrl !== undefined || control.ctrlMode !== undefined) && loaded.nu === 0) {
      throw new Error(`ACTUATOR_MISSING: ${definition.id} drives a model with no actuators, so its control cannot be applied`);
    }
    await worker.reset(definition.keyframe);
    const toolBody = loaded.bodies.length > 1 ? (loaded.bodies.at(-1) ?? undefined) : undefined;
    const runOptions = { ...(toolBody === undefined ? {} : { toolBody }), ...control };
    const start = lastFrame(await worker.run(0, 1, { ...runOptions, timeoutMs: 60_000 }));
    const started = Date.now();
    const run = await worker.run(definition.steps, Math.max(1, Math.floor(definition.steps / 20)), { ...runOptions, timeoutMs: 60_000 });
    const ms = Date.now() - started;
    const end = lastFrame(run);
    const measured = definition.measure(start, end, run.contacts);
    return {
      id: definition.id,
      label: definition.label,
      negative: options.negative === true,
      passed: measured.passed,
      metric: measured.metric,
      threshold: measured.threshold,
      detail: measured.detail,
      steps: definition.steps,
      frames: run.frames.length,
      contacts: run.contacts,
      ms,
      hash: run.hash,
      startHash: start.hash,
      startZ: start.qpos[2] ?? 0,
      endZ: end.qpos[2] ?? 0,
    };
  } finally {
    await worker.close();
  }
}

export async function runAllScenarios(environment: ScenarioEnvironment): Promise<readonly ScenarioResult[]> {
  const results: ScenarioResult[] = [];
  for (const scenario of SCENARIOS) {
    results.push(await runScenario(scenario.id, environment));
    results.push(await runScenario(scenario.id, environment, { negative: true }));
  }
  return results;
}