/**
 * The audit row's arithmetic and its vocabulary, with no DOM in it.
 *
 * An audit that says something is off without saying which rule fired is a score,
 * and this product does not ship scores. So every line here names the check, the
 * episode, and the frame the defect is visible at, and the cluster line counts the
 * episodes a person can arrive at rather than the flags a machine counted.
 */
import { episodeDigests, type AuditFlag, type AuditKind, type AuditReport } from '../../../../shared/audit';

/** What each check is called in the interface, in words that say what it measures. */
export const CHECK_NAMES: Readonly<Record<AuditKind, string>> = {
  cadence: 'frame cadence',
  skew: 'cameras out of step',
  'joint-range': 'joint outside its range',
  'joint-limit': 'joint outside its declared limit',
  'duplicate-initial-state': 'the same initial state twice',
  resolution: 'resolution differs from the declared size',
  stall: 'a camera stalls',
  'chunk-seam': 'action chunk boundary jumps',
  'action-lag': 'action and state clocks apart',
};

export function checkName(kind: AuditKind): string {
  return CHECK_NAMES[kind] ?? kind;
}

export interface FlaggedEpisode {
  readonly episode: number;
  readonly frame: number | null;
  readonly kind: AuditKind;
  readonly check: string;
  readonly detail: string;
  /** `episode 74 \u00b7 frame 312`, or the episode alone when the flag has no frame. */
  readonly where: string;
  /** How many flags this episode carries, because one row hides the rest. */
  readonly flags: number;
}

/**
 * One row per episode, carrying the check that flagged it by name.
 *
 * The grouping itself is `episodeDigests` in the shared audit module and is not
 * repeated here: a station may decide how a flag is worded, never which flags
 * belong to which episode.
 */
export function flaggedEpisodes(report: AuditReport): FlaggedEpisode[] {
  return episodeDigests(report).map(({ episode, flags, first }) => ({
    episode,
    frame: first?.frame ?? null,
    kind: first?.kind ?? 'cadence',
    check: first === null ? 'no check named' : checkName(first.kind),
    detail: first?.detail ?? '',
    where:
      first?.frame === null || first?.frame === undefined
        ? `episode ${episode}`
        : `episode ${episode} \u00b7 frame ${first.frame}`,
    flags: flags.length,
  }));
}

export interface Cluster {
  readonly kind: AuditKind;
  readonly check: string;
  readonly episodes: readonly number[];
  readonly from: number;
  readonly to: number;
  readonly fromFrame: number | null;
  readonly toFrame: number | null;
  /** `21 of 31 are one cluster: frame cadence, episodes 74 to 91` */
  readonly sentence: string;
}

/**
 * The largest group of flagged episodes that share one check.
 *
 * Deliberately not a similarity score. The cluster is the check plus the run of
 * episodes it fired on, so the sentence says what a person would say after looking
 * at the list: this many, this check, these episodes. Anything finer would need a
 * threshold nobody can defend.
 */
export function largestCluster(report: AuditReport): Cluster | null {
  const groups = new Map<AuditKind, number[]>();
  for (const flag of report.flags) {
    if (flag.episode === null) continue;
    const list = groups.get(flag.kind);
    if (list === undefined) groups.set(flag.kind, [flag.episode]);
    else if (!list.includes(flag.episode)) list.push(flag.episode);
  }
  if (groups.size === 0) return null;

  let best: { kind: AuditKind; episodes: number[] } | null = null;
  for (const [kind, episodes] of groups) {
    if (best === null || episodes.length > best.episodes.length) {
      best = { kind, episodes: [...episodes].sort((a, b) => a - b) };
    }
  }
  if (best === null) return null;

  const episodes = best.episodes;
  const from = episodes[0] as number;
  const to = episodes[episodes.length - 1] as number;
  const frames = report.flags
    .filter((flag) => flag.kind === best.kind && flag.frame !== null)
    .map((flag) => flag.frame as number);
  const fromFrame = frames.length === 0 ? null : Math.min(...frames);
  const toFrame = frames.length === 0 ? null : Math.max(...frames);
  const total = flaggedEpisodes(report).length;
  const range = from === to ? `episode ${from}` : `episodes ${from} to ${to}`;
  return {
    kind: best.kind,
    check: checkName(best.kind),
    episodes,
    from,
    to,
    fromFrame,
    toFrame,
    sentence: `${episodes.length} of ${total} are one cluster: ${checkName(best.kind)}, ${range}`,
  };
}

/**
 * The frame a reader arrives at, which is the first frame the check can see the
 * defect on. Null means the flag has no frame and the arrival is the episode.
 */
export function arrivalOf(flag: { frame: number | null }): number | null {
  return flag.frame;
}

/**
 * The flags the table has no row for, because their subject is a pair of episodes
 * rather than one. They are counted and named rather than dropped.
 */
export function pairFlags(report: AuditReport): AuditFlag[] {
  return report.flags.filter((flag) => flag.episode === null);
}

/** `31 flagged of 1,693 episodes \u00b7 scanned in 8.4 s` */
export function auditLine(report: AuditReport): string {
  const flagged = flaggedEpisodes(report).length;
  const format = new Intl.NumberFormat('en-US');
  /**
   * A scan that read part of a dataset says so in the same sentence as its result. A
   * number that reads as coverage it does not have is the defect this line exists to
   * avoid: "3 flagged of 3 episodes" is a lie when the dataset holds 1,693.
   */
  const read = report.complete
    ? `${format.format(report.episodes)} episodes`
    : `${format.format(report.episodes)} episodes, a sample of ${format.format(report.totalEpisodes)}`;
  return `${format.format(flagged)} flagged of ${read} \u00b7 scanned in ${(report.elapsedMs / 1000).toFixed(1)} s`;
}
