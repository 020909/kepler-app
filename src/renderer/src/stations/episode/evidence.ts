import type { EpisodeOutcomes, OutcomesRead } from '../../../../main/fossil/outcomes.ts';
import type { Iteration } from '../../../../shared/iteration.ts';
import { secondsOf, type EpisodeRow } from './source.ts';

/**
 * The episode the window opens on, and the four facts it states before a click.
 *
 * The table never opens at episode zero: it opens on an episode an evaluation marked failed, and
 * the header says so with the counts behind it, because "episode 88" alone is a position pretending
 * to be a reason. Nothing here invents a cause: an episode with no evaluation on the dataset reads
 * `no outcome for this episode yet`, and a folder with no evaluation orders by the dataset's own
 * index and says that too.
 *
 * The evaluation the evidence comes from is the selected iteration's own when the record can name
 * one, and the newest otherwise — the same rule the rest of the window uses, so the strip and the
 * table cannot disagree about which run they are talking about.
 */
export interface Evidence {
  /** The evaluation the ordering and the counts came from, or null when the folder holds none. */
  readonly evaluation: EpisodeOutcomes | null;
  /** The episodes it marked failed: every rollout on them failed. */
  readonly failed: ReadonlySet<number>;
  /** The other evaluations the folder holds, for "the same episode failed in another run". */
  readonly others: readonly EpisodeOutcomes[];
}

export const NO_EVIDENCE: Evidence = { evaluation: null, failed: new Set(), others: [] };

export function evidenceOf(outcomes: OutcomesRead | null, iteration: Iteration | null): Evidence {
  if (outcomes === null || outcomes.evaluations.length === 0) {
    return NO_EVIDENCE;
  }
  const own =
    iteration === null
      ? []
      : outcomes.evaluations.filter((one) => iteration.evaluations.includes(one.id));
  const chosen = own[own.length - 1] ?? outcomes.evaluations[outcomes.evaluations.length - 1]!;
  const failed = new Set<number>();
  for (const [episode, outcome] of chosen.failed) {
    if (outcome === true) failed.add(episode);
  }
  return {
    evaluation: chosen,
    failed,
    others: outcomes.evaluations.filter((one) => one.id !== chosen.id),
  };
}

/**
 * The evaluation's verdict per episode, as the table's success column: `false` for an episode every
 * rollout failed, `true` for one any rollout succeeded on, and absent for one it never scored.
 *
 * Absent rather than `true`: an episode the evaluation did not run is not an episode that passed.
 */
export function successOf(evidence: Evidence): ReadonlyMap<number, boolean | null> {
  const verdict = new Map<number, boolean | null>();
  for (const [episode, outcome] of evidence.evaluation?.failed ?? []) {
    verdict.set(episode, outcome === null ? null : !outcome);
  }
  return verdict;
}

/** How many failures the evaluation named in total. */
export function failureCount(evidence: Evidence): number {
  return evidence.failed.size;
}

/** `3rd of 41`, the rank of one failure among the failures of the evaluation in view. */
export function failureRank(evidence: Evidence, episode: number): string | null {
  if (!evidence.failed.has(episode)) return null;
  const ordered = [...evidence.failed].sort((left, right) => left - right);
  const place = ordered.indexOf(episode);
  if (place < 0) return null;
  return `${ordinal(place + 1)} of ${ordered.length}`;
}

function ordinal(value: number): string {
  const rest = value % 100;
  if (rest >= 11 && rest <= 13) return `${value}th`;
  switch (value % 10) {
    case 1:
      return `${value}st`;
    case 2:
      return `${value}nd`;
    case 3:
      return `${value}rd`;
    default:
      return `${value}th`;
  }
}

/** The evaluations that also failed this episode, named by the run they were scored in. */
export function alsoFailedIn(evidence: Evidence, episode: number): readonly string[] {
  const runs: string[] = [];
  for (const other of evidence.others) {
    const hit = other.failed.find(([index]) => index === episode);
    if (hit !== undefined && hit[1] === true) runs.push(`run ${other.attemptId}`);
  }
  return runs;
}

/**
 * The four facts the header states, in the order a reader needs them: where this episode is, what
 * the evaluation said, how rare that is among the failures, and whether another run agreed.
 *
 * A fact nobody measured is said as what it is rather than left out, because a header that drops a
 * clause when the data is thin reads as a header that had nothing to say.
 */
export function headerFacts(row: EpisodeRow, rows: readonly EpisodeRow[], fps: number, evidence: Evidence): string {
  const position = rows.findIndex((one) => one.index === row.index);
  const where = `ep ${row.index} of ${rows.length}${position >= 0 ? ` \u00b7 ${ordinal(position + 1)} in this order` : ''}`;
  const length = `${secondsOf(row.length, fps).toFixed(2)}s`;
  const evaluation = evidence.evaluation;
  if (evaluation === null) {
    return `${where} \u00b7 ${length} \u00b7 no evaluation in this folder yet, so nothing has scored this episode`;
  }
  const name = evaluation.file.split('/').slice(-2).join('/');
  if (!evidence.failed.has(row.index)) {
    return `${where} \u00b7 ${length} \u00b7 not a failure in ${name} \u00b7 ${failureCount(evidence)} episodes there failed in every rollout`;
  }
  const rank = failureRank(evidence, row.index) ?? 'one of';
  const others = alsoFailedIn(evidence, row.index);
  const agreement =
    others.length === 0
      ? 'no other evaluation in this folder scored it'
      : `same episode failed in ${others.join(' and ')}`;
  return `${where} \u00b7 failed \u00b7 ${rank} failures in ${name} \u00b7 ${agreement}`;
}
