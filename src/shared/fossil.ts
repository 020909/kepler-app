/**
 * The fossils: what a lab's own training and evaluation directories say happened.
 *
 * A lab does not keep a record of its work. It keeps `outputs/train/<date>/<time>_<job>`
 * and `outputs/eval/<date>/<time>_<job>`, written by whatever launcher was in use at
 * the time, and the ordering of an iteration is whatever those directory names and
 * file times imply. Kepler reads them without being told what to expect, and says
 * plainly which files it could not read rather than inferring around them.
 */

export type FossilKind = 'train' | 'eval';

export type FileStatus = 'read' | 'partial' | 'unreadable';

export interface FossilFile {
  /** Relative to the ingest root, forward slashes. */
  readonly path: string;
  readonly kind: FossilKind;
  readonly size: number;
  readonly mtimeMs: number;
  readonly hash: string;
  readonly status: FileStatus;
  /** A sentence when the file was not read cleanly. */
  readonly note: string | null;
}

export type ClockSource = 'directory-name' | 'file-time' | 'none';

export interface TrainConfigSummary {
  readonly datasetRepo: string | null;
  readonly datasetRevision: string | null;
  readonly policyType: string | null;
  readonly batchSize: number | null;
  readonly steps: number | null;
  readonly seed: number | null;
  readonly resume: boolean | null;
  readonly evalFreq: number | null;
  readonly outputDir: string | null;
  readonly jobName: string | null;
}

export interface FossilAttempt {
  readonly id: number;
  readonly kind: FossilKind;
  readonly job: string;
  readonly path: string;
  /** The date and time the directory claims: `2025-01-20/13-04-11`. */
  readonly stamp: string | null;
  readonly startedAtMs: number | null;
  readonly clockSource: ClockSource;
  /** Position in the iteration, derived from the directory name and never from the clock alone. */
  readonly order: number;
  readonly config: TrainConfigSummary | null;
  readonly file: string;
}

/**
 * The checkpoint an evaluation scored, when the run recorded one.
 *
 * It never does. A LeRobot evaluation directory holds exactly three things —
 * `per_episode`, `aggregated` and `video_paths` — and nothing in them names weights:
 * `lerobot_eval.py` writes that dict and no other, `config.json` beside it is the
 * **policy's** constructor config, and `train_config.json` names the training output
 * directory rather than the checkpoint inside it. The one step number in the record sits
 * in a video path's directory name, which is a launcher convention and not an identity,
 * and inferring weights from a directory name or a matching metric is exactly what this
 * product refuses to do.
 *
 * So the field is nullable and always null for current formats, and it exists so the next
 * person does not repeat the search. It fills the day a run records its own weights.
 */
export interface FossilEvaluation {
  readonly id: number;
  readonly attemptId: number;
  readonly file: string;
  readonly rollouts: number;
  readonly successes: number;
  /** Percent, to one decimal, as the lab's own files state it. */
  readonly rate: number;
  readonly seedMin: number | null;
  readonly seedMax: number | null;
  readonly seedsContiguous: boolean;
  /** Null until an evaluation records the weights it scored; see the type above. */
  readonly checkpointId: string | null;
  readonly evalSeconds: number | null;
  /** What the file itself claims, when it claims anything. */
  readonly statedRate: number | null;
}

export interface FossilNote {
  readonly severity: 'info' | 'warn' | 'refused';
  readonly subject: string;
  readonly message: string;
}

export interface FossilIngest {
  readonly root: string;
  readonly indexFile: string;
  readonly files: readonly FossilFile[];
  readonly attempts: readonly FossilAttempt[];
  readonly evaluations: readonly FossilEvaluation[];
  readonly notes: readonly FossilNote[];
  readonly totals: {
    readonly attempts: number;
    readonly evaluations: number;
    readonly rollouts: number;
  };
  readonly ms: number;
}

export interface Rollout {
  readonly episodeIx: number;
  readonly seed: number;
  readonly success: boolean;
  readonly sumReward: number;
  readonly maxReward: number;
}

/**
 * What crosses the bridge. The ingest result without its timing, so a station
 * renders the same facts an ingest wrote and nothing that belongs to one run.
 */
export interface FossilIndexView {
  readonly root: string;
  readonly indexFile: string;
  readonly attempts: readonly FossilAttempt[];
  readonly evaluations: readonly FossilEvaluation[];
  readonly files: readonly FossilFile[];
  readonly notes: readonly FossilNote[];
  readonly totals: FossilIngest['totals'];
}
