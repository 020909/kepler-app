import { useEffect, useState, type JSX } from 'react';
import type { BuiltinModelsView } from '../../../../shared/embodiment-builtins.ts';
import type { SimulateResult } from '../../../../shared/mujoco.ts';
import { refusalSentence } from '../../../../shared/refusal.ts';
import { useWorkspaceDiagnostics } from '../../state/workspace-diagnostics.ts';
import './builtin-models.css';

/**
 * The four published models, with what the parser held and what it refused.
 *
 * This is a panel, not a station: it answers "what can this build open" without a project and
 * without a run. The unknowns are a disclosure rather than a paragraph, because they matter when
 * someone is checking a model and are noise when they are not.
 */
function ResultLine({ result }: { readonly result: SimulateResult | undefined }): JSX.Element | null {
  if (result === undefined) return null;
  if (result.ok) {
    return (
      <span className="bm-result" data-builtin-result={result.id}>
        {result.frames} frames · {result.contacts} contacts · {result.hash} · {Math.round(result.ms)} ms
      </span>
    );
  }
  return (
    <span className="bm-result bm-result-fail" data-builtin-result="failed">
      {result.code}: {result.sentence}
    </span>
  );
}
export function BuiltinModelsPanel(): JSX.Element | null {
  const [view, setView] = useState<BuiltinModelsView | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'unavailable' | 'error'>('idle');
  const [running, setRunning] = useState<string | null>(null);
  const [results, setResults] = useState<Readonly<Record<string, SimulateResult>>>({});
  const canSimulate = typeof window.kepler?.simulateModel === 'function';

  useEffect(() => {
    const bridge = window.kepler;
    if (typeof bridge?.embodimentBuiltins !== 'function') {
      setState('unavailable');
      return;
    }
    let live = true;
    setState('loading');
    bridge
      .embodimentBuiltins()
      .then((next) => {
        if (!live) return;
        setView(next);
        setState('ready');
      })
      .catch(() => {
        if (live) setState('error');
      });
    return () => {
      live = false;
    };
  }, []);

  const simulate = async (id: string): Promise<void> => {
    const bridge = window.kepler;
    if (typeof bridge?.simulateModel !== 'function') return;
    setRunning(id);
    try {
      const result = await bridge.simulateModel({ id });
      setResults((held) => ({ ...held, [id]: result }));
      // The run panel reads what the invariants said about this run, so the demo's third step has a
      // real feed instead of a screenshot of one.
      if (result.ok) useWorkspaceDiagnostics.getState().setRun({ trace: result.trace, findings: result.findings });
    } catch (error) {
      setResults((held) => ({ ...held, [id]: { ok: false, code: 'WORKER_CRASHED', sentence: refusalSentence(error) } }));
    } finally {
      setRunning(null);
    }
  };

  if (state === 'unavailable' || state === 'idle') return null;

  return (
    <section className="bm-panel" data-builtin-models={state}>
      <div className="bm-head">
        <h3 className="bm-title">Published models</h3>
        <span className="bm-count">{view?.models.length ?? 0}</span>
      </div>
      {state === 'loading' ? <p className="bm-empty">Reading the cache</p> : null}
      {state === 'error' ? <p className="bm-empty">The model list could not be read</p> : null}
      {state === 'ready' && view !== null && view.models.length === 0 ? (
        <p className="bm-empty" data-builtin-empty>{view.sentence}</p>
      ) : null}
      {state === 'ready' && view !== null && view.models.length > 0 ? (
        <ul className="bm-list">
          {view.models.map((model) => (
            <li key={model.id} className="bm-model" data-builtin-model={model.id}>
              <div className="bm-row">
                <span className="bm-name">{model.label}</span>
                <span className="bm-meta" title={`${model.kind} · ${model.links} links · ${model.joints} joints · ${model.channels} actions`}>
                  {model.kind} · {model.links} links · {model.joints} joints · {model.channels} actions
                </span>
              </div>
              <div className="bm-caps" title={model.capabilities.join(' · ')}>
                {model.capabilities.join(' · ')}
              </div>
              {canSimulate ? (
                <div className="bm-run-row">
                <button
                  type="button"
                  className="bm-run"
                  data-builtin-simulate={model.id}
                  disabled={running !== null}
                  onClick={() => void simulate(model.id)}
                >
                  {running === model.id ? 'Simulating' : 'Simulate 10 s'}
                </button>
                <ResultLine result={results[model.id]} />
              </div>
              ) : null}
              <details className="bm-more">
                <summary>{model.unsupported.length === 0 ? 'No unknowns' : `${model.unsupported.length} unknowns`}</summary>
                {model.unsupported.length > 0 ? (
                  <ul className="bm-unknowns">
                    {model.unsupported.map((unknown, index) => (
                      <li key={`${unknown.feature}-${index}`}>
                        <span className="bm-unknown-feature">{unknown.feature}</span>
                        <span className="bm-unknown-line">{unknown.line === null ? 'line unknown' : `line ${unknown.line}`}</span>
                        <span className="bm-unknown-reason">{unknown.reason}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </details>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}