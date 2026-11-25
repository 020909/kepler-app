import { useEffect, useMemo, useState, type JSX } from 'react';
import { useKeplerStore } from '@renderer/state/store';
import {
  COST_BANDS,
  NOT_REVIEWED,
  SIGNATURE_ABSENCE,
  activityFeed,
  queueSentence,
  reviewQueue,
  stampOf,
  type FeedAttempt,
  type FeedEntry,
  type ReviewEpisode,
  type ReviewItem,
} from '../../../shared/review';
import type { Claim } from '../../../shared/claim';
import {
  CLAIM_REASON_SENTENCES,
  CLAIM_VERDICT_REASONS,
  type ClaimVerdictReason,
  type Verdict,
} from '../../../shared/verdict';
import { refusalSentence } from '../../../shared/refusal';
import { reviewFromHash } from './review-fixtures';

/**
 * What needs a person, and what happened while nobody was looking (spec 3.8).
 *
 * The queue is a read. It never records a verdict, never opens a station and never reorders
 * itself by what a person last clicked: the order is the cost of being wrong, and every row
 * names the field that placed it there. A row that cannot be placed says so and sits after the
 * ones that can, because a queue ordered by a guess is worse than a list that admits it.
 *
 * `not reviewed` is the sentence this surface exists for, and it is set at the weight of a heading.
 *
 * A claim is judged from the row: the reason list is the record's own closed list for claims, and
 * the value follows from the reason — `claim-holds` is the one reason that means the claim stands,
 * and the other four are ways a claim is wrong. Recording it is one call to the channel the
 * product already has, and then the row leaves the queue and appears in the feed, because that is
 * what the record now says. Nothing here reorders by what was clicked.
 */
export function ReviewPanel(): JSX.Element | null {
  const open = useKeplerStore((state) => state.reviewOpen);
  const close = useKeplerStore((state) => state.setReviewOpen);
  const fossilRoot = useKeplerStore((state) => (state.fossils.status === 'ready' ? state.fossils.root : null));
  const evaluations = useKeplerStore((state) =>
    state.fossils.status === 'ready' ? state.fossils.index.evaluations : null,
  );

  const [claims, setClaims] = useState<readonly Claim[]>([]);
  const [verdicts, setVerdicts] = useState<readonly Verdict[]>([]);
  const [attempts, setAttempts] = useState<readonly FeedAttempt[]>([]);
  const [episodes, setEpisodes] = useState<readonly ReviewEpisode[]>([]);
  /** The claim whose reason list is open, by row id, or null. */
  const [judging, setJudging] = useState<string | null>(null);
  /** Why a judgement could not be recorded, in the channel's own words. */
  const [refusal, setRefusal] = useState<string | null>(null);
  /** The folder the queue is about, when a fixture stands in for one. */
  const [fixtureRoot, setFixtureRoot] = useState<string | null>(null);
  const [absence, setAbsence] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return undefined;

    const fixture = reviewFromHash(window.location.hash);
    if (fixture !== null) {
      setClaims(fixture.claims);
      setVerdicts(fixture.verdicts);
      setAttempts(fixture.attempts);
      setEpisodes(fixture.episodes);
      setFixtureRoot(fixture.root);
      setAbsence(null);
      return undefined;
    }

    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined) {
      setAbsence('nothing was read: this build exposes no record to review');
      return undefined;
    }
    if (fossilRoot === null) {
      setAbsence('no folder is open, so there is nothing to review');
      return undefined;
    }

    let live = true;
    void Promise.all([
      typeof bridge.claims === 'function' ? bridge.claims(fossilRoot).catch(() => null) : Promise.resolve(null),
      typeof bridge.verdicts === 'function' ? bridge.verdicts({ root: fossilRoot }).catch(() => null) : Promise.resolve(null),
      typeof bridge.attempts === 'function' ? bridge.attempts(40).catch(() => []) : Promise.resolve([]),
    ]).then(([readClaims, readVerdicts, readAttempts]) => {
      if (!live) return;
      setClaims(readClaims ?? []);
      setVerdicts((readVerdicts ?? []).map((state) => state.current).filter((one): one is Verdict => one !== null));
      setAttempts(
        readAttempts.map((record) => ({
          id: record.id,
          state: record.state,
          config: record.plan.configFile === '' ? null : record.plan.configFile.split('/').slice(-1)[0] ?? null,
          recordedAt: record.recordedAt,
          exitCode: record.exitCode ?? null,
        })),
      );
      setEpisodes(
        (evaluations ?? []).map((evaluation) => ({
          id: evaluation.id,
          attemptId: evaluation.attemptId,
          rate: evaluation.rate,
          rollouts: evaluation.rollouts,
        })),
      );
      setAbsence(null);
    });
    return () => {
      live = false;
    };
  }, [open, fossilRoot, evaluations]);

  const root = fixtureRoot ?? fossilRoot;
  const items = useMemo(() => reviewQueue({ claims, episodes, verdicts, root }), [claims, episodes, verdicts, root]);
  /**
   * The claims a person has already decided, counted for the footer rather than shown as rows: a
   * claim that leaves the queue has to be findable, or the queue looks like it lost one.
   */
  const judgedClaims = useMemo(
    () =>
      claims.filter((claim) =>
        verdicts.some((verdict) => verdict.target.kind === 'claim' && verdict.target.id === claim.id),
      ).length,
    [claims, verdicts],
  );
  const feed = useMemo(() => activityFeed({ attempts, claims, verdicts }), [attempts, claims, verdicts]);

  /**
   * One claim, judged.
   *
   * The value is not a second choice the person makes: `claim-holds` is the reason that says the
   * claim stands, and every other reason on the list names a way it does not. Asking for both would
   * let a row record "the number disagrees" as a pass.
   */
  const judge = (item: ReviewItem, reason: ClaimVerdictReason): void => {
    setRefusal(null);
    const id = item.id.startsWith('claim:') ? item.id.slice('claim:'.length) : item.id;
    void useKeplerStore
      .getState()
      .recordVerdict({
        // The evidence pin is attached by the main process from the claim the folder holds, so a
        // surface cannot assert what a judgement rested on.
        target: { kind: 'claim', id, evidence: null },
        value: reason === 'claim-holds' ? 'pass' : 'fail',
        reason,
        actor: 'operator',
      })
      .then((recorded) => {
        setVerdicts((current) => [...current, recorded]);
        setJudging(null);
      })
      .catch((error: unknown) => {
        setJudging(null);
        setRefusal(refusalSentence(error));
      });
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  if (!open) return null;

  return (
    <div className="review-scrim" role="dialog" aria-modal="true" aria-label="What needs a person">
      <section className="review" data-review={items.length === 0 ? 'empty' : 'listed'}>
        <div className="review-head">
          <p className="review-title">What needs a person</p>
          <p className="review-count mono" data-review-summary>
            {absence ?? queueSentence(items, judgedClaims)}
          </p>
          <button type="button" className="review-close" onClick={() => close(false)} aria-label="Close the review queue">
            Esc
          </button>
        </div>

        {refusal === null ? null : (
          <p className="review-refusal mono" data-review-refusal>
            {refusal}
          </p>
        )}

        <div className="review-body">
          <ol className="review-column" data-review-column aria-label="Waiting for a judgement">
            {items.map((item) => (
              <li
                key={item.id}
                className="review-row"
                data-review-row={item.id}
                data-kind={item.kind}
                data-band={item.cost?.band ?? 0}
                data-verdict={item.verdict ?? 'none'}
              >
                <span className="review-glyph" data-glyph={item.verdict === null ? 'hollow' : 'ring'} aria-hidden="true" />
                <span className="review-name">{item.name}</span>
                <span className="review-band mono">{item.cost === null ? 'cost unknown' : COST_BANDS[item.cost.band]}</span>
                <span className="review-why">{item.cost?.why ?? item.costAbsence ?? 'cost unknown'}</span>
                <span className={item.verdictAbsence === NOT_REVIEWED ? 'review-state' : 'review-state mono'}>
                  {item.verdictAbsence ?? item.verdict}
                </span>
                <span className="review-where mono">{item.subject}</span>
                {item.kind !== 'claim' ? null : (
                  <div className="review-judge">
                    {judging === item.id ? null : (
                      <button
                        type="button"
                        className="review-judge-open mono"
                        data-judge={item.id}
                        onClick={() => {
                          setRefusal(null);
                          setJudging(item.id);
                        }}
                      >
                        judge this claim
                      </button>
                    )}
                    {judging === item.id ? (
                      <div className="review-reasons" data-reasons={item.id}>
                        {CLAIM_VERDICT_REASONS.map((reason) => (
                          <button
                            key={reason}
                            type="button"
                            className="review-reason"
                            data-reason={reason}
                            onClick={() => judge(item, reason)}
                          >
                            {CLAIM_REASON_SENTENCES[reason]}
                          </button>
                        ))}
                        <button
                          type="button"
                          className="review-reason-cancel mono"
                          onClick={() => setJudging(null)}
                        >
                          cancel
                        </button>
                      </div>
                    ) : null}
                  </div>
                )}
              </li>
            ))}
            {items.length === 0 && absence === null ? (
              <li className="review-empty mono" data-review-empty>
                nothing is waiting: every recording in this folder has a judgement
              </li>
            ) : null}
          </ol>

          <div className="review-feed-pane">
            <p className="review-feed-title mono">What happened</p>
            <ol className="review-feed" data-review-feed aria-label="Activity">
              {feed.map((entry) => (
                <li key={entry.id} className="review-entry" data-feed={entry.kind}>
                  <span className="review-at mono">{stampOf(entry.at)}</span>
                  <span className={`review-line review-line-${entry.kind}`}>{entry.line}</span>
                  {entry.detail === null ? null : <span className="review-detail mono">{entry.detail}</span>}
                </li>
              ))}
              {feed.length === 0 ? (
                <li className="review-empty mono" data-feed-empty>
                  this folder has recorded nothing yet
                </li>
              ) : null}
            </ol>
            <p className="review-absence mono" data-feed-absence>
              {SIGNATURE_ABSENCE}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

export type { FeedEntry, ReviewItem };
