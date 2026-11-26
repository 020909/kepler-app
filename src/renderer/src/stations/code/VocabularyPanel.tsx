import { useEffect, useState, type JSX } from 'react';
import { refusalSentence } from '../../../../shared/refusal';
import { useWorkbench } from '@renderer/state/workbench';
import type { VocabularyReading } from '../../../../main/vocabulary/index.ts';
import './vocabulary.css';

/**
 * The vocabulary join, on screen: the lessons the four lists have for each other, and the two
 * columns they disagree in.
 *
 * The band is the reader's sentences and nothing else — a project whose lists agree gets one line
 * saying so rather than a table of green ticks, because agreement is the boring case and a table
 * of ticks trains a person to stop reading it. The list below is the divergence: the dataset's
 * name for a position beside the model's joint for the same position, and the rows where they
 * differ carry the highlight, because that is the row a person is looking for.
 */
export function VocabularyPanel(): JSX.Element | null {
  const root = useWorkbench((state) => state.root);
  const [reading, setReading] = useState<VocabularyReading | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  useEffect(() => {
    setReading(null);
    setRefusal(null);
    if (root === null) return;
    const join = window.kepler?.joinVocabulary;
    if (join === undefined) return;
    let cancelled = false;
    void join({ project: root })
      .then((answer) => {
        if (!cancelled) setReading(answer);
      })
      .catch((error: unknown) => {
        if (!cancelled) setRefusal(refusalSentence(error));
      });
    return () => {
      cancelled = true;
    };
  }, [root]);

  if (root === null) return null;

  const sources = reading?.sources.map((source) => `${source.kind} ${nameOf(source.path)}`).join(' · ') ?? '';

  return (
    <aside
      className="wb-vocabulary"
      data-vocabulary={reading === null ? (refusal === null ? 'reading' : 'refused') : reading.agrees ? 'agrees' : 'disagrees'}
      aria-label="Vocabulary join"
    >
      <div className="wb-vocabulary-head">
        <span>Vocabulary</span>
        <span data-vocabulary-width={reading?.width ?? ''}>
          {reading === null ? '' : reading.agrees ? 'the lists agree' : `${reading.sentences.length} finding${reading.sentences.length === 1 ? '' : 's'}`}
        </span>
      </div>
      <div className="wb-vocabulary-band">
        {refusal === null ? null : <p className="wb-vocabulary-sentence" data-vocabulary-refusal>{refusal}</p>}
        {reading !== null && reading.agrees ? (
          <p className="wb-vocabulary-sentence wb-vocabulary-agrees" data-vocabulary-agrees>
            every list agrees: the model&rsquo;s joints, the dataset&rsquo;s names, the slices and the policy&rsquo;s width are one list
          </p>
        ) : null}
        {reading?.sentences.map((sentence) => (
          <p key={sentence} className="wb-vocabulary-sentence" data-vocabulary-sentence>
            {sentence}
          </p>
        ))}
        {sources.length > 0 ? <span className="wb-vocabulary-sources" data-vocabulary-sources>{sources}</span> : null}
      </div>
      {reading !== null && reading.rows.length > 0 ? (
        <div className="wb-vocabulary-list">
          <div className="wb-vocabulary-columns">
            <span>position</span>
            <span>dataset</span>
            <span>model</span>
          </div>
          {reading.rows.map((row) => (
            <div
              key={row.index}
              className="wb-vocabulary-row"
              data-vocabulary-row={row.index}
              data-vocabulary-diverges={row.agrees ? 'false' : 'true'}
            >
              <span className="wb-vocabulary-position">{row.index}</span>
              <span className="wb-vocabulary-name">{row.name ?? '—'}</span>
              <span className={`wb-vocabulary-name${row.agrees ? '' : ' wb-vocabulary-divergent'}`}>
                {row.joint ?? '—'}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </aside>
  );
}

function nameOf(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.slice(-2).join('/');
}
