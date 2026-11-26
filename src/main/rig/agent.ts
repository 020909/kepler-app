/**
 * The rig interface: the six calls every arm has to answer, and the simulator's answer to them.
 *
 * The product is written against this interface rather than against the simulator, and that is the
 * whole point of the file. A rig can be asked what it is (`connect`), what it holds (`state`), to
 * move (`act`), to go back (`reset`), to show its camera (`capture`, `frame`), and what it can do
 * at all (`capabilities`). Nothing above this layer knows whether the arm behind it is a python
 * environment with a 2D effector or a Dynamixel bus, and nothing may assume the simulator: a driver
 * for a real arm implements `Rig` and registers itself, and every surface keeps working because the
 * record it reads has the same shape either way.
 *
 * Two rules are load bearing here:
 *
 * 1. **A call that cannot be answered is a refusal with a sentence.** A rig that dies mid-take, a
 *    python that has no `gym_pusht`, a command that times out: each returns `ok: false` with the
 *    reason, and the caller says it. Silence is what makes a surface look alive while the arm is
 *    gone.
 * 2. **Simulation is a field, not a footnote.** `simulation` is true on the simulator's own answer
 *    and false on a device's, and the record's `kind` carries it into the file, so a captured
 *    surface can say `simulated` without anybody remembering to.
 *
 * The transport is a parameter so this module can be tested without python: a test hands it a
 * scripted child and every call is exercised, refused and timed out without an environment.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { RigCamera, RigDevice } from '../../shared/rig.ts';

/** What the rig can do, asked rather than assumed. */
export interface RigCapabilities {
  readonly joints: number;
  readonly gripper: boolean;
  readonly cameras: readonly string[];
  readonly reset: boolean;
  readonly capture: boolean;
  readonly sendAction: boolean;
  readonly simulation: boolean;
}

/**
 * Where this rig's takes actually begin, per joint: measured, never declared.
 *
 * The gate asks a take one question about its start — is it where takes start here — and a rig that
 * does not answer it leaves that square grey. The spread is what makes the answer a number rather
 * than an opinion: a pose inside two standard deviations is a take this rig produces, and one six
 * out is a reset nobody asked for or a demonstration from the wrong place.
 */
export interface RigStartDistribution {
  /** How many fresh starts the spread was measured over. */
  readonly samples: number;
  readonly joints: readonly { readonly joint: string; readonly mean: number; readonly sd: number }[];
}

/** One frame the camera wrote, and where it is. */
export interface RigFrameRef {
  readonly camera: string;
  readonly index: number;
  readonly at: number;
  readonly path: string;
}

export interface RigState {
  /** Milliseconds on the rig's own clock since the loop started. */
  readonly at: number;
  readonly joints: readonly number[];
  /** Null when the rig has no gripper, which is a fact the simulator reports rather than a zero. */
  readonly gripper: number | null;
  readonly episode: number;
  readonly frame: RigFrameRef | null;
  readonly framesProduced: number;
  readonly framesDropped: number;
  /** The last intervals the control loop kept, in milliseconds. */
  readonly periods: readonly number[];
  /**
   * How much of the task the environment says is done, in its own units, or null when it says
   * nothing. This is the success predicate's own input rather than a runner's verdict.
   */
  readonly coverage: number | null;
  /** The environment's success flag at this instant, or null when it reports none. */
  readonly succeeded: boolean | null;
  /** The reset in flight, or null when the rig is not resetting. */
  readonly reset: RigResetProgress | null;
}

export interface RigAction {
  /** One number per joint, in the rig's own units. */
  readonly joints: readonly number[];
}

/** What a call came back with: the value, or the sentence saying why there is none. */
export type RigAnswer<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly refusal: string };

/** The reset the rig reports, or null when it reports none. */
function parseResetProgress(raw: unknown): RigResetProgress | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const fields = raw as Record<string, unknown>;
  const progress = fields['progress'];
  const stage = fields['stage'];
  if (typeof progress !== 'number' || typeof stage !== 'string') return null;
  const steps = typeof fields['steps'] === 'number' ? fields['steps'] : 0;
  return progress >= 1 && stage === 'done' ? null : { progress, stage, steps };
}

export interface RigReset {
  readonly episode: number;
  readonly pose: readonly number[];
  readonly approachSteps: number;
  readonly gripperOpen: number | null;
  /** How far through the return the rig is when this came back, 0 to 1. */
  readonly progress: number;
  /** Which part of the reset is running: `returning`, `approach`, or `done`. */
  readonly stage: string;
  /** False when the rig is still moving, which is the ordinary case: a reset is a move, not a call. */
  readonly done: boolean;
}

/** A reset in flight, as the state reports it, so a stuck arm is visible while it is stuck. */
export interface RigResetProgress {
  readonly progress: number;
  readonly stage: string;
  readonly steps: number;
}

export interface RigCapture {
  readonly dir: string;
  readonly count: number;
  readonly first: string | null;
  readonly last: string | null;
  readonly fps: number;
  readonly width: number;
  readonly height: number;
}

/** What a rig says about itself when it is first asked. */
export interface RigConnection {
  readonly capabilities: RigCapabilities;
  readonly device: RigDevice;
  readonly simulation: boolean;
}

/**
 * The six calls. A real arm's driver implements this and nothing above it changes.
 */
export interface Rig {
  readonly name: string;
  readonly simulation: boolean;
  connect(): Promise<RigAnswer<RigConnection>>;
  capabilities(): Promise<RigAnswer<RigCapabilities>>;
  startDistribution(): Promise<RigAnswer<RigStartDistribution>>;
  record(): Promise<RigAnswer<RigDevice>>;
  state(): Promise<RigAnswer<RigState>>;
  act(action: RigAction): Promise<RigAnswer<RigAction>>;
  reset(pose?: readonly number[]): Promise<RigAnswer<RigReset>>;
  capture(dir: string, frames: number): Promise<RigAnswer<RigCapture>>;
  frame(dir: string): Promise<RigAnswer<RigFrameRef>>;
  close(): Promise<void>;
}

/** A child process as this module needs it: lines out, lines in, and the news that it died. */
export interface RigTransport {
  readonly ready: Promise<void>;
  write(line: string): void;
  onLine(listener: (line: string) => void): () => void;
  onExit(listener: (reason: string) => void): () => void;
  stop(): void;
}

/**
 * The simulator's child, as a transport.
 *
 * The interpreter is given, never guessed: the caller resolves it from the environment the
 * application built, and a missing one is that caller's refusal to make.
 */
export function spawnRigTransport(options: {
  readonly python: string;
  readonly script: string;
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string>>;
}): RigTransport {
  const child: ChildProcessWithoutNullStreams = spawn(options.python, [options.script], {
    cwd: options.cwd,
    env: { ...process.env, SDL_VIDEODRIVER: 'dummy', PYTHONUNBUFFERED: '1', ...options.env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const lineListeners = new Set<(line: string) => void>();
  const exitListeners = new Set<(reason: string) => void>();
  let stderr = '';
  const reader = createInterface({ input: child.stdout });
  reader.on('line', (line) => {
    for (const listener of lineListeners) listener(line);
  });
  child.stderr.on('data', (chunk: Buffer) => {
    stderr = `${stderr}${chunk.toString('utf8')}`.slice(-4000);
  });
  const ready = new Promise<void>((resolve, reject) => {
    child.once('error', (error) => reject(new Error(`the rig process did not start: ${error.message}`)));
    child.once('spawn', () => resolve());
  });
  child.once('exit', (code, signal) => {
    const tail = stderr.trim().split('\n').slice(-3).join(' | ');
    const reason = `the rig process exited (${signal ?? code})${tail === '' ? '' : `: ${tail}`}`;
    for (const listener of exitListeners) listener(reason);
  });
  return {
    ready,
    write: (line) => child.stdin.write(`${line}\n`),
    onLine: (listener) => {
      lineListeners.add(listener);
      return () => lineListeners.delete(listener);
    },
    onExit: (listener) => {
      exitListeners.add(listener);
      return () => exitListeners.delete(listener);
    },
    stop: () => {
      reader.close();
      if (!child.killed) child.kill();
    },
  };
}

interface Pending {
  readonly resolve: (message: Record<string, unknown>) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

/**
 * A rig that speaks the line protocol.
 *
 * One call at a time per id, one answer per id, and a call that is never answered fails with the
 * number of milliseconds it waited rather than hanging the surface. A refused or failed answer is
 * turned into the refusal sentence the caller prints, so no caller has to know the protocol.
 */
export class LineRig implements Rig {
  readonly name: string;
  readonly simulation: boolean;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private closed = false;
  private deathReason: string | null = null;
  private readonly offLine: () => void;
  private readonly offExit: () => void;

  /** How long one call may take before it is a refusal rather than a hang. */
  private readonly timeoutMs: number;

  constructor(
    private readonly transport: RigTransport,
    options: { readonly name: string; readonly simulation: boolean; readonly timeoutMs?: number },
  ) {
    this.name = options.name;
    this.simulation = options.simulation;
    this.timeoutMs = options.timeoutMs ?? 20000;
    this.offLine = transport.onLine((line) => this.receive(line));
    this.offExit = transport.onExit((reason) => this.died(reason));
  }

  private receive(line: string): void {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return;
    }
    const id = message['id'];
    if (typeof id !== 'number') return;
    const pending = this.pending.get(id);
    if (pending === undefined) return;
    this.pending.delete(id);
    clearTimeout(pending.timer);
    pending.resolve(message);
  }

  private died(reason: string): void {
    this.deathReason = reason;
    for (const [id, pending] of this.pending) {
      this.pending.delete(id);
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
    }
  }

  private async call(op: string, fields: Record<string, unknown> = {}, timeoutMs?: number): Promise<RigAnswer<Record<string, unknown>>> {
    const budget = timeoutMs ?? this.timeoutMs;
    if (this.closed) return { ok: false, refusal: 'this rig connection is closed' };
    if (this.deathReason !== null) return { ok: false, refusal: this.deathReason };
    await this.transport.ready.catch((error: Error) => error);
    if (this.deathReason !== null) return { ok: false, refusal: this.deathReason };
    const id = this.nextId;
    this.nextId += 1;
    const answer = new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`the rig did not answer ${op} within ${Math.round(budget / 1000)} s`));
      }, budget);
      if (typeof timer === 'object' && timer !== null && 'unref' in timer) timer.unref();
      this.pending.set(id, { resolve, reject, timer });
    });
    try {
      this.transport.write(JSON.stringify({ id, op, ...fields }));
      const message = await answer;
      const kind = message['kind'];
      if (kind === 'refused' || kind === 'failed') {
        return { ok: false, refusal: String(message['reason'] ?? `the rig refused ${op} without a reason`) };
      }
      return { ok: true, value: message };
    } catch (error) {
      return { ok: false, refusal: error instanceof Error ? error.message : String(error) };
    }
  }

  async connect(): Promise<RigAnswer<RigConnection>> {
    const answer = await this.call('connect');
    if (!answer.ok) return answer;
    return {
      ok: true,
      value: {
        capabilities: answer.value['capabilities'] as RigCapabilities,
        device: answer.value['device'] as RigDevice,
        simulation: answer.value['simulation'] === true,
      },
    };
  }

  async capabilities(): Promise<RigAnswer<RigCapabilities>> {
    const answer = await this.call('capabilities');
    if (!answer.ok) return answer;
    return { ok: true, value: answer.value as unknown as RigCapabilities };
  }

  async startDistribution(): Promise<RigAnswer<RigStartDistribution>> {
    const answer = await this.call('startdistribution', {}, 20_000);
    if (!answer.ok) return answer;
    const value = answer.value as unknown as RigStartDistribution;
    if (!Array.isArray(value.joints) || value.joints.length === 0) {
      return { ok: false, refusal: 'the rig answered with no start distribution, so no take can be measured from one' };
    }
    return { ok: true, value };
  }

  async record(): Promise<RigAnswer<RigDevice>> {
    const answer = await this.call('record');
    if (!answer.ok) return answer;
    return { ok: true, value: answer.value['device'] as RigDevice };
  }

  async state(): Promise<RigAnswer<RigState>> {
    const answer = await this.call('state');
    if (!answer.ok) return answer;
    const message = answer.value;
    return {
      ok: true,
      value: {
        at: Number(message['at'] ?? 0),
        joints: (message['joints'] as number[]) ?? [],
        gripper: typeof message['gripper'] === 'number' ? message['gripper'] : null,
        episode: Number(message['episode'] ?? 0),
        frame: (message['frame'] as string | null) === null || message['frame'] === undefined
          ? null
          : { camera: '', index: 0, at: Number(message['at'] ?? 0), path: String(message['frame']) },
        framesProduced: Number(message['framesProduced'] ?? 0),
        framesDropped: Number(message['framesDropped'] ?? 0),
        periods: (message['periods'] as number[]) ?? [],
        coverage: typeof message['coverage'] === 'number' ? message['coverage'] : null,
        succeeded: typeof message['succeeded'] === 'boolean' ? message['succeeded'] : null,
        reset: parseResetProgress(message['reset']),
      },
    };
  }

  async act(action: RigAction): Promise<RigAnswer<RigAction>> {
    const answer = await this.call('act', { action: [...action.joints] });
    if (!answer.ok) return answer;
    return { ok: true, value: { joints: (answer.value['action'] as number[]) ?? [...action.joints] } };
  }

  async reset(pose?: readonly number[]): Promise<RigAnswer<RigReset>> {
    const answer = await this.call('reset', pose === undefined ? {} : { pose: [...pose] }, 30000);
    if (!answer.ok) return answer;
    return {
      ok: true,
      value: {
        episode: Number(answer.value['episode'] ?? 0),
        pose: (answer.value['pose'] as number[]) ?? [],
        approachSteps: Number(answer.value['approachSteps'] ?? 0),
        gripperOpen: typeof answer.value['gripperOpen'] === 'number' ? answer.value['gripperOpen'] : null,
        progress: Number(answer.value['progress'] ?? 0),
        stage: String(answer.value['stage'] ?? 'returning'),
        done: answer.value['done'] === true,
      },
    };
  }

  async capture(dir: string, frames: number): Promise<RigAnswer<RigCapture>> {
    const answer = await this.call('capture', { dir, frames }, 15000 + frames * 2000);
    if (!answer.ok) return answer;
    const value = answer.value;
    return {
      ok: true,
      value: {
        dir: String(value['dir'] ?? dir),
        count: Number(value['count'] ?? 0),
        first: typeof value['first'] === 'string' ? value['first'] : null,
        last: typeof value['last'] === 'string' ? value['last'] : null,
        fps: Number(value['fps'] ?? 0),
        width: Number(value['width'] ?? 0),
        height: Number(value['height'] ?? 0),
      },
    };
  }

  async frame(dir: string): Promise<RigAnswer<RigFrameRef>> {
    const answer = await this.call('camera', { dir });
    if (!answer.ok) return answer;
    return {
      ok: true,
      value: {
        camera: '',
        index: Number(answer.value['index'] ?? 0),
        at: Date.now(),
        path: String(answer.value['path'] ?? ''),
      },
    };
  }

  async close(): Promise<void> {
    if (this.closed) return;
    await this.call('close', {}, 4000);
    this.closed = true;
    this.offLine();
    this.offExit();
    this.transport.stop();
  }
}

/** The camera a device record describes, or null when it describes none. */
export function firstCamera(device: RigDevice): RigCamera | null {
  return device.cameras[0] ?? null;
}
