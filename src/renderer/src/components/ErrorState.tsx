import type { JSX } from 'react';
import './error-state.css';

/**
 * One error state, with a code a person can report, a sentence they can read and a next step.
 *
 * The code is not decoration: it is what a feedback bundle and a support answer join on. The action
 * is the one thing that might work, not a menu.
 */
export function ErrorState(props: {
  readonly code: string;
  readonly sentence: string;
  readonly actionLabel: string;
  readonly onAction: () => void;
}): JSX.Element {
  return (
    <div className="error-state" role="alert" data-error-state={props.code}>
      <p className="error-code">{props.code}</p>
      <p className="error-sentence">{props.sentence}</p>
      <button type="button" className="error-action" data-error-action onClick={props.onAction}>{props.actionLabel}</button>
    </div>
  );
}
