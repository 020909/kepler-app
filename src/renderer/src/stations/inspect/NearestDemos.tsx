import { useState, type JSX } from 'react';
import type { AttributeAnswer } from '../../../../main/attribution/nearest.ts';
import { refusalSentence } from '../../../../shared/refusal.ts';
import { SyncedReplay } from './SyncedReplay';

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
export function NearestDemos({ root, episode, codebaseVersion }: { readonly root: string; readonly episode: number; readonly codebaseVersion?: string }): JSX.Element {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [answer, setAnswer] = useState<AttributeAnswer | null>(null);
  /** Which candidate is on the right of the synced replay; the closest until a person picks another. */
  const [selected, setSelected] = useState<number | null>(null);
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
      .then((next) => {
        setAnswer(next);
        setSelected(next.candidates[0]?.episode ?? null);
      })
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
              <li key={candidate.episode} className={selected === candidate.episode ? 'nearest-candidate is-selected' : 'nearest-candidate'} data-nearest-candidate={candidate.episode} data-nearest-selected={selected === candidate.episode ? 'yes' : 'no'}>
                <button type="button" className="nearest-episode" data-nearest-open={candidate.episode} title={`Put episode ${candidate.episode} on the right of the side-by-side replay`} onClick={() => setSelected(candidate.episode)}>
                  {`Episode ${candidate.episode}`}
                </button>
                <span className="nearest-distance" data-nearest-distance={candidate.distance.toFixed(3)}>
                  {`${candidate.distance.toFixed(3)} rmse`}
                </span>
                <span className="data-row-unit">
                  {candidate.sameLength ? 'same frame count' : `resampled to ${candidate.points} points`}
                </span>
                <span className="nearest-deltas" title="Signed mean difference per state and action dimension, query minus this demonstration; dimensions are unnamed in these files">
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
          {answer.candidates.find((candidate) => candidate.episode === selected) === undefined ? null : (
            <SyncedReplay
              root={root}
              queryEpisode={answer.query}
              candidate={answer.candidates.find((candidate) => candidate.episode === selected)!}
              {...(codebaseVersion === undefined ? {} : { codebaseVersion })}
            />
          )}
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
