/**
 * The LeRobot v3 dataset, as Kepler reads it.
 *
 * The reader in `src/main/lerobot` produces these types and writes none of them
 * to disk: a dataset stays where it is, and every number below is computed from
 * what the dataset itself says rather than taken from its own summary.
 */

export type VideoKey = string;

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
