import type { JSX } from 'react';
import { MARK_PATH, MARK_SMALL_PATH, MARK_VIEWBOX } from './kit/mark';

/**
 * The logo: six rounded blocks in two interlocking glyphs, drawn as one path.
 *
 * The mark carries no colour of its own — it is `currentColor` — because the chrome has no hue and
 * the accent rule hands the logo the one neutral it is allowed. A caller that wants white on a dark
 * ground sets `color`, not a fill; the two literal variants in `design/logo/` are for grounds the
 * chrome does not own, such as the dmg window.
 *
 * `small` swaps in the variant whose interlock is opened: at 16 and 20 the canonical channel between
 * the two glyphs is under a pixel and closes, so the rail's 20 px mark asks for it and everything
 * larger does not.
 */
export function KeplerMark(props: {
  readonly size: number;
  readonly small?: boolean;
  /** The accessible name. Empty means the mark is decoration beside a wordmark that already says it. */
  readonly title?: string;
  readonly className?: string;
}): JSX.Element {
  const label = props.title ?? 'Kepler';
  const decorative = label === '';
  return (
    <svg
      className={props.className}
      width={props.size}
      height={props.size}
      viewBox={`0 0 ${MARK_VIEWBOX} ${MARK_VIEWBOX}`}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
      data-kepler-mark
      data-mark-size={props.size}
      data-mark-variant={props.small === true ? 'small' : 'canonical'}
    >
      <path fill="currentColor" fillRule="evenodd" d={props.small === true ? MARK_SMALL_PATH : MARK_PATH} />
    </svg>
  );
}
