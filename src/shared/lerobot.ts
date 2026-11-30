/**
 * The LeRobot v3 dataset, as Kepler reads it.
 *
 * The reader in `src/main/lerobot` produces these types and writes none of them
 * to disk: a dataset stays where it is, and every number below is computed from
 * what the dataset itself says rather than taken from its own summary.
 */

import type { RecordingProvenance, RecordedTake } from './recorder.ts';
import type { AssumedNumber } from './scene.ts';

export type VideoKey = string;

/**
 * What a generated dataset says about itself, in its own metadata.
 *
 * A generated demonstration that reads as a human demonstration is the same defect as a price from
 * a fixture: the number is real, the provenance is not. So a generated dataset carries the sampler
 * that produced it, the controller's name, the seed, the scene it was generated in and the
 * variation the episodes actually cover — and a dataset that cannot name its sampler does not read
 * as generated at all, it is refused by name.
 */
export interface VariationCoverage {
  readonly name: string;
  readonly unit: 'm' | 'rad';
  readonly low: number;
  readonly high: number;
  readonly observedLow: number;
  readonly observedHigh: number;
  readonly strataHit: number;
  readonly strata: number;
}

export interface GeneratedProvenance {
  readonly kind: 'generated';
  readonly generator: string;
  readonly generatorVersion: number;
  /** What drove the arm. `scripted-kinematic` is not a policy and does not pretend to be one. */
  readonly sampling: 'scripted-kinematic';
  /** The scripted controller's own name and version. */
  readonly controller: string;
  readonly seed: number;
  readonly episodes: number;
  /** What the observation and action columns are, in one sentence, including what they are not. */
  readonly state: string;
  readonly scene: {
    readonly sentence: string;
    readonly planHash: string;
    readonly mjcfHash: string | null;
    readonly assumed: readonly AssumedNumber[];
    readonly warnings: readonly string[];
  };
  readonly variation: readonly VariationCoverage[];
  readonly success: { readonly succeeded: number; readonly total: number };
  readonly reach: { readonly worstPositionM: number; readonly worstAxisRad: number };
}

export interface DatasetFeature {
  readonly dtype: string;
  readonly shape: readonly (number | null)[];
  readonly names: readonly string[] | readonly (readonly string[])[] | null;
  readonly isVideo: boolean;
}

export interface DatasetInfo {
  readonly codebaseVersion: string;
  readonly robotType: string;
  readonly totalEpisodes: number;
  readonly totalFrames: number;
  readonly totalTasks: number;
  readonly chunksSize: number;
  readonly fps: number;
  readonly dataPath: string;
  readonly videoPath: string | null;
  readonly splits: Readonly<Record<string, string>>;
  readonly features: Readonly<Record<string, DatasetFeature>>;
  readonly videoKeys: readonly VideoKey[];
  /**
   * How these episodes came to exist. Null is a recording — someone drove the arm — and every
   * consumer that shows a number from this dataset has to say which one it is.
   */
  readonly generated: GeneratedProvenance | null;
  /**
   * A session this build recorded, with the driver, cameras, clock and every take's own row.
   *
   * Null on a generated dataset and on an imported one. It is not the same fact as `generated` being
   * null: an imported corpus is a recording nobody in this build made, and this is one that carries
   * its session's provenance because the recorder wrote it down at the start.
   */
  readonly recorded?: (RecordingProvenance & { readonly takes: readonly RecordedTake[] }) | null;
}

export interface EpisodeVideoSpan {
  readonly chunkIndex: number;
  readonly fileIndex: number;
  readonly fromTimestamp: number;
  readonly toTimestamp: number;
}

export interface Episode {
  readonly index: number;
  readonly length: number;
  readonly tasks: readonly string[];
  /** The row range in the dataset's global index, both bounds inclusive of from. */
  readonly datasetFrom: number;
  readonly datasetTo: number;
  readonly dataChunk: number;
  readonly dataFile: number;
  readonly videos: Readonly<Record<VideoKey, EpisodeVideoSpan>>;
}

export interface DatasetIndex {
  readonly root: string;
  readonly info: DatasetInfo;
  readonly episodes: readonly Episode[];
  readonly tasks: readonly string[];
  readonly dataFiles: readonly string[];
  readonly episodeFiles: readonly string[];
}

export interface DatasetCheck {
  readonly name: string;
  readonly expected: string;
  readonly actual: string;
  readonly ok: boolean;
  /** False when the check could not run, such as video files that are not on disk. */
  readonly checked: boolean;
}

export interface DatasetVerifyResult {
  readonly root: string;
  readonly info: DatasetInfo;
  readonly computed: {
    readonly totalEpisodes: number;
    readonly totalFrames: number;
    readonly totalTasks: number;
    readonly fps: number;
    readonly dataFiles: number;
    readonly rowsInChunks: number;
  };
  readonly checks: readonly DatasetCheck[];
  readonly ok: boolean;
}

export interface LaneFrame {
  readonly episodeIndex: number;
  readonly frameIndex: number;
  readonly timestamp: number;
}

/**
 * One episode, as the writer's rows.
 *
 * The writer is generic over this shape so the data layer never imports the generator: an episode
 * that came from a scripted controller and one that came from a recorder produce the same rows, and
 * the record says which one it was in `info.json` rather than in the columns.
 */
export interface DatasetEpisodeRows {
  readonly index: number;
  readonly timestamps: readonly number[];
  /** One vector per frame, in `observation.state`'s width. */
  readonly states: readonly (readonly number[])[];
  readonly actions: readonly (readonly number[])[];
  /** The object's centroid per frame, in the world. */
  readonly cup: readonly (readonly number[])[];
  readonly drawer: readonly number[];
  readonly success: readonly boolean[];
}
