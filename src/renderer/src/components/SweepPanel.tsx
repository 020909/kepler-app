import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useKeplerStore } from '@renderer/state/store';
import { refusalSentence } from '../../../shared/refusal';
import {
  SWEEP_METRICS,
  metricChoice,
  pruneStates,
  sweepSentence,
  winnerOf,
  type SweepDefinition,
  type SweepPruned,
  type SweepRecord,
  type SweepRun,
} from '../../../shared/sweep';
import type { SequenceState } from '../../../shared/seq';
import {
  EMPTY_SWEEP,
  SWEEP_STOP_KINDS,
  askLine,
  baseLine,
  definitionFrom,
  editorFrom,
  knobLine,
  metricLine,
  prunedLine,
  pruneLine,
  runLine,
  runRefusal,
  runValues,
  spendLine,
  spentLine,
  stopLine,
  winnerLine,
  type SweepEditor,
} from '../../../shared/sweep-view';
import type { AttemptRecord } from '../../../shared/attempt';
import { quotaWindow, sessionsOf, type QuotaWindow } from '../../../shared/quota';
import { sequenceAbsence, sequenceLine, sequenceReading, sequenceTies } from '../../../shared/seq';
import { sweepFromHash, type SweepFixture } from './sweep-fixtures';

/** Where a rate sits on the track, as a percentage of its width, from the rate itself. */
function at(value: number): string {
  return `${(Math.min(1, Math.max(0, value)) * 100).toFixed(2)}%`;
}

/**
 * The boundary, drawn from the record's own reading.
 *
 * Three ticks because a paired rate is read against three places: no win at all, an even split, and
 * every pair a win. The interval the capital has not rejected is the band, the running rate is the
 * line, and the verdict is the boundary code's sentence rather than one assembled here. When there
 * is no reading the strip says which absence it is instead of drawing an empty track, because an
 * empty track reads as a zero and a zero is a measurement.
 */
function SweepSequence(options: {
  readonly state: SequenceState | null;
  readonly absence: string | null;
  readonly stopped: string | null;
}): JSX.Element {
  const { state } = options;
  if (state === null) {
    return (
      <div className="sweep-sequence" data-sweep-sequence data-decided="none">
        <p className="sweep-sequence-absent mono" data-sweep-seq-verdict>
          {sequenceAbsence(options.absence)}
        </p>
      </div>
    );
  }
  const ties = sequenceTies(state);
  return (
    <div
      className="sweep-sequence"
      data-sweep-sequence
      data-decided={state.decided ? 'yes' : 'no'}
      data-pairs={state.pairs}
      data-budget={state.budget}
      data-side={state.side ?? 'none'}
    >
      <div className="sweep-sequence-head">
        <span className="sweep-sequence-title mono">Where the boundary stands</span>
        <span className="sweep-sequence-reading mono" data-sweep-seq-reading>
          {sequenceReading(state)}
        </span>
      </div>
      <div className="sweep-track">
        {[0, 0.5, 1].map((tick) => (
          <span
            key={tick}
            className="sweep-track-tick"
            data-sweep-seq-tick={tick === 0.5 ? 'half' : `${tick}`}
            style={{ left: at(tick) }}
          >
            <span className="sweep-track-label mono">
              {tick === 0 ? 'no pair' : tick === 0.5 ? 'even' : 'every pair'}
            </span>
          </span>
        ))}
        <span
          className="sweep-track-band"
          data-sweep-seq-band
          style={{ left: at(state.low), width: at(Math.max(0, state.high - state.low)) }}
        />
        <span className="sweep-track-rate" data-sweep-seq-rate style={{ left: at(state.rate) }} />
      </div>
      <p className="sweep-verdict mono" data-sweep-seq-verdict>
        {sequenceLine(state)}
      </p>
      {ties === null ? null : (
        <p className="sweep-sequence-ties mono" data-sweep-seq-ties>
          {ties}
        </p>
      )}
      {options.stopped === null ? null : (
        <p className="sweep-sequence-stop mono" data-sweep-seq-stop>
          stopped by: {options.stopped}
        </p>
      )}
    </div>
  );
}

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
 * The strip above the rows is the **parallel coordinates** view of the same runs: one vertical axis
 * per knob the definition moves, one line per trial, coloured by the metric so the shape of the
 * answer is visible before anybody reads a number. Values are the axes' own ranges, not zero based,
 * because a sweep about episodes 10 to 40 has nothing to say about episode 0.
 * Above the rows sits the **sequential stop**: the boundary at the pair count the record reports,
 * drawn as three ticks and the interval the capital has not rejected, with the verdict the boundary
 * code computed. A sweep may stop early on that boundary, so the card has to say at which pair count
 * it stopped and which rule did it — a stopped sweep whose stopping rule is invisible is a number
 * chosen after the fact.
 *
 * The winner's `promote` calls the channel the sweep book already registers. The book keeps the
 * promoted attempt but does not expose it back through the record, so this panel can say what it
 * promoted in this session and cannot claim it after a restart; `KNOWN-DEFECTS.md` says so.
 */
/** Where a value sits on its axis, from that axis's own range, as a percentage from the top. */
function onAxis(value: number, low: number, high: number): number {
  if (high === low) return 50;
  return (1 - (value - low) / (high - low)) * 100;
}

/**
 * The swept knobs as parallel axes, with one line per trial.
 *
 * The colour is the metric's rank among the trials that measured one, from the worst to the best, so
 * the eye finds the winner before the table does. A trial that measured nothing is drawn dashed in
 * the neutral ink and named underneath: its knobs are facts, so it is placed; its colour is not, so
 * it is not given one, and it is never drawn as if it had scored zero.
 */
function SweepCoordinates(options: {
  readonly definition: SweepDefinition;
  readonly runs: readonly SweepRun[];
}): JSX.Element {
  const { definition, runs } = options;
  const knobs = definition.knobs;
  const measured = runs.filter((run): run is SweepRun & { metric: number } => run.metric === null ? false : true);
  const best = winnerOf(definition, runs);
  const worst = measured.reduce<number | null>((value, run) => {
    if (value === null) return run.metric;
    return definition.metric.direction === 'higher' ? Math.min(value, run.metric) : Math.max(value, run.metric);
  }, null);
  const bestValue = best?.metric ?? null;
  const colourOf = (metric: number | null): string => {
    if (metric === null || bestValue === null || worst === null || bestValue === worst) return 'var(--mute)';
    const share = (metric - worst) / (bestValue - worst);
    const percent = Math.round(Math.min(1, Math.max(0, definition.metric.direction === 'higher' ? share : 1 - share)) * 100);
    return `color-mix(in srgb, var(--pass) ${percent}%, var(--stone))`;
  };
  const across = (index: number): number => (knobs.length === 1 ? 320 : 90 + index * (940 / (knobs.length - 1)));
  const unmeasured = runs.filter((run) => run.metric === null);

  return (
    <div className="sweep-coordinates" data-sweep-coordinates data-trials={runs.length}>
      <p className="sweep-section mono">Where the trials sit</p>
      {knobs.length === 0 ? (
        <p className="sweep-note mono" data-sweep-coordinates-absent>
          no axis to draw: this sweep moves no knob
        </p>
      ) : (
        <svg
          className="sweep-axes"
          viewBox="0 0 1120 168"
          role="img"
          aria-label={`${runs.length} trials across ${knobs.map((knob) => knob.name).join(', ')}, coloured by ${definition.metric.name}`}
        >
          {knobs.map((knob, index) => {
            const values = knob.values.length === 0 ? [definition.base[knob.name]] : knob.values;
            const low = Math.min(...values);
            const high = Math.max(...values);
            return (
              <g key={knob.name} data-sweep-axis={knob.name}>
                <line className="sweep-axis" x1={across(index)} y1={26} x2={across(index)} y2={130} />
                <text className="sweep-axis-name mono" x={across(index)} y={16} textAnchor="middle">
                  {knob.name}
                </text>
                <text className="sweep-axis-range mono" x={across(index)} y={146} textAnchor="middle">
                  {low === high ? `${low}` : `${low}\u2013${high}`}
                </text>
              </g>
            );
          })}
          {runs.map((run) => {
            const points = knobs.map((knob, index) => {
              const values = knob.values.length === 0 ? [definition.base[knob.name]] : knob.values;
              const low = Math.min(...values);
              const high = Math.max(...values);
              const value = run.values[knob.name] ?? definition.base[knob.name];
              return `${across(index)},${(26 + (onAxis(value, low, high) / 100) * 104).toFixed(2)}`;
            });
            const colour = colourOf(run.metric);
            return knobs.length === 1 ? (
              <circle
                key={run.attemptId}
                data-sweep-trial={run.attemptId}
                cx={points[0]!.split(',')[0]}
                cy={points[0]!.split(',')[1]}
                r={3.2}
                fill={colour}
                strokeDasharray={run.metric === null ? '2 2' : undefined}
              />
            ) : (
              <polyline
                key={run.attemptId}
                data-sweep-trial={run.attemptId}
                points={points.join(' ')}
                fill="none"
                stroke={colour}
                strokeWidth={1.4}
                strokeDasharray={run.metric === null ? '3 3' : undefined}
              />
            );
          })}
        </svg>
      )}
      <p className="sweep-note mono" data-sweep-coordinates-key>
        {metricLine(definition)}
      </p>
      {unmeasured.length === 0 ? null : (
        <p className="sweep-note mono" data-sweep-coordinates-absent-trials>
          {`no colour for ${unmeasured.map((run) => run.attemptId).join(', ')}: ${
            unmeasured.length === 1 ? 'it' : 'they'
          } measured no ${definition.metric.name}, so the line is dashed rather than placed on the scale`}
        </p>
      )}
    </div>
  );
}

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
   * The week's budget, from the GPU attempts this machine has recorded.
   *
   * It is read from the attempt list rather than from a channel of its own: the sessions the budget
   * counts are the sessions the book already holds, and a second source would be a second answer.
   */
  const [quota, setQuota] = useState<QuotaWindow | null>(null);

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
    if (typeof bridge.attempts === 'function') {
      void bridge
        .attempts(200)
        .catch(() => [] as readonly AttemptRecord[])
        .then((rows) => {
          if (live) setQuota(quotaWindow(sessionsOf(rows), new Date()));
        });
    }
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
  const pruned: ReadonlyMap<string, SweepPruned> = shown === null ? new Map() : pruneStates(shown.definition, shown.runs);
  /** The definition the strip draws: the record's own when there is one, else the draft on screen. */
  const coordinates = shown?.definition ?? draft;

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
                <label className="sweep-field">
                  <span className="sweep-label mono">metric</span>
                  <select
                    className="sweep-input"
                    data-sweep-field="metric"
                    value={editor.metric}
                    onChange={(event) => {
                      const choice = metricChoice(event.target.value);
                      patch({ metric: event.target.value, direction: choice?.direction ?? 'none' });
                    }}
                  >
                    {SWEEP_METRICS.every((choice) => choice.name !== editor.metric) ? (
                      <option value={editor.metric}>
                        {editor.metric === '' ? 'none' : `${editor.metric}, which this build cannot read`}
                      </option>
                    ) : null}
                    {SWEEP_METRICS.map((choice) => (
                      <option key={choice.name} value={choice.name}>
                        {`${choice.name}, ${choice.direction === 'higher' ? 'higher' : 'lower'} is better`}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sweep-field">
                  <span className="sweep-label mono">prune at</span>
                  <input
                    className="sweep-input"
                    data-sweep-field="pruneAt"
                    value={editor.pruneAt}
                    onChange={(event) => patch({ pruneAt: event.target.value })}
                    spellCheck={false}
                  />
                  <span className="sweep-note mono">
                    {editor.pruneAt === '' ? 'every trial runs to its metric' : 'a step of the trial’s own report'}
                  </span>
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
                    <p className="sweep-sentence mono" data-sweep-metric-line>
                      {metricLine(draft)}
                    </p>
                    <p className="sweep-sentence mono" data-sweep-prune-line>
                      {pruneLine(draft)}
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
              {coordinates === null ? null : (
                <SweepCoordinates definition={coordinates} runs={shown?.runs ?? []} />
              )}
              <p className="sweep-section mono">What the runs reported</p>
              <SweepSequence state={shown?.sequence ?? null} absence={shown?.sequenceAbsence ?? null} stopped={shown?.stoppedEarly ?? null} />
              <ol className="sweep-run-rows" data-sweep-runs>
                {(shown?.runs ?? []).map((row) => {
                  const best = winner !== null && winner.attemptId === row.attemptId;
                  const prune = shown === null ? null : (pruned.get(row.attemptId) ?? null);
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
                        {prune === null ? null : (
                          <span className="sweep-cut" data-sweep-pruned={row.attemptId} aria-hidden="true" />
                        )}
                        {shown === null
                          ? ''
                          : prune === null
                            ? runLine(shown.definition, row)
                            : prunedLine(prune, shown.definition.metric.name)}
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
                    : spendLine(draft, quota)
                  : spentLine(shown, quota)}
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

