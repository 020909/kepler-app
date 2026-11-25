import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import type { ActionReceipt } from '../../../../shared/actions';
import type { FactId, LoopResult } from '../../../../shared/loop';
import { refusalSentence } from '../../../../shared/refusal';
import { useInvalidation } from '@renderer/state/invalidation';
import {
  CLOSED,
  confirmLine,
  entryInFocus,
  listed,
  receiptLine,
  step,
  type ActionEntry,
  type ActionKey,
  type ActionState,
} from './actions';

export interface ActionSurfaceProps {
  readonly entries: readonly ActionEntry[];
  /** Runs the chosen action once it has been confirmed, and resolves with what it did. */
  readonly onRun?: (entry: ActionEntry) => Promise<ActionReceipt | undefined> | void;
  /** Reads the registry and its previews when the surface opens. */
  readonly loadEntries?: () => Promise<ActionEntry[]>;
  /**
   * Refreshes everything a fact made stale, in dependency order. The surface prints the
   * sentences it gets back rather than deriving any of them: the loop is the product's
   * answer to "what changed", and a surface with its own opinion would be a second one.
   */
  readonly recompute?: (facts: readonly FactId[]) => Promise<readonly LoopResult[]>;
  /** Starts open, for a capture that renders the surface rather than opening it. */
  readonly startOpen?: boolean;
}

function keyFor(event: KeyboardEvent): ActionKey | null {
  if (event.key === 'ArrowDown' || event.key === 'j' || event.key === 'J') return 'down';
  if (event.key === 'ArrowUp' || event.key === 'k' || event.key === 'K') return 'up';
  if (event.key === 'Enter') return 'choose';
  if (event.key === 'Escape') return 'close';
  return null;
}

/**
 * The action surface: one list, each entry carrying its own preview.
 *
 * `Cmd K` opens it. Arrows move, `Enter` chooses the entry under the cursor and the
 * preview panel stays on screen, and only a second `Enter` in the confirm step runs it.
 * The two acts are deliberately two keystrokes: the destructive actions are coming, and
 * a single keystroke that changes data is not a gesture this product should have.
 *
 * A refused action is in the list with its refusal on it, because a person learns more
 * from being told before they choose than from being told after they committed.
 */
export function ActionSurface({
  entries,
  onRun,
  loadEntries,
  recompute,
  startOpen = false,
}: ActionSurfaceProps): JSX.Element | null {
  const [state, setState] = useState<ActionState>(startOpen ? { phase: 'list', cursor: 0, chosen: null } : CLOSED);
  /**
   * The phase, readable synchronously at the moment a key arrives.
   *
   * Two keys can land inside one render: `Enter` opens the confirm step and `Escape` steps
   * back about twenty five milliseconds later, on a busy machine before React has
   * committed the first. A listener registered from an effect holds the closure it was
   * registered with, so it would read `list` for that second key, close the whole surface
   * instead of stepping back, and the next `Enter` would reopen the palette at its first
   * entry. The ref is written the instant a key is handled, so the listener never depends
   * on a render having happened.
   */
  const stateRef = useRef<ActionState>(state);
  stateRef.current = state;
  const [live, setLive] = useState<readonly ActionEntry[] | null>(null);
  // The receipt is read back from the record rather than assumed: an action that
  // reports its intention is the same class of lie as a staged report.
  const [receipt, setReceipt] = useState<ActionReceipt | null>(null);
  // What the loop recomputed after the write, in its own words, and how long it took.
  const [loop, setLoop] = useState<readonly LoopResult[] | null>(null);
  // A preview that could not be recomputed is said out loud rather than shown last time's.
  const [stalePreviews, setStalePreviews] = useState(false);
  const [previewFailure, setPreviewFailure] = useState<string | null>(null);
  const markInvalidated = useInvalidation((state) => state.mark);
  const rows = live ?? entries;

  const commit = useCallback((next: ActionState): void => {
    stateRef.current = next;
    setState(next);
  }, []);

  const apply = useCallback(
    (key: ActionKey) => {
      {
        const was = stateRef.current;
        const next = step(was, key, rows);
        commit(next);
        if (key === 'confirm' && was.phase === 'confirm') {
          const row = entryInFocus(was, rows);
          if (row !== null && row.refusal === null) {
            setReceipt(null);
            setLoop(null);
            void Promise.resolve(onRun?.(row))
              .then((answer) => {
                if (answer === undefined) return;
                setReceipt(answer);
                // A write changed what other surfaces were showing, so they are told
                // to read again rather than left showing the number from before it.
                if (answer.ok && answer.wrote.length > 0) {
                  markInvalidated(`${row.label} wrote ${answer.wrote.length === 1 ? 'a file' : `${answer.wrote.length} files`}`);
                  // The facts come from the registry's own entry, not from a list here.
                  const facts = row.invalidates ?? [];
                  if (recompute !== undefined && facts.length > 0) {
                    void recompute(facts)
                      .then((results) => setLoop(results))
                      .catch(() => undefined);
                  }
                }
              })
              .catch((error: unknown) => {
                setReceipt({ id: row.id, ok: false, wrote: [], summary: refusalSentence(error), refusal: { code: 'runtime', sentence: refusalSentence(error) } } as ActionReceipt);
              });
          }
        }
      }
    },
    [commit, markInvalidated, recompute, rows, onRun],
  );

  /**
   * Opening the surface asks the registry, every time it opens.
   *
   * A preview is the action's consequence now, not at the moment a component first
   * mounted: a judgement or an exclusion changes what the next preview says, and a cached
   * sentence would show the folder as it was before them. When a preview cannot be
   * recomputed the surface says so rather than showing the last one.
   */
  useEffect(() => {
    if (state.phase === 'closed' || loadEntries === undefined) return;
    let cancelled = false;
    setStalePreviews(false);
    void loadEntries()
      .then((loaded) => {
        if (!cancelled) setLive(loaded);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setStalePreviews(true);
        setPreviewFailure(refusalSentence(error));
      });
    return () => {
      cancelled = true;
    };
  }, [loadEntries, state.phase]);

  // One listener for the life of the surface. It asks the ref what phase it is in at the
  // instant the key arrives, and calls the current `apply` through a second ref, so a key
  // can never be judged against a render that has not happened yet.
  const applyRef = useRef(apply);
  applyRef.current = apply;

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const phase = stateRef.current.phase;
      if (event.metaKey || event.ctrlKey) {
        if (event.key.toLowerCase() === 'k') {
          event.preventDefault();
          applyRef.current(phase === 'closed' ? 'open' : 'close');
        }
        return;
      }
      const key = keyFor(event);
      if (key === null || phase === 'closed') {
        return;
      }
      // Once the action has run, the surface only listens for Escape: a further Enter
      // must never run it again.
      if (phase === 'done' && key !== 'close') {
        return;
      }
      event.preventDefault();
      // A held Enter in the confirm step must not run the action twice, and the
      // surface has nowhere else to go once it is confirmed.
      applyRef.current(key === 'choose' && phase === 'confirm' ? 'confirm' : key);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (state.phase === 'closed') {
    return null;
  }

  const shown = listed(rows);
  const focus = entryInFocus(state, rows);

  return (
    <section className="actions" data-actions-phase={state.phase} aria-label="Actions over the open folder">
      <header className="actions-head">
        <p className="actions-title mono">actions over the open folder</p>
        <p className="actions-key mono">Cmd K</p>
      </header>

      {stalePreviews ? (
        <p className="actions-stale" role="alert">
          {`the previews could not be recomputed${previewFailure === null ? '' : `: ${previewFailure}`} · the entries below are from before this open`}
        </p>
      ) : null}

      <div className="actions-body">
        <ol className="actions-list" role="listbox" aria-label="Actions">
          {shown.map((row, at) => (
            <li
              key={row.id}
              role="option"
              aria-selected={state.phase === 'list' ? at === state.cursor : row.id === state.chosen}
              className={
                (state.phase === 'list' ? at === state.cursor : row.id === state.chosen)
                  ? 'actions-entry is-current'
                  : 'actions-entry'
              }
              data-action={row.id}
              data-refused={row.refusal === null ? undefined : 'yes'}
              onClick={() => setState((was) => ({ ...was, phase: 'confirm', chosen: row.id }))}
            >
              <span className="actions-label mono">{row.label}</span>
              {row.refusal === null ? null : (
                <span className="actions-entry-refusal" data-refusal-code={row.refusal.code}>
                  {row.refusal.sentence}
                </span>
              )}
            </li>
          ))}
        </ol>

        <div className="actions-preview" data-preview={focus === null ? 'none' : focus.id}>
          <p className="actions-preview-label mono">preview</p>
          {focus === null ? (
            <p className="actions-preview-empty">nothing is chosen</p>
          ) : focus.preview === null ? (
            <p className="actions-preview-empty">this action cannot be previewed, so it is not offered</p>
          ) : (
            <pre className="actions-preview-text mono">{focus.preview.text}</pre>
          )}
        </div>
      </div>

      <footer className="actions-foot">
        {receipt === null ? null : (
          <p className="actions-receipt mono" data-receipt={receipt.ok ? 'ok' : 'failed'}>
            {receiptLine(receipt)}
          </p>
        )}
        {loop === null ? null : (
          <ul className="actions-recomputed" data-recomputed={loop.length}>
            {loop.flatMap((result) =>
              result.recomputed.map((entry) => (
                <li className="actions-recomputed-line mono" key={`${result.changed}-${entry.id}`} data-derived={entry.id}>
                  {entry.sentence}
                </li>
              )),
            )}
            <li className="actions-recomputed-timing mono" data-total-ms={loop.reduce((sum, result) => Math.max(sum, result.totalMs), 0)}>
              {`refreshed in ${loop.reduce((sum, result) => Math.max(sum, result.totalMs), 0).toFixed(1)} ms`}
            </li>
          </ul>
        )}
        {state.phase === 'done' ? (
          <p className="actions-hint mono">Escape closes</p>
        ) : state.phase === 'confirm' ? (
          <>
            <p className="actions-confirm" data-confirm={focus?.refusal === null ? 'ready' : 'refused'}>
              {focus?.refusal === null ? confirmLine(focus) : 'this action refuses, so there is nothing to confirm'}
            </p>
            <button
              type="button"
              className="actions-run mono"
              disabled={focus === null || focus.refusal !== null}
              onClick={() => apply('confirm')}
            >
              confirm
            </button>
          </>
        ) : (
          <p className="actions-hint mono">arrows choose · Enter shows the confirm step · Escape closes</p>
        )}
      </footer>
    </section>
  );
}
