import { useEffect, useMemo, type JSX } from 'react';
import { TEMPOS, TEMPO_LABELS } from '@renderer/design/shell';
import { openRoot, useKeplerStore } from '@renderer/state/store';
import { selectionOf } from '@renderer/state/selection';
import { ACTIONS_EVENT } from '@renderer/state/keys';
import { changedSince, iterationLine } from '../../../shared/iteration';

/**
 * Thirty two pixels: the tempo switch on the left, one row per iteration after it.
 *
 * An iteration is the global selection, so a row is not a list item that opens a detail
 * view: selecting one changes what all six stations are views of. The row carries the
 * number, the rollouts behind it, the policy, the rate with its interval and the date, and
 * the row above it supplies the sentence this object exists for — what changed since.
 *
 * With no fossils read the strip says there are no iterations rather than showing an empty
 * band, because a blank strip reads as a product with nothing in it.
 */
export function IterationStrip(): JSX.Element {
  const tempo = useKeplerStore((state) => state.tempo);
  const setTempo = useKeplerStore((state) => state.setTempo);
  const root = useKeplerStore((state) => openRoot(state));
  const agentOpen = useKeplerStore((state) => state.operationOpen);
  const setOperationOpen = useKeplerStore((state) => state.setOperationOpen);
  const fossils = useKeplerStore((state) => state.fossils);
  const claims = useKeplerStore((state) => state.claims);
  const runs = useKeplerStore((state) => state.runs);
  const iterationId = useKeplerStore((state) => state.iterationId);
  const setIteration = useKeplerStore((state) => state.setIteration);
  const attachEvidence = useKeplerStore((state) => state.attachEvidence);

  // The same resolution the stations use, so the highlighted row is the iteration the bodies are
  // about rather than merely the last one a person clicked.
  const { iterations, selected } = useMemo(
    () => selectionOf({ fossils, claims, runs, iterationId }),
    [fossils, claims, runs, iterationId],
  );

  // The join is read when the folder is, and re-read when the folder changes, so a claim
  // written into it while the window is open is attached rather than waiting for a restart.
  useEffect(() => {
    if (fossils.status !== 'ready') return;
    void attachEvidence();
  }, [fossils, attachEvidence]);
  const previous =
    selected === null ? null : (iterations[iterations.findIndex((entry) => entry.id === selected.id) + 1] ?? null);
  const change = selected === null || previous === null ? null : changedSince(selected, previous);

  return (
    <div className="strip">
      <div className="strip-brand">
        <span className="strip-dot" aria-hidden="true" />
        <span className="strip-wordmark">Kepler</span>
        {root === null ? null : (
          <>
            <span className="strip-slash">/</span>
            <span className="strip-station" title={root}>
              {root.split('/').filter(Boolean).pop() ?? root}
            </span>
          </>
        )}
      </div>
      {iterations.length === 0 ? null : (
        <div className="tempo" role="group" aria-label="Tempo">
          {TEMPOS.map((candidate) => (
            <button
              key={candidate}
              type="button"
              className="tempo-word"
              aria-pressed={candidate === tempo}
              data-tempo={candidate}
              onClick={() => setTempo(candidate)}
            >
              {TEMPO_LABELS[candidate]}
            </button>
          ))}
        </div>
      )}
      {iterations.length === 0 ? (
        <span className="strip-note">No iterations yet.</span>
      ) : (
        <ol className="strip-iterations" aria-label="Iterations">
          {iterations.map((iteration) => (
            <li key={iteration.id}>
              <button
                type="button"
                className={
                  iteration.id === (selected?.id ?? iterations[0]?.id)
                    ? 'strip-iteration is-selected mono'
                    : 'strip-iteration mono'
                }
                aria-pressed={iteration.id === (selected?.id ?? iterations[0]?.id)}
                data-iteration={iteration.id}
                data-rate={iteration.rate === null ? 'none' : iteration.rate.value}
                onClick={() => setIteration(iteration.id)}
              >
                {iterationLine(iteration)}
              </button>
            </li>
          ))}
        </ol>
      )}

      {change === null ? null : <span className="strip-change mono" data-change>{change}</span>}
      <div className="strip-actions">
        <button
          type="button"
          className="strip-action"
          data-strip-action="actions"
          onClick={() => window.dispatchEvent(new CustomEvent(ACTIONS_EVENT))}
        >
          Search <kbd>⌘K</kbd>
        </button>
        <button
          type="button"
          className="strip-action"
          data-strip-action="agent"
          aria-pressed={agentOpen}
          onClick={() => setOperationOpen(!agentOpen)}
        >
          Agent <kbd>⌘J</kbd>
        </button>
      </div>
    </div>
  );
}
