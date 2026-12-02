/**
 * The runtime findings, placed on the run's own timeline.
 *
 * The decision that something is a lie belongs to the invariants (`checkRuntime`, K4); this module
 * only answers *when* it happened, so a person can land the playhead on the frame instead of
 * scrolling a log. That is deliberately the whole of its job: it does not re-decide a threshold and
 * it does not paraphrase a sentence, because a surface that computes its own verdict is a second
 * opinion nobody asked for.
 *
 * A finding carries its instant in the sentence the check wrote (`at t=0.412 s`). Reading it from
 * there keeps one source for the number: the tick a person sees beside the playhead is the same tick
 * the finding named, matched to the nearest frame the run kept. A finding that names no instant is
 * about the whole run — a stream-wide threshold, a solver flag — and it says so rather than
 * pretending to point at frame zero.
 */
import type { RuntimeTrace } from '../../../../shared/invariants/runtime.ts';
import type { InvariantFinding } from '../../../../shared/invariants/types.ts';

/** An instant named in a finding's sentence, in seconds. */
const NAMED_TICK = /t=(-?\d+(?:\.\d+)?) s/;

/** One finding, placed: the instant it names and the kept frame nearest to it. */
export interface RuntimeLieRow {
  /** Stable within one run: the code and the subject. */
  readonly id: string;
  readonly finding: InvariantFinding;
  /** The instant the finding's own sentence named, or null when it names the whole run. */
  readonly tick: number | null;
  /** The index of the kept frame nearest that instant; -1 when the finding is about the whole run. */
  readonly frame: number;
}

/** The playhead: which kept frame is selected, and the instant that frame carries. */
export interface Playhead {
  readonly index: number;
  readonly t: number | null;
}

/** The instant a finding names, in seconds, or null when it names none. */
export function tickOf(sentence: string): number | null {
  const match = NAMED_TICK.exec(sentence);
  if (match === null) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

/** The kept frame nearest an instant, by the timestamps the run itself recorded. */
export function frameIndexAt(trace: RuntimeTrace | null, tick: number): number {
  if (trace === null || trace.frames.length === 0) return -1;
  let best = 0;
  let distance = Number.POSITIVE_INFINITY;
  trace.frames.forEach((frame, index) => {
    const next = Math.abs(frame.t - tick);
    if (next < distance) {
      distance = next;
      best = index;
    }
  });
  return best;
}

/** The playhead for a frame index, clamped into the run. */
export function playheadAt(trace: RuntimeTrace | null, index: number): Playhead {
  if (trace === null || trace.frames.length === 0) return { index: -1, t: null };
  const clamped = Math.min(Math.max(0, Math.round(index)), trace.frames.length - 1);
  return { index: clamped, t: trace.frames[clamped]?.t ?? null };
}

/** Every finding, in the order the gate produced them, each placed on the trace. */
export function runtimeLies(trace: RuntimeTrace | null, findings: readonly InvariantFinding[]): readonly RuntimeLieRow[] {
  return findings.map((finding) => {
    const tick = tickOf(finding.sentence);
    return {
      id: `${finding.code}:${finding.subject}`,
      finding,
      tick,
      frame: tick === null ? -1 : frameIndexAt(trace, tick),
    };
  });
}

/** `412 ms`, from a second count, so a tick reads the same at any width. */
export function tickLabel(tick: number | null): string {
  if (tick === null) return 'whole run';
  return `${Math.round(tick * 1000)} ms`;
}
