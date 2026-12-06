import { CHECKPOINT_LAYOUTS } from '../../../../shared/checkpoint-layouts';
import { useCallback, useEffect, useState, type JSX } from 'react';
import { BENCHMARKS, benchmarkById, type BenchmarkId } from '../../../../shared/model-test.ts';
import type { WatchView } from '../../../../main/watch/checkpoints.ts';
import { refusalSentence } from '../../../../shared/refusal';
import '../compare/modeltest.css';
import { watchFromHash } from './watch-fixtures';

/**
 * K31: watch a training run. Each new checkpoint is tested against the one before it on the same
 * episodes, on this machine or a machine of your own, and a regression is named only when the
 * paired interval says so. One line per checkpoint; the full sentence on hover.
 */
export function useWatches(): { views: readonly WatchView[]; refresh: () => void } {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [views, setViews] = useState<readonly WatchView[]>([]);
  const refresh = useCallback(() => {
    const fixture = typeof window === 'undefined' ? null : watchFromHash(window.location.hash);
    if (fixture !== null) {
      setViews(fixture);
      return;
    }
    if (typeof bridge?.watchList !== 'function') return;
    void bridge.watchList().then(setViews).catch(() => undefined);
  }, [bridge]);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 10_000);
    return () => clearInterval(timer);
  }, [refresh]);
  return { views, refresh };
}

export function WatchRunSheet({ onAdded }: { readonly onAdded: () => void }): JSX.Element | null {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [open, setOpen] = useState(false);
  const [runDir, setRunDir] = useState<string | null>(null);
  const [benchmark, setBenchmark] = useState<BenchmarkId>('pusht');
  const [where, setWhere] = useState<'local' | 'ssh'>('ssh');
  const [host, setHost] = useState(() => (typeof localStorage === 'undefined' ? '' : (localStorage.getItem('kepler:ssh-host') ?? '')));
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** K31: any layout and any framework: where checkpoints appear, and the team's own eval. */
  const [pattern, setPattern] = useState('');
  const [command, setCommand] = useState('');
  const [typedRun, setTypedRun] = useState('');
  if (typeof bridge?.watchAdd !== 'function') return null;

  const add = (): void => {
    const folder = runDir ?? (typedRun.trim().startsWith('/') ? typedRun.trim() : null);
    if (folder === null) return;
    setBusy(true);
    setNote(null);
    const picked = BENCHMARKS.find((entry) => entry.id === benchmark)!;
    void bridge
      .watchAdd!({
        runDir: folder,
        benchmark,
        episodes: command.trim() === '' ? (picked.tasks === 1 ? 50 : 5) : 50,
        runner: where,
        ...(where === 'ssh' ? { host: host.trim() } : {}),
        ...(pattern.trim() === '' ? {} : { pattern: pattern.trim() }),
        ...(command.trim() === '' ? {} : { command: command.trim(), evalName: folder.split('/').filter(Boolean).pop() ?? 'eval' }),
      })
      .then(() => {
        setOpen(false);
        setRunDir(null);
        onAdded();
      })
      .catch((error: unknown) => setNote(refusalSentence(error)))
      .finally(() => setBusy(false));
  };

  return (
    <details className="model-test-open" data-watch open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary title="Test every new checkpoint of a training run against the one before it, on the same episodes, and flag a regression only when the paired interval says so">Watch a run</summary>
      {open ? (
        <div className="model-test-sheet" data-watch-sheet>
          <p className="model-test-label">Training run</p>
          <button
            type="button"
            className="model-test-local"
            data-watch-pick
            title="The folder holding checkpoints/<step>/pretrained_model"
            onClick={() => void bridge.openFolder().then((folder) => folder !== null && setRunDir(folder)).catch((error: unknown) => setNote(refusalSentence(error)))}
          >
            {runDir === null ? 'Choose the run folder…' : runDir.split('/').filter(Boolean).slice(-2).join('/')}
          </button>
          <input
            className="model-test-host"
            aria-label="Run folder on the host"
            placeholder="or its path on your machine: /home/me/runs/exp1"
            spellCheck={false}
            autoComplete="off"
            value={typedRun}
            onChange={(event) => setTypedRun(event.target.value)}
            title="When checkpoints live on the training machine, give the run's path there; Kepler looks for them over SSH"
          />
          <select
            className="model-test-host"
            aria-label="Training framework"
            data-watch-layout
            value={CHECKPOINT_LAYOUTS.find((layout) => layout.pattern === pattern.trim())?.id ?? (pattern.trim() === '' ? 'lerobot' : 'custom')}
            onChange={(event) => {
              const layout = CHECKPOINT_LAYOUTS.find((one) => one.id === event.target.value);
              if (layout !== undefined) setPattern(layout.id === 'lerobot' ? '' : layout.pattern);
            }}
            title="Where your framework writes checkpoints inside one run's folder; Custom keeps the pattern you typed"
          >
            {CHECKPOINT_LAYOUTS.map((layout) => (
              <option key={layout.id} value={layout.id} title={`Run folder: ${layout.run}; checkpoints at ${layout.pattern}`}>
                {layout.name}
              </option>
            ))}
            <option value="custom">Custom pattern</option>
          </select>
          <input
            className="model-test-host"
            aria-label="Checkpoint pattern"
            placeholder="checkpoints/{step}/pretrained_model"
            spellCheck={false}
            autoComplete="off"
            value={pattern}
            onChange={(event) => setPattern(event.target.value)}
            title="Where checkpoints appear inside the run, with {step} for the step number and * for any name: ckpt/step_{step}, runs/*/model_{step}.pt"
          />
          <input
            className="model-test-host"
            aria-label="Your eval command"
            placeholder="Your eval: python eval.py --ckpt {checkpoint} --out {out} --episodes {episodes} --seed {seed}"
            spellCheck={false}
            autoComplete="off"
            value={command}
            onChange={(event) => setCommand(event.target.value)}
            title="Optional. Your own eval script, any framework: it writes {out}/kepler_rows.jsonl, one line per episode {task, episode, seed, success}, and Kepler judges each checkpoint against the last"
          />
          <div className="model-test-switches">
            {command.trim() !== '' ? null : (
            <div className="model-test-switch" role="group" aria-label="Benchmark">
              {BENCHMARKS.filter((entry) => entry.id === 'pusht' || entry.id === 'libero-spatial').map((entry) => (
                <button key={entry.id} type="button" aria-pressed={benchmark === entry.id} onClick={() => setBenchmark(entry.id)}>
                  {entry.title}
                </button>
              ))}
            </div>
            )}
            <div className="model-test-switch" role="group" aria-label="Where">
              <button type="button" aria-pressed={where === 'ssh'} onClick={() => setWhere('ssh')} title="A machine of your own over SSH">
                Your machine
              </button>
              <button type="button" aria-pressed={where === 'local'} onClick={() => setWhere('local')} title="This machine, where LeRobot runs (not on Intel Macs)">
                This Mac
              </button>
            </div>
            {where === 'ssh' ? (
              <input className="model-test-host" aria-label="SSH host" placeholder="host from ~/.ssh/config" spellCheck={false} autoComplete="off" value={host} onChange={(event) => setHost(event.target.value)} />
            ) : null}
          </div>
          <div className="model-test-run">
            <span className="model-test-budget" title="Kaggle cannot see checkpoints on this Mac, so a watch runs where they can be read.">No Kaggle time · one test at a time</span>
            <button type="button" className="model-test-go" data-watch-add disabled={busy || (runDir === null && !typedRun.trim().startsWith('/')) || (where === 'ssh' && host.trim() === '')} onClick={add}>
              {busy ? 'Starting' : 'Watch'}
            </button>
          </div>
          {note === null ? null : <p className="model-test-note" title={note}>{note}</p>}
        </div>
      ) : null}
    </details>
  );
}

export function WatchList({ views, onRemove }: { readonly views: readonly WatchView[]; readonly onRemove: (id: string) => void }): JSX.Element | null {
  if (views.length === 0) return null;
  return (
    <section className="model-test-runs" aria-label="Watched runs" data-watch-list={views.length}>
      {views.map((view) => (
        <div key={view.id} className="watch-run" data-watch-run={view.id}>
          <p className="model-test-label">
            <span title={view.runDir}>{`${view.name} · ${benchmarkById(view.benchmark)?.title ?? view.benchmark}`}</span>
            <button type="button" className="model-test-local" onClick={() => onRemove(view.id)} title="Stop watching this run; its tests stay">
              Stop watching
            </button>
          </p>
          {view.training === undefined || view.training === null ? null : (
            <p className="model-test-faults" data-watch-training title={view.training.sentence}>
              {view.training.line}
            </p>
          )}
          <WatchChart view={view} />
          <ul>
            {view.rows.map((row) => (
              <li key={row.testId} className="model-test-row" data-watch-verdict={row.verdict} title={row.sentence}>
                <span className="model-test-dot" data-state={row.verdict === 'regression' ? 'failed' : row.verdict === 'running' ? 'running' : 'done'} aria-hidden="true" />
                <span className="model-test-row-model">{`step ${row.step}`}</span>
                <span className="model-test-row-line">{row.line}</span>
              </li>
            ))}
            {view.waiting === null ? null : (
              <li className="model-test-row" data-watch-verdict="waiting">
                <span className="model-test-dot" data-state="queued" aria-hidden="true" />
                <span className="model-test-row-model">{`step ${view.waiting}`}</span>
                <span className="model-test-row-line">Waiting for the test before it</span>
              </li>
            )}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** The chart's numbers: x per step, the loss line (scaled to its own range) and success with its interval. */
export function watchChartModel(view: Pick<WatchView, 'rows' | 'lossCurve' | 'diverged'>): {
  readonly steps: readonly number[];
  readonly loss: readonly { readonly step: number; readonly y: number }[];
  readonly success: readonly { readonly step: number; readonly rate: number; readonly low: number; readonly high: number; readonly label: string }[];
  readonly best: string | null;
  readonly diverged: string | null;
} | null {
  const success = view.rows
    .filter((row) => row.rate !== undefined && Number.isFinite(Number(row.step)))
    .map((row) => ({ step: Number(row.step), rate: row.rate!, low: row.low ?? row.rate!, high: row.high ?? row.rate!, label: row.step }))
    .sort((a, b) => a.step - b.step);
  const curve = view.lossCurve?.points ?? [];
  if (success.length < 2 && curve.length === 0) return null;
  const values = curve.map((point) => point.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const loss = curve.map((point) => ({ step: point.step, y: high === low ? 0.5 : (point.value - low) / (high - low) }));
  const steps = [...curve.map((point) => point.step), ...success.map((point) => point.step)];
  const best = success.length === 0 ? null : success.reduce((a, b) => (b.rate > a.rate ? b : a)).label;
  return { steps, loss, success, best, diverged: view.diverged ?? null };
}

/**
 * Launch, moment 3: "your loss curve is lying". Loss (grey) and task success with its interval
 * (white) on one axis of steps; the checkpoint where loss kept falling and success fell is red, the
 * best checkpoint is ringed.
 */
export function WatchChart({ view }: { readonly view: Pick<WatchView, 'rows' | 'lossCurve' | 'diverged'> }): JSX.Element | null {
  const model = watchChartModel(view);
  if (model === null) return null;
  const W = 600;
  const H = 150;
  const pad = { l: 8, r: 8, t: 14, b: 18 };
  const min = Math.min(...model.steps);
  const max = Math.max(...model.steps);
  const x = (step: number): number => pad.l + (max === min ? 0.5 : (step - min) / (max - min)) * (W - pad.l - pad.r);
  const yLoss = (value: number): number => pad.t + (1 - value) * (H - pad.t - pad.b);
  const ySuccess = (rate: number): number => pad.t + (1 - rate) * (H - pad.t - pad.b);
  const lossPath = model.loss.map((point, i) => `${i === 0 ? 'M' : 'L'}${x(point.step).toFixed(1)},${yLoss(point.y).toFixed(1)}`).join(' ');
  const successPath = model.success.map((point, i) => `${i === 0 ? 'M' : 'L'}${x(point.step).toFixed(1)},${ySuccess(point.rate).toFixed(1)}`).join(' ');
  return (
    <figure className="watch-chart" data-watch-chart={model.success.length} aria-label="Training loss and task success by checkpoint">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img">
        {lossPath === '' ? null : <path d={lossPath} className="watch-chart-loss" />}
        {successPath === '' ? null : <path d={successPath} className="watch-chart-success" />}
        {model.success.map((point) => (
          <g key={point.label} data-watch-point={point.label} data-state={point.label === model.diverged ? 'diverged' : point.label === model.best ? 'best' : 'plain'}>
            <line x1={x(point.step)} x2={x(point.step)} y1={ySuccess(point.high)} y2={ySuccess(point.low)} className="watch-chart-interval" />
            <circle cx={x(point.step)} cy={ySuccess(point.rate)} r={point.label === model.best || point.label === model.diverged ? 5 : 3.5} className="watch-chart-point" />
            <title>{`step ${point.label}: ${Math.round(point.rate * 100)}% (${Math.round(point.low * 100)}–${Math.round(point.high * 100)})`}</title>
          </g>
        ))}
      </svg>
      <figcaption className="watch-chart-key">
        <span className="watch-chart-key-loss">{view.lossCurve?.tag ?? 'loss'}</span>
        <span className="watch-chart-key-success">task success</span>
        {model.best === null ? null : <span className="watch-chart-key-best">{`keep step ${model.best}`}</span>}
        {model.diverged === null ? null : <span className="watch-chart-key-diverged">{`step ${model.diverged}: loss fell, success fell`}</span>}
      </figcaption>
    </figure>
  );
}
