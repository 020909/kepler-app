import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import type {
  AttemptState,
  ExpectationAnswer,
  ExpectationRecord,
  ObservedResult,
} from '../../../../shared/expectation';
import { acceptGate, compareExpectation } from '../../../../shared/expectation';
import { refusalSentence } from '../../../../shared/refusal';
import { ExpectationRow } from './ExpectationRow';

export interface ExpectationGateProps {
  /** The attempt the row is about: the iteration in view, named by its own number. */
  readonly attemptId: string | null;
  /** The evaluation's own interval, or null when nothing has scored this attempt. */
  readonly observed: ObservedResult | null;
  readonly state: AttemptState;
  /** The reference episodes the entry was checked against, so a refused entry keeps its sentence. */
  readonly referenceEpisodes?: readonly number[];
}

/**
 * The expectation read from the record, compared, and closed only on purpose.
 *
 * The brief's row used to be rendered from a URL hash, which meant the one screen that says whether
 * a person was right about their own run could show a row nothing had written. This reads the three
 * typed columns off the attempt, joins them to the interval the evaluation actually returned, and
 * gets the verdict from the shared arithmetic — so the row can only say `consistent, no action` or a
 * delta when a record and a number both exist.
 *
 * Accepting is the feature, so it is the one action here: it writes the confirmation (and the
 * sentence a miss requires) into the record, and the row then reads `accepted and recorded at ...`
 * for as long as that attempt exists. A record that cannot be read says so rather than drawing a row
 * that looks like an absence of expectation.
 */
export function ExpectationGate({
  attemptId,
  observed,
  state,
  referenceEpisodes = [],
}: ExpectationGateProps): JSX.Element | null {
  const [record, setRecord] = useState<ExpectationRecord | null>(null);
  const [surprise, setSurprise] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);
  /** Whether the read came back at all: nothing is drawn until it has, so a slow channel is not an absence. */
  const [read, setRead] = useState(false);

  useEffect(() => {
    setRecord(null);
    setSurprise('');
    setRefusal(null);
    setRead(false);
    if (attemptId === null || attemptId === '') return;
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (typeof bridge?.expectationRead !== 'function') {
      setRefusal('this build exposes no expectation record, so nothing can be read back');
      return;
    }
    let cancelled = false;
    void bridge
      .expectationRead({ attemptIds: [attemptId] })
      .then((read) => {
        if (cancelled) return;
        setRecord(read.record);
        setSurprise(read.record?.surprise ?? '');
        setRead(true);
      })
      .catch((error: unknown) => {
        if (!cancelled) setRefusal(refusalSentence(error));
      });
    return () => {
      cancelled = true;
    };
  }, [attemptId]);

  const comparison = useMemo(() => {
    if (record === null) return null;
    return compareExpectation(record, observed, state);
  }, [record, observed, state]);

  const gate = useMemo(() => acceptGate(record, comparison, surprise), [record, comparison, surprise]);

  /**
   * The row's answer is the comparison and nothing else.
   *
   * The entry was validated when it was written, against the reference set the run would read; an
   * entry already on the record is not re-validated here, because a dataset read at a different
   * moment would otherwise turn a written expectation into a refusal and hide the number beside it.
   */
  const answer = useMemo<ExpectationAnswer | null>(
    () => (record === null ? null : { refusal: null, comparison, referenceEpisodes }),
    [record, comparison, referenceEpisodes.join(',')],
  );

  const accept = useCallback((): void => {
    if (record === null || attemptId === null) return;
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (typeof bridge?.expectationConfirm !== 'function') {
      setRefusal('this build exposes no way to record a confirmation, so nothing was accepted');
      return;
    }
    void bridge
      .expectationConfirm({ attemptId, surprise: surprise.trim() === '' ? null : surprise })
      .then((read) => {
        setRefusal(null);
        setRecord(read.record);
        setSurprise(read.record?.surprise ?? '');
      })
      .catch((error: unknown) => setRefusal(refusalSentence(error)));
  }, [attemptId, record, surprise]);

  if (attemptId === null || attemptId === '') return null;
  if (refusal !== null) {
    return (
      <p className="expectation-row-refusal" data-expectation-refusal>
        {refusal}
      </p>
    );
  }
  if (!read) return null;

  /**
   * No expectation is its own state, not an empty one.
   *
   * The box was offered before the run and skipped, and a brief that drew nothing at all would make
   * that indistinguishable from a row that failed to load. The absence is named, with the attempt it
   * belongs to, and it offers no accept because there is nothing to accept against.
   */
  if (record === null) {
    return (
      <p
        className="expectation-row-absent"
        data-expectation-absent={attemptId}
        title={`No expectation is recorded for #${attemptId}, so this number stands beside no prediction`}
      >
        {/* K31 (Home is the bar): one short line on screen, the reason on hover. */}
        {`No prediction for #${attemptId}`}
      </p>
    );
  }

  return (
    <>
      <ExpectationRow
        answer={answer}
        record={record}
        gate={gate}
        surprise={surprise}
        onSurprise={setSurprise}
        onAccept={accept}
      />
    </>
  );
}
