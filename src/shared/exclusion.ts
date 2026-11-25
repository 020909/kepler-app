/**
 * Excluding an episode from a reference set: the one change to data this product makes.
 *
 * The repair is not a rewrite of the dataset. It is a row in the record that says which
 * episode is out, why, and who said so, and the set a claim was measured over is then the
 * pinned set minus the rows in force. Nothing is destroyed, a row can be reversed by a
 * second row, and the number that follows from a smaller set has to say so — a smaller n
 * that reads like a bigger result is the exact lie this product exists to catch.
 *
 * The reasons are the verdict vocabulary, not a second list. A person who judged a take
 * `fail` for a camera stall and a person who removed it from the set are saying the same
 * thing, and two lists with different words for it would drift apart.
 */
import { VERDICT_REASONS } from './verdict.ts';
import type { VerdictReason } from './verdict.ts';
import type { ReferenceEntry, ReferenceSet } from './pinning.ts';

/** The closed list, shared with the verdict: a recording is wrong in a countable number of ways. */
export type ExclusionReason = VerdictReason;
export const EXCLUSION_REASONS: readonly ExclusionReason[] = VERDICT_REASONS;

export function isExclusionReason(value: unknown): value is ExclusionReason {
  return typeof value === 'string' && (EXCLUSION_REASONS as readonly string[]).includes(value);
}

/** Out, or back in. A restore never deletes the row it reverses. */
export type ExclusionKind = 'exclude' | 'restore';

/** One line in the append-only ledger. The only write this product makes to a dataset. */
export interface ExclusionRow {
  readonly version: 1;
  /** The hash of the row's content, so a row can be cited by something other than its position. */
  readonly id: string;
  /** The set the row is about. An exclusion without its set is a sentence about nothing. */
  readonly setRoot: string;
  readonly episode: number;
  readonly kind: ExclusionKind;
  /** Why the episode is out. On a restore this is the reason it came back, from the same list. */
  readonly reason: ExclusionReason;
  /** Who recorded it. Never inferred from a session. */
  readonly actor: string;
  readonly at: string;
  /** The row a restore reverses. Null on an exclusion. */
  readonly reverses: string | null;
}

/** An episode that is out of the set as it stands, and the row that put it out. */
export interface ExcludedEpisode {
  readonly episode: number;
  readonly reason: ExclusionReason;
  readonly row: string;
  readonly actor: string;
  readonly at: string;
}

/** The set as it stands: what a number measured over these pins was actually measured over. */
export interface ReferenceView {
  readonly setRoot: string;
  readonly datasetRepo: string;
  readonly datasetRevision: string;
  /** How many entries the pin holds, before any exclusion. */
  readonly pinnedCount: number;
  /** The entries still in, in the pinned order. */
  readonly entries: readonly ReferenceEntry[];
  readonly excluded: readonly ExcludedEpisode[];
}

/**
 * The rows, folded in order. A row that has been reversed by a later row is not in force,
 * and an episode can only be in one state at a time, so the fold is a map from episode to
 * the row currently deciding it.
 */
export function viewOfSet(set: ReferenceSet, rows: readonly ExclusionRow[]): ReferenceView {
  const inForce = new Map<number, ExclusionRow>();
  const reversed = new Set<string>();
  for (const row of rows) {
    if (row.setRoot !== set.root) continue;
    if (row.kind === 'restore') {
      if (row.reverses !== null) reversed.add(row.reverses);
      inForce.delete(row.episode);
      continue;
    }
    if (row.kind === 'exclude') inForce.set(row.episode, row);
  }

  const excluded: ExcludedEpisode[] = [];
  for (const row of inForce.values()) {
    if (reversed.has(row.id)) continue;
    excluded.push({ episode: row.episode, reason: row.reason, row: row.id, actor: row.actor, at: row.at });
  }
  excluded.sort((a, b) => a.episode - b.episode);

  const out = new Set(excluded.map((entry) => entry.episode));
  return {
    setRoot: set.root,
    datasetRepo: set.datasetRepo,
    datasetRevision: set.datasetRevision,
    pinnedCount: set.entries.length,
    entries: set.entries.filter((entry) => !out.has(entry.episode)),
    excluded,
  };
}

/**
 * The edges, as conditions rather than as failures.
 *
 * One list serves both jobs: a preview shows every condition with the sentence a person
 * reads before committing, and the first one that is not met is the refusal. Keeping them
 * as one list is what stops the sentence on the card from drifting away from the rule that
 * actually refuses the call.
 */
export type ExclusionConditionCode =
  | 'set-pinned'
  | 'episode-in-set'
  | 'reason-from-list'
  | 'episode-in-state'
  | 'set-keeps-an-episode';

export interface ExclusionCondition {
  readonly code: ExclusionConditionCode;
  /** Written as the requirement, so it reads the same whether or not it is met. */
  readonly sentence: string;
  readonly met: boolean;
}

export interface ExclusionRequest {
  /** The episode to take out or put back. Null when the caller supplied none. */
  readonly episode: number | null;
  readonly kind: ExclusionKind;
  /** The raw reason. Checked against the closed list here rather than by the caller. */
  readonly reason: string | null;
  readonly actor: string | null;
}

const SENTENCES: Record<ExclusionConditionCode, string> = {
  'set-pinned': 'a pinned reference set to repair, so the exclusion names the episodes it applies to',
  'episode-in-set': 'the episode to exclude is in the set it is being excluded from',
  'reason-from-list': 'a reason this product knows: a code from the closed list, never a sentence',
  'episode-in-state': 'the episode is excluded, if it is coming back, or present, if it is going out',
  'set-keeps-an-episode': 'at least one episode survives, because a number over no episodes is not a number',
};

export const exclusionSentence = (code: ExclusionConditionCode): string => SENTENCES[code];

/**
 * Every condition, evaluated. The first unmet one is the refusal a preview shows and the
 * one a perform stops on, because both read this same list.
 */
export function exclusionConditions(
  pinned: ReferenceSet | null,
  rows: readonly ExclusionRow[],
  request: ExclusionRequest,
): ExclusionCondition[] {
  const condition = (code: ExclusionConditionCode, met: boolean): ExclusionCondition => ({
    code,
    sentence: SENTENCES[code],
    met,
  });

  if (pinned === null) {
    return [condition('set-pinned', false), condition('episode-in-set', false), condition('reason-from-list', false), condition('episode-in-state', false)];
  }
  const view = viewOfSet(pinned, rows);
  const inSet = pinned.entries.some((entry) => entry.episode === request.episode);
  const isOut = view.excluded.some((entry) => entry.episode === request.episode);
  const reason = request.reason === null || request.reason.trim() === '' ? null : request.reason;
  const conditions = [
    condition('set-pinned', true),
    condition('episode-in-set', request.episode !== null && inSet),
    condition('reason-from-list', reason !== null && isExclusionReason(reason)),
    condition('episode-in-state', request.kind === 'exclude' ? inSet && !isOut : isOut),
  ];
  if (request.kind === 'exclude') {
    conditions.push(condition('set-keeps-an-episode', !inSet || isOut || view.entries.length > 1));
  }
  return conditions;
}

/**
 * What the exclusions did to the number, in the sentence a claim carries and a card prints.
 * Empty when nothing was excluded: a claim over an untouched set says nothing about one.
 */
export function describeExclusions(excluded: readonly ExcludedEpisode[], pinnedCount: number): string {
  if (excluded.length === 0) return '';
  const counted = `${pinnedCount - excluded.length} of ${pinnedCount} episodes`;
  const reasons = excluded.map((entry) => `#${entry.episode} ${entry.reason}`).join(', ');
  return `${counted}: ${excluded.length === 1 ? '1 episode excluded' : `${excluded.length} episodes excluded`} (${reasons})`;
}
