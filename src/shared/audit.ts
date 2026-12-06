/**
 * What is wrong with a recording.
 *
 * Every flag names the episode and the exact frame, because "something is off in
 * this dataset" is not a thing anybody can act on. A flag carries the evidence that
 * produced it, so a reader can check the audit rather than trust it.
 */

export type AuditKind =
  | 'cadence'
  | 'skew'
  | 'joint-range'
  | 'joint-limit'
  | 'duplicate-initial-state'
  | 'resolution'
  | 'stall'
  /** Repeated action jumps at one spacing: the boundaries of an open-loop action chunk. */
  | 'chunk-seam'
  /** The action's speed profile matches the state's at a lag other than zero. */
  | 'action-lag';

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
  /** How many episodes were read, not how many the dataset holds. */
  readonly episodes: number;
  /** How many episodes the dataset declares, so a sample can be named as one. */
  readonly totalEpisodes: number;
  /** True when every episode the dataset declares was read. */
  readonly complete: boolean;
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
  /** Each joint's declared travel from the robot description; null when that joint has no limit. */
  readonly jointLimits?: readonly ({ readonly lower: number; readonly upper: number } | null)[] | undefined;
  /** The image size each frame actually is, when the caller knows it. */
  readonly imageSizes?: readonly { readonly width: number; readonly height: number }[] | undefined;
  /** The size `info.json` declares. */
  readonly declaredImageSize?: { readonly width: number; readonly height: number } | null | undefined;
}

/** One row for the flagged list: an episode, how many frames it has, and what is wrong with it. */
export interface EpisodeDigest {
  readonly episode: number;
  readonly flags: readonly AuditFlag[];
  /** The first flag, which is the one a person should look at first. */
  readonly first: AuditFlag | null;
}

export function episodeDigests(report: AuditReport): EpisodeDigest[] {
  const byEpisode = new Map<number, AuditFlag[]>();
  for (const flag of report.flags) {
    if (flag.episode === null) continue;
    const list = byEpisode.get(flag.episode);
    if (list) list.push(flag);
    else byEpisode.set(flag.episode, [flag]);
  }
  return [...byEpisode.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([episode, flags]) => ({ episode, flags, first: flags[0] ?? null }));
}
