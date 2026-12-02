/** A reviewed, non-destructive physical correction stored beside the source project. */
export type OverlayFix =
  | { readonly kind: 'joint-angle-unit'; readonly file: string; readonly joint: string; readonly unit: 'deg' }
  | { readonly kind: 'mesh-scale'; readonly file: string; readonly link: string; readonly mesh: string; readonly scale: readonly [number, number, number] };

/** The exact bytes an undo may restore, guarded against overwriting a later edit. */
export interface OverlaySnapshot {
  readonly previous: string | null;
  readonly written: string;
}

export interface OverlayApplyResult {
  readonly text: string;
  readonly undo: OverlaySnapshot;
}

/** One line of evidence the person can review before applying an overlay. */
export interface OverlayDiff {
  readonly path: string;
  readonly before: string | null;
  readonly after: string;
}

