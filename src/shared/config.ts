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
}

export interface TargetResolution {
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
  /** Every leaf, in file order, with its provenance. */
  readonly entries: readonly ConfigEntry[];
  /** Every `_target_`, resolved to a file and a line where the code is in reach. */
  readonly targets: readonly TargetResolution[];
  /** Values the file could not resolve, such as an interpolation whose key is missing. */
  readonly unresolved: readonly string[];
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
