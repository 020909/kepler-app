import { SidebarToggle } from './SidebarToggle';
import { useSidebarHidden } from '@renderer/state/sidebar';
import { useEffect, useMemo, useState, type JSX, type ReactNode } from 'react';
import { TEMPOS, TEMPO_LABELS } from '@renderer/design/shell';
import { visibleWindow } from '@renderer/design/virtual-list';
import { useKeplerStore } from '@renderer/state/store';
import { selectionOf } from '@renderer/state/selection';
import { OPEN_PALETTE_EVENT } from './CommandPalette';
import { useAgentActivity } from '@renderer/state/agent-activity';
import { changedSince, iterationLine } from '../../../shared/iteration';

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
/**
 * K31 (M6): `minimal` drops the tempo switch and the run chips (they belong to Replay, Visualise and
 * Train); `right` is the slot after Commands, for the Inspector's panel button.
 */
export function IterationStrip({ context, minimal = false, right }: { readonly context?: ReactNode; readonly minimal?: boolean; readonly right?: ReactNode } = {}): JSX.Element {
  const tempo = useKeplerStore((state) => state.tempo);
  const setTempo = useKeplerStore((state) => state.setTempo);
  const fossils = useKeplerStore((state) => state.fossils);
  const claims = useKeplerStore((state) => state.claims);
  const runs = useKeplerStore((state) => state.runs);
  const iterationId = useKeplerStore((state) => state.iterationId);
  const setIteration = useKeplerStore((state) => state.setIteration);
  const attachEvidence = useKeplerStore((state) => state.attachEvidence);

  /**
   * The strip is a list like any other, and a record with ten thousand runs would draw ten thousand
   * buttons. It scrolls horizontally, so the width of a row is the row height and the scroll offset is
   * the strip's own scrollLeft — the same arithmetic the files and episodes lists use, read sideways.
   */
  const [stripOffset, setStripOffset] = useState(0);
  const [stripWidth, setStripWidth] = useState(1200);

  // The same resolution the stations use, so the highlighted row is the iteration the bodies are
  // about rather than merely the last one a person clicked.
  const { iterations, selected } = useMemo(
    () => selectionOf({ fossils, claims, runs, iterationId }),
    [fossils, claims, runs, iterationId],
  );

  // The join is read when the folder is, and re-read when the folder changes, so a claim
  // written into it while the window is open is attached rather than waiting for a restart.
  useEffect(() => {
    if (fossils.status !== 'ready') return;
    void attachEvidence();
  }, [fossils, attachEvidence]);
  const stripWindow = useMemo(
    () => visibleWindow({ rowHeight: 220, overscan: 3, viewport: { offset: stripOffset, height: stripWidth }, total: iterations.length }),
    [stripOffset, stripWidth, iterations.length],
  );

  const previous =
    selected === null ? null : (iterations[iterations.findIndex((entry) => entry.id === selected.id) + 1] ?? null);
  const change = selected === null || previous === null ? null : changedSince(selected, previous);

  const sidebarHidden = useSidebarHidden();
  return (
    <div
      className="strip"
      ref={(node) => {
        // The strip's own width is what decides how many rows fit, so it is measured once it exists
        // rather than assumed from the window's size.
        if (node !== null && node.clientWidth > 0 && node.clientWidth !== stripWidth) setStripWidth(node.clientWidth);
      }}
    >
      {sidebarHidden ? <SidebarToggle className="strip-toggle" /> : null}
      {context === undefined ? null : (
        <>
          {context}
          {minimal ? null : <span className="strip-divider" aria-hidden="true" />}
        </>
      )}
      {minimal ? <span className="strip-spacer" aria-hidden="true" /> : null}
      {minimal || iterations.length === 0 ? null : (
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
      )}
      {minimal ? null : iterations.length === 0 ? (
        <span className="strip-note">No runs yet</span>
      ) : (
        <ol
          className="strip-iterations"
          aria-label="Iterations"
          data-strip-rows={stripWindow.rows}
          onScroll={(event) => setStripOffset(event.currentTarget.scrollLeft)}
        >
          {iterations.slice(stripWindow.first, stripWindow.last).map((iteration) => (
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
                title={iterationLine(iteration)}
                data-rate={iteration.rate === null ? 'none' : iteration.rate.value}
                onClick={() => setIteration(iteration.id)}
              >
                {iterationLine(iteration)}
              </button>
            </li>
          ))}
        </ol>
      )}

      {minimal || change === null ? null : <span className="strip-change mono" data-change>{change}</span>}
      <AgentLivePill />
      <button
        type="button"
        className="strip-search"
        data-strip-action="palette"
        aria-label="Commands"
        aria-keyshortcuts="Meta+K Control+K"
        onClick={() => window.dispatchEvent(new CustomEvent(OPEN_PALETTE_EVENT))}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
          <circle cx="7" cy="7" r="4.5" />
          <path d="m10.5 10.5 3 3" />
        </svg>
        <span>Commands</span>
        <kbd className="strip-key" data-strip-command-key>⌘K</kbd>
      </button>
      {right}
    </div>
  );
}
/** While the agent answers and Home is not in front: what it is doing, and one press back to it. */
function AgentLivePill(): JSX.Element | null {
  const activity = useAgentActivity();
  const onHome = useKeplerStore((state) => state.station === 'loop');
  if (onHome || activity.prompt === null || (!activity.running && !activity.unread)) return null;
  return (
    <button
      type="button"
      className="agent-live-pill"
      data-agent-live={activity.running ? 'running' : 'answered'}
      title={activity.prompt}
      onClick={() => {
        useAgentActivity.getState().set({ unread: false });
        useKeplerStore.getState().setStation('loop');
      }}
    >
      {activity.running ? <span className="agent-live-pill-spin" aria-hidden="true" /> : <span className="rail-task-mark" data-status="done" data-unread="yes" aria-hidden="true" />}
      <span className="agent-live-pill-text">{activity.running ? `Agent · ${activity.prompt}` : 'Agent answered'}</span>
    </button>
  );
}
