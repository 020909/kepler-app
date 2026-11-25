/**
 * The data diff (spec 3.4): what is actually different between the dataset a model was trained
 * on and the dataset it was trained on last month.
 *
 * The comparison is by content hash, not by filename, and that is the whole reason it can be a
 * diff at all: two episodes with the same index and different bytes are a change, two episodes
 * with the same bytes at different indices are the same recording that moved, and a filename can
 * say either thing on either day.
 *
 * Nothing here counts a set as bigger or smaller than it is. An episode the task map does not
 * cover is counted under `no task recorded` rather than dropped from the per-task table, and a
 * side whose task list is unknown says so instead of showing a breakdown that covers half the
 * episodes and reads like all of them.
 */
import type { ReferenceSet } from './pinning.ts';

export type Membership = 'both' | 'left-only' | 'right-only' | 'changed';

export interface DiffTick {
  /** The episode index the tick stands for, in the union of both sets. */
  readonly episode: number;
  readonly membership: Membership;
}

export interface TaskDiff {
  readonly task: string;
  readonly added: number;
  readonly removed: number;
  readonly changed: number;
}

export interface ChangedEpisode {
  readonly episode: number;
  readonly left: string;
  readonly right: string;
}

/** The same recording, under a different index on each side. */
export interface MovedEpisode {
  readonly left: number;
  readonly right: number;
}

export interface DataDiff {
  readonly counts: {
    readonly left: number;
    readonly right: number;
    readonly added: number;
    readonly removed: number;
    readonly changed: number;
    readonly moved: number;
    readonly same: number;
  };
  /** In the right set only, by episode index. */
  readonly added: readonly { readonly episode: number; readonly hash: string }[];
  /** In the left set only, by episode index. */
  readonly removed: readonly { readonly episode: number; readonly hash: string }[];
  readonly changed: readonly ChangedEpisode[];
  readonly moved: readonly MovedEpisode[];
  readonly tasks: readonly TaskDiff[];
  readonly ticks: readonly DiffTick[];
  readonly sentence: string;
  /** Why the per-task table covers less than the diff, when it does. */
  readonly taskAbsence: string | null;
  /** Why the two sides are not comparable at all, when they are not. */
  readonly absence: string | null;
  /** The repo and revision line when the two sets were pinned on different datasets. */
  readonly datasetChange: string | null;
}

export interface DataDiffInput {
  readonly left: ReferenceSet | null;
  readonly right: ReferenceSet | null;
  /** Episode to task names for each side, when the folder's index is open. */
  readonly leftTasks?: ReadonlyMap<number, readonly string[]> | null;
  readonly rightTasks?: ReadonlyMap<number, readonly string[]> | null;
}

/** The task a nameless episode is counted under, so the table still adds up. */
export const NO_TASK = 'no task recorded';

function shortHash(hash: string): string {
  return hash.replace(/^blake3-/, '').slice(0, 8);
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * The two sets compared, or the sentence explaining why they cannot be.
 *
 * Picking the same pin twice is not an error — it is the state a folder with one pin is in — and
 * it says so: nothing was added, removed or changed, and the reason is that both sides are one pin.
 */
export function dataDiff(input: DataDiffInput): DataDiff {
  const empty: DataDiff = {
    counts: { left: 0, right: 0, added: 0, removed: 0, changed: 0, moved: 0, same: 0 },
    added: [],
    removed: [],
    changed: [],
    moved: [],
    tasks: [],
    ticks: [],
    sentence: 'nothing to compare',
    taskAbsence: null,
    absence: null,
    datasetChange: null,
  };

  if (input.left === null || input.right === null) {
    return {
      ...empty,
      absence:
        input.left === null && input.right === null
          ? 'no reference set is pinned in this folder, so there is nothing to compare'
          : 'this folder holds one pinned reference set, so there is nothing to compare it with',
      sentence:
        input.left === null && input.right === null
          ? 'no reference set is pinned in this folder'
          : 'one pinned reference set, and nothing to compare it with',
    };
  }

  const left = input.left;
  const right = input.right;

  const leftByHash = new Map(left.entries.map((entry) => [entry.hash, entry]));
  const rightByHash = new Map(right.entries.map((entry) => [entry.hash, entry]));
  const leftByEpisode = new Map(left.entries.map((entry) => [entry.episode, entry]));
  const rightByEpisode = new Map(right.entries.map((entry) => [entry.episode, entry]));

  const added: { episode: number; hash: string }[] = [];
  const removed: { episode: number; hash: string }[] = [];
  const changed: ChangedEpisode[] = [];
  const moved: MovedEpisode[] = [];
  let same = 0;

  for (const entry of right.entries) {
    const twin = leftByHash.get(entry.hash);
    if (twin !== undefined) {
      same += 1;
      if (twin.episode !== entry.episode) moved.push({ left: twin.episode, right: entry.episode });
      continue;
    }
    const atIndex = leftByEpisode.get(entry.episode);
    if (atIndex !== undefined) {
      changed.push({ episode: entry.episode, left: atIndex.hash, right: entry.hash });
      continue;
    }
    added.push({ episode: entry.episode, hash: entry.hash });
  }

  for (const entry of left.entries) {
    if (rightByHash.has(entry.hash)) continue;
    if (rightByEpisode.has(entry.episode)) continue;
    removed.push({ episode: entry.episode, hash: entry.hash });
  }

  const intoTasks = (): { tasks: TaskDiff[]; absence: string | null } => {
    const missing = { right: 0, left: 0 };
    const rows = new Map<string, { added: number; removed: number; changed: number }>();
    const bump = (task: string, field: 'added' | 'removed' | 'changed'): void => {
      const row = rows.get(task) ?? { added: 0, removed: 0, changed: 0 };
      row[field] += 1;
      rows.set(task, row);
    };
    /**
     * An episode's tasks, or null when the index does not say.
     *
     * Two different absences, and they are not the same sentence: no index at all for that side
     * means the breakdown covers less than the diff, while an index that simply carries no task
     * for this episode is a fact about the episode. Only the first is counted as unknown.
     */
    const tasksOf = (
      side: 'left' | 'right',
      episode: number,
    ): readonly string[] | null => {
      const map = side === 'left' ? input.leftTasks : input.rightTasks;
      if (map === null || map === undefined) {
        missing[side] += 1;
        return null;
      }
      const names = map.get(episode);
      return names === undefined || names.length === 0 ? null : names;
    };

    for (const entry of added) {
      for (const task of tasksOf('right', entry.episode) ?? [NO_TASK]) bump(task, 'added');
    }
    for (const entry of removed) {
      for (const task of tasksOf('left', entry.episode) ?? [NO_TASK]) bump(task, 'removed');
    }
    for (const entry of changed) {
      for (const task of tasksOf('right', entry.episode) ?? [NO_TASK]) bump(task, 'changed');
    }

    const tasks = [...rows.entries()]
      .map(([task, counts]) => ({ task, ...counts }))
      .sort((one, two) => {
        const total = (row: TaskDiff): number => row.added + row.removed + row.changed;
        if (total(one) !== total(two)) return total(two) - total(one);
        return one.task < two.task ? -1 : 1;
      });

    const unknown = missing.left + missing.right;
    if (tasks.length === 0 && unknown === 0) {
      return { tasks, absence: 'nothing was added, removed or changed, so there is no per-task row to show' };
    }
    if (unknown > 0) {
      return {
        tasks,
        absence: `${plural(unknown, 'episode has', 'episodes have')} no task in the index this build holds, and ${
          unknown === 1 ? 'is' : 'are'
        } counted under "${NO_TASK}" rather than left out`,
      };
    }
    return { tasks, absence: null };
  };

  const { tasks, absence: taskAbsence } = intoTasks();

  const episodes = [...new Set([...left.entries, ...right.entries].map((entry) => entry.episode))].sort(
    (one, two) => one - two,
  );
  /**
   * One tick per index in the union, and a tick is `both` when both sets hold that recording
   * whichever index it sits at. That is what keeps the strip and the counts telling one story: a
   * recording that moved is in both sets, so colouring its old index as removed would say an
   * episode left the dataset when it only changed places.
   */
  const ticks: DiffTick[] = episodes.map((episode) => {
    const inLeft = leftByEpisode.get(episode);
    const inRight = rightByEpisode.get(episode);
    const leftHash = inLeft?.hash ?? null;
    const rightHash = inRight?.hash ?? null;
    if (leftHash !== null && rightHash !== null) {
      const swapped = leftByHash.has(rightHash) && rightByHash.has(leftHash);
      return { episode, membership: leftHash === rightHash || swapped ? 'both' : 'changed' };
    }
    const only = leftHash ?? rightHash!;
    const elsewhere = leftHash === null ? leftByHash.has(only) : rightByHash.has(only);
    if (elsewhere) return { episode, membership: 'both' };
    return { episode, membership: leftHash === null ? 'right-only' : 'left-only' };
  });

  moved.sort((one, two) => one.left - two.left);

  const counts = { left: left.entries.length, right: right.entries.length, added: added.length, removed: removed.length, changed: changed.length, moved: moved.length, same };

  const samePin = left.root === right.root;
  const parts = [
    `${counts.left} → ${counts.right} episodes`,
    `${counts.added} added`,
    `${counts.removed} removed`,
    `${counts.changed} changed`,
    `${counts.same} identical`,
  ];
  if (counts.moved > 0) parts.push(`${plural(counts.moved, 'episode', 'episodes')} moved index`);

  const datasetLine =
    left.datasetRepo === right.datasetRepo && left.datasetRevision === right.datasetRevision
      ? null
      : `the two sets were pinned on different datasets: ${left.datasetRepo} at ${left.datasetRevision} → ${right.datasetRepo} at ${right.datasetRevision}`;

  const sentence = samePin
    ? 'both sides are the same pin: nothing was added, removed or changed'
    : parts.join(' · ');

  return {
    counts,
    added,
    removed,
    changed,
    moved,
    tasks,
    ticks,
    sentence,
    taskAbsence,
    absence: null,
    datasetChange: datasetLine,
  };
}

/** One changed episode in the words a person reads, both hashes shortened. */
export function changedLine(one: ChangedEpisode): string {
  return `episode ${one.episode}  ${shortHash(one.left)} → ${shortHash(one.right)}`;
}

/** One moved episode: the same bytes, under two indices. */
export function movedLine(one: MovedEpisode): string {
  return `the same recording sits at episode ${one.left} on the left and ${one.right} on the right`;
}
