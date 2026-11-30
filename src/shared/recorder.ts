/**
 * The recorder: a live session, written down as a take table.
 *
 * Everything else in this build reads data that arrived from somewhere else. This is the input the
 * data engine was missing — a person at an arm, or a scripted plan in a simulator, driving a live
 * session that becomes the same take table the audit, the episode table and the ledger already read.
 * It is not a fourth format and it does not get its own gates.
 *
 * Three things a recorder must not lose, because they are what makes a take judgeable:
 *
 * 1. **The source's own clock.** A frame's `timestamp` is the driver's stamp, in seconds, written
 *    down as it came. The recorder keeps its own receipt time beside each frame (`receivedAt`) and
 *    never writes it into the frame's timestamp: a recorder clock measures the recorder, and a
 *    dataset stamped by a busy writer is a dataset whose cadence, skew and speed are all fiction.
 * 2. **The success field.** A demonstration is assumed good because a human made it, which is
 *    exactly the assumption that produces a bad dataset. Every take says whether the predicate
 *    fired, and `null` — nobody measured one — is a third answer rather than a failure.
 * 3. **The provenance, taken at the session's start.** Which driver, which cameras, which
 *    calibration and which clock, written before the first frame rather than reconstructed after the
 *    last one from whatever the machine says at the end.
 *
 * Two rules about failure:
 *
 * - **A take that stops being recorded is still a take.** A crash or a cancel closes it as
 *   `incomplete` and it is readable. Half a take that loads is the worst outcome, and a take that
 *   vanishes is worse.
 * - **A discarded take is named, never absent.** A session where the operator tried four times and
 *   kept one writes all four and says what the other three were. A dataset that silently drops
 *   failures inflates every rate computed over it, and nothing downstream can ever notice.
 */
import { VERDICT_REASONS } from './verdict.ts';
import type { VerdictReason } from './verdict.ts';

export const RECORDER_VERSION = 1;
export const RECORDER_NAME = 'kepler/record';

/** One frame as a driver hands it over. `timestamp` is the driver's clock, in seconds. */
export interface RecorderFrame {
  readonly timestamp: number;
  readonly observation: readonly number[];
  readonly action: readonly number[];
  /** The environment's own coverage of the task, in its own units. Null when it reports none. */
  readonly reward: number | null;
  /** The success predicate at this instant. Null when the driver has none. */
  readonly success: boolean | null;
}

/** A frame as the recorder holds it: the driver's stamp, and when this recorder received it. */
export interface LandedFrame extends RecorderFrame {
  /**
   * Seconds on the recorder's own clock at the moment the frame arrived. It exists so a dropped or
   * a late frame can be named, and it is never a frame's timestamp.
   */
  readonly receivedAt: number;
}

/** How a take ended. A take that never ended is `incomplete`, and it is still readable. */
export type TakeStatus = 'recording' | 'kept' | 'discarded' | 'incomplete';

/**
 * Why a take was thrown away.
 *
 * `operator-discarded` is the operator's own decision with no defect claimed, which is a fact worth
 * counting on its own: four takes that were all fine and one that was chosen is a different session
 * from three that slipped. The rest are the verdict vocabulary, so a decode of what went wrong in
 * the frames says the same word in the recorder as it does in the ledger.
 */
export type DiscardReason = 'operator-discarded' | VerdictReason;

export const DISCARD_REASONS: readonly DiscardReason[] = ['operator-discarded', ...VERDICT_REASONS];

export function isDiscardReason(value: unknown): value is DiscardReason {
  return typeof value === 'string' && (DISCARD_REASONS as readonly string[]).includes(value);
}

/** What a discarded take was, in the words a row prints. */
export function discardSentence(reason: DiscardReason): string {
  if (reason === 'operator-discarded') return 'the operator discarded it and claimed no defect';
  return `rejected: ${reason.replaceAll('-', ' ')}`;
}

/** One camera as the session recorded it, taken at the start rather than reconstructed at the end. */
export interface CameraProvenance {
  readonly id: string;
  readonly serial: string | null;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  /** When the calibration was measured, never when it was written. Null when none was. */
  readonly calibratedAt: string | null;
  readonly calibrated: boolean;
}

/** The driver behind the session: the simulator now, an arm later, the same six calls. */
export interface DriverProvenance {
  readonly name: string;
  readonly simulation: boolean;
  /** The rig's own identity: the serial when there is one, `sim-<hostname>` for the simulator. */
  readonly rigId: string;
  readonly kind: 'simulated' | 'device';
  /** The clock domain the driver stamps its frames in, in its own words. */
  readonly clock: string;
}

/** Everything a take needs to be traced, written into the dataset's own metadata at session start. */
export interface RecordingProvenance {
  readonly kind: 'recorded';
  readonly recorder: { readonly name: string; readonly version: number };
  /** The session folder's own name, so a take row can be traced to the run that made it. */
  readonly session: string;
  readonly startedAt: string;
  readonly task: string;
  readonly driver: DriverProvenance;
  readonly cameras: readonly CameraProvenance[];
  readonly jointNames: readonly string[];
  /**
   * The rate the driver declares. The dataset's `fps` is this number and never the measured one:
   * the cadence check exists to compare what a corpus declared against what its stamps did, and a
   * declared rate computed from the same stamps would pass itself.
   */
  readonly declaredFps: number;
  /** What the observation and action columns are, in one sentence, including what they are not. */
  readonly state: string;
}

/** One take, as the dataset's metadata carries it. */
export interface RecordedTake {
  readonly index: number;
  readonly status: TakeStatus;
  /** The closed-list code behind a discard, or null when the take was kept or cut short. */
  readonly reason: DiscardReason | null;
  /** Why an `incomplete` take stopped being recorded, in the sentence a person reads. */
  readonly cutShort: string | null;
  readonly task: string;
  readonly frames: number;
  /** The span on the source clock: last stamp minus first. Zero for a take with one frame. */
  readonly seconds: number;
  /** The first and last source stamps verbatim, so the span can be checked rather than trusted. */
  readonly firstStamp: number | null;
  readonly lastStamp: number | null;
  readonly startedAt: string;
  readonly endedAt: string;
  /** True when the success predicate fired at any frame of the take. */
  readonly successFired: boolean;
  /** Whether the driver reported a success predicate at all. Null is not a failure. */
  readonly successReported: boolean;
  /** Frames the sink refused, with the reason. A dropped frame is a number, never a silence. */
  readonly dropped: number;
}

/** A closed take and the frames it holds: what the writer turns into rows. */
export interface ClosedTake {
  readonly row: RecordedTake;
  readonly frames: readonly LandedFrame[];
}

/** Why a frame was not added, in the sentence a person reads. */
export interface FrameRefusal {
  readonly code: 'not-recording' | 'stamp' | 'shape';
  readonly sentence: string;
}

export type FrameAnswer = { readonly ok: true } | { readonly ok: false; readonly refusal: FrameRefusal };

/** A take in flight, before it has a row. */
interface Draft {
  readonly index: number;
  readonly startedAt: string;
  readonly frames: LandedFrame[];
  dropped: number;
}

const CLOSED = new Set<TakeStatus>(['kept', 'discarded', 'incomplete']);

/**
 * The recorder, as a state machine with no IO.
 *
 * The main process journals every frame and writes the table; this class decides what a take is,
 * when a frame is refused, and what a closed take says about itself. Keeping it IO-free is what lets
 * the clock rule be tested against a deliberately slow writer without touching a disk.
 */
export class Recorder {
  readonly provenance: RecordingProvenance;
  private draft: Draft | null = null;
  private closed: ClosedTake[] = [];
  private next = 0;
  private refusal_: string | null = null;
  private readonly now: () => number;

  constructor(provenance: RecordingProvenance, options: { readonly now?: () => number } = {}) {
    this.provenance = provenance;
    this.now = options.now ?? (() => Date.now());
  }

  get recording(): boolean {
    return this.draft !== null;
  }

  /** The take in flight, or null. Its frames are what the journal is already holding. */
  get current(): ClosedTake | null {
    if (this.draft === null) return null;
    return { row: this.rowOf(this.draft, 'recording', null, null), frames: this.draft.frames };
  }

  /** The takes that have ended, in the order they were recorded. */
  get takes(): readonly ClosedTake[] {
    return this.closed;
  }

  /** Why the last call refused, kept for the pane. Never replaces a take's own row. */
  get refusal(): string | null {
    return this.refusal_;
  }

  clearRefusal(): void {
    this.refusal_ = null;
  }

  /** Opens a take. A second start while one is in flight is refused rather than made a second take. */
  start(at: string): { readonly ok: true; readonly index: number } | { readonly ok: false; readonly refusal: string } {
    if (this.draft !== null) {
      const sentence = `take ${this.draft.index} is still being recorded: stop it before starting another`;
      this.refusal_ = sentence;
      return { ok: false, refusal: sentence };
    }
    const index = this.next;
    this.next += 1;
    this.draft = { index, startedAt: at, frames: [], dropped: 0 };
    this.refusal_ = null;
    return { ok: true, index };
  }

  /**
   * One frame, stamped by its source.
   *
   * A stamp that does not move forward is refused and counted rather than reordered or rewritten:
   * a sink that sorted a source clock would be inventing the order a policy is trained on. The same
   * is true of a frame whose observation width disagrees with the first one's — a wider row would
   * make the column mean two things on two rows.
   */
  addFrame(frame: RecorderFrame): FrameAnswer {
    if (this.draft === null) {
      return this.refuse('not-recording', 'no take is being recorded, so this frame belongs to nothing');
    }
    if (!Number.isFinite(frame.timestamp)) {
      this.draft.dropped += 1;
      return this.refuse('stamp', `a frame arrived with no timestamp (${String(frame.timestamp)}), so it cannot be placed in time`);
    }
    const last = this.draft.frames[this.draft.frames.length - 1];
    if (last !== undefined && frame.timestamp < last.timestamp) {
      this.draft.dropped += 1;
      return this.refuse(
        'stamp',
        `a frame arrived stamped ${frame.timestamp.toFixed(4)} s after a frame stamped ${last.timestamp.toFixed(4)} s, so the source clock went backwards and this frame was counted rather than reordered`,
      );
    }
    const first = this.draft.frames[0];
    if (
      first !== undefined &&
      (frame.observation.length !== first.observation.length || frame.action.length !== first.action.length)
    ) {
      this.draft.dropped += 1;
      return this.refuse(
        'shape',
        `a frame holds ${frame.observation.length} joints and ${frame.action.length} actions, and take ${this.draft.index} started at ${first.observation.length} and ${first.action.length}, so this column would mean two things on two rows`,
      );
    }
    this.draft.frames.push({ ...frame, receivedAt: this.now() / 1000 });
    return { ok: true };
  }

  /** Ends the take and keeps it. */
  keep(at: string): ClosedTake | null {
    return this.close('kept', null, null, at);
  }

  /** Ends the take and names it as discarded. A discard is a row, not a deletion. */
  discard(reason: DiscardReason, at: string): ClosedTake | null {
    return this.close('discarded', reason, null, at);
  }

  /**
   * Ends the take because it stopped being recorded: a cancel, a crash, a driver that died.
   *
   * The take is written as `incomplete` with the sentence saying what cut it. The frames it holds
   * are the frames that happened.
   */
  interrupt(why: string, at: string): ClosedTake | null {
    return this.close('incomplete', null, why, at);
  }

  /**
   * Takes a closed take back into the recorder, which is how a session folder is read after a
   * restart: the rows and their frames are the record, and the recorder is rebuilt over them so the
   * next take continues the numbering rather than starting again at zero.
   */
  adopt(take: ClosedTake): void {
    if (this.closed.some((existing) => existing.row.index === take.row.index)) return;
    this.closed.push(take);
    this.next = Math.max(this.next, take.row.index + 1);
  }

  /** The frames of a take, by index, whether it is closed or in flight. */
  framesOf(index: number): readonly LandedFrame[] {
    if (this.draft !== null && this.draft.index === index) return this.draft.frames;
    return this.closed.find((take) => take.row.index === index)?.frames ?? [];
  }

  private refuse(code: FrameRefusal['code'], sentence: string): FrameAnswer {
    this.refusal_ = sentence;
    return { ok: false, refusal: { code, sentence } };
  }

  private close(
    status: TakeStatus,
    reason: DiscardReason | null,
    cutShort: string | null,
    at: string,
  ): ClosedTake | null {
    const draft = this.draft;
    if (draft === null) {
      this.refusal_ = 'no take is being recorded, so there is nothing to close';
      return null;
    }
    this.draft = null;
    const take: ClosedTake = { row: this.rowOf(draft, status, reason, cutShort, at), frames: draft.frames };
    this.closed.push(take);
    return take;
  }

  private rowOf(draft: Draft, status: TakeStatus, reason: DiscardReason | null, cutShort: string | null, endedAt?: string): RecordedTake {
    const first = draft.frames[0] ?? null;
    const last = draft.frames[draft.frames.length - 1] ?? null;
    const seconds = first === null || last === null ? 0 : Math.max(0, last.timestamp - first.timestamp);
    return {
      index: draft.index,
      status,
      reason,
      cutShort,
      task: this.provenance.task,
      frames: draft.frames.length,
      seconds: Number(seconds.toFixed(6)),
      firstStamp: first === null ? null : first.timestamp,
      lastStamp: last === null ? null : last.timestamp,
      startedAt: draft.startedAt,
      endedAt: endedAt ?? this.iso(this.now()),
      successFired: draft.frames.some((frame) => frame.success === true),
      successReported: draft.frames.some((frame) => frame.success !== null),
      dropped: draft.dropped,
    };
  }

  private iso(milliseconds: number): string {
    return new Date(milliseconds).toISOString();
  }
}

/** Rebuilds a recorder from what a session folder already holds, which is what a recovery reads. */
export function recorderFrom(provenance: RecordingProvenance, closed: readonly ClosedTake[], now?: () => number): Recorder {
  const recorder = new Recorder(provenance, now === undefined ? {} : { now });
  for (const take of closed) {
    recorder.adopt(take);
  }
  return recorder;
}

/** What a pane draws about the recorder, computed rather than described. */
export interface RecorderView {
  readonly phase: 'idle' | 'recording';
  readonly session: string;
  readonly task: string;
  readonly take: {
    readonly index: number;
    readonly frames: number;
    readonly seconds: number;
    readonly success: boolean | null;
    readonly dropped: number;
  } | null;
  readonly takes: readonly RecordedTake[];
  /** `take 3 · 47 frames · 1.57 s · success not fired`. */
  readonly line: string;
  /** `4 takes · 1 kept · 3 discarded · 1 incomplete`. */
  readonly totals: string;
  readonly refusal: string | null;
}

/**
 * The take in flight, in the words the pane prints.
 *
 * The duration is the span of the source's own stamps rather than `frames / fps`: a take where the
 * driver missed a third of its frames took the wall time it took, and a duration computed from a
 * frame count would hide exactly the drop the pane exists to show.
 */
export function takeLine(take: {
  readonly index: number;
  readonly frames: number;
  readonly seconds: number;
  readonly success: boolean | null;
  readonly dropped: number;
}): string {
  const parts = [`take ${take.index}`, `${take.frames} ${take.frames === 1 ? 'frame' : 'frames'}`, `${take.seconds.toFixed(2)} s`];
  if (take.success === null) parts.push('success not recorded');
  else if (take.success) parts.push('success fired');
  else parts.push('success not fired');
  if (take.dropped > 0) parts.push(`${take.dropped} dropped`);
  return parts.join(' \u00b7 ');
}

/** `4 takes · 1 kept · 3 discarded · 1 incomplete`, counting only what the session actually closed. */
export function totalsLine(takes: readonly RecordedTake[]): string {
  if (takes.length === 0) return 'no take recorded yet';
  const count = (status: TakeStatus): number => takes.filter((take) => take.status === status).length;
  const parts = [`${takes.length} ${takes.length === 1 ? 'take' : 'takes'}`, `${count('kept')} kept`, `${count('discarded')} discarded`];
  const incomplete = count('incomplete');
  if (incomplete > 0) parts.push(`${incomplete} incomplete`);
  return parts.join(' \u00b7 ');
}

/** The reasons behind the discarded takes, most frequent first: `2 operator-discarded · 1 cut-short`. */
export function discardLine(takes: readonly RecordedTake[]): string {
  const counts = new Map<string, number>();
  for (const take of takes) {
    if (take.status === 'discarded') {
      const code = take.reason ?? 'operator-discarded';
      counts.set(code, (counts.get(code) ?? 0) + 1);
    } else if (take.status === 'incomplete') {
      counts.set('cut-short', (counts.get('cut-short') ?? 0) + 1);
    }
  }
  if (counts.size === 0) return 'nothing was discarded';
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([code, count]) => `${count} ${code}`)
    .join(' \u00b7 ');
}

/** The pane's whole state, from the recorder itself. */
export function viewOf(recorder: Recorder, session: string, includesInFlight: boolean): RecorderView {
  const current = recorder.current;
  const take =
    current === null || !includesInFlight
      ? null
      : {
          index: current.row.index,
          frames: current.row.frames,
          seconds: current.row.seconds,
          success: current.row.frames === 0 ? null : current.row.successFired ? true : current.row.successReported ? false : null,
          dropped: current.row.dropped,
        };
  return {
    phase: recorder.recording ? 'recording' : 'idle',
    session,
    task: recorder.provenance.task,
    take,
    takes: recorder.takes.map((closed) => closed.row),
    line: take === null ? 'no take is being recorded' : takeLine(take),
    totals: totalsLine(recorder.takes.map((closed) => closed.row)),
    refusal: recorder.refusal,
  };
}

/**
 * The take rows a dataset's metadata carries, checked rather than trusted on the way back in.
 *
 * A row that names a status this build does not have is refused by name, because a table with one
 * unreadable row is a table whose counts nobody should believe.
 */
export function recordedTakesFrom(raw: unknown): RecordedTake[] | null {
  if (!Array.isArray(raw)) return null;
  const takes: RecordedTake[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) return null;
    const take = entry as Record<string, unknown>;
    const status = take['status'];
    if (status !== 'kept' && status !== 'discarded' && status !== 'incomplete') return null;
    const reason = take['reason'];
    if (reason !== null && reason !== undefined && !isDiscardReason(reason)) return null;
    const number = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
    takes.push({
      index: number(take['index']),
      status,
      reason: typeof reason === 'string' ? (reason as DiscardReason) : null,
      cutShort: typeof take['cutShort'] === 'string' ? take['cutShort'] : null,
      task: typeof take['task'] === 'string' ? take['task'] : '',
      frames: number(take['frames']),
      seconds: number(take['seconds']),
      firstStamp: typeof take['firstStamp'] === 'number' ? take['firstStamp'] : null,
      lastStamp: typeof take['lastStamp'] === 'number' ? take['lastStamp'] : null,
      startedAt: typeof take['startedAt'] === 'string' ? take['startedAt'] : '',
      endedAt: typeof take['endedAt'] === 'string' ? take['endedAt'] : '',
      successFired: take['successFired'] === true,
      successReported: take['successReported'] === true,
      dropped: number(take['dropped']),
    });
  }
  return takes;
}

/** Whether a closed take is a row the dataset keeps a place for. Every closed take is one. */
export function isClosed(status: TakeStatus): boolean {
  return CLOSED.has(status);
}
