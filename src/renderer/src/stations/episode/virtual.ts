/**
 * The arithmetic behind a fixed row height virtual list. It is separate from the
 * component so the edges are a test and not an eyeball: the first frame, the
 * last frame, a scroll one pixel past the end, a viewport narrower than a row.
 *
 * Nothing here touches the DOM and nothing allocates.
 */

export interface Viewport {
  /** The scroll window's height in pixels. */
  readonly height: number;
  /** One row's height in pixels, from the density token. */
  readonly rowHeight: number;
}

export interface RowRange {
  /** First rendered position, inclusive. */
  readonly start: number;
  /** Last rendered position, exclusive. */
  readonly end: number;
}

/**
 * Rows rendered beyond the window on each side. Enough that a fast fling never
 * shows a gap, few enough that the cost per frame stays flat.
 */
export const OVERSCAN = 6;

export const EMPTY_RANGE: RowRange = { start: 0, end: 0 };

/** The positions that must be in the DOM for this scroll position. */
export function visibleRange(
  scrollTop: number,
  viewport: Viewport,
  count: number,
  overscan: number = OVERSCAN,
): RowRange {
  if (count <= 0 || viewport.rowHeight <= 0 || viewport.height <= 0) {
    return EMPTY_RANGE;
  }
  const first = Math.floor(Math.max(0, scrollTop) / viewport.rowHeight);
  const throughWindow = Math.ceil(viewport.height / viewport.rowHeight) + 1;
  return {
    start: Math.max(0, first - overscan),
    end: Math.min(count, first + throughWindow + overscan),
  };
}

/** The full scrollable height of the list. */
export function scrollExtent(count: number, viewport: Viewport): number {
  return Math.max(0, count) * Math.max(0, viewport.rowHeight);
}

/** The largest scroll position the list can reach. */
export function maxScrollTop(count: number, viewport: Viewport): number {
  return Math.max(0, scrollExtent(count, viewport) - Math.max(0, viewport.height));
}

export function clampScrollTop(scrollTop: number, count: number, viewport: Viewport): number {
  return Math.min(Math.max(0, scrollTop), maxScrollTop(count, viewport));
}

/**
 * The scroll position that brings a position fully inside the window, moving as
 * little as possible. A row already visible leaves the list exactly where it is,
 * which is what stops `J` from re-centering the list on every keystroke.
 */
export function scrollTopFor(
  position: number,
  scrollTop: number,
  viewport: Viewport,
  count: number,
): number {
  if (position < 0 || viewport.rowHeight <= 0 || viewport.height <= 0) {
    return scrollTop;
  }
  const top = position * viewport.rowHeight;
  const bottom = top + viewport.rowHeight;
  if (top < scrollTop) {
    return clampScrollTop(top, count, viewport);
  }
  if (bottom > scrollTop + viewport.height) {
    return clampScrollTop(bottom - viewport.height, count, viewport);
  }
  return scrollTop;
}

/** Next position for a step, clamped to the list rather than wrapping. */
export function stepped(position: number | null, delta: number, count: number): number | null {
  if (count <= 0) {
    return null;
  }
  if (position === null) {
    return 0;
  }
  return Math.min(count - 1, Math.max(0, position + delta));
}
