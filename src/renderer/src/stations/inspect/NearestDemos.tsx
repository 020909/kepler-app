import { useState, type JSX } from 'react';
import type { AttributeAnswer } from '../../../../main/attribution/nearest.ts';
import { refusalSentence } from '../../../../shared/refusal.ts';

/**
 * Which demonstrations a rollout looks like (A3).
 *
 * Given the episode that failed, this asks the main process for the training episodes whose paths are
 * nearest after resampling and per-dimension normalisation, and shows the top three with their
 * distance and the dimensions that differ most. When the rollout is farther from every demonstration
 * than the demonstrations are from each other, the answer says it looks out of distribution: that is
 * a fact about the folder, not a model's confidence. Nothing here runs on a GPU.
 *
 * The comparison is over the dataset's own rows. There is no record of which episodes a policy was
 * trained on, so every other episode is treated as training data and the panel says so.
 */
export function NearestDemos({ root, episode }: { readonly root: string; readonly episode: number }): JSX.Element {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [answer, setAnswer] = useState<AttributeAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const run = (): void => {
    if (typeof bridge?.attributeNearest !== 'function') {
      setNote('This window cannot compare episodes.');
      return;
    }
    setBusy(true);
    setNote(null);
    void bridge
      .attributeNearest({ root, episode })
      .then((next) => setAnswer(next))
      .catch((error: unknown) => setNote(refusalSentence(error)))
      .finally(() => setBusy(false));
  };

  return (
    <section className="nearest" data-nearest="" aria-label="Nearest training demonstrations">
      <div className="nearest-head">
        <h2 className="data-heading">Nearest demonstrations</h2>
        <button type="button" className="data-action" data-nearest-run="" onClick={run} disabled={busy}>
          {busy ? 'Comparing…' : answer === null ? 'Find the closest demonstrations' : 'Compare again'}
        </button>
      </div>
      {answer === null ? (
        <p className="data-none">
          {`Compares episode ${episode} with every other episode in this folder after resampling both paths and scaling each dimension; no GPU, no model.`}
        </p>
      ) : (
        <>
          <p className="data-none" data-nearest-ood={answer.ood ? 'yes' : 'no'}>
            {answer.sentence}
          </p>
          <ol className="nearest-list">
            {answer.candidates.map((candidate) => (
              <li key={candidate.episode} className="nearest-candidate" data-nearest-candidate={candidate.episode}>
                <span className="nearest-episode">{`Episode ${candidate.episode}`}</span>
                <span className="nearest-distance" data-nearest-distance={candidate.distance.toFixed(3)}>
                  {`${candidate.distance.toFixed(3)} rmse`}
                </span>
                <span className="data-row-unit">
                  {candidate.sameLength ? 'same length' : `resampled to ${candidate.points} points`}
                </span>
                <span className="nearest-deltas" title="Signed mean difference per action dimension, query minus this demonstration; dimensions are unnamed in these files">
                  {candidate.deltas
                    .map((delta, dimension) => ({ delta, dimension }))
                    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
                    .slice(0, 5)
                    .map(({ delta, dimension }) => `d${dimension} ${delta >= 0 ? '+' : '−'}${Math.abs(delta).toFixed(3)}`)
                    .join(' · ')}
                </span>
              </li>
            ))}
          </ol>
          <p className="data-none">{`${answer.compared} other episode${answer.compared === 1 ? '' : 's'} were available as training data in ${root}.`}</p>
        </>
      )}
      {note === null ? null : (
        <p className="data-refusal" role="alert">
          {note}
        </p>
      )}
    </section>
  );
}
