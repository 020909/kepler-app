/**
 * What a config resolves to, and where each value came from.
 *
 * The file says 64 and the run used 32, and nothing in the log says why. Every value
 * in a composed config therefore carries its provenance: the file, the command line,
 * the environment, or an interpolation of another key. The renderer never re-derives
 * one of these; it prints what this says and names the band.
 */

export type ConfigSource = 'file' | 'cli' | 'env' | 'interpolation';

export interface ConfigEntry {
  /** Dotted path inside the config: `policy.noise_scheduler.num_train_timesteps`. */
  readonly path: string;
  /** What the file alone says, before anything overrode it. */
  readonly fileValue: string | null;
  /** What the run would actually use. */
  readonly resolvedValue: string | null;
  readonly source: ConfigSource;
  /** The command line flag or environment variable that moved it, when one did. */
  readonly origin: string | null;
  /**
   * The file this value was written in. Not always the file on screen: a Hydra
   * `defaults` entry contributes values from its own file, and the panel says so
   * rather than attributing them to whatever tab happens to be open.
   */
  readonly sourceFile?: string | null;
  /** One-based line of the key in `sourceFile`, when the parser could place it. */
  readonly sourceLine?: number | null;
  /** Why the value is still not a value, when an interpolation could not be resolved. */
  readonly unresolvedReason?: string | null;
  /**
   * True when the reason is a Hydra resolver that runs at load time (`${eval:…}`,
   * `${oc.env:…}`), not a key this resolver could not find. A deferred value is not a
   * failure, and a missing key is.
   */
  readonly deferred?: boolean;
}

/** One entry in a config's `defaults` chain, and the file it resolved to. */
export interface DefaultsEntry {
  /** The entry as the file writes it: `_self_`, `base`, or `task: real_pusht_image`. */
  readonly key: string;
  /** Absolute path of the file it composed, or null when nothing was found. */
  readonly file: string | null;
  /** Why nothing was found, in the sentence a person reads. */
  readonly reason: string | null;
  /** Values this entry contributed that the file on screen did not overwrite. */
  readonly contributed: number;
}

export interface TargetResolution {
  /** The dotted path of the `_target_` leaf, so an editor can place the diagnostic. */
  readonly path?: string;
  /** The `_target_` string as the file writes it. */
  readonly target: string;
  readonly module: string;
  readonly symbol: string;
  /** Absolute path of the file the symbol is defined in, or null when it is not in reach. */
  readonly file: string | null;
  /** One-based line of the definition. */
  readonly line: number | null;
  /** Why it could not be found, in the sentence a person reads. */
  readonly reason: string | null;
}

export interface ComposedConfig {
  readonly file: string;
  /** Every leaf, in composed order, with its provenance. */
  readonly entries: readonly ConfigEntry[];
  /** Every `_target_`, resolved to a file and a line where the code is in reach. */
  readonly targets: readonly TargetResolution[];
  /** Values the file could not resolve, such as an interpolation whose key is missing. */
  readonly unresolved: readonly string[];
  /** Values a Hydra resolver owns, which run at load time and are not a failure here. */
  readonly deferred?: readonly string[];
  /** The `defaults` chain, in the order Hydra composes it. Empty when the file has none. */
  readonly defaults?: readonly DefaultsEntry[];
  /** Every file the composition read, in composition order. The file on screen is one of them. */
  readonly files?: readonly string[];
}

/** One band of the change panel. */
export interface ChangeBand {
  readonly source: ConfigSource;
  readonly label: string;
  readonly entries: readonly ConfigEntry[];
}

export const BAND_LABELS: Record<ConfigSource, string> = {
  file: 'from the file',
  cli: 'from the command line',
  env: 'from the environment',
  interpolation: 'interpolated from another key',
};

export function changeBands(composed: ComposedConfig): ChangeBand[] {
  const order: ConfigSource[] = ['cli', 'env', 'interpolation', 'file'];
  return order
    .map((source) => ({
      source,
      label: BAND_LABELS[source],
      entries: composed.entries.filter((entry) => entry.source === source),
    }))
    .filter((band) => band.entries.length > 0);
}

/** The last segment of a path, on either separator: a panel prints a file, not a checkout. */
export function fileNameOf(file: string): string {
  const parts = file.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? file;
}

export type ProvenanceKind = 'file' | 'defaults' | 'cli' | 'env' | 'interpolation';

/** Where one binding came from, as the workbench's panel names it. */
export interface Provenance {
  readonly kind: ProvenanceKind;
  /** The chip's text: a file and line, a flag, a variable, or an interpolation. */
  readonly label: string;
  /** The file a click opens, when the value has a place in one. */
  readonly file: string | null;
  /** The one-based line to put the cursor on, when the value has one. */
  readonly line: number | null;
}

/**
 * The panel's only provenance decision, kept here so a test can hold it without a window.
 *
 * A value written in the tab on screen is `file`; a value written in a file the tab reached
 * through `defaults` is `defaults`, named with that file — the whole point of the panel is
 * that those two are not the same claim. A flag, a variable and an interpolation are their
 * own bands, because each one moved the value after the file it was written in.
 */
export function provenanceOf(entry: ConfigEntry, composedFile: string): Provenance {
  const file = entry.sourceFile ?? composedFile;
  const line = entry.sourceLine ?? null;
  if (entry.source === 'cli') {
    return { kind: 'cli', label: entry.origin ?? 'the command line', file, line };
  }
  if (entry.source === 'env') {
    return { kind: 'env', label: entry.origin ?? 'the environment', file, line };
  }
  if (entry.source === 'interpolation') {
    return { kind: 'interpolation', label: entry.origin ?? 'another key', file, line };
  }
  const place = line === null ? `${fileNameOf(file)}` : `${fileNameOf(file)}:${line}`;
  return file === composedFile
    ? { kind: 'file', label: place, file, line }
    : { kind: 'defaults', label: place, file, line };
}

/**
 * The one line the change panel exists to print: the file's value, the value the run
 * used, and which band moved it. `batch_size: 64 → 32 (from --batch_size, not from the file)`.
 */
export function renderChange(entry: ConfigEntry): string {
  const key = entry.path.split('.').at(-1) ?? entry.path;
  if (entry.source === 'file') {
    return `${key}: ${entry.resolvedValue ?? 'unset'}`;
  }
  const flag = entry.origin ?? BAND_LABELS[entry.source];
  return `${key}: ${entry.fileValue ?? 'unset'} → ${entry.resolvedValue ?? 'unset'} (from ${flag}, not from the file)`;
}
