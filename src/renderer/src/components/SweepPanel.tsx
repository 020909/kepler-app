import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useKeplerStore } from '@renderer/state/store';
import { refusalSentence } from '../../../shared/refusal';
import { sweepSentence, winnerOf, type SweepDefinition, type SweepRecord } from '../../../shared/sweep';
import {
  EMPTY_SWEEP,
  METRIC_DIRECTIONS,
  SWEEP_STOP_KINDS,
  askLine,
  baseLine,
  definitionFrom,
  editorFrom,
  knobLine,
  runLine,
  runRefusal,
  runValues,
  spendLine,
  spentLine,
  stopLine,
  winnerLine,
  type SweepEditor,
} from '../../../shared/sweep-view';
import { sweepFromHash, type SweepFixture } from './sweep-fixtures';

/**
 * A sweep, which is one question asked N times with one knob moved (D3).
 *
 * Three things live here that no other surface in the product has:
 *
 * - The definition is **editable**: the base fit, the knobs and their ranges, the metric and its
 *   direction, and the rule that stops it. Saving it rewrites the same row, because a sweep is a
 *   definition rather than a cache of its runs.
 * - The **spend is stated before it runs**. This is the one object in the product that spends a
 *   person's quota N times without being asked N times, so the line above the button says how many
 *   GPU sessions these knobs will cost, from the definition's own arithmetic.
 * - Each run is a **row carrying its own value**, and a run that produced no metric says in words
 *   that it measured nothing and why. A zero would be a measurement, and a gap would be a sweep
 *   that quietly reports the best of its survivors.
 *
 * The winner's `promote` calls the channel the sweep book already registers. The book keeps the
 * promoted attempt but does not expose it back through the record, so this panel can say what it
 * promoted in this session and cannot claim it after a restart; `KNOWN-DEFECTS.md` says so.
 */
export function SweepPanel(): JSX.Element | null {
  const open = useKeplerStore((state) => state.sweepOpen);
  const close = useKeplerStore((state) => state.setSweepOpen);
  const datasetRoot = useKeplerStore((state) =>
    state.dataset.status === 'ready' ? state.dataset.index.root : null,
  );

  const [definitions, setDefinitions] = useState<readonly SweepDefinition[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [record, setRecord] = useState<SweepRecord | null>(null);
  const [editor, setEditor] = useState<SweepEditor>(EMPTY_SWEEP);
  /** Why the last save, run or promote did not happen, in the channel's own words. */
  const [refusal, setRefusal] = useState<string | null>(null);
  /** What this panel cannot do at all, when there is no book to read. */
  const [absence, setAbsence] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  /**
   * The attempt promoted in this session. The record does not carry it, so the panel keeps it here
   * and says plainly that it does not survive a restart.
   */
  const [promoted, setPromoted] = useState<{ readonly sweep: string; readonly attemptId: string } | null>(null);
  /**
   * The fixture standing in for the book, when a capture asked for one. Every read goes through it
   * so that selecting another saved sweep does not fall back to the real (empty) book halfway
   * through a frame and quietly redraw the first sweep's runs under a second sweep's name.
   */
  const [standIn, setStandIn] = useState<SweepFixture | null>(null);

  /**
   * The runner reports each question as it is asked. The listener is installed once per open and
   * only writes state, so there is nothing for it to hold stale.
   */
  const report = useRef<(text: string) => void>(() => undefined);
  report.current = (text: string) => setProgress(text);

  const select = useCallback((definition: SweepDefinition) => {
    setSelectedId(definition.id);
    setEditor(editorFrom(definition));
    setRefusal(null);
  }, []);

  useEffect(() => {
    if (!open) return undefined;

    setRefusal(null);
    setPromoted(null);
    setProgress(null);

    const fixture = sweepFromHash(window.location.hash);
    if (fixture !== null) {
      setStandIn(fixture);
      setDefinitions(fixture.definitions);
      const first = fixture.definitions[0];
      if (first === undefined) return undefined;
      setRecord(fixture.records[first.id] ?? null);
      setAbsence(null);
      select(first);
      return undefined;
    }
    setStandIn(null);

    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.sweeps !== 'function') {
      setAbsence('nothing was read: this build exposes no sweep book');
      return undefined;
    }

    let live = true;
    void bridge
      .sweeps()
      .catch(() => [] as readonly SweepDefinition[])
      .then((read) => {
        if (!live) return;
        setDefinitions(read);
        setAbsence(null);
        const first = read[0];
        if (first === undefined) {
          setSelectedId(null);
          setRecord(null);
          setEditor({ ...EMPTY_SWEEP, takes: datasetRoot ?? '' });
          return;
        }
        select(first);
        void bridge
          .sweep(first.id)
          .catch(() => null)
          .then((one) => {
            if (live) setRecord(one);
          });
      });
    return () => {
      live = false;
    };
  }, [open, datasetRoot, select]);

  useEffect(() => {
    if (!open) return undefined;
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.onSweepProgress !== 'function') return undefined;
    return bridge.onSweepProgress((update) => report.current(`${update.text}`));
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  /** The definition this editor describes right now, or the sentence saying why it is none yet. */
  const built = useMemo(() => definitionFrom(editor, new Date().toISOString()), [editor]);
  const draft = 'definition' in built ? built.definition : null;
  const draftRefusal = 'refusal' in built ? built.refusal : null;

  /** The record of the definition on screen; an edited definition's runs are its own, not its draft's. */
  const shown = record !== null && record.definition.id === selectedId ? record : null;
  const winner = shown === null ? null : winnerOf(shown.definition, shown.runs);

  const patch = (next: Partial<SweepEditor>): void => {
    setEditor((editing) => ({ ...editing, ...next }));
    setRefusal(null);
  };

  const save = (): Promise<SweepDefinition | null> => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.saveSweep !== 'function') {
      setRefusal('this build exposes no channel to save a sweep definition');
      return Promise.resolve(null);
    }
    const made = definitionFrom(editor, new Date().toISOString());
    if ('refusal' in made) {
      setRefusal(made.refusal);
      return Promise.resolve(null);
    }
    return bridge
      .saveSweep(made.definition)
      .then((saved) => {
        setDefinitions((known) => [saved, ...known.filter((one) => one.id !== saved.id)]);
        select(saved);
        return saved;
      })
      .catch((error: unknown) => {
        setRefusal(refusalSentence(error));
        return null;
      });
  };

  const run = (): void => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.runSweep !== 'function') {
      setRefusal('this build exposes no channel to run a sweep');
      return;
    }
    // The definition on screen is saved first, so the runs a person reads are the runs the fields
    // describe: a run of the previous version of an edited definition would be a row nobody asked for.
    void save().then((saved) => {
      if (saved === null) return;
      const why = runRefusal(saved);
      if (why !== null) {
        setRefusal(why);
        return;
      }
      setRunning(true);
      setProgress('asking the first question');
      void bridge
        .runSweep(saved.id)
        .then((after) => {
          setRecord(after);
          setRunning(false);
          setProgress(null);
        })
        .catch((error: unknown) => {
          setRunning(false);
          setProgress(null);
          setRefusal(refusalSentence(error));
        });
    });
  };

  const promote = (attemptId: string): void => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.promoteSweep !== 'function' || selectedId === null) {
      setRefusal('this build exposes no channel to promote a run');
      return;
    }
    const sweep = selectedId;
    void bridge
      .promoteSweep({ id: sweep, attemptId })
      .then((after) => {
        setRecord(after);
        setPromoted({ sweep, attemptId });
        setRefusal(null);
      })
      .catch((error: unknown) => setRefusal(refusalSentence(error)));
  };

  if (!open) return null;

  const text = (value: string, key: keyof SweepEditor, field: string): JSX.Element => (
    <label className="sweep-field">
      <span className="sweep-label mono">{value}</span>
      <input
        className="sweep-input"
        data-sweep-field={field}
        value={editor[key] as string}
        onChange={(event) => patch({ [key]: event.target.value } as Partial<SweepEditor>)}
        spellCheck={false}
      />
    </label>
  );

  return (
    <div className="sweep-scrim" role="dialog" aria-modal="true" aria-label="A sweep">
      <section className="sweep" data-sweep={selectedId === null ? 'new' : 'defined'}>
        <header className="sweep-head">
          <p className="sweep-title">A sweep</p>
          <p className="sweep-summary mono" data-sweep-summary>
            {absence ??
              (shown !== null
                ? sweepSentence(shown)
                : draft !== null
                  ? askLine(draft)
                  : 'no sweep is open: define one below, or open one this machine has saved')}
          </p>
          <button type="button" className="sweep-close" onClick={() => close(false)} aria-label="Close the sweep">
            Esc
          </button>
        </header>

        {refusal === null ? null : (
          <p className="sweep-refusal mono" data-sweep-refusal>
            {refusal}
          </p>
        )}

        <div className="sweep-body">
          <nav className="sweep-list" aria-label="Saved sweeps">
            <p className="sweep-list-title mono">Saved sweeps</p>
            <ol className="sweep-definitions" data-sweep-definitions>
              {definitions.map((definition) => (
                <li key={definition.id}>
                  <button
                    type="button"
                    className="sweep-definition"
                    data-sweep-definition={definition.id}
                    data-selected={definition.id === selectedId ? 'yes' : 'no'}
                    onClick={() => {
                      select(definition);
                      if (standIn !== null) {
                        setRecord(standIn.records[definition.id] ?? null);
                        return;
                      }
                      const bridge = typeof window === 'undefined' ? undefined : window.kepler;
                      if (bridge === undefined || typeof bridge.sweep !== 'function') return;
                      void bridge
                        .sweep(definition.id)
                        .catch(() => null)
                        .then((one) => setRecord(one));
                    }}
                  >
                    <span className="sweep-definition-name">{definition.name}</span>
                    <span className="sweep-definition-knobs mono">{knobLine(definition)}</span>
                  </button>
                </li>
              ))}
            </ol>
            {definitions.length === 0 ? (
              <p className="sweep-empty mono" data-sweep-nosaved>
                nothing has been saved yet
              </p>
            ) : null}
            <button
              type="button"
              className="sweep-new mono"
              data-sweep-new
              onClick={() => {
                setSelectedId(null);
                setRecord(null);
                setPromoted(null);
                setRefusal(null);
                setEditor({ ...EMPTY_SWEEP, takes: datasetRoot ?? '' });
              }}
            >
              define another sweep
            </button>
          </nav>

          <div className="sweep-main">
            <div className="sweep-editor">
              <p className="sweep-section mono">What it asks</p>
              <div className="sweep-fields">
                {text('name', 'name', 'name')}
                {text('takes', 'takes', 'takes')}
                {text('kernel', 'slug', 'slug')}
                <label className="sweep-field sweep-gpu">
                  <span className="sweep-label mono">gpu</span>
                  <input
                    className="sweep-check"
                    type="checkbox"
                    data-sweep-field="gpu"
                    checked={editor.gpu}
                    onChange={(event) => patch({ gpu: event.target.checked })}
                  />
                  <span className="sweep-note mono">
                    {editor.gpu ? 'each run spends quota' : 'runs on the CPU'}
                  </span>
                </label>
                {text('base episodes', 'episodes', 'episodes')}
                {text('base epochs', 'epochs', 'epochs')}
                {text('episodes knob', 'episodeValues', 'episode-knob')}
                {text('epochs knob', 'epochValues', 'epoch-knob')}
                {text('metric', 'metric', 'metric')}
                <label className="sweep-field">
                  <span className="sweep-label mono">better</span>
                  <select
                    className="sweep-input"
                    data-sweep-field="direction"
                    value={editor.direction}
                    onChange={(event) =>
                      patch({ direction: event.target.value as SweepEditor['direction'] })
                    }
                  >
                    {METRIC_DIRECTIONS.map((direction) => (
                      <option key={direction} value={direction}>
                        {direction === 'none' ? 'not comparable' : direction}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sweep-field">
                  <span className="sweep-label mono">stops</span>
                  <select
                    className="sweep-input"
                    data-sweep-field="stop"
                    value={editor.stop}
                    onChange={(event) => patch({ stop: event.target.value as SweepEditor['stop'] })}
                  >
                    {SWEEP_STOP_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {kind === 'all'
                          ? 'after every question'
                          : kind === 'max-runs'
                            ? 'after a number of runs'
                            : 'when a run is worse than the best'}
                      </option>
                    ))}
                  </select>
                </label>
                {editor.stop === 'all' ? null : (
                  <label className="sweep-field">
                    <span className="sweep-label mono">
                      {editor.stop === 'max-runs' ? 'runs' : 'distance'}
                    </span>
                    <input
                      className="sweep-input"
                      data-sweep-field="stopValue"
                      value={editor.stopValue}
                      onChange={(event) => patch({ stopValue: event.target.value })}
                      spellCheck={false}
                    />
                  </label>
                )}
              </div>

              <div className="sweep-sentences">
                {draft === null ? (
                  <p className="sweep-refusal mono" data-sweep-draft-refusal>
                    {draftRefusal}
                  </p>
                ) : (
                  <>
                    <p className="sweep-sentence mono" data-sweep-base>
                      {baseLine(draft)}
                    </p>
                    <p className="sweep-sentence mono" data-sweep-ask>
                      {askLine(draft)}
                    </p>
                    <p className="sweep-sentence mono" data-sweep-stop-line>
                      {stopLine(draft)}
                    </p>
                    <p className="sweep-spend" data-sweep-spend>
                      {spendLine(draft)}
                    </p>
                  </>
                )}
              </div>

              <div className="sweep-acts">
                <button type="button" className="sweep-save mono" data-sweep-save onClick={() => void save()}>
                  save the definition
                </button>
                <button
                  type="button"
                  className="sweep-run"
                  data-sweep-run
                  data-running={running ? 'yes' : 'no'}
                  onClick={run}
                >
                  {running ? 'asking…' : 'run this sweep'}
                </button>
              </div>
              {progress === null ? null : (
                <p className="sweep-progress mono" data-sweep-progress>
                  {progress}
                </p>
              )}
            </div>

            <div className="sweep-runs">
              <p className="sweep-section mono">What the runs reported</p>
              <ol className="sweep-run-rows" data-sweep-runs>
                {(shown?.runs ?? []).map((row) => {
                  const best = winner !== null && winner.attemptId === row.attemptId;
                  return (
                    <li
                      key={row.attemptId}
                      className="sweep-row"
                      data-sweep-row={row.attemptId}
                      data-best={best ? 'yes' : 'no'}
                      data-measured={row.metric === null ? 'no' : 'yes'}
                    >
                      <span className="sweep-at mono">{runValues(row)}</span>
                      <span className="sweep-state mono">{row.state}</span>
                      <span className="sweep-value mono" data-sweep-value={row.attemptId}>
                        {shown === null ? '' : runLine(shown.definition, row)}
                      </span>
                      <span className="sweep-where mono">
                        {row.gpu ? 'gpu' : 'cpu'} · {row.attemptId}
                      </span>
                      {best && shown !== null ? (
                        <span className="sweep-promote">
                          <button
                            type="button"
                            className="sweep-promote-button"
                            data-sweep-promote={row.attemptId}
                            onClick={() => promote(row.attemptId)}
                          >
                            promote this run
                          </button>
                          <span className="sweep-note mono">
                            {promoted !== null && promoted.attemptId === row.attemptId && promoted.sweep === shown.definition.id
                              ? 'promoted in this session'
                              : 'the winner, by the record\u2019s own arithmetic'}
                          </span>
                        </span>
                      ) : null}
                    </li>
                  );
                })}
                {shown === null || shown.runs.length === 0 ? (
                  <li className="sweep-empty mono" data-sweep-noruns>
                    {shown === null
                      ? 'this definition has not been run, so it has no rows'
                      : 'no run has reported yet'}
                  </li>
                ) : null}
              </ol>
              <p className="sweep-winner mono" data-sweep-winner>
                {shown === null ? '' : (winnerLine(shown.definition, shown.runs) ?? '')}
              </p>
              <p className="sweep-foot mono" data-sweep-spent>
                {shown === null
                  ? draft === null
                    ? 'nothing has been spent: this definition cannot run yet'
                    : spendLine(draft)
                  : spentLine(shown)}
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

