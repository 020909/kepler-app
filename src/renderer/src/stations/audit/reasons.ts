import {
  CLAIM_REASON_SENTENCES,
  isClaimVerdictReason,
  isVerdictReason,
  type Verdict,
  type VerdictReason,
  type VerdictTarget,
} from '../../../../shared/verdict';

/**
 * The reason list, as a person reads it.
 *
 * The vocabulary is closed and lives in `src/shared/verdict.ts`: six codes, and
 * no seventh invented at the moment somebody wants to write a sentence. What
 * belongs here is only the reading — a code is a key for the record, and the list
 * a person picks from has to say what the code means in words they would use.
 *
 * Every one of the six is a way a recording can be wrong, so `V` records a
 * failure. A reason that means "this is fine" is a different gesture, and the
 * product does not have it yet; inventing one here would put a verdict in the
 * record that no beat asked for.
 */
export const REASON_SENTENCES: Readonly<Record<VerdictReason, string>> = {
  'grasp-slipped': 'the grasp slips and the object drops',
  'camera-stall': 'the camera stalls and the frame repeats',
  'joint-lag': 'the joints lag behind the commanded pose',
  'state-duplicated': 'the same state appears twice',
  'cut-short': 'the episode ends before the task does',
  'task-mismatch': 'the clip does not match the task it is labelled with',
  'low-quality': 'the quality check flagged it: idle, a frozen joint, jerky or clipped motion',
};

export function sentenceFor(reason: VerdictReason): string {
  return REASON_SENTENCES[reason];
}

/** The verdict that currently stands for a target, or null when nobody has judged it. */
export function currentFor(verdicts: readonly Verdict[], target: VerdictTarget): Verdict | null {
  let current: Verdict | null = null;
  for (const verdict of verdicts) {
    if (verdict.target.kind === target.kind && verdict.target.id === target.id) {
      current = verdict;
    }
  }
  return current;
}

/** What the row is marked from: the current judgement of each episode. */
export function judgedEpisodes(verdicts: readonly Verdict[]): ReadonlyMap<number, Verdict> {
  const current = new Map<number, Verdict>();
  for (const verdict of verdicts) {
    if (verdict.target.kind === 'episode') {
      current.set(verdict.target.id, verdict);
    }
  }
  return current;
}

/** One reason in a person's words: a claim's reasons read differently from an episode's. */
export function reasonSentence(verdict: Verdict): string {
  if (verdict.target.kind === 'claim') {
    return isClaimVerdictReason(verdict.reason) ? CLAIM_REASON_SENTENCES[verdict.reason] : String(verdict.reason);
  }
  return isVerdictReason(verdict.reason) ? sentenceFor(verdict.reason) : String(verdict.reason);
}

/** The judgement in the words a person reads, for the row's mark and its title. */
export function judgementLine(verdict: Verdict): string {
  return `${verdict.value} \u00b7 ${reasonSentence(verdict)} \u00b7 ${verdict.actor}`;
}
