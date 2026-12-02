/**
 * The MuJoCo session, as a child process the desktop supervises.
 *
 * The protocol is one line in and one line out (docs/protocol-v2.md). This class owns the pipe, the
 * request ids and the timeout; it does not own physics, and it does not retry a refusal. A timeout
 * kills the process group rather than waiting for a worker that may be stuck in a solver loop, and
 * the next call starts a new process: a session is cheap, a hung simulation is not.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { MujocoAnswer, MujocoCode, MujocoContact, MujocoLoad, MujocoModelReport, MujocoRun, MujocoSnapshot } from '../../shared/mujoco.ts';

export class MujocoError extends Error {
  readonly code: MujocoCode;

  constructor(code: MujocoCode, message: string) {
    super(message);
    this.name = 'MujocoError';
    this.code = code;
  }
}

export interface MujocoOptions {
  /** The interpreter that can import mujoco, resolved by the environment, never guessed here. */
  readonly python: string;
  /** The absolute path to sim/mujoco_worker.py. */
  readonly script: string;
  readonly cwd?: string;
  readonly timeoutMs?: number;
}

interface Pending {
  readonly resolve: (answer: MujocoAnswer) => void;
  readonly reject: (error: Error) => void;
  readonly timer: NodeJS.Timeout;
}

export class MujocoWorker {
  private readonly options: { python: string; script: string; timeoutMs: number; cwd: string | undefined };
  private child: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private stderr = '';
  private closing = false;

  constructor(options: MujocoOptions) {
    this.options = { python: options.python, script: options.script, timeoutMs: options.timeoutMs ?? 15_000, cwd: options.cwd };
  }

  get running(): boolean {
    return this.child !== null;
  }

  /** The worker's process id, for a memory or CPU sample; null when it is not running. */
  get pid(): number | null {
    return this.child?.pid ?? null;
  }

  /** The worker's last stderr lines, for a crash file rather than a console. */
  stderrTail(): string {
    return this.stderr.trim().split('\n').slice(-4).join(' ').slice(0, 500);
  }

  /** Kill the process now; the supervisor uses this before a restart. */
  killNow(): void {
    this.kill();
  }

  start(): void {
    if (this.child !== null) return;
    this.closing = false;
    const child = spawn(this.options.python, [this.options.script], {
      cwd: this.options.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;
    this.stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      this.stderr += chunk.toString('utf8');
      if (this.stderr.length > 16_384) this.stderr = this.stderr.slice(-16_384);
    });
    child.on('exit', () => {
      this.child = null;
      this.failAll(new MujocoError('WORKER_CRASHED', this.crashSentence()));
    });
    child.on('error', (error) => {
      this.child = null;
      this.failAll(new MujocoError('WORKER_CRASHED', `the worker could not start: ${error.message}`));
    });
    createInterface({ input: child.stdout }).on('line', (line) => this.receive(line));
  }

  private crashSentence(): string {
    const tail = this.stderr.trim().split('\n').slice(-4).join(' ').slice(0, 500);
    return tail.length === 0 ? 'the simulator worker exited without a message' : `the simulator worker exited: ${tail}`;
  }

  private receive(line: string): void {
    let answer: MujocoAnswer & { id?: number; version?: number };
    try {
      answer = JSON.parse(line) as MujocoAnswer & { id?: number; version?: number };
    } catch {
      return;
    }
    if (answer.version !== 2) return;
    const pending = answer.id === undefined ? undefined : this.pending.get(answer.id);
    if (pending === undefined) return;
    this.pending.delete(answer.id as number);
    clearTimeout(pending.timer);
    if (answer.kind === 'refused') pending.reject(new MujocoError(answer.code, answer.reason));
    else pending.resolve(answer);
  }

  private failAll(error: Error): void {
    for (const [id, pending] of this.pending) {
      this.pending.delete(id);
      clearTimeout(pending.timer);
      pending.reject(error);
    }
  }

  private request(payload: Record<string, unknown>, timeoutMs = this.options.timeoutMs): Promise<MujocoAnswer> {
    this.start();
    const child = this.child;
    if (child === null) return Promise.reject(new MujocoError('WORKER_CRASHED', 'the worker did not start'));
    const id = this.nextId;
    this.nextId += 1;
    return new Promise<MujocoAnswer>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.kill();
        reject(new MujocoError('TIMEOUT', `the simulator did not answer in ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        child.stdin.write(`${JSON.stringify({ version: 2, id, timeout_ms: timeoutMs, ...payload })}\n`);
      } catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(new MujocoError('WORKER_CRASHED', `the simulator pipe closed: ${error instanceof Error ? error.message : String(error)}`));
      }
    });
  }

  async load(
    path: string,
    timeoutMs = this.options.timeoutMs,
    options?: {
      readonly solver?: 'newton' | 'cg';
      readonly integrator?: 'euler' | 'rk4';
      readonly iterations?: number;
      readonly timestep?: number;
      /** (timeconst, dampratio) applied to every geom: a stiffer or softer contact, not a model edit. */
      readonly contact_solref?: readonly [number, number];
    },
  ): Promise<MujocoLoad> {
    return (await this.request({ op: 'load', path, ...(options === undefined ? {} : { options }) }, timeoutMs)) as unknown as MujocoLoad;
  }

  async run(
    steps: number,
    sampleEvery = 0,
    options: {
      ctrl?: readonly number[];
      ctrlMode?: 'hold' | 'zero';
      ctrlOffset?: { readonly joint: string; readonly delta: number };
      toolBody?: string;
      /** Body names to sample per frame; a per-link divergence needs the links, not the joint vector. */
      sampleBodies?: readonly string[];
      timeoutMs?: number;
    } = {},
  ): Promise<MujocoRun> {
    const request: Record<string, unknown> = { op: 'run', steps, sample_every: sampleEvery };
    if (options.ctrl !== undefined) request.ctrl = options.ctrl;
    if (options.ctrlMode !== undefined) request.ctrl_mode = options.ctrlMode;
    if (options.ctrlOffset !== undefined) request.ctrl_offset = options.ctrlOffset;
    if (options.toolBody !== undefined) request.tool_body = options.toolBody;
    if (options.sampleBodies !== undefined) request.sample_bodies = [...options.sampleBodies];
    return (await this.request(request, options.timeoutMs)) as unknown as MujocoRun;
  }

  async reset(keyframe?: number): Promise<{ hash: string; time: number }> {
    return (await this.request({ op: 'reset', ...(keyframe === undefined ? {} : { keyframe }) })) as unknown as { hash: string; time: number };
  }

  async snapshot(): Promise<MujocoSnapshot> {
    const answer = (await this.request({ op: 'snapshot' })) as unknown as { snapshot: MujocoSnapshot };
    return answer.snapshot;
  }

  async restore(snapshot: MujocoSnapshot): Promise<{ hash: string; time: number }> {
    return (await this.request({ op: 'restore', snapshot })) as unknown as { hash: string; time: number };
  }

  /** What the loaded model is, without stepping it: masses, inertias, joints and solver options. */
  async model(): Promise<MujocoModelReport> {
    return (await this.request({ op: 'model' })) as unknown as MujocoModelReport;
  }

  async contacts(): Promise<readonly MujocoContact[]> {
    return ((await this.request({ op: 'contacts' })) as unknown as { contacts: readonly MujocoContact[] }).contacts;
  }

  async render(width: number, height: number): Promise<{ width: number; height: number; rgb: string; png: string }> {
    return (await this.request({ op: 'render', width, height })) as unknown as { width: number; height: number; rgb: string; png: string };
  }

  private kill(): void {
    const child = this.child;
    this.child = null;
    if (child !== null) {
      child.kill('SIGKILL');
    }
  }

  async close(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    const child = this.child;
    if (child === null) return;
    try {
      await this.request({ op: 'close' }, 1000);
    } catch {
      this.kill();
      return;
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.kill();
        resolve();
      }, 500);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}