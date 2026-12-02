/**
 * What the update channel is, and what a diagnostics bundle contains.
 *
 * The channel is a property of the build, not a preference: an unsigned beta updates by hand, and
 * only a signed build can be on the stable feed. So the read carries the rule's answer and the
 * facts it was decided from, rather than a value a surface could set.
 *
 * The bundle is described before it exists so the surface can say what a person is about to write:
 * a set of named entries, never "some logs".
 */
export type UpdateChannel = 'stable' | 'manual';

export interface UpdateChannelView {
  readonly channel: UpdateChannel;
  /** Whether this build was signed, which is the fact the channel is decided from. */
  readonly signed: boolean;
  readonly version: string;
  readonly commit: string;
  /** Whether the build was given a feed at all. An unsigned build usually has none. */
  readonly feed: boolean;
}

export interface LogsFolderView {
  readonly ok: boolean;
  /** Where the log lives, whether or not the file manager opened. */
  readonly path: string;
  readonly sentence: string;
}

export interface DiagnosticsExportView {
  readonly ok: boolean;
  /** The zip that was written, or null when nothing was. */
  readonly path: string | null;
  readonly bytes: number;
  /** The entry names the bundle holds, so a person can see what it carries. */
  readonly entries: readonly string[];
  readonly sentence: string;
}

/** The names a bundle always carries, whatever the profile holds. */
export const DIAGNOSTICS_FIXED_ENTRIES: readonly string[] = ['README.txt', 'build-info.json', 'kepler.log'];

/** The folder and file name a bundle's log entry comes from, on disk and inside the zip. */
export const DIAGNOSTICS_LOG_ENTRY = 'kepler.log';
export const DIAGNOSTICS_CRASH_PREFIX = 'crashes/';
