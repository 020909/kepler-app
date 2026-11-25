import { useCallback, useEffect, useState, type JSX } from 'react';
import type { AuditReport } from '../../../../shared/audit';
import { useBeatReady } from '@renderer/state/beats';
import type { AuditSource } from './source';
import { auditLine, flaggedEpisodes, largestCluster, type FlaggedEpisode } from './audit';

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
 */
export function AuditStrip({ report, source = null, onArrive }: AuditStripProps): JSX.Element | null {
  const [cursor, setCursor] = useState(0);

  const rows = report === null ? [] : flaggedEpisodes(report);
  const cluster = report === null ? null : largestCluster(report);

  const arrive = useCallback(
    (row: FlaggedEpisode | undefined) => {
      if (row === undefined || onArrive === undefined) return;
      onArrive(row.episode, row.frame);
    },
    [onArrive],
  );

  useEffect(() => {
    if (rows.length === 0) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Enter') {
        arrive(rows[cursor]);
      } else if (event.key === 'j' || event.key === 'J') {
        setCursor((at) => Math.min(rows.length - 1, at + 1));
      } else if (event.key === 'k' || event.key === 'K') {
        setCursor((at) => Math.max(0, at - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [arrive, cursor, rows]);

  useBeatReady('audit', report !== null && rows.length > 0);

  if (report === null || rows.length === 0) {
    return null;
  }

  return (
    <section className="audit" data-audit={rows.length} aria-label="Audit">
      <p className="audit-line mono">{auditLine(report)}</p>
      {source === 'recorded' ? (
        <p className="audit-recorded mono" data-audit-source="recorded">
          a recorded scan, kept for the demo: this folder has not been scanned
        </p>
      ) : null}
      {cluster === null ? null : (
        <p className="audit-cluster" data-cluster={cluster.kind} data-cluster-size={cluster.episodes.length}>
          {cluster.sentence}
        </p>
      )}
      <ul className="audit-rows">
        {rows.slice(0, 5).map((row, at) => (
          <li
            key={row.episode}
            className={at === cursor ? 'audit-row is-current' : 'audit-row'}
            data-check={row.kind}
            data-episode={row.episode}
          >
            <button type="button" className="audit-open" onClick={() => arrive(row)}>
              <span className="audit-where mono">{row.where}</span>
              <span className="audit-check mono">{row.check}</span>
              <span className="audit-detail mono">{row.detail}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
