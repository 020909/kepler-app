/**
 * The cross-simulator comparison: one model, two physics configurations, one command stream.
 *
 * This is the labelled fallback for K8, not a second engine. PyBullet cannot install on this Intel
 * Mac (PyPI publishes no `cp311` macOS wheel in any of its releases, and the 3.2.7 source build dies
 * in its bundled zlib against the macOS 15.4 SDK), so the honest comparison available is the same
 * MuJoCo model under a different solver, integrator, iteration count and contact stiffness. It shows
 * how much a result depends on numerical choices; it does not show that two engines agree, and every
 * report this module returns says so in its own fields.
 *
 * What it does measure is the question a person actually asks of a simulation: *where* did two runs
 * of the same file stop agreeing, on which link, at which millisecond, and was there a contact at
 * that instant. A failure that names a frame is falsifiable; a summary that names a smell is not.
 */
import type { MujocoFrame, MujocoLoad, MujocoModelReport } from '../../shared/mujoco.ts';
import type { CrossSimEngineReport, CrossSimReport, EngineSide, LinkDivergence, LinkParent, SolverConfig } from '../../shared/simulator-cross-sim.ts';
import { SOLVER_VARIANT_LABEL, millimetres } from '../../shared/simulator-cross-sim.ts';
import { MujocoWorker } from './mujoco.ts';

export type { SolverConfig } from '../../shared/simulator-cross-sim.ts';

export interface CrossSimOptions {
  readonly python: string;
  readonly script: string;
  readonly modelPath: string;
  readonly left: SolverConfig;
  readonly right: SolverConfig;
  readonly seconds?: number;
  /** Position tolerance in metres. A link past this, or past the angle tolerance, has diverged. */
  readonly tolerance?: number;
  /** Rotation tolerance in radians; two runs can agree on position and disagree on posture. */
  readonly angleTolerance?: number;
  /** The bodies to compare. Defaults to every body that carries a joint. */
  readonly links?: readonly string[];
  /** A hold position controller, the same one on both sides: a command stream, not a policy. */
  readonly ctrlMode?: 'hold' | 'zero';
  readonly budget?: { readonly perEngineMs?: number; readonly totalMs?: number };
  readonly signal?: AbortSignal;
  /** Called with each worker's process id, so a caller can prove nothing outlived a cancellation. */
  readonly onWorkerStart?: (info: { readonly engine: 'left' | 'right'; readonly pid: number }) => void;
}

export type CrossSimErrorCode = 'CANCELLED' | 'BUDGET_EXCEEDED' | 'ALIGNMENT' | 'BOTH_SIDES_FAILED';

export class CrossSimError extends Error {
  readonly code: CrossSimErrorCode;

  constructor(code: CrossSimErrorCode, message: string) {
    super(message);
    this.name = 'CrossSimError';
    this.code = code;
  }
}

interface Replay {
  readonly frames: readonly MujocoFrame[];
  readonly hash: string;
  readonly contacts: number;
  readonly load: MujocoLoad;
  readonly model: MujocoModelReport;
}

const DEFAULT_PER_ENGINE_MS = 60_000;
const MAX_SERIES = 600;
const DEFAULT_TOTAL_MS = 120_000;

function checkBudget(signal: AbortSignal | undefined, deadline: number, what: string): void {
  if (signal?.aborted === true) throw new CrossSimError('CANCELLED', `the comparison was cancelled before ${what}`);
  if (Date.now() > deadline) throw new CrossSimError('BUDGET_EXCEEDED', `the comparison ran out of its total budget before ${what}`);
}

/**
 * One configuration, one run, with the worker killed the instant the caller cancels.
 *
 * The worker is created per side rather than reused: a session is cheap, and a cancelled comparison
 * that left a stepping process behind would be a leak this module could not see.
 */
async function replay(options: CrossSimOptions, config: SolverConfig, engine: 'left' | 'right', deadline: number): Promise<Replay> {
  const perEngineMs = options.budget?.perEngineMs ?? DEFAULT_PER_ENGINE_MS;
  const remaining = Math.max(1_000, Math.min(perEngineMs, deadline - Date.now()));
  const worker = new MujocoWorker({ python: options.python, script: options.script, timeoutMs: remaining });
  const onAbort = (): void => worker.killNow();
  options.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    // A comparison that is already cancelled must not start a process it will immediately kill.
    checkBudget(options.signal, deadline, `${engine} start`);
    worker.start();
    if (worker.pid !== null) options.onWorkerStart?.({ engine, pid: worker.pid });
    checkBudget(options.signal, deadline, `${engine} load`);
    const load = await worker.load(options.modelPath, remaining, {
      solver: config.solver,
      integrator: config.integrator,
      iterations: config.iterations,
      timestep: config.timestep,
      ...(config.contactSolref === undefined ? {} : { contact_solref: config.contactSolref }),
    });
    const seconds = options.seconds ?? 2;
    const steps = Math.max(1, Math.round(seconds / config.timestep));
    const every = Math.max(1, Math.round(0.01 / config.timestep));
    const links = options.links ?? load.bodies.filter((body) => body !== 'world');
    checkBudget(options.signal, deadline, `${engine} run`);
    const run = await worker.run(steps, every, {
      sampleBodies: [...links],
      ...(options.ctrlMode === undefined ? {} : { ctrlMode: options.ctrlMode }),
      timeoutMs: Math.max(1_000, Math.min(perEngineMs, deadline - Date.now())),
    });
    // The tree comes from the compiled model, so the heatmap walks the parents the file declares
    // instead of assuming that a list of body names is in kinematic order.
    const model = await worker.model();
    return { frames: [...run.frames], hash: run.hash, contacts: run.contacts, load, model };
  } catch (error) {
    if (options.signal?.aborted === true) throw new CrossSimError('CANCELLED', `the comparison was cancelled during the ${engine} run`);
    throw error;
  } finally {
    options.signal?.removeEventListener('abort', onAbort);
    await worker.close();
  }
}

function quaternionAngle(left: readonly number[], right: readonly number[]): number {
  if (left.length < 4 || right.length < 4) return Number.POSITIVE_INFINITY;
  const dot = left[0]! * right[0]! + left[1]! * right[1]! + left[2]! * right[2]! + left[3]! * right[3]!;
  const clamped = Math.min(1, Math.abs(dot));
  return 2 * Math.acos(clamped);
}

function distance(left: readonly number[], right: readonly number[]): number {
  if (left.length < 3 || right.length < 3) return Number.POSITIVE_INFINITY;
  return Math.hypot(left[0]! - right[0]!, left[1]! - right[1]!, left[2]! - right[2]!);
}

interface Sample {
  readonly position: number;
  readonly angle: number;
  readonly leftContacts: number;
  readonly rightContacts: number;
  readonly t: number;
}

/** Every frame's separation for one link, in order; the first crossing is read from it. */
function linkSamples(link: string, left: readonly MujocoFrame[], right: readonly MujocoFrame[]): readonly Sample[] {
  const count = Math.min(left.length, right.length);
  const samples: Sample[] = [];
  for (let index = 0; index < count; index += 1) {
    const a = left[index]!;
    const b = right[index]!;
    const poseA = a.bodies?.[link];
    const poseB = b.bodies?.[link];
    if (poseA === undefined || poseB === undefined) continue;
    samples.push({
      position: distance(poseA.xpos, poseB.xpos),
      angle: quaternionAngle(poseA.xquat, poseB.xquat),
      leftContacts: a.contact_count ?? 0,
      rightContacts: b.contact_count ?? 0,
      t: a.t,
    });
  }
  return samples;
}

function sideFrom(config: SolverConfig, frames: readonly MujocoFrame[], contacts: number): EngineSide {
  const startEnergy = frames[0]?.energy ?? 0;
  const endEnergy = frames[frames.length - 1]?.energy ?? 0;
  return {
    name: config.name,
    contacts,
    iterations: config.iterations,
    timestep: config.timestep,
    startEnergy,
    endEnergy,
    energyDrift: endEnergy - startEnergy,
  };
}

export async function compareSolvers(options: CrossSimOptions): Promise<CrossSimReport> {
  if (options.left.timestep !== options.right.timestep) {
    throw new CrossSimError('ALIGNMENT', `the two configurations step at ${options.left.timestep} s and ${options.right.timestep} s; a frame-by-frame comparison needs one timestep`);
  }
  const started = Date.now();
  const perEngineMs = options.budget?.perEngineMs ?? DEFAULT_PER_ENGINE_MS;
  const totalMs = options.budget?.totalMs ?? DEFAULT_TOTAL_MS;
  const deadline = started + totalMs;
  const tolerance = options.tolerance ?? 1e-3;
  const angleTolerance = options.angleTolerance ?? 1e-3;

  const left = await replay(options, options.left, 'left', deadline);
  const right = await replay(options, options.right, 'right', deadline);

  const frames = Math.min(left.frames.length, right.frames.length);
  if (frames === 0) throw new CrossSimError('ALIGNMENT', 'neither run produced a frame to compare');

  const names = options.links ?? left.load.bodies.filter((body) => body !== 'world');
  const links: LinkDivergence[] = [];
  for (const link of names) {
    const samples = linkSamples(link, left.frames, right.frames);
    if (samples.length === 0) continue;
    let maxPositionError = 0;
    let maxAngleError = 0;
    let first: Sample | null = null;
    for (const sample of samples) {
      maxPositionError = Math.max(maxPositionError, sample.position);
      maxAngleError = Math.max(maxAngleError, sample.angle);
      if (first === null && (sample.position > tolerance || sample.angle > angleTolerance)) first = sample;
    }
    const index = first === null ? -1 : samples.indexOf(first);
    const stride = Math.max(1, Math.ceil(samples.length / MAX_SERIES));
    links.push({
      link,
      maxPositionError,
      maxAngleError,
      firstDivergenceT: first?.t ?? null,
      firstDivergenceFrame: index < 0 ? null : index,
      contactCountAtFirst: first?.leftContacts ?? null,
      contactCountAtFirstRight: first?.rightContacts ?? null,
      // A plot needs the shape of the separation, not only its maximum, but a report that carries
      // every sample of a long run is a report nothing can hold; the stride says what was dropped.
      series: samples.filter((_, position) => position % stride === 0).map((sample) => ({
        t: sample.t,
        position: sample.position,
        angle: sample.angle,
        leftContacts: sample.leftContacts,
        rightContacts: sample.rightContacts,
      })),
      seriesStride: stride,
    });
  }

  const crossing = links.filter((link) => link.firstDivergenceT !== null);
  const firstDivergenceT = crossing.length === 0 ? null : Math.min(...crossing.map((link) => link.firstDivergenceT as number));
  const maxDivergence = links.reduce((worst, link) => Math.max(worst, link.maxPositionError), 0);
  const worst = links.reduce<LinkDivergence | null>((best, link) => {
    if (best === null) return link;
    if (link.maxPositionError > best.maxPositionError) return link;
    if (link.maxPositionError === best.maxPositionError && link.maxAngleError > best.maxAngleError) return link;
    return best;
  }, null);

  const parentOf = new Map(left.model.bodies.map((body) => [body.name, body.parent]));
  const tree: LinkParent[] = links.map((entry) => ({ link: entry.link, parent: parentOf.get(entry.link) ?? 'world' }));

  const engine: CrossSimEngineReport = {
    left: sideFrom(options.left, left.frames, left.contacts),
    right: sideFrom(options.right, right.frames, right.contacts),
  };

  const firstLink = crossing.find((link) => link.firstDivergenceT === firstDivergenceT);
  const sentence = firstDivergenceT === null
    ? `${SOLVER_VARIANT_LABEL}: ${options.left.name} and ${options.right.name} stay within ${millimetres(tolerance)} for ${frames} frames on ${links.length} links`
    : `${SOLVER_VARIANT_LABEL}: ${options.left.name} and ${options.right.name} first differ past ${millimetres(tolerance)} at ${firstLink?.link ?? 'a link'}, t=${firstDivergenceT.toFixed(3)} s (frame ${firstLink?.firstDivergenceFrame ?? 0}, ${firstLink?.contactCountAtFirst ?? 0} left / ${firstLink?.contactCountAtFirstRight ?? 0} right contacts)`;

  return {
    kind: 'solver-variant',
    model: options.modelPath,
    format: (left.load.format ?? (options.modelPath.toLowerCase().endsWith('.urdf') ? 'urdf' : 'mjcf')) as 'mjcf' | 'urdf',
    left: options.left,
    right: options.right,
    seconds: options.seconds ?? 2,
    frames,
    tolerance,
    angleTolerance,
    maxDivergence,
    firstDivergenceT,
    links,
    worst,
    tree,
    engine,
    budget: { perEngineMs, totalMs, elapsedMs: Date.now() - started },
    leftHash: left.hash,
    rightHash: right.hash,
    sentence,
  };
}
