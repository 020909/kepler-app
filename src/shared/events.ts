/**
 * Event alignment and the divergence ledger (spec 2.14).
 *
 * Two artefacts of the same task — a candidate run and a baseline, two trials of one policy, a
 * recording and a replay — are compared the way a person compares them with their eyes: **by what
 * happened, not by the clock.** Stepping two episodes by time says nothing when one is eight seconds
 * and the other is eleven; stepping them by event says where they parted.
 *
 * So the alignment is a dynamic time warp over event sequences, and every ledger row is measured
 * against the pairing's own residual rather than against a hand-picked threshold: the question a row
 * answers is "did this joint leave the range these two runs agree on", and the range is whatever
 * their own paired frames say it is. Three sigma by default, because a threshold nobody derived is a
 * threshold that gets tuned until the picture looks right.
 *
 * The ledger never exceeds nine rows. A person reading ten rows reads none of them.
 */

/** One artefact: per-frame joint readings, at the dataset's own rate. */
export interface Artefact {
  readonly label: string;
  readonly jointNames: readonly string[];
  /** Frame rate the frames were recorded at, so an event index can name a time when it must. */
  readonly fps: number;
  /** One row per frame, one value per joint. */
  readonly frames: readonly (readonly number[])[];
}

export interface EventPoint {
  /** The frame it happened on. */
  readonly frame: number;
  /** The summed absolute joint velocity around this frame, which is what made it an event. */
  readonly energy: number;
  /** Which joint moved most here, when the caller wants to name it. */
  readonly joint: string | null;
}

/** The summed absolute joint speed at each frame, which is the energy an event peaks on. */
export function energiesOf(artefact: Artefact): number[] {
  const frames = artefact.frames;
  const speeds: number[] = [];
  for (let at = 1; at < frames.length; at += 1) {
    let total = 0;
    for (let joint = 0; joint < artefact.jointNames.length; joint += 1) {
      total += Math.abs((frames[at]![joint] ?? 0) - (frames[at - 1]![joint] ?? 0));
    }
    speeds.push(total);
  }
  return speeds;
}

/** The mean plus one standard deviation of the energies it is given: one rule, one number. */
export function thresholdOf(energies: readonly number[]): number {
  const all = energies.flat();
  if (all.length === 0) return 0;
  const mean = all.reduce((sum, one) => sum + one, 0) / all.length;
  const variance = all.reduce((sum, one) => sum + (one - mean) ** 2, 0) / all.length;
  return mean + Math.sqrt(variance);
}

/**
 * The events in an artefact: the frames where the summed joint speed peaks above the threshold, plus
 * the first and last frame.
 *
 * The threshold is passed in when two artefacts are being compared, because segmenting each on its
 * own terms gives the two event lists different questions to answer — a spike in one raises its own
 * threshold, drops its neighbouring events, and the warp is then pairing a busy list against a sparse
 * one. `segmentPair` derives one threshold from both and is what the ledger uses.
 */
export function segment(artefact: Artefact, threshold: number = thresholdOf(energiesOf(artefact))): EventPoint[] {
  const frames = artefact.frames;
  if (frames.length === 0) return [];
  const speeds = energiesOf(artefact);
  const events: EventPoint[] = [{ frame: 0, energy: 0, joint: null }];
  for (let at = 1; at < speeds.length - 1; at += 1) {
    const speed = speeds[at]!;
    // A local maximum above the threshold is a moment something happened.
    if (speed < threshold) continue;
    if (speed < speeds[at - 1]! || speed < speeds[at + 1]!) continue;
    let busiest = 0;
    let busiestValue = 0;
    for (let joint = 0; joint < artefact.jointNames.length; joint += 1) {
      const delta = Math.abs((frames[at]![joint] ?? 0) - (frames[at - 1]![joint] ?? 0));
      if (delta > busiestValue) {
        busiestValue = delta;
        busiest = joint;
      }
    }
    events.push({ frame: at, energy: speed, joint: artefact.jointNames[busiest] ?? null });
  }
  const last = frames.length - 1;
  if (events[events.length - 1]?.frame !== last) events.push({ frame: last, energy: 0, joint: null });
  return events;
}

/** Both artefacts segmented on one threshold derived from both, which is what makes a warp fair. */
export function segmentPair(left: Artefact, right: Artefact): {
  readonly left: EventPoint[];
  readonly right: EventPoint[];
  readonly threshold: number;
} {
  const threshold = thresholdOf([...energiesOf(left), ...energiesOf(right)]);
  return { left: segment(left, threshold), right: segment(right, threshold), threshold };
}

/** A pairing between two artefacts' events. */
export interface EventPair {
  readonly left: EventPoint;
  readonly right: EventPoint;
  /** How far apart the two frames were on their own clocks, in frames. */
  readonly skew: number;
}

export interface Alignment {
  readonly pairs: readonly EventPair[];
  /** Events one side has that the other does not, in the order they appear. */
  readonly leftOnly: readonly EventPoint[];
  readonly rightOnly: readonly EventPoint[];
  /** The mean absolute frame skew across the pairs, which is how far the clocks drifted. */
  readonly meanSkew: number;
}

/**
 * The warp: a smallest-cost path through the two event sequences, where the cost of pairing two
 * events is the difference in their energies and the cost of leaving one unpaired is the gap to its
 * neighbour. This is the same recurrence dynamic time warping uses, over events instead of samples.
 */
export function alignEvents(left: readonly EventPoint[], right: readonly EventPoint[]): Alignment {
  if (left.length === 0 || right.length === 0) {
    return { pairs: [], leftOnly: [...left], rightOnly: [...right], meanSkew: 0 };
  }
  const rows = left.length;
  const columns = right.length;
  const cost: number[][] = Array.from({ length: rows + 1 }, () => Array<number>(columns + 1).fill(Number.POSITIVE_INFINITY));
  cost[0]![0] = 0;
  const step = (a: number, b: number): number => Math.abs(left[a]!.energy - right[b]!.energy);
  const skip = 0.5;
  for (let a = 1; a <= rows; a += 1) {
    for (let b = 1; b <= columns; b += 1) {
      cost[a]![b] =
        Math.min(cost[a - 1]![b - 1]! + step(a - 1, b - 1), cost[a - 1]![b]! + skip, cost[a]![b - 1]! + skip);
    }
  }
  const pairs: EventPair[] = [];
  const leftOnly: EventPoint[] = [];
  const rightOnly: EventPoint[] = [];
  let a = rows;
  let b = columns;
  while (a > 0 && b > 0) {
    const diagonal = cost[a - 1]![b - 1]!;
    const up = cost[a - 1]![b]!;
    const leftStep = cost[a]![b - 1]!;
    const here = cost[a]![b]!;
    if (Math.abs(here - (diagonal + step(a - 1, b - 1))) < 1e-9) {
      pairs.push({ left: left[a - 1]!, right: right[b - 1]!, skew: right[b - 1]!.frame - left[a - 1]!.frame });
      a -= 1;
      b -= 1;
    } else if (Math.abs(here - (up + skip)) < 1e-9) {
      leftOnly.push(left[a - 1]!);
      a -= 1;
    } else {
      rightOnly.push(right[b - 1]!);
      b -= 1;
    }
    void leftStep;
  }
  while (a > 0) {
    leftOnly.push(left[a - 1]!);
    a -= 1;
  }
  while (b > 0) {
    rightOnly.push(right[b - 1]!);
    b -= 1;
  }
  pairs.reverse();
  leftOnly.reverse();
  rightOnly.reverse();
  const meanSkew = pairs.length === 0 ? 0 : pairs.reduce((sum, pair) => sum + Math.abs(pair.skew), 0) / pairs.length;
  return { pairs, leftOnly, rightOnly, meanSkew };
}

/** One line of the ledger: a joint that left the range the pairing agrees on. */
export interface LedgerRow {
  readonly joint: string;
  /** How far out it went, in the artefact's own units. */
  readonly delta: number;
  /** The event the departure was measured at, named from the left artefact. */
  readonly at: string;
  /** The frame the departure was measured on. */
  readonly frame: number;
}

/** Where a ledger starts speaking: three sigma of the pairing's own residual. */
export const SIGMA = 3;
/** The most rows the ledger will ever print. */
export const LEDGER_ROWS = 9;

/**
 * The pairing's own residual, per joint: the spread of the two artefacts' differences over the whole
 * window they overlap in, after the warp has put them on one index.
 *
 * Measuring it at the paired events alone would be a sample of a handful of frames pretending to be
 * the pair's noise floor — and the events are exactly the frames where the two runs are most likely to
 * differ, so the estimate would be biased upward by the thing it is supposed to judge. The rest of the
 * window is what "how much do these two runs agree" actually means.
 */
export function residualSigma(alignment: Alignment, left: Artefact, right: Artefact): number[] {
  const residuals = left.jointNames.map(() => [] as number[]);
  if (alignment.pairs.length === 0) return residuals.map(() => 0);
  /**
   * The warp as a lookup: for a left frame between two paired events, the right frame it corresponds
   * to is interpolated between the same two pairs. Before the first pair and after the last, the
   * window has no correspondence and is not measured.
   */
  const frameFor = (frame: number): number | null => {
    for (let at = 0; at < alignment.pairs.length - 1; at += 1) {
      const here = alignment.pairs[at]!;
      const next = alignment.pairs[at + 1]!;
      if (frame < here.left.frame || frame > next.left.frame) continue;
      const span = next.left.frame - here.left.frame;
      if (span <= 0) return here.right.frame;
      const ratio = (frame - here.left.frame) / span;
      return Math.round(here.right.frame + ratio * (next.right.frame - here.right.frame));
    }
    return null;
  };
  const first = alignment.pairs[0]!.left.frame;
  const last = alignment.pairs[alignment.pairs.length - 1]!.left.frame;
  for (let frame = first; frame <= last; frame += 1) {
    const other = frameFor(frame);
    if (other === null) continue;
    const before = left.frames[frame];
    const after = right.frames[Math.max(0, Math.min(right.frames.length - 1, other))];
    if (before === undefined || after === undefined) continue;
    for (let joint = 0; joint < residuals.length; joint += 1) {
      residuals[joint]!.push((after[joint] ?? 0) - (before[joint] ?? 0));
    }
  }
  return residuals.map((values) => {
    if (values.length < 2) return 0;
    const mean = values.reduce((sum, one) => sum + one, 0) / values.length;
    const variance = values.reduce((sum, one) => sum + (one - mean) ** 2, 0) / values.length;
    return Math.sqrt(variance);
  });
}

/**
 * The divergence ledger: the joints that left three sigma of the pair's own residual, the widest
 * first, never more than nine.
 *
 * The gap is measured on every frame the warp can map, not only at the paired events, because the
 * departure a person cares about happens *between* the events — that is what makes it a divergence
 * rather than a different move. The event a row names is the left artefact's nearest event to the
 * frame where the gap was widest, so a reader is pointed at a moment they can step to.
 *
 * A joint with no residual to measure against — one that never moves, or a pairing with too few
 * frames — is not reported. Silence here means "this pairing cannot say", not "nothing moved".
 */
export function ledgerOf(alignment: Alignment, left: Artefact, right: Artefact): LedgerRow[] {
  const sigma = residualSigma(alignment, left, right);
  if (alignment.pairs.length < 2) return [];
  const frameFor = (frame: number): number | null => {
    for (let at = 0; at < alignment.pairs.length - 1; at += 1) {
      const here = alignment.pairs[at]!;
      const next = alignment.pairs[at + 1]!;
      if (frame < here.left.frame || frame > next.left.frame) continue;
      const span = next.left.frame - here.left.frame;
      if (span <= 0) return here.right.frame;
      const ratio = (frame - here.left.frame) / span;
      return Math.round(here.right.frame + ratio * (next.right.frame - here.right.frame));
    }
    return null;
  };
  const worst = left.jointNames.map(() => ({ delta: 0, frame: -1 }));
  const first = alignment.pairs[0]!.left.frame;
  const last = alignment.pairs[alignment.pairs.length - 1]!.left.frame;
  for (let frame = first; frame <= last; frame += 1) {
    const other = frameFor(frame);
    if (other === null) continue;
    const before = left.frames[frame];
    const after = right.frames[Math.max(0, Math.min(right.frames.length - 1, other))];
    if (before === undefined || after === undefined) continue;
    for (let joint = 0; joint < left.jointNames.length; joint += 1) {
      const gap = (after[joint] ?? 0) - (before[joint] ?? 0);
      if (Math.abs(gap) > Math.abs(worst[joint]!.delta)) worst[joint] = { delta: gap, frame };
    }
  }
  const events = segment(left);
  const nearestEvent = (frame: number): string => {
    let best = events[0]!;
    for (const event of events) {
      if (Math.abs(event.frame - frame) < Math.abs(best.frame - frame)) best = event;
    }
    return best.joint === null ? `frame ${best.frame}` : `the ${best.joint} move at frame ${best.frame}`;
  };
  const rows: LedgerRow[] = [];
  left.jointNames.forEach((joint, at) => {
    const found = worst[at]!;
    const limit = SIGMA * (sigma[at] ?? 0);
    if (found.frame < 0 || Math.abs(found.delta) <= limit) return;
    rows.push({ joint, delta: found.delta, at: nearestEvent(found.frame), frame: found.frame });
  });
  return rows.sort((one, other) => Math.abs(other.delta) - Math.abs(one.delta)).slice(0, LEDGER_ROWS);
}

/** `wrist_j1 +0.34 rad at contact`, which is the shape every ledger line takes. */
export function ledgerLine(row: LedgerRow): string {
  const sign = row.delta >= 0 ? '+' : '';
  return `${row.joint} ${sign}${row.delta.toFixed(2)} rad at ${row.at}`;
}

/** The sentence the ledger's footer carries, including when it has nothing to say. */
export function ledgerSentence(rows: readonly LedgerRow[], alignment: Alignment): string {
  if (alignment.pairs.length === 0) return 'nothing paired, so there is no departure to measure';
  if (rows.length === 0) return `${alignment.pairs.length} events paired, and no joint left the ${SIGMA} sigma band`;
  return `${rows.length} ${rows.length === 1 ? 'joint' : 'joints'} left the ${SIGMA} sigma band over ${alignment.pairs.length} paired events`;
}

/** What a caller asks for: the folder that is open and the two episodes to hold as one. */
export interface ArtefactPairRequest {
  readonly root: string;
  readonly episodes: readonly number[];
}

/** One read of the alignment: both artefacts' events, the pairing, and the ledger. */
export interface DivergenceReport {
  readonly left: string;
  readonly right: string;
  readonly leftEvents: readonly EventPoint[];
  readonly rightEvents: readonly EventPoint[];
  readonly pairs: readonly EventPair[];
  readonly leftOnly: number;
  readonly rightOnly: number;
  readonly meanSkew: number;
  readonly rows: readonly LedgerRow[];
  readonly sentence: string;
  /** Why there is no pairing to read, when there is none. */
  readonly refusal: string | null;
}
