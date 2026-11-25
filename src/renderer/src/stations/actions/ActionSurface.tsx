import { useCallback, useEffect, useState, type JSX } from 'react';
import {
  CLOSED,
  confirmLine,
  entryInFocus,
  listed,
  step,
  type ActionEntry,
  type ActionKey,
  type ActionState,
} from './actions';

export interface ActionSurfaceProps {
  readonly entries: readonly ActionEntry[];
  /** Runs the chosen action once it has been confirmed. */
  readonly onRun?: (entry: ActionEntry) => void;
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
export function ActionSurface({ entries, onRun, startOpen = false }: ActionSurfaceProps): JSX.Element | null {
  const [state, setState] = useState<ActionState>(startOpen ? { phase: 'list', cursor: 0, chosen: null } : CLOSED);

  const apply = useCallback(
    (key: ActionKey) => {
      setState((was) => {
        const next = step(was, key, entries);
        if (key === 'confirm' && was.phase === 'confirm') {
          const row = entryInFocus(was, entries);
          if (row !== null && row.refusal === null) {
            onRun?.(row);
          }
        }
        return next;
      });
    },
    [entries, onRun],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.metaKey || event.ctrlKey) {
        if (event.key.toLowerCase() === 'k') {
          event.preventDefault();
          apply(state.phase === 'closed' ? 'open' : 'close');
        }
        return;
      }
      const key = keyFor(event);
      if (key === null || state.phase === 'closed') {
        return;
      }
      event.preventDefault();
      // A held Enter in the confirm step must not run the action twice, and the
      // surface has nowhere else to go once it is confirmed.
      apply(key === 'choose' && state.phase === 'confirm' ? 'confirm' : key);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [apply, state.phase]);

  if (state.phase === 'closed') {
    return null;
  }

  const rows = listed(entries);
  const focus = entryInFocus(state, entries);

  return (
    <section className="actions" data-actions-phase={state.phase} aria-label="Actions over the open folder">
      <header className="actions-head">
        <p className="actions-title mono">actions over the open folder</p>
        <p className="actions-key mono">Cmd K</p>
      </header>

      <div className="actions-body">
        <ol className="actions-list" role="listbox" aria-label="Actions">
          {rows.map((row, at) => (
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
        {state.phase === 'confirm' ? (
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
