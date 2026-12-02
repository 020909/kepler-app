/**
 * Demonstrations that a simulator produced, rather than a plan that a generator asserted.
 *
 * The kinematic generator's honest caveat was that its episodes could not fail: the cup rode at the
 * tool because the plan put it there, so the scene's success predicate was a tautology and a policy
 * fitted on those rows learned a kinematic inverse. This module keeps the plan — the same IK, the
 * same six poses, the same sampled scene — and changes who writes the numbers down: every frame is
 * read back out of MuJoCo after it has been stepped, so the observation is what the arm did and the
 * object is where contact left it.
 *
 * **The seam is a process, not a dependency.** The application never imports a simulator. It starts
 * `sim/physics.py`, sends it a scene and then one command per frame, and reads a state line back —
 * the same discipline the rig protocol already uses, and the reason a run can refuse with a sentence
 * naming the interpreter instead of dying in a stack trace.
 *
 * **Two things are recorded that a kinematic dataset could not carry.** The physical parameters each
 * episode drew, so a reader can see the spread a policy was trained across; and whether the grasp
 * held, measured from the simulator's own object pose, so `0 of 200 grasps failed` and `61 of 200
 * grasps failed` are different statements about whether physics ran rather than two ways of saying
 * the same success rate.
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { cpus, loadavg } from 'node:os';
import path from 'node:path';
import { SO101_EMBODIMENT, SO101_JOINTS, SO101_PROXIES } from '../../shared/embodiment/so101.ts';
import type { ScenePlan, Triple } from '../../shared/scene.ts';
import { sceneSuccess } from '../../shared/scene-compile.ts';
import {
  compileScene,
  FINGER_DEPTH_M,
  FINGER_TOP_M,
  jawGeometry,
  lateralWidthM,
  resolvedBodies,
  type JawGeometry,
} from '../../shared/scene-compile.ts';
import { PHYSICS, PHYSICS_AXES, type PhysicsDraw } from '../../shared/physics.ts';
import { DEMO_FRAMES, mulberry32, generateDemonstrations, planEpisode, type Coverage, type GeneratedEpisode, type GenerationReport, type VariationAxis } from './index.ts';
import { act, observe, type Policy, type PolicyEpisode, type PolicyScene } from '../experiment/policy.ts';

/** The jaw's open limit, which is where an episode starts and what a close is read against. */
const OPEN_JAW = SO101_JOINTS[5]?.limit?.upper ?? 1.7;

/** How many strata the physics draw is stratified into, matching the pose draw. */
const STRATA = 10;

/** One answer from the backend, or the sentence saying why there is none. */
interface Answer {
  readonly kind: string;
  readonly [field: string]: unknown;
}

/**
 * The simulator, as the generators need it.
 *
 * An interface rather than a class because the gate that proves this mode runs on a machine with no
 * simulator: a test injects a transport that answers with the arithmetic of a world rather than a
 * MuJoCo process, and everything above the transport — the plan, the draws, the grasp measurement,
 * the predicate, the dataset — is the same code the real run exercises.
 */
export interface PhysicsTransport {
  /** `toolLink` names the body the tool tip is measured at; an absent name is the embodiment's. */
  load(xml: string, toolLink?: string): Promise<void>;
  reset(episode: PhysicsEpisodeSetup): Promise<SimState>;
  step(ctrl: readonly number[], frames?: number): Promise<SimState>;
  close(): Promise<void>;
}

/**
 * How long one request to the stepping backend may take before the run stops waiting for it.
 *
 * A step of this scene is milliseconds and a reset is a fraction of a second, so a minute is not a
 * budget: it is the point at which the backend has stopped answering rather than working. The
 * simulation the loop measures cannot be hurried by waiting longer, and a run that waits forever
 * reports nothing at all.
 */
export const PHYSICS_REQUEST_TIMEOUT_MS = 60_000;

/**
 * The load command, with the body the tool tip is measured at.
 *
 * The default is deliberately the embodiment's tool link rather than a literal here: A5's point is
 * that the process, the scene and the contract name the same body, and a second string in this file
 * would drift from the one the parser proved.
 */
export function loadCommand(xml: string, toolLink: string): Record<string, unknown> {
  return { op: 'load', xml, tool_link: toolLink };
}

/**
 * The simulator, as a process.
 *
 * Requests are written one line each and answered in order; the promise map exists because a caller
 * may have several in flight and a refusal must reach the one that asked rather than the one that
 * happens to be waiting.
 */
export class PhysicsSession implements PhysicsTransport {
  private readonly child;
  private readonly pending = new Map<number, { resolve: (answer: Answer) => void; reject: (error: Error) => void }>();
  private next = 1;
  private closed = false;
  private failure: string | null = null;
  private readonly timeoutMs: number;

  constructor(options: { readonly python: string; readonly simRoot: string; readonly timeoutMs?: number }) {
    this.timeoutMs = options.timeoutMs ?? PHYSICS_REQUEST_TIMEOUT_MS;
    this.child = spawn(options.python, [path.join(options.simRoot, 'sim', 'physics.py')], {
      cwd: options.simRoot,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const lines = createInterface({ input: this.child.stdout });
    lines.on('line', (line) => {
      if (line.trim() === '') return;
      let answer: Answer;
      try {
        answer = JSON.parse(line) as Answer;
      } catch {
        return;
      }
      const waiter = this.pending.get(Number(answer['id']));
      if (waiter === undefined) return;
      this.pending.delete(Number(answer['id']));
      waiter.resolve(answer);
    });
    let stderr = '';
    this.child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-2000);
    });
    /**
     * A backend killed by a signal has no exit code, and `exited with null` is a sentence that tells
     * a person nothing about which thing happened to it. The signal is what the process was ended
     * by, so it is what the sentence names.
     */
    this.child.on('exit', (code, signal) => {
      const how =
        code !== null
          ? `exited with ${String(code)}`
          : signal === null
            ? 'exited with no code and no signal'
            : `was killed by ${signal}`;
      this.failure = `the physics backend ${how}${stderr === '' ? '' : `: ${stderr.trim()}`}`;
      for (const [, waiter] of this.pending) waiter.reject(new Error(this.failure));
      this.pending.clear();
    });
  }

  /**
   * One command, one answer, and a ceiling on the answer.
   *
   * A line written to a pipe nobody reads is the worst kind of wait this build can produce: the run
   * has nothing to report and no reason to stop, so a panel sits on the step before it forever. The
   * backend answers in milliseconds when it answers at all, so a request that has not come back in a
   * minute is a backend that is gone or wedged, and the sentence says which command and for how long.
   */
  private request(payload: Record<string, unknown>): Promise<Answer> {
    if (this.failure !== null) return Promise.reject(new Error(this.failure));
    if (this.closed) return Promise.reject(new Error('the physics backend is closed'));
    const id = this.next;
    this.next += 1;
    const op = String(payload['op'] ?? 'request');
    return new Promise<Answer>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        this.failure = `the physics backend did not answer ${op} in ${Math.round(this.timeoutMs / 1000)} s, so the run stopped waiting for it`;
        // A backend that has stopped answering is not reusable: the next request would queue behind
        // this one and wait for it forever.
        this.child.kill();
        reject(new Error(this.failure));
      }, this.timeoutMs);
      this.pending.set(id, {
        resolve: (answer) => {
          clearTimeout(timer);
          resolve(answer);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      this.child.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
    }).then((answer) => {
      if (answer.kind === 'refused') throw new Error(String(answer['reason'] ?? 'the physics backend refused'));
      return answer;
    });
  }

  probe(): Promise<{ version: string; python: string }> {
    return this.request({ op: 'probe' }).then((answer) => ({ version: String(answer['version'] ?? ''), python: String(answer['python'] ?? '') }));
  }

  load(
    xml: string,
    toolLink = SO101_EMBODIMENT.tools[0]?.link ?? 'moving_jaw_so101_v1_link',
  ): Promise<void> {
    return this.request(loadCommand(xml, toolLink)).then(() => undefined);
  }

  reset(episode: PhysicsEpisodeSetup): Promise<SimState> {
    return this.request({
      op: 'reset',
      joints: [...episode.joints],
      cup: [...episode.cup],
      slides: episode.slides,
      params: episode.draw,
      nominalMassKg: episode.nominalMassKg,
      ctrl: [...episode.ctrl],
    }).then(toState);
  }

  step(ctrl: readonly number[], frames = 1): Promise<SimState> {
    return this.request({ op: 'step', ctrl: [...ctrl], frames }).then(toState);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.request({ op: 'close' }).catch(() => undefined);
    this.child.stdin.end();
  }
}

/** What a reset needs: where everything starts, and under which draw. */
export interface PhysicsEpisodeSetup {
  /** Five arm joints and the jaw, radians. */
  readonly joints: readonly number[];
  readonly cup: Triple;
  readonly slides: Readonly<Record<string, number>>;
  readonly draw: PhysicsDraw;
  readonly nominalMassKg: number;
  /** The command held while the episode starts, which is the first frame's pose. */
  readonly ctrl: readonly number[];
}

/** One contact the cup is part of, as the simulator measured it. */
export interface PhysicsContact {
  readonly geomA: string;
  readonly geomB: string;
  readonly bodyA: string;
  readonly bodyB: string;
  /** Penetration depth; negative means the bodies overlap. */
  readonly dist: number;
  readonly pos: Triple;
  readonly normal: Triple;
  /** The six force components `mj_contactForce` returned; the first is the normal force. */
  readonly force: readonly number[];
}

/** What the solver did on the frame, and the warnings its counters recorded. */
export interface PhysicsSolver {
  readonly iterations: number;
  readonly nefc: number;
  readonly ncon: number;
  readonly warnings: readonly number[];
  /** Warnings since the previous state line, so a frame can be named rather than a run. */
  readonly warningsDelta: readonly number[];
}

/** A body the solver moved out of another body, rather than a body moving on its own. */
export interface PhysicsEvent {
  readonly kind: 'ejection';
  readonly body: string;
  readonly at: number;
  readonly distanceM: number;
  readonly penetrationM: number;
  readonly withBody: string | null;
}

/** Which half of a physics run a log row belongs to. */
export type PhysicsPhase = 'demonstration' | 'evaluation-baseline' | 'evaluation-trained';

/** One frame of a physics episode, as the audit checks read it. */
export interface PhysicsLogRow {
  readonly phase: PhysicsPhase;
  readonly episode: number;
  /** -1 is the reset, before the first command. */
  readonly frame: number;
  readonly time: number;
  readonly cup: Triple;
  readonly tool: Triple;
  readonly drawer: number;
  readonly state: readonly number[];
  readonly action: readonly number[];
  readonly contacts: readonly PhysicsContact[];
  readonly solver: PhysicsSolver;
  readonly events: readonly PhysicsEvent[];
  readonly maxSubstepMoveM: number;
  readonly maxContactDepthM: number;
}

/** One state line, exactly as the backend read it. */
export interface SimState {
  readonly qpos: readonly number[];
  readonly cup: Triple;
  readonly tool: Triple;
  readonly slides: Readonly<Record<string, number>>;
  readonly contacts: number;
  /** Every contact the cup is part of, with the force the solver applied. */
  readonly contactPairs: readonly PhysicsContact[];
  readonly solver: PhysicsSolver;
  readonly events: readonly PhysicsEvent[];
  /** The largest distance any body moved in one 1/600 s substep of the frame. */
  readonly maxSubstepMoveM: number;
  /** The deepest penetration in that frame; negative means overlapping. */
  readonly maxContactDepthM: number;
  readonly held: boolean;
  readonly time: number;
}

function numbers(value: unknown, count: number): number[] {
  if (!Array.isArray(value) || value.length < count) throw new Error(`the backend returned ${String(value)} where ${count} numbers were expected`);
  return (value as unknown[]).slice(0, count).map((entry) => Number(entry));
}

function numberList(value: unknown): number[] {
  return Array.isArray(value) ? value.map((entry) => Number(entry)).filter((entry) => Number.isFinite(entry)) : [];
}

function toState(answer: Answer): SimState {
  const cup = numbers(answer['cup'], 3) as unknown as Triple;
  const tool = numbers(answer['tool'], 3) as unknown as Triple;
  const slides = (answer['slides'] ?? {}) as Record<string, number>;
  const contacts = Array.isArray(answer['contactPairs'])
    ? (answer['contactPairs'] as Record<string, unknown>[]).map((row) => ({
        geomA: String(row['geomA'] ?? ''),
        geomB: String(row['geomB'] ?? ''),
        bodyA: String(row['bodyA'] ?? ''),
        bodyB: String(row['bodyB'] ?? ''),
        dist: Number(row['dist'] ?? 0),
        pos: numbers(row['pos'], 3) as unknown as Triple,
        normal: numbers(row['normal'], 3) as unknown as Triple,
        force: numberList(row['force']),
      }))
    : [];
  const rawSolver = (answer['solver'] ?? {}) as Record<string, unknown>;
  const solver: PhysicsSolver = {
    iterations: Number(rawSolver['iterations'] ?? 0),
    nefc: Number(rawSolver['nefc'] ?? 0),
    ncon: Number(rawSolver['ncon'] ?? 0),
    warnings: numberList(rawSolver['warnings']),
    warningsDelta: numberList(rawSolver['warningsDelta']),
  };
  const events = Array.isArray(answer['events'])
    ? (answer['events'] as Record<string, unknown>[]).map((row) => ({
        kind: 'ejection' as const,
        body: String(row['body'] ?? ''),
        at: Number(row['at'] ?? 0),
        distanceM: Number(row['distanceM'] ?? 0),
        penetrationM: Number(row['penetrationM'] ?? 0),
        withBody: typeof row['withBody'] === 'string' ? row['withBody'] : null,
      }))
    : [];
  return {
    qpos: numbers(answer['qpos'], 6),
    cup,
    tool,
    slides: Object.fromEntries(Object.entries(slides).map(([name, value]) => [name, Number(value)])),
    contacts: Number(answer['contacts'] ?? contacts.length),
    contactPairs: contacts,
    solver,
    events,
    maxSubstepMoveM: Number(answer['maxSubstepMoveM'] ?? 0),
    maxContactDepthM: Number(answer['maxContactDepthM'] ?? 0),
    held: answer['held'] === true,
    time: Number(answer['time'] ?? 0),
  };
}

/** The physics draw for `count` episodes: a Latin hypercube over friction, mass and servo gain. */
export function physicsDraws(seed: number, count: number, nominalMassKg: number): PhysicsDraw[] {
  const random = mulberry32(seed ^ 0x9e3779b9);
  const axes = [PHYSICS.frictionRange, PHYSICS.cupMassScaleRange, PHYSICS.gainRange];
  const grid: number[][] = Array.from({ length: count }, () => new Array<number>(axes.length).fill(0));
  for (const [axis, range] of axes.entries()) {
    const order = Array.from({ length: STRATA }, (_, index) => index);
    for (let block = 0; block < Math.ceil(count / STRATA); block += 1) {
      for (let index = order.length - 1; index > 0; index -= 1) {
        const swap = Math.floor(random() * (index + 1));
        [order[index], order[swap]] = [order[swap] as number, order[index] as number];
      }
      for (let step = 0; step < STRATA; step += 1) {
        const row = block * STRATA + step;
        if (row >= count) break;
        (grid[row] as number[])[axis] = ((order[step] as number) + random()) / STRATA;
      }
    }
    void range;
  }
  return grid.map((row) => {
    const at = (index: number): number => {
      const range = axes[index] as { low: number; high: number };
      return range.low + (range.high - range.low) * (row[index] as number);
    };
    return { friction: at(0), cupMassKg: at(1) * nominalMassKg, gain: Math.round(at(2)) };
  });
}

/** The cup's radius as the scene states it, which the jaw's own opening is derived from. */
export function objectRadius(plan: ScenePlan): number {
  const cup = plan.objects.find((object) => object.id === 'cup') ?? plan.objects.find((object) => object.radius !== undefined);
  return cup?.radius ?? 0.022;
}

/**
 * How wide the object is where the jaws close on it, from its own parts.
 *
 * The fingers only span `[grasp - 21.5 mm, grasp + 6 mm]` in the tool's frame, so the width is
 * measured over exactly that band of the object: a part the fingertips do not reach — the cup's base
 * disc, 28 mm below its centre — cannot be closed on, and letting it set the gap would drive the
 * faces through the shell above it.
 */
export function graspWidthM(plan: ScenePlan): number | null {
  const bodies = resolvedBodies(plan);
  const body = bodies.find((candidate) => candidate.id === 'cup') ?? bodies.find((candidate) => candidate.free);
  if (body === undefined) return null;
  return lateralWidthM(body.geoms, PHYSICS.graspLiftM - FINGER_DEPTH_M, PHYSICS.graspLiftM + FINGER_TOP_M);
}

/** The scene, compiled for stepping rather than drawing. */
export function physicsScene(plan: ScenePlan): { xml: string; jaw: JawGeometry; assumed: ReturnType<typeof compileScene>['assumed'] } {
  const arm = { joints: SO101_JOINTS, proxies: SO101_PROXIES, base: plan.robot.base };
  const width = graspWidthM(plan);
  const jaw = jawGeometry(
    arm,
    objectRadius(plan),
    width === null ? null : { widthM: width, squeezeM: PHYSICS.jawSqueezeM, clearanceM: PHYSICS.jawClearanceM },
  );
  if (jaw === null) throw new Error('this arm has no jaw to model: the scene names no gripper joint or no jaw proxy');
  const compiled = compileScene(plan, arm, {
    jaw,
    physics: {
      timestepS: PHYSICS.timestepS,
      solverIterations: PHYSICS.solverIterations,
      surfaceFriction: PHYSICS.surfaceFriction,
      drawerHoldKp: PHYSICS.drawerHoldKp,
      frictionRange: PHYSICS.frictionRange,
    },
  });
  return { xml: compiled.xml, jaw, assumed: compiled.assumed };
}

/** One episode as the simulator produced it. */
export interface PhysicsEpisode extends GeneratedEpisode {
  /** What this episode drew, printed in the dataset's provenance beside its range. */
  readonly draw: PhysicsDraw;
  /** Whether the hand actually picked the object up, read from the object's own peak height. */
  readonly grasp: {
    readonly held: boolean;
    readonly peakRiseM: number;
    /** Contacts the object was part of at the frame the jaws finished closing. */
    readonly contactsAtClose: number;
  };
}

export interface PhysicsTiming {
  readonly wallMs: number;
  readonly perEpisodeMs: number;
  readonly steps: number;
  readonly load: readonly number[];
  readonly cores: number;
  readonly judged: boolean;
  readonly note: string;
}

export interface PhysicsReport {
  readonly episodes: readonly PhysicsEpisode[];
  /** The plan that was executed, so the report can say what the physics changed. */
  readonly kinematic: GenerationReport;
  readonly coverage: readonly Coverage[];
  readonly declared: {
    readonly jaw: JawGeometry['fingers'];
    readonly graspLiftM: number;
    readonly timestepS: number;
    readonly substepsPerFrame: number;
    readonly frictionRange: { readonly low: number; readonly high: number };
    readonly cupMassScaleRange: { readonly low: number; readonly high: number };
    readonly gainRange: { readonly low: number; readonly high: number };
  };
  readonly graspFailures: number;
  readonly success: { readonly succeeded: number; readonly total: number };
  readonly timing: PhysicsTiming;
}

/** Coverage of one drawn axis, measured from the episodes rather than from the range. */
function coverageOf(axis: VariationAxis, values: readonly number[]): Coverage {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const seen = new Set<number>();
  for (const value of values) {
    const unit = (value - axis.low) / (axis.high - axis.low);
    seen.add(Math.max(0, Math.min(STRATA - 1, Math.floor(unit * STRATA))));
  }
  return { axis, observedLow: low, observedHigh: high, strataHit: seen.size, strata: STRATA };
}

/** The frame a policy's jaw first closes on, which is where a grasp either happened or did not. */
function closingFrame(states: readonly (readonly number[])[]): number {
  const index = states.findIndex((state) => (state[5] ?? 0) <= OPEN_JAW * 0.5);
  return index === -1 ? states.length - 1 : index;
}

/** How far the object rose, peak against start, which is the simulator's own answer to "held". */
function peakRise(states: readonly SimState[]): number {
  const zs = states.map((state) => state.cup[2]);
  const start = zs[0] ?? 0;
  return Math.max(...zs) - start;
}

/**
 * The demonstrations, stepped.
 *
 * The plan is `generateDemonstrations` with the grasp lifted to where a hand can reach; everything
 * after that is the simulator. A frame the backend refuses ends the run with that sentence rather
 * than a partial dataset, because a dataset that is half simulated and half asserted does not say
 * which rows are which.
 */
export async function generatePhysicalDemonstrations(options: {
  readonly plan: ScenePlan;
  readonly episodes: number;
  readonly seed: number;
  readonly session: PhysicsTransport;
  /** Every frame, for the step log the audit checks read. */
  readonly onFrame?: (row: PhysicsLogRow) => void;
  readonly onEpisode?: (phase: PhysicsPhase, episode: number, succeeded: boolean) => void;
}): Promise<PhysicsReport> {
  const { plan, seed } = options;
  const kinematic = generateDemonstrations({ plan, episodes: options.episodes, seed, graspLiftM: PHYSICS.graspLiftM, placeLiftM: PHYSICS.placeLiftM });
  const scene = physicsScene(plan);
  await options.session.load(scene.xml);
  const nominalMassKg = plan.objects.find((object) => object.id === 'cup')?.massKg ?? 0.12;
  const draws = physicsDraws(seed, kinematic.episodes.length, nominalMassKg);
  const container = plan.task?.success.object ?? null;
  const containerJoint = plan.objects.find((object) => object.id === container)?.joint ?? null;

  const started = performance.now();
  const episodes: PhysicsEpisode[] = [];
  let steps = 0;
  for (const [index, planned] of kinematic.episodes.entries()) {
    const draw = draws[index] as PhysicsDraw;
    const first = planned.frames[0];
    if (first === undefined) throw new Error(`episode ${planned.index} has no frames to step`);
    let state = await options.session.reset({
      joints: first.state.slice(0, 6),
      cup: planned.cupStart,
      slides: container === null || containerJoint === null ? {} : { [container]: planned.drawerOpen },
      draw,
      nominalMassKg,
      ctrl: first.state.slice(0, 6),
    });
    const frames: { timestamp: number; state: number[]; action: number[]; cup: Triple; drawer: number; success: boolean }[] = [];
    const states: SimState[] = [state];
    options.onFrame?.({ phase: 'demonstration', episode: planned.index, frame: -1, time: state.time, cup: [state.cup[0], state.cup[1], state.cup[2]], tool: [state.tool[0], state.tool[1], state.tool[2]], drawer: container === null ? planned.drawerOpen : (state.slides[container] ?? planned.drawerOpen), state: [...state.qpos], action: first.state.slice(0, 6), contacts: state.contactPairs, solver: state.solver, events: state.events, maxSubstepMoveM: state.maxSubstepMoveM, maxContactDepthM: state.maxContactDepthM });
    for (const [frameIndex, row] of planned.frames.entries()) {
      // The command is the pose the plan asks for at this frame; what comes back is what the arm
      // did in response to it, and the pair is what a behavioural clone is fitted on.
      const command = (row.action.length === 6 ? row.action : row.state).slice(0, 6);
      state = await options.session.step(command);
      steps += 1;
      states.push(state);
      options.onFrame?.({ phase: 'demonstration', episode: planned.index, frame: frameIndex, time: state.time, cup: [state.cup[0], state.cup[1], state.cup[2]], tool: [state.tool[0], state.tool[1], state.tool[2]], drawer: container === null ? planned.drawerOpen : (state.slides[container] ?? planned.drawerOpen), state: [...state.qpos], action: command, contacts: state.contactPairs, solver: state.solver, events: state.events, maxSubstepMoveM: state.maxSubstepMoveM, maxContactDepthM: state.maxContactDepthM });
      frames.push({
        timestamp: row.timestamp,
        // What the arm did, and what the controller asked for: a behavioural clone fits the pair.
        state: state.qpos.slice(0, 6),
        action: command,
        cup: [state.cup[0], state.cup[1], state.cup[2]],
        drawer: container === null ? planned.drawerOpen : (state.slides[container] ?? planned.drawerOpen),
        success: false,
      });
    }
    const last = frames[frames.length - 1];
    if (last === undefined) throw new Error(`episode ${planned.index} produced no frames`);
    const succeeded = sceneSuccess(plan, {
      object: last.cup,
      slides: { [container ?? '']: last.drawer },
      gripperOpen: (last.state[5] ?? 0) > OPEN_JAW * 0.5,
    });
    options.onEpisode?.('demonstration', planned.index, succeeded === true);
    const rise = peakRise(states);
    const closeAt = closingFrame(planned.frames.map((row) => row.state));
    const held = rise >= 0.5 * 0.14;
    episodes.push({
      index: planned.index,
      seed: planned.seed,
      start: planned.start,
      cupStart: planned.cupStart,
      drawerOpen: planned.drawerOpen,
      frames: frames.map((frame) => ({ ...frame, success: succeeded === true })),
      success: succeeded === true,
      reach: planned.reach,
      draw,
      grasp: { held, peakRiseM: rise, contactsAtClose: (states[closeAt + 1] ?? (states[0] as SimState)).contacts },
    });
  }
  const elapsed = performance.now() - started;
  const load = loadavg();
  const cores = cpus().length;
  const busy = (load[0] ?? 0) > cores;
  return {
    episodes,
    kinematic,
    coverage: [
      coverageOf({ name: PHYSICS_AXES[0].name, unit: 'friction', low: PHYSICS.frictionRange.low, high: PHYSICS.frictionRange.high }, episodes.map((episode) => episode.draw.friction)),
      coverageOf({ name: PHYSICS_AXES[1].name, unit: 'scale', low: PHYSICS.cupMassScaleRange.low, high: PHYSICS.cupMassScaleRange.high }, episodes.map((episode) => episode.draw.cupMassKg / nominalMassKg)),
      coverageOf({ name: PHYSICS_AXES[2].name, unit: 'N m/rad', low: PHYSICS.gainRange.low, high: PHYSICS.gainRange.high }, episodes.map((episode) => episode.draw.gain)),
    ],
    declared: {
      jaw: scene.jaw.fingers,
      graspLiftM: PHYSICS.graspLiftM,
      timestepS: PHYSICS.timestepS,
      substepsPerFrame: PHYSICS.substepsPerFrame,
      frictionRange: PHYSICS.frictionRange,
      cupMassScaleRange: PHYSICS.cupMassScaleRange,
      gainRange: PHYSICS.gainRange,
    },
    graspFailures: episodes.filter((episode) => !episode.grasp.held).length,
    success: { succeeded: episodes.filter((episode) => episode.success).length, total: episodes.length },
    timing: {
      wallMs: Math.round(elapsed),
      perEpisodeMs: Math.round((elapsed / Math.max(1, episodes.length)) * 10) / 10,
      steps,
      load,
      cores,
      judged: !busy,
      note: busy
        ? `the load was ${(load[0] ?? 0).toFixed(2)} on ${cores} cores, so this duration is printed not judged`
        : `the machine was below its ${cores} cores, so the duration is judged`,
    },
  };
}

/** A held-out scene, stepped by a policy rather than by the plan. */
export async function rollOutPhysics(options: {
  readonly plan: ScenePlan;
  readonly policy: Policy;
  readonly scenes: readonly PolicyScene[];
  readonly seed: number;
  readonly session: PhysicsTransport;
  readonly onFrame?: (row: PhysicsLogRow) => void;
  readonly onEpisode?: (phase: PhysicsPhase, episode: number, succeeded: boolean) => void;
}): Promise<PolicyEpisode[]> {
  const { plan, policy, scenes } = options;
  const container = plan.task?.success.object ?? null;
  const containerJoint = plan.objects.find((object) => object.id === container)?.joint ?? null;
  const nominalMassKg = plan.objects.find((object) => object.id === 'cup')?.massKg ?? 0.12;
  const draws = physicsDraws(options.seed, Math.max(1, scenes.length), nominalMassKg);
  await options.session.load(physicsScene(plan).xml);
  const episodes: PolicyEpisode[] = [];

  for (const [index, scene] of scenes.entries()) {
    const start: number[] = [...scene.start.slice(0, 5), OPEN_JAW];
    const draw = draws[index] as PhysicsDraw;
    let fault: string | null = null;
    let state: SimState;
    try {
      state = await options.session.reset({
        joints: start,
        cup: scene.cupStart,
        slides: container === null || containerJoint === null ? {} : { [container]: scene.drawerOpen },
        draw,
        nominalMassKg,
        ctrl: start,
      });
    } catch (error) {
      episodes.push({
        index: scene.index,
        scene: scene.scene,
        success: false,
        notRun: error instanceof Error ? error.message : String(error),
        cupStart: [scene.cupStart[0], scene.cupStart[1], scene.cupStart[2]],
        finalCup: [scene.cupStart[0], scene.cupStart[1], scene.cupStart[2]],
        drawerOpen: scene.drawerOpen,
        start: [...scene.start],
        finalPose: [...start],
        frames: null,
      });
      continue;
    }
    const trail: { cup: Triple; drawer: number; state: readonly number[] }[] = [{ cup: [state.cup[0], state.cup[1], state.cup[2]], drawer: state.slides[container ?? ''] ?? scene.drawerOpen, state: [...state.qpos] }];
    options.onFrame?.({ phase: 'evaluation-trained', episode: scene.index, frame: -1, time: state.time, cup: [state.cup[0], state.cup[1], state.cup[2]], tool: [state.tool[0], state.tool[1], state.tool[2]], drawer: state.slides[container ?? ''] ?? scene.drawerOpen, state: [...state.qpos], action: [...start], contacts: state.contactPairs, solver: state.solver, events: state.events, maxSubstepMoveM: state.maxSubstepMoveM, maxContactDepthM: state.maxContactDepthM });
    for (let frame = 0; frame < DEMO_FRAMES; frame += 1) {
      let command: number[];
      try {
        command = act(policy, observe(policy, state.qpos, scene, frame));
      } catch (error) {
        fault = error instanceof Error ? error.message : String(error);
        break;
      }
      if (command.some((value) => !Number.isFinite(value))) {
        fault = `the policy produced a value that is not finite at frame ${frame}`;
        break;
      }
      const clamped = command.slice(0, 6).map((value, joint) => {
        const limit = SO101_JOINTS[joint]?.limit ?? null;
        return limit === null ? value : Math.min(limit.upper, Math.max(limit.lower, value));
      });
      state = await options.session.step(clamped);
      trail.push({ cup: [state.cup[0], state.cup[1], state.cup[2]], drawer: state.slides[container ?? ''] ?? scene.drawerOpen, state: [...state.qpos] });
      options.onFrame?.({ phase: 'evaluation-trained', episode: scene.index, frame, time: state.time, cup: [state.cup[0], state.cup[1], state.cup[2]], tool: [state.tool[0], state.tool[1], state.tool[2]], drawer: state.slides[container ?? ''] ?? scene.drawerOpen, state: [...state.qpos], action: clamped, contacts: state.contactPairs, solver: state.solver, events: state.events, maxSubstepMoveM: state.maxSubstepMoveM, maxContactDepthM: state.maxContactDepthM });
    }
    const last = trail[trail.length - 1] as { cup: Triple; drawer: number; state: readonly number[] };
    const succeeded = sceneSuccess(plan, {
      object: last.cup,
      slides: { [container ?? '']: last.drawer },
      gripperOpen: (last.state[5] ?? 0) > OPEN_JAW * 0.5,
    });
    episodes.push({
      index: scene.index,
      scene: scene.scene,
      success: fault === null && succeeded === true,
      notRun: fault,
      cupStart: [scene.cupStart[0], scene.cupStart[1], scene.cupStart[2]],
      finalCup: [last.cup[0], last.cup[1], last.cup[2]],
      drawerOpen: scene.drawerOpen,
      start: [...scene.start],
      finalPose: [...last.state],
      frames: fault === null && succeeded === true ? null : trail,
    });
    options.onEpisode?.('evaluation-trained', scene.index, fault === null && succeeded === true);
  }
  return episodes;
}

/**
 * The scripted controller, stepped on scenes the caller chose.
 *
 * This is the untrained baseline in physics mode: the same plan the demonstrations were built from,
 * executed on the held-out scenes rather than their own, so the number a run reports with no
 * checkpoint is the plan's reach in a world with contact rather than a score handed to it by
 * `sceneSuccess` reading the plan's own intent. One episode per scene, exactly like the kinematic
 * baseline, so the two modes' rows are the same rows.
 */
export async function rollOutPlanPhysically(options: {
  readonly plan: ScenePlan;
  readonly scenes: readonly PolicyScene[];
  readonly seed: number;
  readonly session: PhysicsTransport;
  readonly onFrame?: (row: PhysicsLogRow) => void;
  readonly onEpisode?: (phase: PhysicsPhase, episode: number, succeeded: boolean) => void;
}): Promise<PolicyEpisode[]> {
  const { plan, scenes } = options;
  const container = plan.task?.success.object ?? null;
  const containerJoint = plan.objects.find((object) => object.id === container)?.joint ?? null;
  const nominalMassKg = plan.objects.find((object) => object.id === 'cup')?.massKg ?? 0.12;
  const draws = physicsDraws(options.seed, Math.max(1, scenes.length), nominalMassKg);
  await options.session.load(physicsScene(plan).xml);
  const episodes: PolicyEpisode[] = [];
  for (const [index, scene] of scenes.entries()) {
    const planned = planEpisode({
      plan,
      index: scene.index,
      seed: options.seed + scene.index,
      cupStart: [scene.cupStart[0], scene.cupStart[1], scene.cupStart[2]],
      drawerOpen: scene.drawerOpen,
      start: [...scene.start.slice(0, 5), OPEN_JAW],
      placeOffset: [0, 0],
      graspLiftM: PHYSICS.graspLiftM,
      placeLiftM: PHYSICS.placeLiftM,
    });
    if (planned === null) {
      episodes.push({
        index: scene.index,
        scene: scene.scene,
        success: false,
        notRun: 'the plan could not solve a grasp for this scene, so there was nothing to step',
        cupStart: [scene.cupStart[0], scene.cupStart[1], scene.cupStart[2]],
        finalCup: [scene.cupStart[0], scene.cupStart[1], scene.cupStart[2]],
        drawerOpen: scene.drawerOpen,
        start: [...scene.start],
        finalPose: [...scene.start.slice(0, 6)],
        frames: null,
      });
      continue;
    }
    const first = planned.frames[0];
    if (first === undefined) throw new Error(`the plan for scene ${scene.scene} produced no frames`);
    let state = await options.session.reset({
      joints: first.state.slice(0, 6),
      cup: planned.cupStart,
      slides: container === null || containerJoint === null ? {} : { [container]: planned.drawerOpen },
      draw: draws[index] as PhysicsDraw,
      nominalMassKg,
      ctrl: first.state.slice(0, 6),
    });
    const trail: { cup: Triple; drawer: number; state: readonly number[] }[] = [{ cup: [state.cup[0], state.cup[1], state.cup[2]], drawer: state.slides[container ?? ''] ?? planned.drawerOpen, state: [...state.qpos] }];
    options.onFrame?.({ phase: 'evaluation-baseline', episode: scene.index, frame: -1, time: state.time, cup: [state.cup[0], state.cup[1], state.cup[2]], tool: [state.tool[0], state.tool[1], state.tool[2]], drawer: state.slides[container ?? ''] ?? planned.drawerOpen, state: [...state.qpos], action: first.state.slice(0, 6), contacts: state.contactPairs, solver: state.solver, events: state.events, maxSubstepMoveM: state.maxSubstepMoveM, maxContactDepthM: state.maxContactDepthM });
    for (const [frameIndex, row] of planned.frames.entries()) {
      const command = (row.action.length === 6 ? row.action : row.state).slice(0, 6);
      state = await options.session.step(command);
      trail.push({ cup: [state.cup[0], state.cup[1], state.cup[2]], drawer: state.slides[container ?? ''] ?? planned.drawerOpen, state: [...state.qpos] });
      options.onFrame?.({ phase: 'evaluation-baseline', episode: scene.index, frame: frameIndex, time: state.time, cup: [state.cup[0], state.cup[1], state.cup[2]], tool: [state.tool[0], state.tool[1], state.tool[2]], drawer: state.slides[container ?? ''] ?? planned.drawerOpen, state: [...state.qpos], action: command, contacts: state.contactPairs, solver: state.solver, events: state.events, maxSubstepMoveM: state.maxSubstepMoveM, maxContactDepthM: state.maxContactDepthM });
    }
    const last = trail[trail.length - 1] as { cup: Triple; drawer: number; state: readonly number[] };
    const succeeded = sceneSuccess(plan, {
      object: last.cup,
      slides: { [container ?? '']: last.drawer },
      gripperOpen: (last.state[5] ?? 0) > OPEN_JAW * 0.5,
    });
    episodes.push({
      index: scene.index,
      scene: scene.scene,
      success: succeeded === true,
      notRun: null,
      cupStart: [scene.cupStart[0], scene.cupStart[1], scene.cupStart[2]],
      finalCup: [last.cup[0], last.cup[1], last.cup[2]],
      drawerOpen: scene.drawerOpen,
      start: [...scene.start],
      finalPose: [...last.state],
      frames: succeeded === true ? null : trail,
    });
    options.onEpisode?.('evaluation-baseline', scene.index, succeeded === true);
  }
  return episodes;
}
