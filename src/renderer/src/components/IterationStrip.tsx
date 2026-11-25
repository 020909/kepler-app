import { useMemo, type JSX } from 'react';
import { TEMPOS, TEMPO_LABELS } from '@renderer/design/shell';
import { useKeplerStore } from '@renderer/state/store';
import { buildIterations, changedSince, iterationLine } from '../../../shared/iteration';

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
  const fossils = useKeplerStore((state) => state.fossils);
  const iterationId = useKeplerStore((state) => state.iterationId);
  const setIteration = useKeplerStore((state) => state.setIteration);

  const iterations = useMemo(
    () => (fossils.status === 'ready' ? buildIterations(fossils.index) : []),
    [fossils],
  );
  const selected = iterations.find((iteration) => iteration.id === iterationId) ?? null;
  const previous =
    selected === null ? null : (iterations[iterations.findIndex((entry) => entry.id === selected.id) + 1] ?? null);
  const change = selected === null || previous === null ? null : changedSince(selected, previous);

  return (
    <div className="strip">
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
    </div>
  );
}
