/**
 * The review queue and the activity feed: who needs to look at what, and what happened while
 * nobody was looking (spec 3.8).
 *
 * Two rules shape everything here.
 *
 * The queue's order is the cost of being wrong, and a cost comes from a field the record actually
 * carries — a claim's own `agrees`, a claim's `missing` pins, a claim's `referenceSetRoot` against
 * the episodes in the folder it names. A row whose cost cannot be placed says so instead of being
 * ranked by a guess, because a queue ordered by invention is worse than an unordered list.
 *
 * `not reviewed` is the sentence the product turns on, so it is never abbreviated and never
 * replaced by a zero. A claim carries a verdict on its own target kind and leaves the queue once it
 * has one, exactly as a judged episode does: the queue is who needs a person, and a decided row is
 * not somebody to see. The feed keeps the judgement, and the queue's own sentence carries the count,
 * so a claim that moved is a record rather than a disappearance.
 */
import type { Claim } from './claim.ts';
import { sameTarget, type Verdict, type VerdictTarget, type VerdictValue } from './verdict.ts';

export type ReviewKind = 'claim' | 'episode';

/** The sentence every row in the queue carries until a person has judged it. */
export const NOT_REVIEWED = 'not reviewed';

/** Why the feed has three kinds and not four. */
export const SIGNATURE_ABSENCE =
  'no bundle is in this stream: this build writes a bundle into a folder it is not later told about, so the stream cannot list one';

/** One evaluation the queue reads, thinned to the fields a row shows. */
export interface ReviewEpisode {
  readonly id: number;
  readonly attemptId: number;
  /** The lab's own percent for this evaluation, or null when the record states none. */
  readonly rate: number | null;
  readonly rollouts: number;
}

export type CostBand = 1 | 2 | 3 | 4;

/**
 * The four bands, most expensive first, each named by what it costs to be wrong about the row.
 *
 * The name is the label a person reads on the row's band; the `why` on each item names the field
 * that put it there, so the order is auditable rather than asserted.
 */
export const COST_BANDS: Readonly<Record<CostBand, string>> = {
  1: 'a written claim the record contradicts',
  2: 'evidence a written claim rests on',
  3: 'a refused claim',
  4: 'nothing written depends on it',
};

export interface ReviewCost {
  readonly band: CostBand;
  /** The sentence naming the record field the band came from. */
  readonly why: string;
}

export interface ReviewItem {
  /** `claim:<id>` or `episode:<id>`, so a row's identity survives a re-read. */
  readonly id: string;
  readonly kind: ReviewKind;
  /** What the row is called: the number a claim carries, or the episode and its lab. */
  readonly name: string;
  /** The second line: where the thing lives. */
  readonly subject: string;
  /** The judgement in force, or null when nobody has judged this row. */
  readonly verdict: VerdictValue | null;
  readonly verdictAbsence: string | null;
  readonly cost: ReviewCost | null;
  /** Why the cost could not be placed. Null when it was. */
  readonly costAbsence: string | null;
  /** When the thing arrived, so two rows in one band still have an order. */
  readonly at: string;
}

export interface ReviewInput {
  readonly claims: readonly Claim[];
  readonly episodes: readonly ReviewEpisode[];
  /** The judgements in force for the folder the queue is about. */
  readonly verdicts: readonly Verdict[];
  /** The folder, or null when none is open. */
  readonly root: string | null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/**
 * `25 Nov 13:58`, from UTC parts, or `time not recorded`.
 *
 * A feed reads like a commit log, so a line needs the minute it happened and not only the day.
 * It is built from parts for the reason `shortDate` is: a log that reads differently on a runner
 * in UTC than on the laptop that wrote it is a log nobody can compare across machines.
 */
export function stampOf(at: string | null): string {
  if (at === null || at === '') return 'time not recorded';
  const parsed = new Date(at);
  if (Number.isNaN(parsed.getTime())) return 'time not recorded';
  const month = MONTHS[parsed.getUTCMonth()] ?? 'unknown';
  const hour = String(parsed.getUTCHours()).padStart(2, '0');
  const minute = String(parsed.getUTCMinutes()).padStart(2, '0');
  return `${parsed.getUTCDate()} ${month} ${hour}:${minute}`;
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

/** The number and its design in one line, or the reason there is no number. */
export function claimName(claim: Claim): string {
  if (claim.number === null) {
    return claim.status === 'incomplete' ? 'no number: this claim was refused' : 'no number recorded';
  }
  const { number } = claim;
  return `${percent(number.rate)} [${percent(number.low)}, ${percent(number.high)}] · ${number.successes} of ${number.trials}`;
}

function shortId(id: string): string {
  return id.replace(/^blake3-/, '').slice(0, 8);
}

/** The verdict in force for one target, or null when nobody has judged it. */
function verdictFor(verdicts: readonly Verdict[], target: VerdictTarget): Verdict | null {
  let newest: Verdict | null = null;
  for (const verdict of verdicts) {
    if (!sameTarget(verdict.target, target)) continue;
    // A superseded row is history: only a row nothing else supersedes is the judgement in force.
    if (verdicts.some((other) => other.supersedes === verdict.id)) continue;
    if (newest === null || verdict.at > newest.at) newest = verdict;
  }
  return newest;
}

/**
 * The newest complete claim that names a folder as its reference set, or null.
 *
 * This is the only join the record supports between a claim and the episodes in a folder: the
 * evidence pin is a hash of the evidence rather than a list of episode ids, so the queue can say
 * that a claim was written over this folder and cannot say which rows of it the number included.
 */
function claimOverRoot(claims: readonly Claim[], root: string): Claim | null {
  let newest: Claim | null = null;
  for (const claim of claims) {
    if (claim.status !== 'complete' || claim.referenceSetRoot !== root) continue;
    if (newest === null || claim.writtenAt > newest.writtenAt) newest = claim;
  }
  return newest;
}

/**
 * What it costs to be wrong about a claim, which a person's judgement can change.
 *
 * The bands come from the record, and one of them comes from a person: a claim somebody judged
 * `fail` is the most expensive row in the queue, because a written claim the record contradicts has
 * already been paid for in somebody's trust. The `why` says which it was.
 */
function costOfClaim(claim: Claim, verdict: Verdict | null): ReviewCost {
  if (verdict !== null && verdict.value === 'fail') {
    return {
      band: 1,
      why: `a person judged this claim ${verdict.reason}, so what it says and what its evidence says have already disagreed in public`,
    };
  }
  if (verdict !== null && verdict.value === 'pass') {
    return {
      band: 4,
      why: `a person judged this claim ${verdict.reason}, and nothing in the record has moved since`,
    };
  }
  if (claim.status === 'incomplete') {
    const missing = claim.missing.length === 0 ? 'no pins' : claim.missing.join(', ');
    return {
      band: 3,
      why: `the ledger refused this claim with ${missing} missing, so it is in the record and is not a result`,
    };
  }
  if (claim.number !== null && !claim.number.agrees) {
    return {
      band: 1,
      why: `the author wrote ${percent(claim.number.reported)} and this build recomputes ${percent(
        claim.number.recomputed,
      )} over the same pinned evidence`,
    };
  }
  return {
    band: 4,
    why: 'this claim pins every one of the seven and nothing in the record contradicts it',
  };
}

function costOfEpisode(claims: readonly Claim[], root: string | null): ReviewCost {
  const claim = root === null ? null : claimOverRoot(claims, root);
  if (claim !== null) {
    return {
      band: 2,
      why: `claim ${shortId(claim.id)} names this folder as its reference set, so its number includes this recording and nobody has judged it`,
    };
  }
  return {
    band: 4,
    why: 'no claim in this folder names the record yet, so nothing written depends on this judgement',
  };
}

/**
 * The queue: every claim, and every episode no person has judged, most expensive first.
 *
 * A judged episode is not in the queue — a queue that kept showing decided rows would teach a
 * person to stop reading it — and it is in the feed, where it belongs.
 */
export function reviewQueue(input: ReviewInput): readonly ReviewItem[] {
  const items: ReviewItem[] = [];

  for (const claim of input.claims) {
    const verdict = verdictFor(input.verdicts, { kind: 'claim', id: claim.id, evidence: null });
    /** A judged claim is decided, so it belongs in the feed rather than in a queue for people. */
    if (verdict !== null) continue;
    items.push({
      id: `claim:${claim.id}`,
      kind: 'claim',
      name: claimName(claim),
      subject: `claim ${shortId(claim.id)} · written ${claim.writtenAt}`,
      verdict: null,
      verdictAbsence: NOT_REVIEWED,
      cost: costOfClaim(claim, verdict),
      costAbsence: null,
      at: claim.writtenAt,
    });
  }

  for (const episode of input.episodes) {
    const verdict = verdictFor(input.verdicts, { kind: 'episode', id: episode.id });
    if (verdict !== null) continue;
    const rate = episode.rate === null ? 'rate not stated' : `${episode.rate.toFixed(1)}%`;
    items.push({
      id: `episode:${episode.id}`,
      kind: 'episode',
      name: `episode ${episode.id} · ${rate} over ${episode.rollouts} rollouts`,
      subject: `from attempt ${episode.attemptId}${input.root === null ? '' : ` · ${input.root}`}`,
      verdict: null,
      verdictAbsence: NOT_REVIEWED,
      cost: costOfEpisode(input.claims, input.root),
      costAbsence: null,
      // A lab evaluation file carries no timestamp, so an episode row has no time of its own.
      // Empty rather than borrowed from a claim: a time nobody recorded would make this list
      // claim an order it never had.
      at: '',
    });
  }

  return items.sort((left, right) => {
    const band = (left.cost?.band ?? 5) - (right.cost?.band ?? 5);
    if (band !== 0) return band;
    // Newest first inside a band, and the rows with no recorded time after the ones with one,
    // so a row that cannot say when it arrived never displaces one that can.
    if (left.at !== right.at) {
      if (left.at === '') return 1;
      if (right.at === '') return -1;
      return left.at < right.at ? 1 : -1;
    }
    return left.id < right.id ? -1 : 1;
  });
}

/**
 * `5 waiting · 1 a written claim the record contradicts · 2 claims judged, in the feed`.
 *
 * The judged count is in the sentence rather than implied, because a claim leaving the queue is only
 * honest if the row it left can be found: a queue that shrank would look like a queue that lost
 * something.
 */
export function queueSentence(items: readonly ReviewItem[], judgedClaims = 0): string {
  const judged = judgedClaims === 0 ? [] : [`${judgedClaims} ${judgedClaims === 1 ? 'claim' : 'claims'} judged, in the feed`];
  if (items.length === 0) {
    return judged.length === 0
      ? 'nothing is waiting: every recording in this folder has a judgement'
      : `nothing is waiting · ${judged.join(' · ')}`;
  }
  const parts: string[] = [`${items.length} waiting`];
  for (const band of [1, 2, 3, 4] as const) {
    const count = items.filter((item) => item.cost?.band === band).length;
    if (count > 0) parts.push(`${count} ${COST_BANDS[band]}`);
  }
  const unplaced = items.filter((item) => item.cost === null).length;
  if (unplaced > 0) parts.push(`${unplaced} with no cost this record can place`);
  return [...parts, ...judged].join(' · ');
}

export type FeedKind = 'attempt' | 'claim' | 'verdict';

/** One line of the feed: a commit log entry, with the interval where there is one. */
export interface FeedEntry {
  readonly id: string;
  readonly kind: FeedKind;
  readonly at: string;
  readonly line: string;
  readonly detail: string | null;
}

/** An attempt, thinned to the fields the feed shows. */
export interface FeedAttempt {
  readonly id: string;
  readonly state: string;
  readonly config: string | null;
  readonly recordedAt: string;
  readonly exitCode: number | null;
}

function attemptLine(attempt: FeedAttempt): string {
  return `attempt ${attempt.id} · ${attempt.state}${attempt.config === null ? '' : ` · ${attempt.config}`}`;
}

function claimLine(claim: Claim): string {
  if (claim.status === 'incomplete') {
    const missing = claim.missing.length === 0 ? 'no pins' : claim.missing.join(', ');
    return `claim refused · ${missing} missing · ${claim.number === null ? 'no number recorded' : claimName(claim)}`;
  }
  return `claim · ${claimName(claim)} · complete`;
}

function verdictLine(verdict: Verdict): string {
  const what = verdict.target.kind === 'claim' ? `claim ${shortId(verdict.target.id)}` : `episode ${verdict.target.id}`;
  return `verdict ${verdict.value} · ${what} · ${verdict.reason} · ${verdict.actor}`;
}

/**
 * The stream: attempts, claims and verdicts, newest first, one line each.
 *
 * A claim's line carries its interval because that is the whole reason to read this instead of a
 * chat channel: `claim · 68.0% [54.0%, 79.0%] · 50 of 74 · complete` says what happened and how
 * sure of it the record is, in the width of a commit subject.
 */
export function activityFeed(input: {
  readonly attempts: readonly FeedAttempt[];
  readonly claims: readonly Claim[];
  readonly verdicts: readonly Verdict[];
  readonly limit?: number;
}): readonly FeedEntry[] {
  const entries: FeedEntry[] = [];

  for (const attempt of input.attempts) {
    entries.push({
      id: `attempt:${attempt.id}`,
      kind: 'attempt',
      at: attempt.recordedAt,
      line: attemptLine(attempt),
      detail: attempt.exitCode === null ? 'no exit code was recorded' : `left with exit code ${attempt.exitCode}`,
    });
  }

  for (const claim of input.claims) {
    entries.push({
      id: `claim:${claim.id}`,
      kind: 'claim',
      at: claim.writtenAt,
      line: claimLine(claim),
      detail: claim.incompleteReason,
    });
  }

  for (const verdict of input.verdicts) {
    entries.push({
      id: `verdict:${verdict.id}`,
      kind: 'verdict',
      at: verdict.at,
      line: verdictLine(verdict),
      detail: verdict.supersedes === null ? null : `supersedes ${verdict.supersedes}`,
    });
  }

  return entries
    .sort((left, right) => {
      if (left.at !== right.at) return left.at < right.at ? 1 : -1;
      return left.id < right.id ? -1 : 1;
    })
    .slice(0, input.limit ?? 40);
}
