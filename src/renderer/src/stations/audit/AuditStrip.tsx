import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { AuditReport } from '../../../../shared/audit';
import { useBeatReady } from '@renderer/state/beats';
import { openRoot, useKeplerStore } from '@renderer/state/store';
import { VERDICT_REASONS, type VerdictReason } from '../../../../shared/verdict';
import { judgedEpisodes, reasonSentence, sentenceFor } from './reasons';
import type { AuditSource } from './source';
import { auditLine, flaggedEpisodes, largestCluster, type FlaggedEpisode } from './audit';
import { refusalSentence } from '../../../../shared/refusal';
import { useInvalidation } from '@renderer/state/invalidation';
import { investigateAgents } from '@renderer/state/loop-actions';
import { classifyFailures } from '../../../../shared/archetypes.ts';

export interface AuditStripProps {
  readonly report: AuditReport | null;
  /** 'live' when this is a scan of the open folder, 'recorded' when it is a fixture. */
  readonly source?: AuditSource;
  /** Arrives at an episode and the first frame its check can see. */
  readonly onArrive?: (episode: number, frame: number | null) => void;
}

/**
 * The audit strip: the cluster a person should look at first, and then the rows,
 * each naming the check that fired.
 *
 * Enter arrives at the exact frame rather than opening the episode, because "look
 * at episode 74" is the instruction a dashboard gives and "look at frame 312" is
 * the one an engineer can act on.
 *
 * `V` is the other thing a person does here. On the current row it opens the
 * reason list, the arrows move through it, Enter records the judgement and Escape
 * leaves nothing behind. The row then carries the one achromatic mark in the
 * product, placed on the row rather than beside it: a judged row still reads as
 * the same episode, the same frame and the same check with a mark added, because
 * the audit beat gets interesting exactly where a row starts moving its
 * neighbours around.
 */
export function AuditStrip({ report, source = null, onArrive }: AuditStripProps): JSX.Element | null {
  const [cursor, setCursor] = useState(0);
  // The reason list is open on one row at a time; null means it is closed.
  const [reasonAt, setReasonAt] = useState<number | null>(null);
  // A refusal is shown where the judgement would have been recorded, not swallowed.
  const [refusal, setRefusal] = useState<string | null>(null);
  const verdicts = useKeplerStore((state) => state.verdicts);
  const recordVerdict = useKeplerStore((state) => state.recordVerdict);
  const readVerdicts = useKeplerStore((state) => state.readVerdicts);
  const root = useKeplerStore(openRoot);
  const invalidation = useInvalidation((state) => state.seq);

  const rows = report === null ? [] : flaggedEpisodes(report);
  const cluster = report === null ? null : largestCluster(report);

  const arrive = useCallback(
    (row: FlaggedEpisode | undefined) => {
      if (row === undefined || onArrive === undefined) return;
      onArrive(row.episode, row.frame);
    },
    [onArrive],
  );

  const record = useCallback(
    (row: FlaggedEpisode | undefined, reason: VerdictReason | undefined): void => {
      if (row === undefined || reason === undefined) return;
      setReasonAt(null);
      setRefusal(null);
      void recordVerdict({
        target: { kind: 'episode', id: row.episode },
        // All six reasons are ways a recording is wrong, so a chosen reason is a
        // failure. A "this is fine" verdict is a different gesture the product
        // does not have, and inventing it here would put a judgement in the record
        // that no beat asked for.
        value: 'fail',
        reason,
        // The application knows a person at this machine decided and nothing more
        // about them; a name it invented would be a worse record than this.
        actor: 'operator',
      }).catch((error: unknown) => {
        setRefusal(refusalSentence(error));
      });
    },
    [recordVerdict],
  );

  /**
   * The keys, on one listener that never comes off.
   *
   * The handler used to be re-attached on every cursor move, which left a window on each
   * change where no keydown listener was attached: a harness pressing `Down` and then
   * `Enter` back to back lost the `Enter`, so the reason list closed looking as if a
   * judgement had been recorded when the ledger had no new row. The worst failure this
   * product has is a gesture that looks recorded and is not, and it was one render apart.
   *
   * So the listener attaches once and reads the current values from a ref.
   */
  const live = useRef({ rows, cursor, reasonAt, arrive, record });
  live.current = { rows, cursor, reasonAt, arrive, record };
  /**
   * The reason under the cursor, kept outside React's render cycle.
   *
   * A keystroke sequence is not a sequence of renders: `Down` and `Enter` can arrive
   * before React has re-rendered once, and a handler reading state would then see the
   * old selection. The index a judgement is recorded with is this ref, so what a person
   * saw highlighted is what lands in the record.
   */
  const reasonIndex = useRef<number | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const state = live.current;
      if (state.rows.length === 0) return;
      const row = state.rows[state.cursor];

      if (reasonIndex.current !== null) {
        if (event.key === 'ArrowDown' || event.key === 'j' || event.key === 'J') {
          event.preventDefault();
          const next = Math.min(VERDICT_REASONS.length - 1, reasonIndex.current + 1);
          reasonIndex.current = next;
          setReasonAt(next);
        } else if (event.key === 'ArrowUp' || event.key === 'k' || event.key === 'K') {
          event.preventDefault();
          const next = Math.max(0, reasonIndex.current - 1);
          reasonIndex.current = next;
          setReasonAt(next);
        } else if (event.key === 'Enter') {
          event.preventDefault();
          const chosen = reasonIndex.current;
          reasonIndex.current = null;
          state.record(row, VERDICT_REASONS[chosen]);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          reasonIndex.current = null;
          setReasonAt(null);
        }
        return;
      }

      if (event.key === 'Enter') {
        state.arrive(row);
      } else if (event.key === 'v' || event.key === 'V') {
        event.preventDefault();
        setRefusal(null);
        reasonIndex.current = 0;
        setReasonAt(0);
      } else if (event.key === 'j' || event.key === 'J') {
        setCursor((at) => Math.min(state.rows.length - 1, at + 1));
      } else if (event.key === 'k' || event.key === 'K') {
        setCursor((at) => Math.max(0, at - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The ring is a claim about the record, so it is read from the ledger rather
  // than from what this window did. The rows already on screen stay until the
  // read returns, so a mounted strip never blanks while it asks.
  useEffect(() => {
    if (root === null) return;
    // The store guards against a read landing after the folder changed, so this
    // only has to fire; a failure keeps the marks already on screen. A write
    // elsewhere re-reads for the same reason: the rows and their judgements are the
    // record, and a record that moved while the screen did not is a stale number.
    void readVerdicts().catch(() => undefined);
  }, [invalidation, readVerdicts, root]);

  const judged = judgedEpisodes(verdicts);
  /** A recorded failure verdict is the outcome the archetype rules need; unjudged episodes stay unknown. */
  const archetypes = useMemo(
    () =>
      classifyFailures({
        audit: report?.flags ?? [],
        physics: [],
        outcomes: verdicts
          .filter((verdict) => verdict.value === 'fail' && verdict.target.kind === 'episode')
          .map((verdict) => ({ episode: Number(verdict.target.id), success: false })),
      }),
    [report, verdicts],
  );

  useBeatReady('audit', report !== null && rows.length > 0);

  if (report === null || rows.length === 0) {
    return null;
  }

  return (
    <section className="audit" data-audit={rows.length} aria-label="Audit">
      <p className="audit-line">{auditLine(report)}</p>
      {source === 'recorded' ? (
        <p className="audit-recorded mono" data-audit-source="recorded">
          a recorded scan, kept for the demo: this folder has not been scanned
        </p>
      ) : null}
      {cluster === null ? null : (
        <>
        <p className="audit-cluster" data-cluster={cluster.kind} data-cluster-size={cluster.episodes.length}>
          {cluster.sentence}
        </p>
        <button
            type="button"
            className="audit-investigate"
            data-audit-investigate={cluster.kind}
            title="Ask four lanes to read the dataset, the simulation, the measurements and the patch"
            onClick={() =>
              investigateAgents(
                `Investigate ${cluster.check} in ${String(cluster.episodes.length)} flagged episode${cluster.episodes.length === 1 ? '' : 's'} (episodes ${String(cluster.from)} to ${String(cluster.to)}). Use the audit evidence already in this folder; do not rerun the scan unless a lane needs one frame it cannot read.`,
              )
            }
          >
          Investigate with agents
        </button>
        </>
      )}
      {archetypes.length === 0 ? null : (
        <ul className="audit-archetypes" aria-label="Failure archetypes">
          {archetypes.map((archetype) => (
            <li key={archetype.id} data-archetype={archetype.id} data-archetype-count={archetype.count}>
              <span className="audit-archetype-title">{archetype.title}</span>
              <span className="audit-archetype-sentence">{archetype.sentence}</span>
              {archetype.evidence[0] === undefined ? null : (
                <button
                  type="button"
                  className="audit-archetype-open"
                  onClick={() => onArrive?.(archetype.evidence[0]!.episode, archetype.evidence[0]!.frame)}
                >
                  Open the evidence
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <ul className="audit-rows">
        {rows.slice(0, 5).map((row, at) => {
          const verdict = judged.get(row.episode) ?? null;
          return (
            <li
              key={row.episode}
              className={at === cursor ? 'audit-row is-current' : 'audit-row'}
              id={row.frame === null ? `episode-${String(row.episode)}` : `episode-${String(row.episode)}-frame-${String(row.frame)}`}
              data-check={row.kind}
              data-episode={row.episode}
              data-judged={verdict === null ? undefined : verdict.value}
            >
              <button type="button" className="audit-open" onClick={() => arrive(row)}>
                <span className="audit-where mono">{row.where}</span>
                <span className="audit-check mono">{row.check}</span>
                <span className="audit-detail mono">{row.detail}</span>
              </button>
              {verdict === null ? null : (
                <span
                  className="audit-judgement"
                  data-judgement={verdict.value}
                  role="img"
                  aria-label={`a person judged this episode ${verdict.value}`}
                  title={reasonSentence(verdict)}
                />
              )}
              {reasonAt === null || at !== cursor ? null : (
                <ul className="audit-reasons" role="listbox" aria-label="Record a verdict">
                  {VERDICT_REASONS.map((reason, index) => (
                    <li
                      key={reason}
                      role="option"
                      aria-selected={index === reasonAt}
                      className={index === reasonAt ? 'audit-reason is-current' : 'audit-reason'}
                      data-reason={reason}
                      onMouseEnter={() => setReasonAt(index)}
                      onClick={() => record(row, reason)}
                    >
                      <span className="audit-reason-sentence">{sentenceFor(reason)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {refusal === null ? null : (
        <p className="audit-verdict-refusal mono" role="alert">
          {refusal}
        </p>
      )}
    </section>
  );
}
