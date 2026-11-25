import type { JSX } from 'react';
import { TEMPOS, TEMPO_LABELS } from '@renderer/design/shell';
import { useKeplerStore } from '@renderer/state/store';

/**
 * Thirty two pixels: the tempo switch on the left, one row per iteration after
 * it. There are no iterations yet, and the strip says so rather than showing an
 * empty band.
 */
export function IterationStrip(): JSX.Element {
  const tempo = useKeplerStore((state) => state.tempo);
  const setTempo = useKeplerStore((state) => state.setTempo);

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
      <span className="strip-note">No iterations yet.</span>
    </div>
  );
}
