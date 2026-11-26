/**
 * The bisect (spec 2.16): one protocol across the members that bracket a change, with the pairing
 * verified at each one, and the first member where the outcome flipped.
 *
 * The manual version of this is rerunning evaluations and eyeballing them, and the reason it cannot
 * be trusted is in one sentence: **the pairing breaks silently.** Two evaluations can agree on 97
 * per cent and disagree about which 97, because one scored 40 episodes where the other scored 56, or
 * because a re-scored evaluation dropped an episode whose video was missing. Nothing in a success
 * rate notices. So a member's episode sequence is checked against the pinned sequence before any
 * flip is counted, and a broken pairing refuses the bisect rather than reporting a difference in
 * behaviour that is really a difference in what was measured.
 *
 * An episode with no recorded outcome is `null` and never a failure or a flip: a difference between
 * "we did not look" and "it did not work" is the whole reason this type is not a boolean.
 */

/** One member's outcome on one episode, from the outcomes its own file recorded. */
export interface BisectOutcome {
  readonly episode: number;
  /** True when the episode succeeded, null when no rollout recorded an outcome on it. */
  readonly success: boolean | null;
  /** How many rollouts the member ran on this episode, which is the tick count a row prints. */
  readonly rollouts: number;
}

export interface BisectMember {
  /** What the member is called: a revision, a checkpoint, a serving setting. */
  readonly label: string;
  /** The evaluation this member's outcomes were read from. */
  readonly file: string;
  readonly episodes: readonly BisectOutcome[];
}

/**
 * What a caller asks for: the members in the order they happened, and the root their files are
 * relative to.
 *
 * The root is not optional decoration: a record stores an evaluation's path relative to the folder
 * it was read from, so a reader without the root opens the relative string against whatever the
 * process happens to be sitting in and reports an honest-looking absence for a file that is there.
 */
export interface BisectRequest {
  readonly members: readonly { readonly label: string; readonly file: string }[];
  readonly root?: string;
}

export interface BisectPairing {
  readonly ok: boolean;
  /** The pinned sequence every member must score: the first member's episodes, in order. */
  readonly sample: readonly number[];
  /** Why the pairing broke, naming the member and what it did not line up with. */
  readonly sentence: string;
}

export interface BisectFlip {
  readonly left: string;
  readonly right: string;
  /** The episodes whose outcome differs across the boundary, in episode order. */
  readonly episodes: readonly number[];
}

export interface BisectReport {
  readonly members: readonly BisectMember[];
  readonly pairing: BisectPairing;
  /** The first adjacent pair that flips an outcome, or null when none does. */
  readonly flip: BisectFlip | null;
  /** Why there is no bisect to read, when there is none. */
  readonly refusal: string | null;
}

function episodesOf(member: BisectMember): number[] {
  return member.episodes.map((outcome) => outcome.episode);
}

function sameSequence(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((episode, at) => episode === right[at]);
}

/**
 * The pairing check, which is the half of this that the field leaves out.
 *
 * The first member defines the pinned sequence. Every later member has to score the same episodes,
 * in the same order, or the comparison is between two different questions.
 */
export function pairingOf(members: readonly BisectMember[]): BisectPairing {
  if (members.length === 0) {
    return { ok: false, sample: [], sentence: 'no member was named, so there is nothing to pair' };
  }
  const sample = episodesOf(members[0]!);
  if (sample.length === 0) {
    return { ok: false, sample, sentence: `${members[0]!.label} recorded no episode, so there is no sequence to pin` };
  }
  for (const member of members.slice(1)) {
    const theirs = episodesOf(member);
    if (sameSequence(sample, theirs)) continue;
    const missing = sample.filter((episode) => !theirs.includes(episode));
    const extra = theirs.filter((episode) => !sample.includes(episode));
    const order = missing.length === 0 && extra.length === 0;
    return {
      ok: false,
      sample,
      sentence: order
        ? `${member.label} scores the same episodes in a different order, which is not the pinned sequence`
        : `${member.label} does not score the pinned sequence: ${missing.length} of ${sample.length} episodes it did not run${
            extra.length === 0 ? '' : `, ${extra.length} it ran that nobody else did`
          }`,
    };
  }
  return { ok: true, sample, sentence: `${sample.length} episodes, paired at every one of ${members.length} members` };
}

/** The episodes whose outcome changed between two members. Unknown on either side is not a change. */
export function flippedBetween(left: BisectMember, right: BisectMember): number[] {
  const theirs = new Map(right.episodes.map((outcome) => [outcome.episode, outcome.success]));
  return left.episodes
    .filter((outcome) => outcome.success !== null)
    .filter((outcome) => {
      const other = theirs.get(outcome.episode);
      return other !== undefined && other !== null && other !== outcome.success;
    })
    .map((outcome) => outcome.episode);
}

/**
 * The bisect itself: the first adjacent pair that flips an outcome, over a verified pairing.
 *
 * "First" is the order the members were named in, because that order *is* the thing being bisected —
 * a caller that sorts them differently has asked a different question, and this function cannot
 * know which order is the historical one.
 */
export function bisectOf(members: readonly BisectMember[]): BisectReport {
  const pairing = pairingOf(members);
  if (members.length === 0) {
    return { members, pairing, flip: null, refusal: pairing.sentence };
  }
  if (!pairing.ok) {
    return {
      members,
      pairing,
      flip: null,
      refusal: `the pairing does not hold, so a flip here would be counted from a different question: ${pairing.sentence}`,
    };
  }
  for (let at = 1; at < members.length; at += 1) {
    const flipped = flippedBetween(members[at - 1]!, members[at]!);
    if (flipped.length > 0) {
      return {
        members,
        pairing,
        flip: { left: members[at - 1]!.label, right: members[at]!.label, episodes: flipped },
        refusal: null,
      };
    }
  }
  return {
    members,
    pairing,
    flip: null,
    refusal:
      members.length === 1
        ? 'one member is not a bisect: a flip needs a pair to happen between'
        : `no outcome flips across ${members.length} members, so this change is not where the difference is`,
  };
}

/** `flipped between r3 and r4 · 17 episodes`, which is the line the column ends on. */
export function bisectLine(report: BisectReport): string {
  if (report.flip === null) return report.refusal ?? 'no flip to report';
  const count = report.flip.episodes.length;
  return `flipped between ${report.flip.left} and ${report.flip.right} \u00b7 ${count} ${
    count === 1 ? 'episode' : 'episodes'
  }`;
}

/** One row per episode of the pinned sample, with each side's outcome and the rollouts behind it. */
export interface BisectRow {
  readonly episode: number;
  readonly left: boolean | null;
  readonly right: boolean | null;
  readonly leftRollouts: number;
  readonly rightRollouts: number;
  readonly flipped: boolean;
}

/**
 * The rows the column draws: the pinned sample in order, with the boundary pair's two outcomes.
 *
 * When no pair flips, the rows show the last pair read, so the column is still the evidence for the
 * sentence rather than an empty column beside a claim.
 */
export function rowsOf(report: BisectReport): readonly BisectRow[] {
  if (report.members.length < 2) return [];
  const left = report.flip === null ? report.members[report.members.length - 2]! : report.members.find((one) => one.label === report.flip!.left)!;
  const right = report.flip === null ? report.members[report.members.length - 1]! : report.members.find((one) => one.label === report.flip!.right)!;
  const rights = new Map(right.episodes.map((outcome) => [outcome.episode, outcome]));
  return left.episodes.map((outcome) => {
    const other = rights.get(outcome.episode);
    const flipped =
      outcome.success !== null && other !== undefined && other.success !== null && other.success !== outcome.success;
    return {
      episode: outcome.episode,
      left: outcome.success,
      right: other?.success ?? null,
      leftRollouts: outcome.rollouts,
      rightRollouts: other?.rollouts ?? 0,
      flipped,
    };
  });
}

/** Where the rule goes: the index of the last flipped row, or -1 when nothing flipped. */
export function boundaryAt(rows: readonly BisectRow[]): number {
  return rows.reduce((last, row, at) => (row.flipped ? at : last), -1);
}

/** The episodes a member scored but nobody else did, and the ones it never reached. */
export function coverageSentence(members: readonly BisectMember[]): string {
  if (members.length === 0) return 'no member is named';
  const counts = members.map((member) => `${member.label} ${member.episodes.length}`);
  return `${counts.join(' \u00b7 ')} episodes read`;
}
