import { useEffect, useMemo, useState, type JSX } from 'react';
import { useKeplerStore } from '@renderer/state/store';
import {
  corpusSummary,
  emptyCorpusSentence,
  filterCorpus,
  valuesOf,
  type CorpusRow,
  type CorpusQuery,
} from '../../../shared/corpus';
import type { TakeSummary } from '../../../shared/take';
import { corpusFromHash } from './corpus-fixtures';

type CorpusChannel = ((request?: { root?: string }) => Promise<readonly CorpusRow[]>) | undefined;

/**
 * The corpus, in a drawer over the stations.
 *
 * Three questions a person asks their memory, answered from one table: what have we tried, what
 * did it do, and what are the takes behind it. A row leads to its takes in place rather than
 * sending somebody to another station and losing the query they typed.
 *
 * Nothing invented is the rule that decides the whole surface. A row whose state is `unknown`
 * says the state and the note; a row whose takes folder is gone carries the reason instead of a
 * zero; a corpus with nothing in it says how much was searched rather than "no results". And the
 * filters are the four fields the record can actually be asked about — dataset, config,
 * checkpoint, outcome — with the free-text box described as a substring match, because that is
 * what it is and this build has no ranking to pretend otherwise.
 */
export function CorpusDrawer(): JSX.Element | null {
  const open = useKeplerStore((state) => state.corpusOpen);
  const close = useKeplerStore((state) => state.setCorpusOpen);
  const root = useKeplerStore((state) => state.fossils.status === 'ready' ? state.fossils.root : null);

  const [rows, setRows] = useState<readonly CorpusRow[]>([]);
  const [sentence, setSentence] = useState<string | null>(null);
  const [query, setQuery] = useState<CorpusQuery>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [takes, setTakes] = useState<{ id: string; rows: readonly TakeSummary[] | null; absence: string | null } | null>(null);

  useEffect(() => {
    if (!open) return;
    const corpus = (typeof window === 'undefined' ? undefined : window.kepler) as
      | { corpus?: CorpusChannel }
      | undefined;
    const read = corpus?.corpus;
    if (typeof read !== 'function') {
      setSentence('nothing read: this build exposes no corpus channel');
      return;
    }
    let live = true;
    setSentence(null);
    // A capture has no history of its own, so a hash may name a fixture; the rows a person sees
    // in the application are always read.
    const fixture = corpusFromHash(window.location.hash);
    if (fixture !== null) {
      setRows(fixture);
      return;
    }
    void read(root === null ? {} : { root })
      .then((next) => {
        if (live) setRows(next);
      })
      .catch((reason: unknown) => {
        if (live) setSentence(`the corpus could not be read: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
    return () => {
      live = false;
    };
  }, [open, root]);

  const summary = useMemo(() => corpusSummary(rows, query), [rows, query]);
  const shown = useMemo(() => filterCorpus(rows, query), [rows, query]);

  const openTakes = (row: CorpusRow): void => {
    if (expanded === row.id) {
      setExpanded(null);
      setTakes(null);
      return;
    }
    setExpanded(row.id);
    if (row.source === 'fossil') {
      // A lab folder holds evaluations rather than take files, and the row already says so.
      setTakes({ id: row.id, rows: null, absence: row.takesAbsence });
      return;
    }
    const bridge = (typeof window === 'undefined' ? undefined : window.kepler) as
      | { takes?: (id: string) => Promise<readonly TakeSummary[]> }
      | undefined;
    if (typeof bridge?.takes !== 'function') {
      setTakes({ id: row.id, rows: null, absence: 'this build exposes no take reader' });
      return;
    }
    setTakes({ id: row.id, rows: null, absence: null });
    void bridge
      .takes(row.id)
      .then((next) => setTakes({ id: row.id, rows: next, absence: null }))
      .catch((reason: unknown) =>
        setTakes({ id: row.id, rows: null, absence: reason instanceof Error ? reason.message : String(reason) }),
      );
  };

  if (!open) return null;

  return (
    <div className="corpus-scrim" role="dialog" aria-modal="true" aria-label="The corpus">
      <section className="corpus" data-corpus={rows.length === 0 ? 'empty' : 'listed'}>
        <div className="corpus-head">
          <p className="corpus-title">What this machine has tried</p>
          <p className="corpus-count mono" data-corpus-summary>
            {sentence ?? summary.sentence}
          </p>
          <button type="button" className="corpus-close" onClick={() => close(false)} aria-label="Close the corpus">
            Esc
          </button>
        </div>

        <div className="corpus-filters">
          <input
            className="corpus-input mono"
            name="corpus-text"
            placeholder="a substring of an id, a config, a dataset, a note"
            value={query.text ?? ''}
            onChange={(event) => setQuery({ ...query, text: event.target.value })}
          />
          {(['dataset', 'config', 'checkpoint', 'state'] as const).map((field) => {
            const options = valuesOf(rows, field);
            const chosen = field === 'state' ? (query.outcome ?? '') : (query[field] ?? '');
            return (
              <select
                key={field}
                className="corpus-select mono"
                name={`corpus-${field}`}
                value={chosen}
                onChange={(event) =>
                  setQuery(
                    field === 'state'
                      ? { ...query, outcome: event.target.value }
                      : { ...query, [field]: event.target.value },
                  )
                }
              >
                <option value="">{`any ${field}`}</option>
                {options.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            );
          })}
        </div>

        {rows.length > 0 && shown.length === 0 ? (
          <p className="corpus-empty mono" data-corpus-empty>
            {emptyCorpusSentence(rows, query)}
          </p>
        ) : null}

        <ol className="corpus-rows" aria-label="Attempts">
          {shown.map((row) => (
            <li key={`${row.source}-${row.id}`} data-row={row.id} data-source={row.source} data-state={row.state}>
              <button type="button" className="corpus-row" onClick={() => openTakes(row)} aria-expanded={expanded === row.id}>
                <span className="corpus-id mono">{row.id}</span>
                <span className="corpus-where mono">{row.service}</span>
                <span className="corpus-state mono">{row.state}</span>
                <span className="corpus-dataset mono">{row.dataset ?? 'no dataset named'}</span>
                <span className="corpus-config mono">{row.config ?? 'no config named'}</span>
                <span className="corpus-takes mono">
                  {row.takes === null ? 'takes unknown' : `${row.takes} ${row.takes === 1 ? 'take' : 'takes'}`}
                </span>
              </button>
              {row.note === null ? null : <p className="corpus-note mono">{row.note}</p>}
              {expanded !== row.id ? null : (
                <div className="corpus-takes-list" data-corpus-takes={row.id}>
                  {takes === null || takes.rows === null ? (
                    <p className="corpus-absence mono">{takes?.absence ?? 'reading the folder'}</p>
                  ) : takes.rows.length === 0 ? (
                    <p className="corpus-absence mono">{`the takes folder is there and holds no episodes`}</p>
                  ) : (
                    <ol className="corpus-episodes">
                      {takes.rows.map((take) => (
                        <li key={take.episode} className="corpus-episode mono">
                          {`ep ${take.episode} \u00b7 ${
                            take.success === null ? 'success not recorded' : take.success ? 'success' : 'failure'
                          } \u00b7 coverage ${take.coverage === null ? 'unknown' : take.coverage.toFixed(3)}`}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
