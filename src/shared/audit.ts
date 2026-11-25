/**
 * What is wrong with a recording.
 *
 * Every flag names the episode and the exact frame, because "something is off in
 * this dataset" is not a thing anybody can act on. A flag carries the evidence that
 * produced it, so a reader can check the audit rather than trust it.
 */

export type AuditKind = 'cadence' | 'skew' | 'joint-range' | 'duplicate-initial-state' | 'resolution' | 'stall';

export interface AuditFlag {
  readonly kind: AuditKind;
  /** Null when the defect is a relationship between two episodes. */
  readonly episode: number | null;
  /** The first frame the defect is visible at, or null when it has no frame. */
  readonly frame: number | null;
  readonly detail: string;
  /** The numbers the flag came from, so the reader can check it. */
  readonly evidence: Readonly<Record<string, number | string | null>>;
}

export interface AuditReport {
  readonly episodes: number;
  readonly frames: number;
  readonly flags: readonly AuditFlag[];
  readonly byKind: Readonly<Record<AuditKind, number>>;
  readonly elapsedMs: number;
}

/** One episode, as the checks want it: numbers, in frame order. */
export interface EpisodeFrames {
  readonly episode: number;
  readonly fps: number;
  readonly timestamps: readonly number[];
  readonly frameIndices: readonly number[];
  readonly states: readonly (readonly number[])[];
  readonly actions: readonly (readonly number[])[];
  /** Joint names, when the dataset declares them. */
  readonly jointNames?: readonly string[] | undefined;
  /** The image size each frame actually is, when the caller knows it. */
  readonly imageSizes?: readonly { readonly width: number; readonly height: number }[] | undefined;
  /** The size `info.json` declares. */
  readonly declaredImageSize?: { readonly width: number; readonly height: number } | null | undefined;
}
