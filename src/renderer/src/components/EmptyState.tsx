import type { JSX } from 'react';
import type { LucideIcon } from 'lucide-react';
import './empty-state.css';

/**
 * The one empty state every station draws when it has nothing to show.
 *
 * After T3 Code's and Linear's: centred in the station, an icon in a soft tile, a title, one line
 * that says what the station does once it has something, and one primary action. An optional
 * secondary action sits beside it as a quiet button. Nothing is boxed: the tile is the only shape.
 */
export function EmptyState(props: {
  readonly title: string;
  readonly line: string;
  readonly actionLabel: string;
  readonly onAction: () => void;
  readonly icon?: LucideIcon;
  readonly secondaryLabel?: string;
  readonly onSecondary?: () => void;
}): JSX.Element {
  const Glyph = props.icon;
  return (
    <div className="empty-state" data-empty-state>
      {Glyph === undefined ? null : (
        <span className="empty-icon" aria-hidden="true">
          <Glyph size={20} strokeWidth={1.5} />
        </span>
      )}
      <p className="empty-title">{props.title}</p>
      {/* One sentence on screen; the rest is on hover and read aloud, so nothing is lost. */}
      <p className="empty-line" title={props.line === firstSentence(props.line) ? undefined : props.line}>
        {firstSentence(props.line)}
        {props.line === firstSentence(props.line) ? null : (
          <span className="k-visually-hidden">{props.line.slice(firstSentence(props.line).length)}</span>
        )}
      </p>
      <div className="empty-actions">
        <button type="button" className="empty-action" data-empty-action onClick={props.onAction}>
          {props.actionLabel}
        </button>
        {props.secondaryLabel === undefined || props.onSecondary === undefined ? null : (
          <button type="button" className="empty-secondary" data-empty-secondary onClick={props.onSecondary}>
            {props.secondaryLabel}
          </button>
        )}
      </div>
    </div>
  );
}

/** The line up to and including its first full stop, or the whole line when it has one sentence. */
function firstSentence(line: string): string {
  const stop = line.search(/[.!?](\s|$)/);
  return stop === -1 ? line : line.slice(0, stop + 1);
}
