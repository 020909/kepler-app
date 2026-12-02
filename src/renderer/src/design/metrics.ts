/**
 * The shell's measurements, as a contract rather than an adjective.
 *
 * `DESIGN.md` draws the frame — a 232 pixel sidebar, a 48 pixel top bar, a 320 pixel inspector
 * and a 420 pixel agent dock — and the stylesheet that draws it is the only thing a pixel can
 * come from. The numbers were written in three places before this file existed (the registry's
 * icon-strip tokens, `shell.css`'s layout variables, and a test), and two of the three disagreed.
 * So the layout numbers live here, `shell.css` reads its variables from the same values, and
 * `tests/shell-metrics.test.ts` fails when the two drift apart.
 *
 * These are layout pixels, not density tokens: the registry keeps the row height and the icon
 * size, because those follow the density rule and these follow the window.
 */

export const SHELL_METRICS = {
  /** The labelled sidebar. It collapses to `railCollapsedWidth` below `BREAKPOINTS.railCollapse`. */
  railWidth: 232,
  /** Icons only: wide enough for a 16 pixel glyph and the 36 pixel hit target around it. */
  railCollapsedWidth: 56,
  /** The iteration strip. The window's only horizontal rule above the canvas. */
  topBarHeight: 48,
  /** The inspector column: one value and one label per row, no more. */
  inspectorWidth: 320,
  /** The docked agent's column, which the canvas gives up rather than sitting under. */
  agentWidth: 420,
  /** The bottom dock's tab strip, before its body opens. */
  dockTabsHeight: 30,
  /** The bottom dock's open body: enough for a log line and its context. */
  dockBodyMinHeight: 80,
  /** Below this the editor is not an editor, so a secondary panel goes before it does. */
  editorMinWidth: 520,
  /** Every hairline in the frame. There is exactly one width. */
  border: 1,
} as const;

/** The three widths at which the frame rearranges, and the one width it will not go below. */
export const BREAKPOINTS = {
  /** The sidebar loses its labels. */
  railCollapse: 1100,
  /** The inspector collapses before the editor narrows under `editorMinWidth`. */
  inspectorCollapse: 1180,
  /** Rows take their compact height below this. */
  compactRows: 1440,
} as const;

/** The smallest window the product is laid out for. Below it, the frame scrolls rather than lies. */
export const MIN_WINDOW = { width: 1280, height: 800 } as const;

export type FrameMode = 'focus' | 'inspector' | 'agent';

/**
 * The frame's column template for a mode. The middle column is `minmax(0, 1fr)` in every mode:
 * without the zero minimum a station's table sets the window's width, which is how a 1,693 row
 * ledger grew a horizontal scrollbar on the whole application.
 */
export function frameColumns(mode: FrameMode): string {
  const rail = `${SHELL_METRICS.railWidth}px`;
  switch (mode) {
    case 'agent':
      // The agent is a column of the frame, so the canvas gives it the width rather than padding
      // under it: a docked panel that covers the thing being discussed is a drawer.
      return `${rail} minmax(0, 1fr) ${SHELL_METRICS.agentWidth}px`;
    case 'inspector':
      return `${rail} minmax(0, 1fr) ${SHELL_METRICS.inspectorWidth}px`;
    case 'focus':
      return `${rail} minmax(0, 1fr)`;
  }
}

/** Whether a window this wide keeps the inspector, from the same rule the stylesheet applies. */
export function inspectorFits(width: number): boolean {
  return width >= BREAKPOINTS.inspectorCollapse;
}

/** Whether the sidebar keeps its labels. */
export function railLabelsFit(width: number): boolean {
  return width >= BREAKPOINTS.railCollapse;
}

/**
 * The editor's width once the frame has taken its fixed columns, so a caller can decide whether
 * a secondary panel still fits. It is the one arithmetic the resize rules all share.
 */
export function editorWidthOf(windowWidth: number, mode: FrameMode): number {
  const rail = railLabelsFit(windowWidth) ? SHELL_METRICS.railWidth : SHELL_METRICS.railCollapsedWidth;
  const right = mode === 'agent' ? SHELL_METRICS.agentWidth : mode === 'inspector' && inspectorFits(windowWidth) ? SHELL_METRICS.inspectorWidth : 0;
  return Math.max(0, windowWidth - rail - right);
}
