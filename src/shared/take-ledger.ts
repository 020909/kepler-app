/**
 * The ledger: what a dataset's takes add up to, and why the ones that did not hold were kept.
 *
 * The take table is a row per episode with a stall and a judgement on it; the ledger is the sum of
 * those rows in the order a person asks the question — how many were started, how many held, how
 * many were rejected and for what, and how many stalled. The specification prints it as
 * `50 started · 41 kept · 9 rejected · 2 stalls`, and every one of those numbers is counted from
 * the rows rather than described.
 *
 * **Started counts the takes this dataset holds.** A recording the recorder abandoned before it was
 * written leaves no row anywhere, so a ledger that claimed to count those would be inventing a
 * number. The row says which fact it counts, and a dataset whose takes nobody has judged says so
 * instead of reporting a kept rate of one.
 *
 * **A rejected take is a row with a reason, never an absence.** A verdict of `fail` carries a code
 * from the closed list, so the ledger prints the codes and their counts: `4 camera-stall · 3
 * grasp-slipped`. An episode nobody judged is `unjudged` and is not folded into either side.
 */
import type { TakeRow } from './takes.ts';

/** A take's judgement, as the folder's own ledger holds it. */
export interface LedgerTake {
  readonly take: number;
  /** `pass`, `fail`, `warn`, `unknown`, or `none` when nobody has judged it. */
  readonly verdict: string;
  /** The closed-list code behind a `fail`, when one was recorded. */
  readonly reason: string | null;
  readonly stalled: boolean | null;
}

export interface TakeLedgerCounts {
  /** The takes this dataset holds. A recording abandoned before it was written leaves no row. */
  readonly started: number;
  readonly kept: number;
  readonly rejected: number;
  readonly unjudged: number;
  readonly stalls: number;
}

/** One closed-list code and how many takes carry it, most frequent first. */
export interface LedgerReason {
  readonly reason: string;
  readonly count: number;
}

/**
 * The counts, from the rows themselves.
 *
 * A `warn` is a take a person kept with a caveat, so it sits on the kept side and the caveat stays
 * visible on its own row; `unknown` and `none` are takes nobody has decided, which is a third
 * number rather than a quiet zero.
 */
export function countsOf(takes: readonly LedgerTake[]): TakeLedgerCounts {
  let kept = 0;
  let rejected = 0;
  let unjudged = 0;
  let stalls = 0;
  for (const take of takes) {
    if (take.verdict === 'fail') rejected += 1;
    else if (take.verdict === 'pass' || take.verdict === 'warn') kept += 1;
    else unjudged += 1;
    if (take.stalled === true) stalls += 1;
  }
  return { started: takes.length, kept, rejected, unjudged, stalls };
}

/**
 * `50 takes · 41 kept · 9 rejected · 2 stalls`, with the unjudged count only when there is one.
 *
 * The word is `takes` rather than `started` because that is the fact the rows prove: the dataset
 * counts what it holds. The specification's `started` is printed when a caller knows the recording
 * side attempted more, which this build cannot see from a dataset alone.
 */
export function ledgerLine(counts: TakeLedgerCounts): string {
  const parts = [`${counts.started} takes`, `${counts.kept} kept`, `${counts.rejected} rejected`];
  if (counts.unjudged > 0) parts.push(`${counts.unjudged} unjudged`);
  parts.push(`${counts.stalls} stall${counts.stalls === 1 ? '' : 's'}`);
  return parts.join(' \u00b7 ');
}

/** The refusal codes behind the rejected takes: `4 camera-stall · 3 grasp-slipped`. */
export function reasonsOf(takes: readonly LedgerTake[]): LedgerReason[] {
  const counts = new Map<string, number>();
  for (const take of takes) {
    if (take.verdict !== 'fail') continue;
    const code = take.reason ?? 'no reason recorded';
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((left, right) => right.count - left.count || left.reason.localeCompare(right.reason));
}

export function reasonLine(reasons: readonly LedgerReason[]): string {
  if (reasons.length === 0) return 'no take is rejected';
  return reasons.map((entry) => `${entry.count} ${entry.reason}`).join(' \u00b7 ');
}

/** The judgement on a take, in the words the wall's ledger column prints. */
export function judgementOf(take: LedgerTake): string {
  if (take.verdict === 'fail') return `rejected \u00b7 ${take.reason ?? 'no reason recorded'}`;
  if (take.verdict === 'pass') return 'kept';
  if (take.verdict === 'warn') return `kept with a caveat${take.reason === null ? '' : ` \u00b7 ${take.reason}`}`;
  return 'unjudged';
}

export interface CadenceReading {
  /** The channel the reading is about: a video key, or `observation.state` when there is no video. */
  readonly channel: string;
  /** The rate the dataset declares. */
  readonly declared: number;
  /** The slowest and fastest rate the takes actually recorded, or null when no take carries both. */
  readonly slowest: number | null;
  readonly fastest: number | null;
  /** How many takes carried a rate to measure. */
  readonly measured: number;
}

/**
 * The measured rate of each channel, against the rate the dataset declares.
 *
 * A take states its frames and its seconds, so each one's own rate is arithmetic rather than a
 * sample: a take with no seconds or no frames is left out and counted in `measured`, because a
 * division by zero is not a cadence reading.
 */
export function cadenceOf(
  rows: readonly Pick<TakeRow, 'frames' | 'seconds'>[],
  channels: readonly string[],
  declared: number,
): CadenceReading[] {
  const rates: number[] = [];
  for (const row of rows) {
    if (!(row.seconds > 0) || !(row.frames > 0)) continue;
    rates.push(row.frames / row.seconds);
  }
  const slowest = rates.length === 0 ? null : Math.min(...rates);
  const fastest = rates.length === 0 ? null : Math.max(...rates);
  const names = channels.length === 0 ? ['observation.state'] : channels;
  return names.map((channel) => ({ channel, declared, slowest, fastest, measured: rates.length }));
}

/** `observation.images.wrist · declared 10 fps · measured 9.8-10.0 over 50 takes`. */
export function cadenceLine(reading: CadenceReading): string {
  const declared = `declared ${reading.declared} fps`;
  if (reading.slowest === null || reading.fastest === null) {
    return `${reading.channel} \u00b7 ${declared} \u00b7 no take states enough to measure it`;
  }
  const spread =
    Math.abs(reading.fastest - reading.slowest) < 0.05
      ? `${reading.slowest.toFixed(1)} fps`
      : `${reading.slowest.toFixed(1)}-${reading.fastest.toFixed(1)} fps`;
  return `${reading.channel} \u00b7 ${declared} \u00b7 measured ${spread} over ${reading.measured} take${reading.measured === 1 ? '' : 's'}`;
}

/** Why a ledger is empty, when the absence is the honest answer. */
export function ledgerAbsence(absence: string | null, counts: TakeLedgerCounts): string | null {
  if (absence !== null) return absence;
  if (counts.started === 0) return 'this dataset holds no takes, so there is nothing to count';
  return null;
}
