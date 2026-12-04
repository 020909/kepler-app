import { useEffect, useMemo, useState, type JSX } from 'react';
import { useKeplerStore } from '@renderer/state/store';
import { refusalSentence } from '../../../../shared/refusal';
import { COMPARATORS, EMPTY_QUERY, QUERY_COLUMNS, conditionOf, queryLine, queryRefusal, type QueryDraft } from '../../../../shared/query';
import { useSelection } from '@renderer/state/selection';
import { DiscriminateBar } from './DiscriminateBar';
import type { CorpusRow } from '../../../../shared/discriminate';
import type { QueryScore } from '../../../../main/query/index';

/**
 * State the condition, and let the corpus answer it (1.19).
 *
 * The bar beside this builder was finished arithmetic with nothing behind it: a condition written
 * into a fixture, and a corpus the station invented. Now a person picks a column the dataset
 * actually holds, a comparator and a number, picks the evaluation whose per-episode outcomes are the
 * other half of the question, and the rows come back scored — every episode measured against the
 * filter, every outcome read from that evaluation's own `per_episode` list.
 *
 * The refusal is the surface's, not the bar's, when there is nothing to score: no dataset open, no
 * evaluation chosen, or a threshold that is not a number. A bar over an empty corpus would answer
 * "0 of 0 separated" and look like a result.
 */
export function DiscriminateBuilder(): JSX.Element {
  const datasetRoot = useKeplerStore((state) => (state.dataset.status === 'ready' ? state.dataset.index.root : null));
  const evaluations = useKeplerStore((state) =>
    state.fossils.status === 'ready' ? state.fossils.index.evaluations : null,
  );

  // The evaluation this station is a view of: the selected iteration's own, because a person who
  // picked `#412` at the strip is asking about the episodes `#412` was scored over.
  const { selected } = useSelection();
  const [draft, setDraft] = useState<QueryDraft>(EMPTY_QUERY);
  const [evaluation, setEvaluation] = useState<string | null>(null);
  const [score, setScore] = useState<QueryScore | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  // The selected iteration's evaluation when the record can name one, and the newest otherwise:
  // the selection decides what the station is about, and a folder with one evaluation has no
  // choice to make.
  const chosen = useMemo(() => {
    if (evaluations === null || evaluations.length === 0) return null;
    const own = selected === null ? [] : evaluations.filter((one) => selected.evaluations.includes(one.id));
    return own[own.length - 1] ?? evaluations[evaluations.length - 1]!;
  }, [evaluations, selected]);
  useEffect(() => {
    setEvaluation(chosen === null ? null : chosen.file);
    setScore(null);
  }, [chosen?.file, datasetRoot]);

  const ready = queryRefusal(draft) === null && datasetRoot !== null && evaluation !== null;

  const condition = useMemo(() => conditionOf(draft), [draft]);
  const rows: readonly CorpusRow[] | null = score === null ? null : score.rows;

  const ask = (): void => {
    const why = queryRefusal(draft);
    if (why !== null) {
      setRefusal(why);
      return;
    }
    if (datasetRoot === null) {
      setRefusal('no dataset is open, so there is no corpus to score this against');
      return;
    }
    if (evaluation === null) {
      setRefusal('no evaluation is open, so there is no outcome to score this against: the other half of the question is whether the episode failed');
      return;
    }
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.scoreQuery !== 'function') {
      setRefusal('this build exposes no channel to score a query');
      return;
    }
    setAsking(true);
    setRefusal(null);
    void bridge
      .scoreQuery({ root: datasetRoot, evaluation, draft })
      .then((answer) => {
        setAsking(false);
        setScore(answer);
      })
      .catch((error: unknown) => {
        setAsking(false);
        setScore(null);
        setRefusal(refusalSentence(error));
      });
  };

  return (
    <section className="query-builder" data-query-builder={ready ? 'ready' : 'draft'} aria-label="The discriminating query">
      <div className="query-fields">
        <label className="query-field">
          <span className="query-label k-visually-hidden">the measured column</span>
          <select
            className="query-input"
            data-query-field="column"
            value={draft.column}
            onChange={(event) => {
              setDraft({ ...draft, column: event.target.value as QueryDraft['column'] });
              setRefusal(null);
            }}
          >
            {QUERY_COLUMNS.map((spec) => (
              <option key={spec.column} value={spec.column}>
                {spec.label}
              </option>
            ))}
          </select>
        </label>
        <label className="query-field query-narrow">
          <span className="query-label k-visually-hidden">is</span>
          <select
            className="query-input"
            data-query-field="comparator"
            value={draft.comparator}
            onChange={(event) => {
              setDraft({ ...draft, comparator: event.target.value as QueryDraft['comparator'] });
              setRefusal(null);
            }}
          >
            {COMPARATORS.map((comparator) => (
              <option key={comparator} value={comparator}>
                {comparator}
              </option>
            ))}
          </select>
        </label>
        <label className="query-field query-narrow">
          <span className="query-label k-visually-hidden">than</span>
          <input
            className="query-input mono"
            data-query-field="value"
            value={draft.value}
            placeholder="value"
            aria-label="Threshold"
            onChange={(event) => {
              setDraft({ ...draft, value: event.target.value });
              setRefusal(null);
            }}
            spellCheck={false}
          />
        </label>
        <label className="query-field">
          <span className="query-label k-visually-hidden">the outcome</span>
          <select
            className="query-input"
            data-query-field="evaluation"
            value={evaluation ?? ''}
            onChange={(event) => {
              setEvaluation(event.target.value === '' ? null : event.target.value);
              setScore(null);
              setRefusal(null);
            }}
          >
            <option value="">no evaluation</option>
            {(evaluations ?? []).map((one) => (
              <option key={`${one.id}`} value={one.file}>
                {`${one.file} · ${one.rollouts} rollouts`}
              </option>
            ))}
          </select>
        </label>
        <div className="query-acts">
          <button type="button" className="query-ask" data-query-ask onClick={ask} data-asking={asking ? 'yes' : 'no'}>
          {asking ? 'Scoring…' : 'Score filter'}
        </button>
        </div>
      </div>
      <span className="query-line clamp-1" data-query-line data-query-empty={draft.value === '' ? 'yes' : 'no'}>
        {`${queryLine(draft)}${score === null ? '' : ` · ${score.measured} of ${score.episodes} episodes measured`}`}
      </span>

      {refusal === null ? null : (
        <p className="query-refusal mono" data-query-refusal>
          {refusal}
        </p>
      )}

      {rows === null ? null : <DiscriminateBar corpus={rows} condition={condition} />}
    </section>
  );
}
