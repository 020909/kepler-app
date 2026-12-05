import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import { FAILURE_MODES } from '../../../../shared/failures';
import { refusalSentence } from '../../../../shared/refusal';
import type { ModelTestRecord } from '../../../../main/model-test/kaggle-eval';
import './modeltest.css';

/**
 * K31: score trials on the real robot. The operator names the checkpoint and the tasks, then walks
 * the starts in order, pressing S (success), F (fail) or N (skip, left out). Each start is a seed,
 * so the same starts on another checkpoint, or in simulation, pair with these trial by trial.
 */
type Outcome = boolean | null | undefined;

export function RealTrialsSheet({
  project,
  onSaved,
  earlier = [],
}: {
  readonly project: string | null;
  readonly onSaved: (run: ModelTestRecord) => void;
  /** Finished real-robot runs this one can be compared against, start by start, while scoring. */
  readonly earlier?: readonly ModelTestRecord[];
}): JSX.Element | null {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [open, setOpen] = useState(false);
  const [modelName, setModelName] = useState('');
  const [tasks, setTasks] = useState('pick-cube');
  const [perTask, setPerTask] = useState(10);
  const [seed, setSeed] = useState(1000);
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const [at, setAt] = useState(0);
  /** Why a start failed, by its key; set with 1 to 5 right after F. */
  const [modes, setModes] = useState<Record<string, string>>({});
  const [lastFailed, setLastFailed] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [against, setAgainst] = useState('');
  const [live, setLive] = useState<{ line: string; sentence: string; decided: boolean } | null>(null);
  const realRuns = earlier.filter((run) => run.state === 'done' && run.request.benchmark.startsWith('real:'));

  const trials = useMemo(() => {
    const names = tasks.split(',').map((name) => name.trim()).filter((name) => /^[\w.:-]{1,64}$/.test(name));
    return names.flatMap((task) => Array.from({ length: perTask }, (_, i) => ({ task, seed: seed + i, key: `${task}/${String(seed + i)}` })));
  }, [tasks, perTask, seed]);

  const mark = useCallback(
    (value: boolean | null) => {
      const trial = trials[at];
      if (trial === undefined) return;
      setOutcomes((current) => ({ ...current, [trial.key]: value }));
      setLastFailed(value === false ? trial.key : null);
      if (value !== false) setModes((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== trial.key)));
      setAt((current) => Math.min(current + 1, trials.length));
    },
    [at, trials],
  );

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      /** Typing in a field, or choosing in a list, is not scoring a trial. */
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 's') mark(true);
      else if (key === 'f') mark(false);
      else if (key === 'n') mark(null);
      else if (key === 'backspace') setAt((current) => Math.max(0, current - 1));
      else if (/^[1-5]$/.test(key) && lastFailed !== null) {
        const mode = FAILURE_MODES[Number(key) - 1]!;
        setModes((current) => ({ ...current, [lastFailed]: mode }));
      }
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, mark, lastFailed]);

  /** The reading after every trial: the interval so far, or whether the comparison is decided. */
  useEffect(() => {
    if (!open || typeof bridge?.modelTestRealLive !== 'function') return undefined;
    let cancelled = false;
    void bridge
      .modelTestRealLive({ trials: trials.map((trial) => ({ task: trial.task, seed: trial.seed, success: outcomes[trial.key] ?? null })), ...(against === '' ? {} : { against }) })
      .then((answer) => !cancelled && setLive(answer))
      .catch(() => !cancelled && setLive(null));
    return () => {
      cancelled = true;
    };
  }, [bridge, open, trials, outcomes, against]);

  /** Comparing against an earlier run starts from its tasks and seeds, so every trial pairs. */
  const pickEarlier = (id: string): void => {
    setAgainst(id);
    const run = realRuns.find((one) => one.id === id);
    if (run === undefined) return;
    const names = run.request.benchmark.slice('real:'.length).split('+').filter((name) => name !== '');
    if (names.length > 0) {
      setTasks(names.join(', '));
      setPerTask(Math.max(1, Math.min(200, Math.round(run.request.episodes / names.length) || 1)));
    }
    setSeed(run.request.seed);
  };

  if (typeof bridge?.modelTestReal !== 'function') return null;
  const scored = trials.filter((trial) => outcomes[trial.key] === true || outcomes[trial.key] === false);
  const wins = scored.filter((trial) => outcomes[trial.key] === true).length;

  const save = (): void => {
    setBusy(true);
    setNote(null);
    void bridge
      .modelTestReal!({
        modelName: modelName.trim(),
        taskSet: trials.map((trial) => trial.task).filter((task, i, all) => all.indexOf(task) === i).join('+').slice(0, 64) || 'task',
        seed,
        trials: trials.map((trial) => ({ task: trial.task, seed: trial.seed, success: outcomes[trial.key] ?? null, mode: modes[trial.key] ?? null })),
        project,
      })
      .then((run) => {
        setOpen(false);
        setOutcomes({});
        setModes({});
        setLastFailed(null);
        setAt(0);
        onSaved(run);
      })
      .catch((error: unknown) => setNote(refusalSentence(error)))
      .finally(() => setBusy(false));
  };

  const current = trials[at];
  return (
    <details className="model-test-open" data-real-trials open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary title="Score trials on the real robot, start by start; Kepler gives the honest range, compares checkpoints on the same starts, and can tighten the range with a simulation run">Real robot…</summary>
      {open ? (
        <div className="model-test-sheet" data-real-sheet>
          <input className="model-test-search" aria-label="Checkpoint" placeholder="Checkpoint or model, such as step 20000" value={modelName} onChange={(event) => setModelName(event.target.value)} />
          <div className="model-test-sim">
            <input className="model-test-host" aria-label="Tasks" placeholder="tasks, comma separated" value={tasks} onChange={(event) => setTasks(event.target.value)} spellCheck={false} />
            <label className="model-test-trust" title="Starts per task; each start is a seed">
              <input className="model-test-host model-test-replan" type="number" min={1} max={200} value={perTask} onChange={(event) => setPerTask(Math.max(1, Math.min(200, Number(event.target.value) || 1)))} />
              per task
            </label>
            <label className="model-test-trust" title="The first start's seed; use the same one on every checkpoint so trials pair">
              from
              <input className="model-test-host model-test-replan model-test-seed" aria-label="First seed" type="number" min={0} value={seed} onChange={(event) => setSeed(Math.max(0, Number(event.target.value) || 0))} />
            </label>
          </div>
          {realRuns.length === 0 ? null : (
            <select className="model-test-host" aria-label="Compare with an earlier real run" data-real-against value={against} onChange={(event) => pickEarlier(event.target.value)}>
              <option value="">No comparison</option>
              {realRuns.map((run) => (
                <option key={run.id} value={run.id}>{`Compare with ${run.request.modelId} (${run.line})`}</option>
              ))}
            </select>
          )}
          <p className="model-test-label" data-real-current aria-live="polite">
            {current === undefined ? `All ${String(trials.length)} starts done` : `${current.task} · start ${String(current.seed)} · ${String(at + 1)} of ${String(trials.length)}`}
          </p>
          <div className="model-test-switch" role="group" aria-label="Outcome">
            <button type="button" onClick={() => mark(true)} disabled={current === undefined} title="Success (S)">Success S</button>
            <button type="button" onClick={() => mark(false)} disabled={current === undefined} title="Fail (F)">Fail F</button>
            <button type="button" onClick={() => mark(null)} disabled={current === undefined} title="Skip: left out, not counted as a failure (N)">Skip N</button>
          </div>
          {lastFailed === null ? null : (
            <div className="model-test-switch" role="group" aria-label="Why it failed" data-real-why>
              {FAILURE_MODES.map((mode, index) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={modes[lastFailed] === mode}
                  title={`Why that start failed: ${mode} (${String(index + 1)})`}
                  onClick={() => setModes((current) => ({ ...current, [lastFailed]: mode }))}
                >
                  {`${mode} ${String(index + 1)}`}
                </button>
              ))}
            </div>
          )}
          <div className="model-test-run">
            <span className="model-test-budget" data-real-tally data-real-decided={live?.decided === true ? 'yes' : 'no'} title={live?.sentence ?? 'Backspace goes back one start'}>
              {live?.line ?? `${String(wins)} of ${String(scored.length)} succeeded`}
            </span>
            <button type="button" className="model-test-go" data-real-save disabled={busy || scored.length === 0 || modelName.trim() === ''} onClick={save}>
              {busy ? 'Saving' : 'Save trials'}
            </button>
          </div>
          {note === null ? null : <p className="model-test-note" title={note}>{note}</p>}
        </div>
      ) : null}
    </details>
  );
}
