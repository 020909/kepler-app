import type { JSX } from 'react';
import './empty-state.css';

/**
 * One empty state, used by every surface: a title, one line of reason, one action.
 *
 * The component exists so an empty station cannot become a paragraph of explanation or a blank
 * plane. It says what is missing and what would fill it, and it never invents a number.
 */
export function EmptyState(props: {
  readonly title: string;
  readonly line: string;
  readonly actionLabel: string;
  readonly onAction: () => void;
}): JSX.Element {
  return (
    <div className="empty-state" data-empty-state>
      <p className="empty-title">{props.title}</p>
      <p className="empty-line">{props.line}</p>
      <button type="button" className="empty-action" data-empty-action onClick={props.onAction}>{props.actionLabel}</button>
    </div>
  );
}
