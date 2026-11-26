import { useEffect, useMemo, type JSX } from 'react';
import { stationById } from '@renderer/design/shell';
import { fossilRootFromHash } from '@renderer/state/fossils';
import { useKeplerStore } from '@renderer/state/store';
import { ExpectationGate } from '@renderer/stations/train/ExpectationGate';
import { observedFor } from '@renderer/stations/train/expectation';
import { useInvalidation } from '@renderer/state/invalidation';

import { useBeatReady, useBeatStore } from '@renderer/state/beats';
import { HandoffCard } from '@renderer/stations/handoff/HandoffCard';
import { ClaimFiling } from './ClaimFiling';
import { TakeLedgerRow } from './TakeLedgerRow';
import { RehearsalCheck } from './RehearsalCheck';
import { DEMO_HANDOFF } from '@renderer/stations/handoff/canned';
import {
  briefRows,
  counterLine,
  countersOf,
  noPairSentence,
  pairFor,
  type BriefRow,
} from './brief';
import { scopeLine, useSelection } from '@renderer/state/selection';

const STATION = stationById('evaluate');

const QUESTION: Record<BriefRow['kind'], string> = {
  finished: 'What finished while you were away',
  changed: 'What changed because of it',
  verdict: 'Which rows need a human verdict',
};

const SECTIONS: readonly BriefRow['kind'][] = ['finished', 'changed', 'verdict'];

/**
 * The morning brief: the default state, three questions in the order the money
 * is lost, and every number carrying the design it was measured under.
 *
 * Nothing here computes a rate from a file's own summary. The reader hands over
 * counts and seed ranges, the interval is computed from those counts, and the
 * sentence relating two evaluations to one another is found in the index rather
 * than written ahead of the data.
 */
export function BriefStation(): JSX.Element {
  const fossils = useKeplerStore((state) => state.fossils);
  const invalidation = useInvalidation((state) => state.seq);
  const beat = useBeatStore((state) => state.beat);
  const openFossils = useKeplerStore((state) => state.openFossils);
  const dataset = useKeplerStore((state) => state.dataset);

  // A write elsewhere in the product changed what this brief is a brief about: the
  // reference set, and with it every rate computed over it. Re-reading is the only
  // honest response, and it is the same read a folder open does.
  useEffect(() => {
    if (invalidation === 0) return;
    const openRootPath = fossils.status === 'ready' ? fossils.root : null;
    if (openRootPath === null) return;
    void openFossils(openRootPath);
  }, [invalidation]);

  useEffect(() => {
    if (fossils.status !== 'idle') {
      return;
    }
    const root = fossilRootFromHash(typeof window === 'undefined' ? '' : window.location.hash);
    if (root !== null) {
      void openFossils(root);
    }
  }, [fossils.status, openFossils]);

  const episodes =
    dataset.status === 'ready' ? dataset.episodes.length : null;
  /** Every episode the dataset holds, so a refused expectation names a real absence. */
  const referenceEpisodes = useMemo(
    () => (dataset.status === 'ready' ? dataset.index.episodes.map((episode) => episode.index) : []),
    [dataset],
  );

  // The selection every station is a view of, resolved in one place.
  const { selected } = useSelection();

  const brief = useMemo(() => {
    if (fossils.status !== 'ready') {
      return null;
    }
    const pair = pairFor(fossils.index.evaluations, selected).pair;
    const rows = briefRows(fossils.index, pair);
    const ordered = SECTIONS.map((kind) => ({
      kind,
      rows: rows.filter((row) => row.kind === kind).sort((a, b) => b.cost - a.cost),
    })).filter((section) => section.rows.length > 0);
    return {
      counters: countersOf(fossils.index, Date.now()),
      ordered,
      sentence: pair === null ? noPairSentence(fossils.index.evaluations) : null,
    };
  }, [fossils, selected]);

  useBeatReady('brief', brief !== null && brief.ordered.length > 0);

  // `H` on the brief opens the handoff, which is the card that leaves the app.
  if (beat === 'handoff') {
    return (
      <section className="station brief" aria-labelledby="station-title" data-brief="handoff">
        <div className="station-head">
          <h1 className="station-title" id="station-title">
            Handoff
          </h1>
          <p className="station-statement">
            What crosses to another person: the reference set, the intervals, the worst episodes,
            and one box for the words that are yours.
          </p>
        </div>
        <HandoffCard input={DEMO_HANDOFF} />
        {/* The last step of the product's own argument, reachable from the window. */}
        <ClaimFiling />
        {/* And the rehearsal, in the same words CI prints: one truth about what the product refuses. */}
        <RehearsalCheck />
      </section>
    );
  }

  return (
    <section className="station brief" aria-labelledby="station-title" data-brief={fossils.status}>
      <div className="station-head">
        <h1 className="station-title" id="station-title">
          {STATION.title}
        </h1>
        <p className="station-statement">{STATION.statement}</p>
        <p className="station-scope mono" data-brief-iteration={selected?.id ?? 'none'}>
          {`the brief over ${scopeLine(selected ?? null)}`}
        </p>
      </div>

      {fossils.status === 'idle' ? (
        <div className="standing">
          <p className="standing-label">Nothing read yet</p>
          <p className="standing-reason">
            The brief reads a lab&rsquo;s own train and eval directories. Until it has a folder it
            has nothing to answer with.
          </p>
        </div>
      ) : fossils.status === 'loading' ? (
        <div className="standing" data-brief-state="loading">
          <p className="standing-label">{`Reading ${fossils.label}`}</p>
          <p className="standing-reason">Counting the files it finds, and hashing what it reads.</p>
        </div>
      ) : fossils.status === 'error' ? (
        <div className="standing" data-brief-state="error">
          <p className="standing-label">{`Cannot read ${fossils.label}`}</p>
          <p className="standing-reason">{fossils.reason}</p>
          <p className="standing-action">Nothing on disk was changed.</p>
        </div>
      ) : brief === null ? null : (
        <>
          {/* The expectation a person wrote before the number existed, beside the
              number that answered it. It leads, because it is the only row on this
              screen that says whether they were right, and it is read from the
              attempt's own record rather than from the window's address. */}
          <ExpectationGate
            attemptId={selected === null ? null : String(selected.attemptId)}
            observed={observedFor(selected)}
            state={selected === null ? 'running' : selected.rate === null ? 'unscored' : 'finished'}
            referenceEpisodes={episodes === null ? [] : referenceEpisodes}
          />

          <p className="brief-counts mono">{counterLine(brief.counters, episodes)}</p>

          {/* What the takes behind those numbers add up to, and what the refused ones were
              refused for: a rate with no ledger under it is a number nobody can argue with. */}
          <TakeLedgerRow />

          {brief.counters.claims === 0 && brief.counters.evaluations === 0 ? (
            <p className="brief-claimless">
              0 claims. Nothing you have measured can be defended yet.
            </p>
          ) : null}

          <ol className="brief-questions">
            {brief.ordered.map((section) => (
              <li className="brief-section" key={section.kind} data-question={section.kind}>
                <p className="brief-question">{QUESTION[section.kind]}</p>
                <ul className="brief-rows">
                  {section.rows.slice(0, 4).map((row, at) => (
                    <li className="brief-row" key={`${row.kind}-${at}`} data-row={row.kind}>
                      <span className="brief-subject mono">{row.subject}</span>
                      <span className="brief-line mono">{row.line}</span>
                      <span className="brief-design mono">{row.design}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>

          {brief.sentence === null ? null : (
            <p className="brief-sentence mono" data-brief-sentence="none">
              {brief.sentence}
            </p>
          )}
        </>
      )}
    </section>
  );
}
