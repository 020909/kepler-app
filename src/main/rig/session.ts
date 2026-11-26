/**
 * The rig session: one connection, the records it writes, and the difference from last time.
 *
 * The application holds at most one rig at a time, because a take happens on one arm and a panel
 * that could be looking at two would have to say which one every number came from. The session owns
 * that connection, asks the rig what it is when it connects, and writes two kinds of record:
 *
 * - **at connect**, keyed by the rig's own id, so the next connect on the same machine has
 *   something to compare itself to. This is what the rig panel shows as *what changed since last
 *   time*.
 * - **at a run**, keyed by the attempt, beside every other fact about that run. This is what the
 *   corpus and the drift ledger read, so a number can be tied to the machine and the device that
 *   produced it.
 *
 * A rig that will not connect is a refusal with a sentence and no record: writing a record for a
 * machine nothing answered on would be worse than writing none, because it would compare.
 */
import { existsSync, mkdirSync, statfsSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  compareRigs,
  upgradeRig,
  type RigDevice,
  type RigDifference,
  type RigRecord,
} from '../../shared/rig.ts';
import { usableEnvironment } from '../env/index.ts';
import type { SimRoots } from '../sim/index.ts';
import {
  LineRig,
  spawnRigTransport,
  type Rig,
  type RigAnswer,
  type RigCapabilities,
  type RigCapture,
  type RigFrameRef,
  type RigReset,
  type RigStartDistribution,
  type RigState,
} from './agent.ts';
import { collectRig, lastRigFor, writeConnectRig, writeRig } from './index.ts';

/** The server a rig's python is asked to be: the built environment, or one named for a harness. */
export async function simulatorRig(options: {
  readonly userData: string;
  readonly roots: SimRoots;
  /** An interpreter named by the caller, which a harness uses instead of building one. */
  readonly python?: string | null;
}): Promise<RigAnswer<Rig>> {
  const script = path.join(options.roots.root, 'sim', 'rig.py');
  const found = statSync(script, { throwIfNoEntry: false });
  if (found === undefined || !found.isFile()) {
    return {
      ok: false,
      refusal: `the rig process is not in this ${options.roots.packaged ? 'bundle' : 'checkout'}: looked for ${script}. A packaged Kepler ships sim/ beside out/, so this is a packaging defect rather than a missing dependency`,
    };
  }
  const python =
    options.python ?? process.env['KEPLER_RIG_PYTHON'] ?? (await usableEnvironment(options.userData));
  if (python === null || python === '') {
    return {
      ok: false,
      refusal:
        'no interpreter for the rig: the simulation environment has not been built on this machine, and this application does not guess one. Build it in the Train station, or name one with KEPLER_RIG_PYTHON',
    };
  }
  const transport = spawnRigTransport({ python, script, cwd: options.roots.root });
  try {
    await transport.ready;
  } catch (error) {
    transport.stop();
    return { ok: false, refusal: error instanceof Error ? error.message : String(error) };
  }
  return { ok: true, value: new LineRig(transport, { name: 'simulator', simulation: true }) };
}

export interface RigConnectReport {
  readonly ok: boolean;
  readonly refusal: string | null;
  /** The record taken at connect. Its `kind` says whether an arm or the simulator answered. */
  readonly record: RigRecord | null;
  /** The last time this same rig was seen, or null when it never was. */
  readonly previous: RigRecord | null;
  /** Every field that moved since `previous`, with both sides. */
  readonly drift: readonly RigDifference[];
  readonly capabilities: RigCapabilities | null;
  /**
   * Where a take on this rig begins, measured at connect, or null when the rig cannot say.
   *
   * It travels with the connect report rather than being asked for at the gate because the gate runs
   * while a take is still in memory: a question about the rig should not need a round trip at the
   * moment a person is deciding whether to keep the take.
   */
  readonly startDistribution: RigStartDistribution | null;
  /**
   * Free space where the take will be written, which is a question about the machine rather than
   * about the arm: a panel that cannot answer it would call a board green on a full disk.
   */
  readonly storageFreeGb: number | null;
}

/**
 * Free space on the volume the record lives on, in gigabytes.
 *
 * Null when the machine will not say. A zero would read as a full disk on a machine that merely
 * failed to answer, which is the one wrong answer a panel must not invent.
 */
export function freeGb(directory: string): number | null {
  try {
    const stats = statfsSync(directory, { bigint: true });
    return Math.round((Number(stats.bavail) * Number(stats.bsize)) / 1024 ** 3 * 10) / 10;
  } catch {
    return null;
  }
}

/** One connection at a time, and the records that outlive it. */
export class RigSession {
  private rig: Rig | null = null;
  private capabilities_: RigCapabilities | null = null;
  private device: RigDevice | null = null;

  constructor(
    private readonly options: {
      readonly userData: string;
      /** Opens a rig. Injected so a test drives the session with a scripted child. */
      readonly open: () => Promise<RigAnswer<Rig>>;
      readonly now?: () => Date;
    },
  ) {}

  get connected(): { readonly name: string; readonly simulation: boolean } | null {
    return this.rig === null ? null : { name: this.rig.name, simulation: this.rig.simulation };
  }

  get capabilitiesNow(): RigCapabilities | null {
    return this.capabilities_;
  }

  /**
   * Connects, asks the rig what it is, and writes the record.
   *
   * The previous record is read *before* this one is written, so the drift compares this connect
   * against the last one rather than against itself.
   */
  async connect(): Promise<RigConnectReport> {
    await this.disconnect();
    const opened = await this.options.open();
    if (!opened.ok) {
      return {
        ok: false,
        refusal: opened.refusal,
        record: null,
        previous: null,
        drift: [],
        capabilities: null,
        startDistribution: null,
        storageFreeGb: null,
      };
    }
    const rig = opened.value;
    const answer = await rig.connect();
    if (!answer.ok) {
      await rig.close().catch(() => undefined);
      return {
        ok: false,
        refusal: answer.refusal,
        record: null,
        previous: null,
        drift: [],
        capabilities: null,
        startDistribution: null,
        storageFreeGb: null,
      };
    }
    this.rig = rig;
    this.capabilities_ = answer.value.capabilities;
    this.device = answer.value.device;
    /**
     * The loop is asked what period it kept, which it can only answer after it has kept one.
     *
     * A rig that has just started has timed nothing, and a record taken in that first instant says
     * `unknown` about the one fact a take depends on. So the loop is given two of its own periods
     * to measure itself, and the record is taken from that answer rather than from the first.
     */
    const measured = await this.measuredDevice(rig);
    if (measured !== null) this.device = measured;
    const now = this.options.now?.() ?? new Date();
    const record = await collectRig({
      attemptId: null,
      python: process.env['KEPLER_RIG_PYTHON'] ?? null,
      // The device as the rig described it after its loop had measured itself, which is the
      // measurement the record is for; the connect answer is only what was true in its first instant.
      ...(this.device === null ? {} : { device: this.device }),
      kind: rig.simulation ? 'simulated' : 'device',
      now,
    });
    const previous = await lastRigFor(this.options.userData, record.rigId);
    await writeConnectRig(this.options.userData, record);
    return {
      ok: true,
      refusal: null,
      record,
      previous: previous === null ? null : upgradeRig(previous),
      drift: compareRigs(previous, record, { left: 'the last time', right: 'now' }).differences,
      capabilities: answer.value.capabilities,
      // A driver written before this call exists answers nothing rather than throwing: the gate then
      // reads grey with its sentence, which is the honest state for a rig that cannot say.
      startDistribution:
        typeof rig.startDistribution === 'function'
          ? await rig
              .startDistribution()
              .then((read) => (read.ok ? read.value : null))
              .catch(() => null)
          : null,
      storageFreeGb: freeGb(this.options.userData),
    };
  }

  /**
   * The device facts after the loop has had a moment to measure itself.
   *
   * The wait is the rig's own period rather than a guess about how fast python is: a state call
   * costs one round trip, and a second one after it reads a loop that has stepped twice.
   */
  private async measuredDevice(rig: Rig): Promise<RigDevice | null> {
    let device: RigDevice | null = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const answer = await rig.record();
      if (!answer.ok) return device;
      device = answer.value;
      // A period and a tail are both needed: a rig that has timed three ticks can report a median
      // and cannot report a p99, and a cell reading `tail not measured` on a healthy rig is noise.
      if (device.controlLoopPeriodMs !== null && device.controlLoopTailMs !== null) return device;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    return device;
  }

  /**
   * The record for one attempt, taken from the rig that is connected now.
   *
   * With no rig connected this still writes a record: the host facts, the simulator named as the
   * kind, and every device row null with the sentence that explains it. A launch on a machine with
   * no arm is a launch on a simulated rig, and the record should say exactly that rather than
   * nothing at all.
   */
  async record(attemptId: string): Promise<RigRecord> {
    const now = this.options.now?.() ?? new Date();
    let device = this.device;
    if (this.rig !== null) {
      const fresh = await this.rig.record();
      if (fresh.ok) device = fresh.value;
    }
    const record = await collectRig({
      attemptId,
      python: process.env['KEPLER_RIG_PYTHON'] ?? null,
      ...(device === null ? {} : { device }),
      kind: this.rig !== null && !this.rig.simulation ? 'device' : 'simulated',
      now,
    });
    await writeRig(this.options.userData, record);
    return record;
  }

  async state(): Promise<RigAnswer<RigState>> {
    if (this.rig === null) return { ok: false, refusal: 'no rig is connected' };
    return this.rig.state();
  }

  async act(joints: readonly number[]): Promise<RigAnswer<{ readonly joints: readonly number[] }>> {
    if (this.rig === null) return { ok: false, refusal: 'no rig is connected' };
    return this.rig.act({ joints });
  }

  async reset(pose?: readonly number[]): Promise<RigAnswer<RigReset>> {
    if (this.rig === null) return { ok: false, refusal: 'no rig is connected' };
    return this.rig.reset(pose);
  }

  async capture(dir: string, frames: number): Promise<RigAnswer<RigCapture>> {
    if (this.rig === null) return { ok: false, refusal: 'no rig is connected' };
    return this.rig.capture(dir, frames);
  }

  /**
   * Where this rig's live frames go.
   *
   * The rig writes them and the window reads them by path, so the frames never cross the bridge as
   * bytes: a take at ten hertz would spend the whole channel moving pixels the file system can hand
   * over through the media protocol instead. One folder per rig, created on first ask.
   */
  framesDirectory(): string {
    const folder = path.join(this.options.userData, 'rig-frames');
    if (!existsSync(folder)) mkdirSync(folder, { recursive: true });
    return folder;
  }

  async frame(dir: string): Promise<RigAnswer<RigFrameRef>> {
    if (this.rig === null) return { ok: false, refusal: 'no rig is connected' };
    return this.rig.frame(dir);
  }

  async disconnect(): Promise<void> {
    const rig = this.rig;
    this.rig = null;
    this.capabilities_ = null;
    this.device = null;
    if (rig !== null) await rig.close().catch(() => undefined);
  }
}
