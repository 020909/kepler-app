/**
 * The session: a live driver, a recorder, and the table they end up writing.
 *
 * This is the wiring the data engine was missing. A session opens against whatever driver is live —
 * the simulator today, an arm behind the same three calls later — takes its provenance once at the
 * start, and then records take after take. Each take is journaled frame by frame as it happens, and
 * each close projects the journals into the take table the gates already read.
 *
 * The clock is the point. A frame's timestamp is what the *driver* said, and the recorder never
 * stamps a frame with its own clock: the driver's `at` is milliseconds since its control loop
 * started, and it is the only time a policy can be aligned against. The recorder's own arrival time
 * is kept beside the frame in the journal, where it can explain a drop — and it is never written as
 * the frame's time.
 *
 * The session does not know what a python is. It is handed a driver, so the proof records twenty
 * takes from a scripted arena without an environment, and the application hands it the live rig.
 */
import path from 'node:path';
import { mkdir, readdir } from 'node:fs/promises';
import type { RigDevice } from '../../shared/rig.ts';
import type { RigAnswer, RigReset, RigState } from '../rig/agent.ts';
import {
  Recorder,
  discardLine,
  takeLine,
  viewOf,
  type CameraProvenance,
  type DiscardReason,
  type FrameAnswer,
  type RecordingProvenance,
  type RecorderView,
  type RecordedTake,
} from '../../shared/recorder.ts';
import { appendFrame, closeJournal, flush, openJournal, readSession, writeSession, SESSION_FILE } from './write.ts';

/** The three calls a recording needs. A rig answers all of them; a scripted arena answers in memory. */
export interface RecorderDriver {
  state(): Promise<RigAnswer<RigState>>;
  act(joints: readonly number[]): Promise<RigAnswer<{ readonly joints: readonly number[] }>>;
  reset(pose?: readonly number[]): Promise<RigAnswer<RigReset>>;
}

/** What the driver is, taken once when the session opens. */
export interface DriverFacts {
  readonly name: string;
  readonly simulation: boolean;
  readonly rigId: string;
  readonly kind: 'simulated' | 'device';
  readonly clock: string;
  readonly declaredFps: number;
  readonly cameras: readonly CameraProvenance[];
  readonly jointNames: readonly string[];
}

/** A driver and the facts it declares, a sentence saying why there is none, or null when nothing is connected. */
export type DriverLookup = () =>
  | { readonly driver: RecorderDriver; readonly facts: DriverFacts }
  | { readonly refusal: string }
  | null;

export type RecorderAnswer = { readonly ok: true; readonly view: RecorderView } | { readonly ok: false; readonly refusal: string };

export interface RecorderSessionOptions {
  /** Where the session folders live: `<userData>/recordings`. */
  readonly userData: string;
  readonly lookup: DriverLookup;
  /** The task the session records against, read rather than typed at every take. */
  readonly task: () => Promise<{ readonly task: string; readonly refusal: string | null }>;
  /** What supplies a take's actions. Injected so the proof drives a scripted operator. */
  readonly operator?: (state: RigState, take: number) => readonly number[];
  /**
   * Who advances a take. `timer` is the application: a take runs at the driver's rate without anyone
   * asking. `manual` is a proof or a test: the caller steps the session itself, so twenty takes are
   * recorded in the time the frames take rather than in real time.
   */
  readonly pace?: 'timer' | 'manual';
  readonly now?: () => number;
}

const FOLDER = 'recordings';

/**
 * The orbital default: push the effector from where it is toward a waypoint, one step at a time.
 *
 * It is the placeholder a build with no teleoperation device needs, and it is stated as one: the
 * operator sees the effector and nothing else, so it drives a plan rather than a task. Real teleop
 * replaces this function and nothing above it changes.
 */
export function pushOperator(seed: number): (state: RigState, take: number) => readonly number[] {
  const corners: readonly (readonly [number, number])[] = [
    [128, 128],
    [384, 384],
    [384, 128],
    [128, 384],
  ];
  return (state, take) => {
    const goal = corners[(seed + take) % corners.length] ?? corners[0]!;
    const [x = 0, y = 0] = state.joints;
    const dx = goal[0] - x;
    const dy = goal[1] - y;
    const distance = Math.hypot(dx, dy);
    if (distance < 1) return [x, y];
    const step = Math.min(distance, 6);
    return [x + (dx / distance) * step, y + (dy / distance) * step];
  };
}

/** The session's id: a sortable stamp plus the process, so two sessions never share a folder. */
export function sessionId(now: Date, pid: number = process.pid): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-').replace('T', 'T').replace('Z', '');
  return `${stamp}-${pid}`;
}

export class RecorderSession {
  private recorder: Recorder | null = null;
  private directory: string | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private stepping = false;
  private lastRefusal: string | null = null;
  private readonly now: () => number;

  private readonly options: RecorderSessionOptions;

  constructor(options: RecorderSessionOptions) {
    this.options = options;
    this.now = options.now ?? (() => Date.now());
  }

  /** Where the open session's table will land, or null before a session opened. */
  get root(): string | null {
    return this.directory === null ? null : path.join(this.directory, 'dataset');
  }

  get recording(): boolean {
    return this.recorder?.recording ?? false;
  }

  /** The pane's state, or a refusal when nothing has been opened. */
  view(): RecorderAnswer {
    if (this.recorder === null || this.directory === null) {
      return { ok: false, refusal: this.lastRefusal ?? 'no recording session is open' };
    }
    return { ok: true, view: viewOf(this.recorder, path.join(this.directory, 'dataset'), true) };
  }

  /**
   * Opens a session: the provenance first, then the folder.
   *
   * The provenance is taken here and not at the first take, because "which camera, calibrated when"
   * is a fact about the machine at the start of the run. A session that read it back after the last
   * take would describe whatever the rig was at the end, which is exactly the reconstruction this
   * record exists to rule out.
   */
  async open(): Promise<RecorderAnswer> {
    const live = this.options.lookup();
    if (live === null || 'refusal' in live) {
      this.lastRefusal =
        live === null ? 'no driver is connected, so there is nothing to record: connect the rig first' : live.refusal;
      return { ok: false, refusal: this.lastRefusal };
    }
    const task = await this.options.task();
    if (task.refusal !== null) {
      this.lastRefusal = task.refusal;
      return { ok: false, refusal: task.refusal };
    }
    const startedAt = new Date(this.now()).toISOString();
    const id = sessionId(new Date(this.now()));
    const directory = path.join(this.options.userData, FOLDER, id);
    const provenance: RecordingProvenance = {
      kind: 'recorded',
      recorder: { name: 'kepler/record', version: 1 },
      session: id,
      startedAt,
      task: task.task,
      driver: {
        name: live.facts.name,
        simulation: live.facts.simulation,
        rigId: live.facts.rigId,
        kind: live.facts.kind,
        clock: live.facts.clock,
      },
      cameras: live.facts.cameras,
      jointNames: live.facts.jointNames,
      declaredFps: live.facts.declaredFps,
      state: 'the joints the driver reported at this frame, and the action commanded at it; the rig applies the action on its next control period',
    };
    await writeSession(directory, provenance);
    this.recorder = new Recorder(provenance, { now: this.now });
    this.directory = directory;
    this.lastRefusal = null;
    return this.view();
  }

  /** Opens a take: the rig returns to its start pose, the journal opens, and the pump starts. */
  async startTake(): Promise<RecorderAnswer> {
    const recorder = this.recorder;
    const directory = this.directory;
    if (recorder === null || directory === null) {
      this.lastRefusal = 'no recording session is open, so a take cannot start';
      return { ok: false, refusal: this.lastRefusal };
    }
    if (recorder.recording) {
      this.lastRefusal = 'a take is already being recorded: keep or discard it first';
      return { ok: false, refusal: this.lastRefusal };
    }
    const live = this.options.lookup();
    if (live === null || 'refusal' in live) {
      this.lastRefusal = live === null ? 'the driver is gone, so the take was not started' : live.refusal;
      return { ok: false, refusal: this.lastRefusal };
    }
    // A reset is a move, not a call: the rig reports its progress and the loop finishes it. Waiting
    // for it is what makes two takes start from the same place, which is the whole point of a reset.
    const reset = await live.driver.reset();
    if (!reset.ok) {
      this.lastRefusal = `the rig refused to reset before the take: ${reset.refusal}`;
      return { ok: false, refusal: this.lastRefusal };
    }
    const at = new Date(this.now()).toISOString();
    const started = recorder.start(at);
    if (!started.ok) {
      this.lastRefusal = started.refusal;
      return { ok: false, refusal: started.refusal };
    }
    await openJournal(directory, { index: started.index, at, task: recorder.provenance.task });
    this.startPump();
    return this.view();
  }

  /** One frame: ask the operator what to do, command it, read the state it left, and stamp it. */
  async step(): Promise<FrameAnswer | null> {
    const recorder = this.recorder;
    if (recorder === null || !recorder.recording || this.stepping) return null;
    const live = this.options.lookup();
    if (live === null || 'refusal' in live) {
      await this.interrupt(live === null ? 'the driver stopped answering, so the take was cut short' : live.refusal);
      return null;
    }
    this.stepping = true;
    try {
      const before = await live.driver.state();
      if (!before.ok) {
        await this.interrupt(`the driver stopped answering: ${before.refusal}`);
        return null;
      }
      const operator = this.options.operator ?? pushOperator(0);
      const action = operator(before.value, this.currentTake());
      const commanded = await live.driver.act(action);
      if (!commanded.ok) {
        await this.interrupt(`the driver refused the action: ${commanded.refusal}`);
        return null;
      }
      const next = await live.driver.state();
      if (!next.ok) {
        await this.interrupt(`the driver stopped answering: ${next.refusal}`);
        return null;
      }
      const answer = recorder.addFrame({
        // The driver's own clock, in seconds. Never `Date.now()`.
        timestamp: next.value.at / 1000,
        observation: next.value.joints,
        action,
        reward: next.value.coverage,
        success: next.value.succeeded,
      });
      const take = recorder.current;
      const directory = this.directory;
      if (take !== null && directory !== null) {
        const frames = recorder.framesOf(take.row.index);
        const landed = frames[frames.length - 1];
        if (landed !== undefined && answer.ok) await appendFrame(directory, take.row.index, landed);
      }
      if (!answer.ok) this.lastRefusal = answer.refusal.sentence;
      return answer;
    } finally {
      this.stepping = false;
    }
  }

  async keep(): Promise<RecorderAnswer> {
    return this.end('kept', null, null);
  }

  async discard(reason: DiscardReason): Promise<RecorderAnswer> {
    return this.end('discarded', reason, null);
  }

  /** Ends the take because it stopped being recorded. The take is written as `incomplete`. */
  async interrupt(why: string): Promise<RecorderAnswer> {
    return this.end('incomplete', null, why);
  }

  /** Nothing outlives its command: the pump stops and an open take is closed as incomplete. */
  async close(): Promise<void> {
    this.stopPump();
    if (this.recorder?.recording === true) await this.interrupt('the session closed while the take was still recording');
  }

  private async end(status: 'kept' | 'discarded' | 'incomplete', reason: DiscardReason | null, cutShort: string | null): Promise<RecorderAnswer> {
    const recorder = this.recorder;
    const directory = this.directory;
    if (recorder === null || directory === null) {
      this.lastRefusal = 'no recording session is open, so there is no take to close';
      return { ok: false, refusal: this.lastRefusal };
    }
    const at = new Date(this.now()).toISOString();
    const closed =
      status === 'kept'
        ? recorder.keep(at)
        : status === 'discarded'
          ? recorder.discard(reason ?? 'operator-discarded', at)
          : recorder.interrupt(cutShort ?? 'cut short', at);
    if (closed === null) {
      this.stopPump();
      this.lastRefusal = recorder.refusal ?? 'no take is being recorded';
      return { ok: false, refusal: this.lastRefusal };
    }
    this.stopPump();
    await closeJournal(directory, { index: closed.row.index, at, status, reason, cutShort });
    await flush(directory, recorder.provenance, recorder.takes);
    return this.view();
  }

  private currentTake(): number {
    const current = this.recorder?.current;
    return current === null || current === undefined ? 0 : current.row.index;
  }

  private startPump(): void {
    this.stopPump();
    if (this.options.pace === 'manual') return;
    const rate = this.recorder?.provenance.declaredFps ?? 20;
    const period = Math.max(5, Math.round(1000 / Math.max(1, rate)));
    this.timer = setInterval(() => {
      void this.step();
    }, period);
    // A timer that keeps the process alive would outlive the window that asked for it.
    this.timer.unref?.();
  }

  private stopPump(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }
}

/**
 * Every session folder under the recordings root, newest first.
 *
 * The pane lists them so a person can open today's recording, and the recovery uses the same list:
 * a session whose journal holds a take with no close line is one that was interrupted, and it is
 * projected as `incomplete` the next time anything reads it.
 */
export async function listSessions(userData: string): Promise<string[]> {
  const root = path.join(userData, FOLDER);
  try {
    const names = await readdir(root);
    return names.sort().reverse().map((name) => path.join(root, name));
  } catch {
    return [];
  }
}

/** Reads a session folder back from its journals, without writing anything. */
export async function readRecordedSession(sessionDir: string): Promise<{ readonly takes: readonly RecordedTake[]; readonly table: string; readonly discardLine: string } | null> {
  const reading = await readSession(sessionDir);
  if (reading === null) return null;
  const takes = reading.takes.map((take) => take.row);
  return {
    takes,
    table: path.join(sessionDir, 'dataset'),
    discardLine: discardLine(takes),
  };
}

/**
 * Projects every interrupted session into its table, and says what it repaired.
 *
 * This runs when the application starts. A crash leaves journals and a table that is behind them;
 * projecting them is what turns "half a take" into a take marked `incomplete`, which is the rule
 * this whole lane is built around. A session whose journals are all closed is left alone.
 */
export async function recoverSessions(userData: string): Promise<readonly { session: string; repaired: number }[]> {
  const repaired: { session: string; repaired: number }[] = [];
  for (const directory of await listSessions(userData)) {
    const reading = await readSession(directory);
    if (reading === null) continue;
    const orphans = reading.takes.filter((take) => take.row.status === 'incomplete' && take.row.cutShort?.startsWith('the recorder stopped') === true);
    if (orphans.length === 0) continue;
    await flush(directory, reading.provenance, reading.takes);
    repaired.push({ session: path.basename(directory), repaired: orphans.length });
  }
  return repaired;
}

/** The provenance file's own name, exported so a listing can tell a session from a stray folder. */
export const PROVENANCE_FILE = SESSION_FILE;

/** Creates the recordings root on demand, so a first session does not fail on a missing folder. */
export async function ensureRoot(userData: string): Promise<string> {
  const root = path.join(userData, FOLDER);
  await mkdir(root, { recursive: true });
  return root;
}

/** A device's cameras, as the provenance block holds them. */
export function camerasOf(device: RigDevice | null): CameraProvenance[] {
  if (device === null) return [];
  return device.cameras.map((camera) => ({
    id: camera.id,
    serial: camera.serial,
    width: camera.width,
    height: camera.height,
    fps: camera.fps,
    calibratedAt: camera.intrinsicsAt,
    calibrated: camera.intrinsics !== null && camera.intrinsicsAt !== null,
  }));
}

/** The rate the driver declares, from the loop it says it keeps, or from its fastest camera. */
export function declaredRate(device: RigDevice | null): number | null {
  if (device === null) return null;
  if (device.controlLoopPeriodMs !== null && device.controlLoopPeriodMs > 0) {
    return Number((1000 / device.controlLoopPeriodMs).toFixed(3));
  }
  const camera = device.cameras.reduce<number | null>((best, entry) => (best === null || entry.fps > best ? entry.fps : best), null);
  return camera;
}

/** The take in flight, in the pane's words. Exported so the caption and the pane cannot disagree. */
export { takeLine };
