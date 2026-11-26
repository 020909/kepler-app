/**
 * Reading a bisect off the record (spec 2.16).
 *
 * The caller names the members in the order they happened — a revision, a checkpoint, a serving
 * setting, each with the evaluation it scored — and this reads every member's own per-episode list
 * through the reader the discriminating query already uses, so a bisect and a query cannot disagree
 * about what an episode's outcome was.
 *
 * Nothing here folds the outcomes into rates: a rate cannot be bisected, because the flip is a
 * property of an episode and not of a number.
 */
import { readRolloutOutcomes } from '../fossil/rollouts.ts';
import { bisectOf, type BisectMember, type BisectOutcome, type BisectReport } from '../../shared/bisect.ts';

export interface BisectRequest {
  /** The members to compare, in the order they happened. */
  readonly members: readonly { readonly label: string; readonly file: string }[];
  /** The folder the files' relative paths are relative to. */
  readonly root?: string;
}

/** One member's outcomes, read from its own file, or the sentence saying why it has none. */
export async function readMember(root: string, member: { readonly label: string; readonly file: string }): Promise<{
  readonly member: BisectMember;
  readonly refusal: string | null;
}> {
  const read = await readRolloutOutcomes(root, member.file);
  const episodes: BisectOutcome[] = [];
  for (const [episode, failed] of read.failed) {
    episodes.push({
      episode,
      // Every rollout failing is a failure; a success anywhere is a success; silence stays null.
      success: failed === null ? null : !failed,
      rollouts: read.rollouts.filter((rollout) => rollout.episodeIx === episode).length,
    });
  }
  episodes.sort((left, right) => left.episode - right.episode);
  return {
    member: { label: member.label, file: member.file, episodes },
    refusal: read.refusal,
  };
}

/**
 * The bisect over the members a caller named.
 *
 * A member whose file has no per-episode outcomes refuses the whole report rather than taking part
 * as an empty member: an empty member is a member that failed every episode as far as any count can
 * tell, and that would manufacture a flip out of a missing file.
 */
export async function readBisect(request: BisectRequest): Promise<BisectReport> {
  const root = request.root ?? '';
  const members: BisectMember[] = [];
  for (const named of request.members) {
    const { member, refusal } = await readMember(root, named);
    if (refusal !== null) {
      const empty = bisectOf([]);
      return {
        ...empty,
        refusal: `${named.label} cannot take part: ${refusal}`,
      };
    }
    members.push(member);
  }
  return bisectOf(members);
}
