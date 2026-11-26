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
import type { ComposedConfig } from '../../../shared/config';
import { DIFF_LINES, diffComposed, differenceLine, fieldAbsence, sectionLine } from '../../../shared/config-diff';
import { diffRigs, rigLine } from '../../../shared/rig';
import type { TerminalSession } from '../../../shared/terminal';
import type { IndexAnswer, RigLine } from '../../../shared/search';
import { corpusFromHash } from './corpus-fixtures';
import { TakesQueryPanel } from './TakesQueryPanel';

type CorpusChannel = ((request?: { root?: string }) => Promise<readonly CorpusRow[]>) | undefined;
type IndexChannel =
  | ((
      request: { readonly root?: string; readonly text?: string; readonly like?: string; readonly rig?: string },
    ) => Promise<IndexAnswer & { readonly rigs: readonly RigLine[]; readonly written: number }>)
  | undefined;

/** A ranked answer, with the rig timeline that came back in the same read. */
interface Ranked {
  readonly answer: IndexAnswer;
  readonly rigs: readonly RigLine[];
  /** What was asked, so a row can say why it is here and the empty line can quote it. */
  readonly asked: { readonly text: string; readonly like: string | null; readonly rig: string };
}

/** The machines the unranked list is holding, for the rig select to offer before the index answers. */
function rigsOf(rows: readonly CorpusRow[]): readonly { readonly rig: string }[] {
  const seen = new Set<string>();
  for (const row of rows) if (row.rig !== null) seen.add(row.rig.hostname);
  return [...seen].sort().map((rig) => ({ rig }));
}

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
  /** The open dataset, which is what the take table is a table of. */
  const datasetRoot = useKeplerStore((state) => (state.dataset.status === 'ready' ? state.dataset.index.root : null));

  /** Which question the drawer is answering: the attempts this machine has tried, or a dataset's takes. */
  const [view, setView] = useState<'attempts' | 'takes'>('attempts');
  const [rows, setRows] = useState<readonly CorpusRow[]>([]);
  /** The glue pane's sessions: what was typed, where, and against which iteration. */
  const [sessions, setSessions] = useState<readonly TerminalSession[]>([]);
  const [sentence, setSentence] = useState<string | null>(null);
  const [query, setQuery] = useState<CorpusQuery>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [takes, setTakes] = useState<{ id: string; rows: readonly TakeSummary[] | null; absence: string | null } | null>(null);
  /**
   * The three questions the index answers, and the answer to the one currently asked.
   *
   * This is one read of the record rather than a filter applied to the rows already on screen: a
   * question about a symptom has to reach attempts the list is not showing, and a question about a rig
   * has to reach the ones that ran on it, or the drawer is answering a smaller question than it says.
   */
  const [asked, setAsked] = useState<{ readonly text: string; readonly like: string | null; readonly rig: string }>({
    text: '',
    like: null,
    rig: '',
  });
  const [ranked, setRanked] = useState<Ranked | null>(null);
  /** The two rows being compared, by their row keys. At most two, because a diff is a pair. */
  const [compare, setCompare] = useState<readonly string[]>([]);
  const [compared, setCompared] = useState<{
    readonly left: string;
    readonly right: string;
    readonly composed: readonly (ComposedConfig | null)[];
    readonly absence: string | null;
  } | null>(null);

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

  const keyOf = (row: CorpusRow): string => `${row.source}-${row.id}`;

  const toggleCompare = (row: CorpusRow): void => {
    const key = keyOf(row);
    setCompared(null);
    setCompare((current) =>
      current.includes(key)
        ? current.filter((entry) => entry !== key)
        : [...current, key].slice(-2),
    );
  };

  /**
   * The diff itself, once two rows are chosen.
   *
   * The configs are composed through the same call the Code station uses, so the comparison is
   * over the values the launcher would actually pass rather than over the text of two files. A
   * side whose config cannot be composed is named, and no diff is drawn over the absence.
   */
  useEffect(() => {
    if (compare.length !== 2) {
      setCompared(null);
      return undefined;
    }
    const left = rows.find((row) => keyOf(row) === compare[0]) ?? null;
    const right = rows.find((row) => keyOf(row) === compare[1]) ?? null;
    if (left === null || right === null) return undefined;
    const compose = (typeof window === 'undefined' ? undefined : window.kepler) as
      | { composeConfig?: (request: { file: string }) => Promise<ComposedConfig> }
      | undefined;
    if (typeof compose?.composeConfig !== 'function') {
      setCompared({
        left: keyOf(left),
        right: keyOf(right),
        composed: [],
        absence: 'this build cannot compose a config, so two attempts cannot be compared',
      });
      return undefined;
    }
    const composeConfig = compose.composeConfig;
    const composeOf = async (row: CorpusRow): Promise<ComposedConfig | null> =>
      row.configFile === null ? null : await composeConfig({ file: row.configFile }).catch(() => null);
    let live = true;
    void Promise.all([composeOf(left), composeOf(right)]).then((composed) => {
      if (live) setCompared({ left: keyOf(left), right: keyOf(right), composed, absence: null });
    });
    return () => {
      live = false;
    };
  }, [compare, rows]);

  /**
   * The shell sessions, read beside the attempts because they are the other half of the same
   * question: a run says what it did, and the session says what a person typed before it.
   */
  useEffect(() => {
    if (!open) return undefined;
    const list = window.kepler?.terminalSessions;
    if (typeof list !== 'function') return undefined;
    let live = true;
    void list(20)
      .then((found) => {
        if (live) setSessions(found);
      })
      .catch(() => {
        if (live) setSessions([]);
      });
    return () => {
      live = false;
    };
  }, [open]);

  /**
   * Asking the index, once per change, with the answer to the older question discarded.
   *
   * A query arrives per keystroke and the record holds hundreds of attempts; ordering the answers by
   * what asked them is what keeps a slow first query from painting over a fast second one.
   */
  useEffect(() => {
    const live = typeof window === 'undefined' ? undefined : (window.kepler as { searchIndex?: IndexChannel } | undefined);
    const search = live?.searchIndex;
    const somethingAsked = asked.text.trim() !== '' || asked.like !== null || asked.rig !== '';
    if (!open || !somethingAsked) {
      setRanked(null);
      return undefined;
    }
    if (typeof search !== 'function') {
      setRanked(null);
      return undefined;
    }
    let current = true;
    const timer = setTimeout(() => {
      void search({
        ...(root === null ? {} : { root }),
        ...(asked.text.trim() === '' ? {} : { text: asked.text.trim() }),
        ...(asked.like === null ? {} : { like: asked.like }),
        ...(asked.rig === '' ? {} : { rig: asked.rig }),
      })
        .then((answer) => {
          if (current) setRanked({ answer, rigs: answer.rigs, asked });
        })
        .catch(() => {
          if (current) setRanked(null);
        });
    }, 160);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [open, root, asked]);

  if (!open) return null;

  return (
    <div className="corpus-scrim" role="dialog" aria-modal="true" aria-label="The corpus">
      <section className="corpus" data-corpus={rows.length === 0 ? 'empty' : 'listed'}>
        <div className="corpus-head">
          <p className="corpus-title">{view === 'attempts' ? 'What this machine has tried' : 'Every take, asked about'}</p>
          <div className="corpus-tabs" role="tablist" aria-label="Corpus views">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'attempts'}
              className={view === 'attempts' ? 'corpus-tab is-on' : 'corpus-tab'}
              data-corpus-tab="attempts"
              onClick={() => setView('attempts')}
            >
              attempts
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'takes'}
              className={view === 'takes' ? 'corpus-tab is-on' : 'corpus-tab'}
              data-corpus-tab="takes"
              onClick={() => setView('takes')}
            >
              takes
            </button>
          </div>
          {view === 'attempts' ? (
            <p className="corpus-count mono" data-corpus-summary>
              {sentence ?? summary.sentence}
            </p>
          ) : null}
          <button type="button" className="corpus-close" onClick={() => close(false)} aria-label="Close the corpus">
            Esc
          </button>
        </div>

        {view === 'takes' ? <TakesQueryPanel root={datasetRoot} /> : null}

        {view === 'attempts' ? (
        <>
        <div className="corpus-filters">
          {/* One box, two behaviours, and the drawer says which: with an index behind it the words are
              ranked by the defect vocabulary, the change and the rig; without one they are the
              substring the audit found. */}
          <input
            className="corpus-input mono"
            name="corpus-text"
            placeholder="a symptom, a defect, a policy: the index ranks by it"
            value={asked.text}
            onChange={(event) => {
              setAsked({ ...asked, text: event.target.value, like: null });
              setQuery({ ...query, text: event.target.value });
            }}
          />
          <select
            className="corpus-select mono"
            name="corpus-rig"
            value={asked.rig}
            onChange={(event) => setAsked({ ...asked, rig: event.target.value })}
          >
            <option value="">any rig</option>
            {(ranked?.rigs ?? rigsOf(rows)).map((line) => (
              <option key={line.rig} value={line.rig}>
                {line.rig}
              </option>
            ))}
          </select>
          {asked.text === '' && asked.like === null && asked.rig === '' ? null : (
            <button
              type="button"
              className="corpus-clear mono"
              onClick={() => {
                setAsked({ text: '', like: null, rig: '' });
                setQuery({ ...query, text: '' });
              }}
            >
              clear
            </button>
          )}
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

        {ranked === null ? null : (
          <div className="corpus-index" data-corpus-index={`${ranked.answer.hits.length}-of-${ranked.answer.searched}`}>
            <p className="corpus-index-line mono" data-corpus-index-sentence>
              {ranked.answer.sentence}
            </p>
            <p className="corpus-index-method mono" data-corpus-index-method>
              {`ranked by ${ranked.answer.method}`}
            </p>
            <ol className="corpus-rows" aria-label="Ranked attempts">
              {ranked.answer.hits.map((hit) => (
                <li key={hit.key} data-hit={hit.key} data-score={hit.score.toFixed(3)}>
                  <div className="corpus-hit">
                    <span className="corpus-id mono">{hit.id}</span>
                    <span className="corpus-state mono">{hit.state}</span>
                    <span className="corpus-dataset mono">{hit.dataset ?? 'no dataset named'}</span>
                    <span className="corpus-rig mono">{hit.rig ?? 'rig unknown'}</span>
                    <span className="corpus-score mono" data-hit-score>
                      {hit.score.toFixed(2)}
                    </span>
                    <button
                      type="button"
                      className="corpus-compare"
                      data-like={hit.key}
                      onClick={() => setAsked({ ...asked, like: hit.key, text: '' })}
                    >
                      like this
                    </button>
                  </div>
                  {hit.change.length === 0 ? (
                    <p className="corpus-note mono">
                      the change: this attempt is the first under its config, so the record names nothing it replaced
                    </p>
                  ) : (
                    <p className="corpus-note mono" data-hit-change>
                      {`the change: ${hit.change.slice(0, 4).join(' · ')}${hit.change.length > 4 ? ` · and ${hit.change.length - 4} more` : ''}`}
                    </p>
                  )}
                  {hit.defects.length === 0 ? null : (
                    <p className="corpus-note mono" data-hit-defects>
                      {`judged: ${hit.defects.join(', ')} · from the verdicts on the folder this ran in`}
                    </p>
                  )}
                  <p className="corpus-why mono" data-hit-because>
                    {hit.because.join(' · ')}
                  </p>
                </li>
              ))}
            </ol>
            {ranked.answer.hits.length === 0 ? null : null}
          </div>
        )}

        {ranked !== null && ranked.rigs.length > 0 ? (
          <div className="corpus-timeline" data-corpus-timeline={ranked.rigs.length}>
            <p className="corpus-index-line mono">the rigs</p>
            {ranked.rigs.map((line) => (
              <p key={line.rig} className="corpus-note mono" data-rig-line={line.rig}>
                {`${line.rig} · ${line.attempts} ${line.attempts === 1 ? 'attempt' : 'attempts'}${
                  line.last === null ? ' · no date recorded' : ` · last ${line.last.slice(0, 10)}`
                } · ${line.policies.map((policy) => `${policy.policy} ${policy.attempts}`).join(', ')}`}
              </p>
            ))}
          </div>
        ) : null}

        {ranked === null ? (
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
                <span className="corpus-rig mono">
                  {row.rig === null ? 'rig unknown' : row.rig.hostname}
                </span>
              </button>
              <div className="corpus-row-acts">
                <button
                  type="button"
                  className={compare.includes(keyOf(row)) ? 'corpus-compare is-chosen' : 'corpus-compare'}
                  data-compare={keyOf(row)}
                  aria-pressed={compare.includes(keyOf(row))}
                  onClick={() => toggleCompare(row)}
                >
                  {compare.includes(keyOf(row)) ? 'comparing' : 'compare'}
                </button>
              </div>
              {row.rig === null ? null : <p className="corpus-note mono">{`rig ${rigLine(row.rig)}`}</p>}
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
        ) : null}

        {sessions.length === 0 ? null : (
          <section className="corpus-sessions" data-terminal-sessions={sessions.length}>
            <p className="corpus-count mono">shell sessions, newest first</p>
            <ul>
              {sessions.map((session) => (
                <li key={session.id} className="corpus-session" data-terminal-session-row={session.id}>
                  <span className="corpus-session-iteration mono">{session.iteration ?? 'unattached'}</span>
                  <span className="mono">
                    {session.commands.length} {session.commands.length === 1 ? 'line' : 'lines'}
                  </span>
                  <span className="mono">
                    {session.state}
                    {session.exitCode === null ? '' : ` ${session.exitCode}`}
                  </span>
                  <span className="mono">{session.commands[0] ?? session.argv.join(' ')}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {compared === null ? null : (
          <div className="corpus-diff" data-corpus-diff={`${compared.left}|${compared.right}`}>
            {compared.absence === null ? (
              (() => {
                const comparison = diffComposed(compared.composed[0] ?? null, compared.composed[1] ?? null, {
                  left: compared.left,
                  right: compared.right,
                });
                const checkpoint = fieldAbsence(
                  'checkpoint',
                  rows.find((row) => keyOf(row) === compared.left)?.checkpoint ?? null,
                  rows.find((row) => keyOf(row) === compared.right)?.checkpoint ?? null,
                );
                return (
                  <>
                    <p className="corpus-diff-head mono">{`${compared.left} \u2194 ${compared.right} \u00b7 ${comparison.sentence}`}</p>
                    {/* The sections first, because which part of the config moved is the
                        question; the lines below are the detail and are capped, with the count
                        of what was left out stated rather than dropped. */}
                    <ol className="corpus-diff-sections">
                      {comparison.sections.map((section) => (
                        <li key={section.section} className="corpus-diff-section mono" data-section={section.section}>
                          {sectionLine(section)}
                        </li>
                      ))}
                    </ol>
                    {comparison.differences.length === 0 ? null : (
                      <ol className="corpus-diff-lines">
                        {comparison.differences.slice(0, DIFF_LINES).map((difference) => (
                          <li key={difference.key} className="corpus-diff-line mono" data-kind={difference.kind}>
                            {differenceLine(difference)}
                          </li>
                        ))}
                      </ol>
                    )}
                    {comparison.differences.length <= DIFF_LINES ? null : (
                      <p className="corpus-absence mono" data-corpus-diff-more>
                        {`… and ${comparison.differences.length - DIFF_LINES} more, across ${
                          comparison.sections.length
                        } ${comparison.sections.length === 1 ? 'section' : 'sections'}`}
                      </p>
                    )}
                    {comparison.absences.map((absence) => (
                      <p className="corpus-absence mono" key={absence}>
                        {absence}
                      </p>
                    ))}
                    {checkpoint === null ? null : <p className="corpus-absence mono">{checkpoint}</p>}
                    {(() => {
                      const rigs = diffRigs(
                        rows.find((row) => keyOf(row) === compared.left)?.rig ?? null,
                        rows.find((row) => keyOf(row) === compared.right)?.rig ?? null,
                        { left: compared.left, right: compared.right },
                      );
                      return (
                        <>
                          {rigs.absence === null ? null : <p className="corpus-absence mono">{rigs.absence}</p>}
                          {rigs.differences.map((line) => (
                            <p className="corpus-diff-line mono" key={line} data-kind="changed">
                              {line}
                            </p>
                          ))}
                          {rigs.absence === null && rigs.differences.length === 0 ? (
                            <p className="corpus-absence mono">
                              rig: both attempts ran on the same machine, field for field
                            </p>
                          ) : null}
                        </>
                      );
                    })()}
                  </>
                );
              })()
            ) : (
              <p className="corpus-absence mono">{compared.absence}</p>
            )}
          </div>
        )}
        </>
        ) : null}
      </section>
    </div>
  );
}
