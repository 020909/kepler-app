import { useCallback, useEffect, useState, type JSX } from 'react';
import { BENCHMARKS, type BenchmarkId } from '../../../../shared/model-test.ts';
import type { WatchView } from '../../../../main/watch/checkpoints.ts';
import { refusalSentence } from '../../../../shared/refusal';
import '../compare/modeltest.css';

/**
 * K31: watch a training run. Each new checkpoint is tested against the one before it on the same
 * episodes, on this machine or a machine of your own, and a regression is named only when the
 * paired interval says so. One line per checkpoint; the full sentence on hover.
 */
export function useWatches(): { views: readonly WatchView[]; refresh: () => void } {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [views, setViews] = useState<readonly WatchView[]>([]);
  const refresh = useCallback(() => {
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
  if (typeof bridge?.watchAdd !== 'function') return null;

  const add = (): void => {
    if (runDir === null) return;
    setBusy(true);
    setNote(null);
    const picked = BENCHMARKS.find((entry) => entry.id === benchmark)!;
    void bridge
      .watchAdd!({ runDir, benchmark, episodes: picked.tasks === 1 ? 50 : 5, runner: where, ...(where === 'ssh' ? { host: host.trim() } : {}) })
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
          <div className="model-test-switches">
            <div className="model-test-switch" role="group" aria-label="Benchmark">
              {BENCHMARKS.filter((entry) => entry.id === 'pusht' || entry.id === 'libero-spatial').map((entry) => (
                <button key={entry.id} type="button" aria-pressed={benchmark === entry.id} onClick={() => setBenchmark(entry.id)}>
                  {entry.title}
                </button>
              ))}
            </div>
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
            <button type="button" className="model-test-go" data-watch-add disabled={busy || runDir === null || (where === 'ssh' && host.trim() === '')} onClick={add}>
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
            <span title={view.runDir}>{`${view.name} · ${BENCHMARKS.find((entry) => entry.id === view.benchmark)?.title ?? view.benchmark}`}</span>
            <button type="button" className="model-test-local" onClick={() => onRemove(view.id)} title="Stop watching this run; its tests stay">
              Stop watching
            </button>
          </p>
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
