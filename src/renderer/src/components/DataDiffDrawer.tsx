import { useEffect, useMemo, useState, type JSX } from 'react';
import { useKeplerStore } from '@renderer/state/store';
import {
  NO_TASK,
  changedLine,
  dataDiff,
  movedLine,
  type DataDiff,
} from '../../../shared/data-diff';
import type { ReferenceSet } from '../../../shared/pinning';
import type { ReferenceSetListing } from '../../../main/data/index';
import { dataDiffFromHash } from './data-diff-fixtures';

type SetsChannel = ((root: string) => Promise<ReferenceSetListing>) | undefined;

/** `24 episodes · demo/kepler-lab at codebase-v3.0 · 25 Nov 16:08`, the label a picker shows. */
export function setLabel(set: ReferenceSet): string {
  const count = `${set.entries.length} ${set.entries.length === 1 ? 'episode' : 'episodes'}`;
  const at = new Date(set.createdAt);
  const stamp = Number.isNaN(at.getTime())
    ? 'time not recorded'
    : `${at.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][at.getUTCMonth()]}`;
  return `${count} · ${set.datasetRepo} at ${set.datasetRevision} · ${stamp}`;
}

/**
 * The data diff (spec 3.4): two reference sets, added, removed and changed, per task.
 *
 * The comparison is exact because it is by content hash: an episode with the same index and
 * different bytes is a change, and the same bytes at a different index is a recording that moved,
 * which is a fact a filename cannot carry. Nothing is invented to fill a column — a folder with
 * one pin says it has one pin, and a side whose task list this build does not hold says which
 * episodes fell under `no task recorded` instead of showing a table that covers half the diff.
 */
export function DataDiffDrawer(): JSX.Element | null {
  const open = useKeplerStore((state) => state.dataDiffOpen);
  const close = useKeplerStore((state) => state.setDataDiffOpen);
  const datasetRoot = useKeplerStore((state) =>
    state.dataset.status === 'ready' ? state.dataset.index.root : null,
  );
  const episodes = useKeplerStore((state) => (state.dataset.status === 'ready' ? state.dataset.index.episodes : null));

  const [sets, setSets] = useState<readonly ReferenceSet[]>([]);
  const [unreadable, setUnreadable] = useState<readonly string[]>([]);
  const [chosen, setChosen] = useState<readonly [string | null, string | null]>([null, null]);
  const [absence, setAbsence] = useState<string | null>(null);
  const [fixtureTasks, setFixtureTasks] = useState<{
    readonly left: ReadonlyMap<number, readonly string[]>;
    readonly right: ReadonlyMap<number, readonly string[]>;
  } | null>(null);

  useEffect(() => {
    if (!open) return undefined;

    // Every open starts from nothing. A panel that kept the previous folder's sets would draw one
    // folder's pins under another folder's name while the new read is in flight, which is the
    // failure this drawer exists to catch rather than commit.
    setSets([]);
    setChosen([null, null]);
    setUnreadable([]);
    setFixtureTasks(null);
    setAbsence(null);

    const fromHash = dataDiffFromHash(window.location.hash);
    if (fromHash !== null) {
      setFixtureTasks({ left: fromHash.leftTasks, right: fromHash.rightTasks });
      setSets([fromHash.left, fromHash.right]);
      setUnreadable([]);
      setChosen([fromHash.left.root, fromHash.right.root]);
      setAbsence(null);
      return undefined;
    }

    if (datasetRoot === null) {
      setAbsence('no dataset folder is open, so there is nothing to diff');
      return undefined;
    }
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    const read = (bridge as { referenceSets?: SetsChannel } | undefined)?.referenceSets;
    if (typeof read !== 'function') {
      setAbsence('this build exposes no reader for reference sets, so no data diff can be drawn');
      return undefined;
    }

    let live = true;
    void read(datasetRoot)
      .then((listing) => {
        if (!live) return;
        setSets(listing.sets);
        setUnreadable(listing.unreadable);
        // The newest two are the pair a person means by "last month": the pin in force and the
        // one before it. A folder holding one pin picks nothing on the right, because picking the
        // same pin twice would draw an empty diff where the truth is that there is nothing to
        // compare it with.
        setChosen([listing.sets[0]?.root ?? null, listing.sets[1]?.root ?? null]);
        setAbsence(null);
      })
      .catch(() => {
        if (live) setAbsence('the reference sets in this folder could not be read');
      });
    return () => {
      live = false;
    };
  }, [open, datasetRoot]);

  const tasksOf = useMemo(() => {
    const map = new Map<number, readonly string[]>();
    for (const episode of episodes ?? []) map.set(episode.index, episode.tasks);
    return map;
  }, [episodes]);

  const diff: DataDiff = useMemo(() => {
    const left = sets.find((set) => set.root === chosen[0]) ?? null;
    const right = sets.find((set) => set.root === chosen[1]) ?? null;
    // A folder read here has one index for both sides, because both pins were taken from it; a
    // fixture carries its own task lists, so the captured frame is not a table over an empty map.
    return dataDiff({
      left,
      right,
      leftTasks: fixtureTasks?.left ?? tasksOf,
      rightTasks: fixtureTasks?.right ?? tasksOf,
    });
  }, [sets, chosen, tasksOf, fixtureTasks]);

  if (!open) return null;

  const left = sets.find((set) => set.root === chosen[0]) ?? null;
  const right = sets.find((set) => set.root === chosen[1]) ?? null;

  return (
    <div className="data-scrim" role="dialog" aria-modal="true" aria-label="What changed in the data">
      <section className="data" data-data-diff={diff.absence === null ? 'drawn' : 'absent'}>
        <div className="data-head">
          <p className="data-title">What changed in the data</p>
          <p className="data-count mono" data-data-summary>
            {absence ?? diff.sentence}
          </p>
          <button type="button" className="data-close" onClick={() => close(false)} aria-label="Close the data diff">
            Esc
          </button>
        </div>

        {absence === null ? (
          <div className="data-pickers">
            {(['left', 'right'] as const).map((side) => (
              <select
                key={side}
                className="data-select mono"
                name={`data-${side}`}
                aria-label={`${side} reference set`}
                value={(side === 'left' ? chosen[0] : chosen[1]) ?? ''}
                onChange={(event) => {
                  const next: [string | null, string | null] = [chosen[0], chosen[1]];
                  next[side === 'left' ? 0 : 1] = event.target.value === '' ? null : event.target.value;
                  setChosen(next);
                }}
              >
                {sets.map((set) => (
                  <option key={set.root} value={set.root}>
                    {setLabel(set)}
                  </option>
                ))}
              </select>
            ))}
            {unreadable.length === 0 ? null : (
              <p className="data-absence mono" data-data-unreadable>
                {`${unreadable.length} file${unreadable.length === 1 ? '' : 's'} in the pin folder did not read as a pin: ${unreadable.join(', ')}`}
              </p>
            )}
          </div>
        ) : null}

        {diff.absence === null ? null : (
          <p className="data-absence mono" data-data-absence>
            {diff.absence}
          </p>
        )}
        {diff.datasetChange === null ? null : (
          <p className="data-absence mono" data-data-datasets>
            {diff.datasetChange}
          </p>
        )}

        <div className="data-columns" aria-label="Added, removed and changed">
          <div className="data-column" data-data-added={diff.counts.added}>
            <p className="data-column-head mono">{`added · ${diff.counts.added}`}</p>
            {diff.added.length === 0 ? (
              <p className="data-blank mono">nothing was added</p>
            ) : (
              <ol className="data-list">
                {diff.added.map((entry) => (
                  <li key={`a-${entry.episode}`} className="data-line mono">
                    {`episode ${entry.episode}  ${entry.hash.replace(/^blake3-/, '').slice(0, 8)}`}
                  </li>
                ))}
              </ol>
            )}
          </div>
          <div className="data-column" data-data-removed={diff.counts.removed}>
            <p className="data-column-head mono">{`removed · ${diff.counts.removed}`}</p>
            {diff.removed.length === 0 ? (
              <p className="data-blank mono">nothing was removed</p>
            ) : (
              <ol className="data-list">
                {diff.removed.map((entry) => (
                  <li key={`r-${entry.episode}`} className="data-line mono">
                    {`episode ${entry.episode}  ${entry.hash.replace(/^blake3-/, '').slice(0, 8)}`}
                  </li>
                ))}
              </ol>
            )}
          </div>
          <div className="data-column" data-data-changed={diff.counts.changed}>
            <p className="data-column-head mono">{`changed · ${diff.counts.changed}`}</p>
            {diff.changed.length === 0 ? (
              <p className="data-blank mono">nothing changed</p>
            ) : (
              <ol className="data-list">
                {diff.changed.map((entry) => (
                  <li key={`c-${entry.episode}`} className="data-line mono">
                    {changedLine(entry)}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>

        <div className="data-strip" data-data-ticks={diff.ticks.length} aria-label="Episodes by membership">
          {diff.ticks.map((tick) => (
            <span key={tick.episode} className="data-tick" data-tick={tick.membership} title={`episode ${tick.episode}`} />
          ))}
        </div>

        {diff.moved.length === 0 ? null : (
          <p className="data-absence mono" data-data-moved>
            {diff.moved.map(movedLine).join(' · ')}
          </p>
        )}

        <div className="data-tasks">
          <p className="data-column-head mono">per task</p>
          {diff.tasks.length === 0 ? null : (
            <ol className="data-task-list">
              {diff.tasks.map((row) => (
                <li key={row.task} className="data-task" data-task={row.task}>
                  <span className="data-task-name">{row.task === NO_TASK ? NO_TASK : row.task}</span>
                  <span className="data-task-counts mono">
                    {`+${row.added} −${row.removed} ~${row.changed}`}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {diff.taskAbsence === null ? null : (
            <p className="data-absence mono" data-data-task-absence>
              {diff.taskAbsence}
            </p>
          )}
        </div>

        {left === null || right === null ? null : (
          <p className="data-absence mono" data-data-sides>
            {`${left.root} → ${right.root}`}
          </p>
        )}
      </section>
    </div>
  );
}
