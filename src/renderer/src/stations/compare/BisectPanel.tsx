import { useEffect, useMemo, useState, type JSX } from 'react';
import { bisectLine, boundaryAt, coverageSentence, rowsOf, type BisectReport } from '../../../../shared/bisect';
import type { BisectRequest } from '../../../../shared/bisect';

/** The record's root is null until something is open, which is a state the panel reports rather than sends. */
type BisectAsk = Omit<BisectRequest, 'root'> & { readonly root: string | null };
import { useKeplerStore } from '../../state/store';
import { BISECT_EVENT } from '../../state/keys';
import './bisect.css';

type BisectBridge = { readonly bisect?: (request: { members: readonly { label: string; file: string }[] }) => Promise<BisectReport> } | undefined;

function bridge(): BisectBridge {
  return (typeof window === 'undefined' ? undefined : window.kepler) as BisectBridge;
}

/** A cell's outcome, as the column paints it: a fill for success, a hairline for failure, a dash for unknown. */
function mark(value: boolean | null): string {
  return value === null ? '\u2013' : value ? 'fail' : 'pass';
}

/**
 * The bisect (spec 2.16): a 480 pixel column, one row per episode of the pinned sample, and one
 * line naming the pair where the outcome flipped.
 *
 * The rows are not a second opinion about the flip — they are the evidence for it. Each row prints
 * the episode, both sides' outcomes and the rollouts behind each, and a two pixel rule sits between
 * the last row that flipped and the first that did not, because "17 episodes" is a count and the
 * person reading it wants the boundary drawn where it happened.
 *
 * Nothing here decides the pairing: a member whose episodes do not line up produces a refusal from
 * the reader, and the column prints that sentence instead of a boundary, because a flip counted
 * across a broken pairing is the error this surface exists to prevent.
 */
/**
 * The members a bisect runs over: the attempts the record holds, in the order they happened, each
 * with the newest evaluation that recorded per-episode outcomes.
 *
 * The order is the bisect — a caller that sorts these differently has asked a different question —
 * so it is decided once, here, from the record's own ordering rather than from a click.
 */
export function useBisectMembers(): BisectAsk {
  const fossils = useKeplerStore((state) => state.fossils);
  return useMemo(() => {
    if (fossils.status !== 'ready') return { root: null, members: [] };
    const evaluations = fossils.index.evaluations;
    const members = [...fossils.index.attempts]
      .sort((left, right) => left.order - right.order)
      .map((attempt) => {
        const scored = evaluations
          .filter((evaluation) => evaluation.attemptId === attempt.id)
          .sort((left, right) => right.id - left.id)[0];
        if (scored === undefined) return null;
        const label = scored.checkpointId ?? attempt.stamp ?? `run ${attempt.order}`;
        return { label, file: scored.file };
      })
      .filter((one): one is { label: string; file: string } => one !== null);
    return { root: fossils.root, members };
  }, [fossils]);
}

export function BisectPanel({ request }: { readonly request: BisectAsk }): JSX.Element | null {
  const members = request.members;
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<BisectReport | null>(null);
  const [sentence, setSentence] = useState<string | null>(null);

  useEffect(() => {
    const onBisect = (): void => setOpen((current) => !current);
    window.addEventListener(BISECT_EVENT, onBisect);
    return () => window.removeEventListener(BISECT_EVENT, onBisect);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    // What the record holds is checked before the channel, because a build with no bisect channel
    // and a record with nothing to bisect are different facts and the one a person can act on is
    // the second: nothing was scored here, whatever this build can do.
    if (members.length < 2) {
      setReport(null);
      setSentence(
        members.length === 0
          ? 'no attempt here has an evaluation with per-episode outcomes, so there is nothing to bisect'
          : 'one scored attempt is not a bisect: a flip needs a pair to happen between',
      );
      return undefined;
    }
    const channel = bridge();
    if (typeof channel?.bisect !== 'function') {
      setReport(null);
      setSentence('this build cannot read a bisect');
      return undefined;
    }
    let live = true;
    setSentence(null);
    void channel
      .bisect({ members, ...(request.root === null ? {} : { root: request.root }) })
      .then((next) => {
        if (live) setReport(next);
      })
      .catch((reason: unknown) => {
        if (live) setSentence(`the bisect could not be read: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
    return () => {
      live = false;
    };
  }, [open, members, request.root]);

  if (!open) return null;

  const rows = report === null ? [] : rowsOf(report);
  const rule = boundaryAt(rows);

  return (
    <section
      className="bisect"
      aria-label="The bisect"
      data-bisect={report === null ? 'reading' : report.flip === null ? 'no-flip' : 'flipped'}
    >
      <div className="bisect-head">
        <p className="bisect-title">The bisect</p>
        <p className="bisect-line mono" data-bisect-line>
          {sentence ?? (report === null ? 'reading the record' : bisectLine(report))}
        </p>
        {report === null ? null : (
          <p className="bisect-pairing mono" data-bisect-pairing={report.pairing.ok ? 'paired' : 'broken'}>
            {report.pairing.ok ? coverageSentence(report.members) : report.pairing.sentence}
          </p>
        )}
      </div>

      {rows.length === 0 ? null : (
        <ol className="bisect-rows" data-bisect-rows={String(rows.length)}>
          {rows.map((row) => (
            <li
              key={row.episode}
              className={row.episode === rows[rule]?.episode && rule >= 0 ? 'bisect-row is-boundary' : 'bisect-row'}
              data-bisect-row={String(row.episode)}
              data-flipped={row.flipped ? 'true' : 'false'}
            >
              <span className="bisect-episode mono">{row.episode}</span>
              <span className={`bisect-cell bisect-${mark(row.left)} mono`} data-side="before">
                {row.leftRollouts}
              </span>
              <span className={`bisect-cell bisect-${mark(row.right)} mono`} data-side="after">
                {row.rightRollouts}
              </span>
              <span className="bisect-word mono">{row.flipped ? 'flipped' : ''}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
