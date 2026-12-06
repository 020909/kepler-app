import type { AuditKind } from '../../../../shared/audit.ts';
/**
 * The Data station's arithmetic: what an episode is, what a filter selects, what an audit row says,
 * which rows a list may draw, and what an importer can promise before it copies anything.
 *
 * It lives apart from the component for one reason: every claim on that surface is a claim about the
 * data, and a claim about the data is worth testing without a DOM in the way. The station asks these
 * functions and draws the answers; the tests call the same functions and check the answers against a
 * fixture whose numbers were worked out by hand.
 *
 * Nothing here reads a file. A caller hands in what a reader found, and a folder that could not be
 * read arrives as an error with the file that failed rather than as an empty list.
 */
import type { DatasetRecord } from '../../../../main/data/datasets.ts';

/** One episode, as the file list and the ledger describe it. */
export interface EpisodeRow {
  readonly index: number;
  /** Frames in this episode. */
  readonly length: number;
  /** Whether the episode reached its goal, when the folder records an outcome at all. */
  readonly success: boolean | null;
  /** The measured latency skew in milliseconds, when the folder measured one. */
  readonly skewMs: number | null;
  readonly tags: readonly string[];
}

export interface DataReady {
  readonly status: 'ready';
  readonly dataset: DatasetRecord;
  readonly root: string;
  readonly episodes: readonly EpisodeRow[];
  readonly findings: readonly DataFinding[];
}

export interface DataEmpty {
  readonly status: 'empty';
}

export interface DataError {
  readonly status: 'error';
  /** The file that could not be read, by name, because a refusal that names a folder is not actionable. */
  readonly file: string;
  readonly sentence: string;
}

export type DataSource = DataReady | DataEmpty | DataError;

/** A finding, as `src/main/data/datasets.ts` produces them, plus where in the data it points. */
export interface DataFinding {
  readonly code: 'EPISODE_LEAK' | 'ACTION_OUTLIER' | 'DEAD_CAMERA' | 'JOINT_LIMIT' | 'SPLIT_OVERLAP' | AuditKind;
  readonly severity: 'error' | 'warning';
  /** The episode the finding is about. Null when the finding is about the dataset as a whole. */
  readonly episode: number | null;
  /** The frame, when the finding points at one. */
  readonly frame: number | null;
  readonly reason: string;
}

export interface Filter {
  readonly outcome: 'all' | 'success' | 'failure';
  readonly minLength: number | null;
  readonly maxLength: number | null;
  /** Keep episodes whose measured skew exceeds this, in milliseconds. */
  readonly skewAboveMs: number | null;
  readonly tag: string | null;
}

export const NO_FILTER: Filter = { outcome: 'all', minLength: null, maxLength: null, skewAboveMs: null, tag: null };

/** The episodes a filter selects, in the dataset's own order. */
export function applyFilter(episodes: readonly EpisodeRow[], filter: Filter): readonly EpisodeRow[] {
  return episodes.filter((episode) => {
    if (filter.outcome === 'success' && episode.success !== true) return false;
    if (filter.outcome === 'failure' && episode.success === true) return false;
    if (filter.minLength !== null && episode.length < filter.minLength) return false;
    if (filter.maxLength !== null && episode.length > filter.maxLength) return false;
    if (filter.skewAboveMs !== null && (episode.skewMs === null || episode.skewMs <= filter.skewAboveMs)) return false;
    if (filter.tag !== null && !episode.tags.includes(filter.tag)) return false;
    return true;
  });
}

/** Every tag the dataset's episodes carry, sorted, so a filter offers what exists rather than a list. */
export function tagsOf(episodes: readonly EpisodeRow[]): readonly string[] {
  const tags = [...new Set(episodes.flatMap((episode) => episode.tags))].sort();
  /** K31: a tag every episode has alone (one recording file each) names episodes; it filters nothing. */
  return episodes.length > 1 && tags.length >= episodes.length ? [] : tags;
}

export interface SlicePreview {
  /** The ids, in order, which is the whole of a slice: it is a list, never a copy of the media. */
  readonly episodes: readonly number[];
  readonly hash: string;
  readonly sentence: string;
}

/**
 * What saving the current filter would write.
 *
 * The hash is over the dataset id and the ordered ids, the same shape `sliceDataset` writes, so a
 * preview and the saved record cannot disagree about which slice they are.
 */
export function previewSlice(datasetId: string, episodes: readonly EpisodeRow[]): SlicePreview {
  const ids = episodes.map((episode) => episode.index);
  const frames = episodes.reduce((sum, episode) => sum + episode.length, 0);
  /** The identity is part of the hash, so the same ids from another dataset are a different slice. */
  const hash = `${datasetId}:${ids.join(',')}`;
  return { episodes: ids, hash, sentence: `${ids.length} episode${ids.length === 1 ? '' : 's'}, ${frames} frames` };
}

/** One audit row: what fired, where, and why, in the words the check used. */
export interface AuditRow {
  readonly code: DataFinding['code'];
  readonly severity: DataFinding['severity'];
  readonly episode: number | null;
  readonly frame: number | null;
  readonly reason: string;
}

export function auditRows(findings: readonly DataFinding[]): readonly AuditRow[] {
  return [...findings]
    .sort((one, two) => severityRank(two.severity) - severityRank(one.severity) || (one.episode ?? -1) - (two.episode ?? -1))
    .map((finding) => ({ code: finding.code, severity: finding.severity, episode: finding.episode, frame: finding.frame, reason: finding.reason }));
}

function severityRank(severity: DataFinding['severity']): number {
  return severity === 'error' ? 1 : 0;
}

/** A histogram: an explicit unit, because a distribution with no unit is a shape nobody can act on. */
export interface Histogram {
  readonly feature: string;
  readonly unit: string;
  readonly bins: readonly { readonly from: number; readonly to: number; readonly count: number }[];
  readonly largest: number;
  readonly sentence: string;
}

export function histogram(feature: string, values: readonly number[], unit: string, binCount = 12): Histogram {
  if (values.length === 0) {
    return { feature, unit, bins: [], largest: 0, sentence: `${feature} has no values to draw` };
  }
  /**
   * The range and the mean are computed here rather than imported from the statistics module: that
   * module reads files and hashes bytes, and a renderer bundle cannot carry it. The full record's
   * statistics are computed once, on the main side, and this is only how a distribution is drawn.
   *
   * They are found with a loop, not `Math.min(...values)`: this now draws an episode's every
   * recorded value, and a long take is tens of thousands of numbers — enough for a spread call to
   * overflow the stack where the old fixture-sized inputs never could.
   */
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  let total = 0;
  for (const value of values) {
    low = Math.min(low, value);
    high = Math.max(high, value);
    total += value;
  }
  const mean = total / values.length;
  const count = `${values.length} ${values.length === 1 ? 'value' : 'values'}`;
  /**
   * The unit rides in the sentence as well as in the caption, so a reader who copies the sentence
   * keeps it. A dataset that declares no unit (a joint position in an export that records none)
   * prints no unit at all rather than an empty pair of commas claiming there is one.
   */
  const said = unit === '' ? '' : ` ${unit}`;
  const span = high - low;
  /**
   * Every value the same is one bar, not twelve phantom ones: with no span, twelve bins built from a
   * nominal width would run backwards, and a chart that labelled them would be showing arithmetic
   * errors. A constant signal is a real shape and this is what it looks like.
   */
  if (span === 0) {
    return {
      feature,
      unit,
      bins: [{ from: low, to: low, count: values.length }],
      largest: values.length,
      sentence: `${feature}: ${count}, all ${low.toFixed(3)}${said}`,
    };
  }
  const width = span / binCount;
  const bins = Array.from({ length: binCount }, (_, index) => ({
    from: low + index * width,
    to: index === binCount - 1 ? high : low + (index + 1) * width,
    count: 0,
  }));
  for (const value of values) {
    const at = Math.min(binCount - 1, Math.floor((value - low) / width));
    const bin = bins[at]!;
    bins[at] = { ...bin, count: bin.count + 1 };
  }
  return {
    feature,
    unit,
    bins,
    largest: Math.max(...bins.map((bin) => bin.count)),
    sentence: `${feature}: ${count}${said === '' ? '' : ` in${said}`}, ${low.toFixed(3)} to ${high.toFixed(3)}${said}, mean ${mean.toFixed(3)}${said}`,
  };
}

/** How many rows a virtualised list draws, from the scroll position rather than from a guess. */
export interface Window {
  readonly start: number;
  readonly end: number;
}

export function visibleWindow(input: {
  readonly rows: number;
  readonly scrollTop: number;
  readonly viewportHeight: number;
  readonly rowHeight: number;
  readonly overscan?: number;
}): Window {
  const overscan = input.overscan ?? 2;
  const first = Math.floor(input.scrollTop / input.rowHeight);
  const shown = Math.ceil(input.viewportHeight / input.rowHeight);
  return {
    start: Math.max(0, first - overscan),
    end: Math.min(input.rows, first + shown + overscan),
  };
}

/** The three ways into an empty Data station, each one action. */
export interface EmptyCopy {
  readonly headline: string;
  readonly ways: readonly { readonly label: string; readonly action: string; readonly sentence: string }[];
}

export function emptyCopy(): EmptyCopy {
  return {
    headline: 'Open a dataset',
    ways: [
      { label: 'Open a folder', action: 'open-folder', sentence: 'LeRobot, ROS 2 bags, HDF5, RLDS or Zarr, read where it is' },
      { label: 'Open an example', action: 'example', sentence: 'eight ROS 2 recordings with a camera, ranked worst first' },
    ],
  };
}

/**
 * A corrupt index, named by its file.
 *
 * `Exclude` is an exclusion rather than a deletion: the raw episode is untouched, and the exclusion
 * is a record beside the dataset, because the one thing a data tool must never do is edit the data it
 * is auditing.
 */
export interface CorruptIndex {
  readonly file: string;
  readonly sentence: string;
  readonly actions: readonly { readonly label: string; readonly action: 'exclude' | 'open-folder'; readonly sentence: string }[];
}

export function corruptIndex(file: string): CorruptIndex {
  return {
    file,
    sentence: `${file} did not read as an episode index: the rest of the dataset is readable and this one episode is not, so it is reported rather than skipped`,
    actions: [
      { label: 'Exclude', action: 'exclude', sentence: 'leave the file on disk and keep its episode out of every slice and export until it is fixed' },
      { label: 'Open folder', action: 'open-folder', sentence: 'show the folder this file is in, so the file can be looked at where it lives' },
    ],
  };
}

/** What a folder looks like before it is imported, from the file names a scan found. */
export interface ImportReading {
  readonly format: 'lerobot' | 'rlds' | 'rosbag2' | 'mcap' | 'hdf5' | 'zarr' | 'unknown';
  /** The fields the importer will map, each with the name it came from. */
  readonly fields: readonly { readonly from: string; readonly to: string }[];
  /** Null when the import may proceed; a sentence when it may not, naming what is missing. */
  readonly refusal: string | null;
  readonly sentence: string;
}

const has = (files: readonly string[], pattern: RegExp): boolean => files.some((file) => pattern.test(file));

/**
 * Detect a folder's format and say what would be mapped.
 *
 * The four rungs this build reads are recognised by the files that make them rather than by their
 * extension alone: a LeRobot folder has `meta/info.json`, an RLDS one has tfrecord shards, a rosbag2
 * one has `metadata.yaml` and `.db3`, and MCAP has `.mcap`. Anything else is refused **before**
 * anything is copied, with the list of what each rung needs.
 */
export function readImport(files: readonly string[]): ImportReading {
  const names = files.map((file) => file.replace(/\\/g, '/'));
  if (has(names, /(^|\/)meta\/info\.json$/) || (has(names, /(^|\/)meta\//) && has(names, /\.parquet$/))) {
    return {
      format: 'lerobot',
      fields: [
        { from: 'observation.state', to: 'observation.state' },
        { from: 'action', to: 'action' },
        { from: 'timestamp', to: 'timestamp' },
        { from: 'task', to: 'task' },
        { from: 'observation.images.*', to: 'observation.images.*' },
      ],
      refusal: null,
      sentence: 'a LeRobot folder: metadata, parquet chunks and its own episode index',
    };
  }
  if (has(names, /\.tfrecord(\.[a-z]+)?$/) || has(names, /dataset_info\.json$/)) {
    return {
      format: 'rlds',
      fields: [
        { from: 'observation (or state)', to: 'observation.state' },
        { from: 'action', to: 'action' },
        { from: 'language_instruction', to: 'task' },
        { from: 'image_*', to: 'observation.images.*' },
      ],
      /** RLDS carries no per-step timestamp, so the rate is a declaration and the import may proceed. */
      refusal: null,
      sentence: 'an RLDS shard: steps with no per-step timestamp, so the rate is declared rather than measured',
    };
  }
  if (has(names, /metadata\.yaml$/) && has(names, /\.db3$/)) {
    return {
      format: 'rosbag2',
      fields: [
        { from: '/joint_states', to: 'observation.state' },
        { from: 'a command topic', to: 'action' },
        { from: 'an instruction topic', to: 'task' },
      ],
      refusal: null,
      sentence: 'a rosbag2 bag: sqlite containers with a topic summary beside them',
    };
  }
  if (has(names, /\.mcap$/)) {
    return {
      format: 'mcap',
      fields: [{ from: 'topics', to: 'observation.state and action' }],
      refusal: 'converting an MCAP bag to LeRobot is not built, so this import refuses it by name; open the folder of .mcap files directly instead (Open a dataset), where Kepler reads MCAP itself and ranks every recording',
      sentence: 'an MCAP bag, which this build cannot read',
    };
  }
  return {
    format: 'unknown',
    fields: [],
    refusal: 'this folder is not one of the four rungs this build reads: a LeRobot folder needs meta/info.json, an RLDS one needs .tfrecord shards, a rosbag2 one needs metadata.yaml beside a .db3, and MCAP needs .mcap',
    sentence: 'an unrecognised folder, refused before anything was copied',
  };
}
