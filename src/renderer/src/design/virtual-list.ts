/**
 * The window of rows a long list actually renders.
 *
 * Three lists in the product are unbounded by nature — files in a repository, runs in a record,
 * episodes in a dataset — and all three get to 10,000 rows on a real project. Rendering 10,000
 * divs is a stall on the first scroll and a memory bill that never goes away, so each list renders
 * the rows its viewport can see plus an overscan band, and nothing else.
 *
 * The arithmetic is here rather than in three components so a test can hold it once, and so the
 * three lists cannot disagree about what "visible" means by a row.
 */

export interface RowWindow {
  /** The first row to render, inclusive. */
  readonly first: number;
  /** The last row to render, exclusive. */
  readonly last: number;
  /** How many rows that is. */
  readonly rows: number;
  /** The translate a container applies, so the window sits where the scroll says it does. */
  readonly offsetY: number;
  /** The full height, so the scrollbar describes the whole list and not the window. */
  readonly totalHeight: number;
}

export function visibleWindow(input: {
  readonly rowHeight: number;
  readonly overscan: number;
  readonly viewport: { readonly offset: number; readonly height: number };
  readonly total: number;
}): RowWindow {
  const { rowHeight, overscan, viewport, total } = input;
  if (rowHeight <= 0 || total <= 0) return { first: 0, last: 0, rows: 0, offsetY: 0, totalHeight: 0 };
  const scroll = Math.max(0, viewport.offset);
  const firstVisible = Math.floor(scroll / rowHeight);
  const visible = Math.max(1, Math.ceil(Math.max(0, viewport.height) / rowHeight));
  const first = Math.max(0, Math.min(total - 1, firstVisible - overscan));
  const last = Math.min(total, firstVisible + visible + overscan);
  return {
    first,
    last,
    rows: last - first,
    offsetY: first * rowHeight,
    totalHeight: total * rowHeight,
  };
}

/**
 * The same window, from an index the list tracks itself. `scrollIntoView` uses it to put a selected
 * row in the middle of the viewport rather than at whichever edge it happened to be nearest.
 */
export function windowAround(index: number, total: number, visible: number, overscan = 4): RowWindow {
  const first = Math.max(0, Math.min(Math.max(0, total - visible), index - Math.floor(visible / 2) - overscan));
  const last = Math.min(total, first + visible + overscan * 2);
  return { first, last, rows: last - first, offsetY: first, totalHeight: total };
}
