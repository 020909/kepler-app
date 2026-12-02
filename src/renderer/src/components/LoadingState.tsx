import type { JSX } from 'react';
import './loading-state.css';

/**
 * Loading, partial and cancelled, in one component with one cancel.
 *
 * A spinner with no sentence is a surface asking a person to wait for something it will not name.
 * So this state always says what is happening, says how far it has got when it knows, and offers
 * exactly one way out when the work can be stopped. `Cancel` is only drawn when cancelling is a
 * real thing to do: a button that cannot stop the worker is a button that teaches a person not to
 * trust the next one.
 *
 * The cancelled state is not an error. Work a person stopped is a completed decision, and it reads
 * as one — no red, no code, and the sentence says what is still true.
 */
export function LoadingState(props: {
  readonly title: string;
  readonly line: string;
  /** Work completed, when the work can say. */
  readonly done?: number;
  /** Work expected, when the work can say. */
  readonly total?: number;
  readonly onCancel?: () => void;
  readonly cancelled?: boolean;
  readonly cancelLabel?: string;
}): JSX.Element {
  if (props.cancelled === true) {
    return (
      <div className="loading-state is-cancelled" data-loading-state="cancelled" role="status">
        <p className="loading-title">{props.title}</p>
        <p className="loading-line">{props.line} Nothing is running now.</p>
      </div>
    );
  }

  const partial = props.done !== undefined && props.total !== undefined && props.total > 0;
  const percent = partial ? Math.max(0, Math.min(100, Math.round(((props.done ?? 0) / (props.total ?? 1)) * 100))) : null;

  return (
    <div className="loading-state" data-loading-state={partial ? 'partial' : 'loading'} role="status" aria-live="polite">
      <p className="loading-title">{props.title}</p>
      <p className="loading-line">{props.line}</p>
      {partial ? (
        <p className="loading-progress" data-loading-progress={percent ?? 0}>
          {props.done} of {props.total} · {percent}%
        </p>
      ) : null}
      {props.onCancel === undefined ? null : (
        <button type="button" className="loading-cancel" data-loading-cancel onClick={props.onCancel}>
          {props.cancelLabel ?? 'Cancel'}
        </button>
      )}
    </div>
  );
}
