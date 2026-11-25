/**
 * The bill for knowing: what it costs to find out whether a change worked.
 *
 * Four numbers, and no number without a sample. A tracker cannot price a decision because it
 * never sees one; this is the one place in the loop where an expensive reject becomes a
 * cheap decision, and the last cell — the reference set that could actually resolve the
 * effect — is the number that changes behaviour, because nobody computes it and it is often
 * larger than the robot time available this week.
 *
 * Definitions, stated once so the panel and the arithmetic cannot drift:
 *
 * - **`wallHours` and `gpuHours` are different facts and only one of them is measured.**
 *   `wallSeconds` is recorded by the launcher. `gpuHours` is `wallHours × devices`, where
 *   `devices` is the GPU count the attempt declared; a run that declared none is priced at
 *   one device and says so, rather than pretending to know the bus.
 * - **The history key is a composite: the policy's `_target_` symbol and the dataset's repo
 *   id.** Not the file path, because a renamed config is the same experiment. Not the
 *   device, because the machine is one machine and its name is not in the record.
 * - **An attempt is a row with a recorded outcome.** A launch that never finished is not
 *   evidence about how long finishing takes; three finished attempts is the floor for a
 *   figure, below which the bill says `not enough history` instead of guessing.
 */

/** What a bill is priced from. Two fits are the same history when both fields match. */
export interface BillKey {
  /** The policy's `_target_` symbol, or the config's own name when it has no target. */
  readonly target: string;
  /** `dataset.repo_id`, or null when the config does not name one. */
  readonly datasetRepo: string | null;
}

/** One finished attempt, as the index can state it. */
export interface AttemptTiming {
  readonly key: BillKey;
  /**
   * Wall clock of the fit, from the launcher's own record, or null when the launcher kept
   * none — which is the normal case for a `train_config.json` and must read as unknown
   * rather than as zero hours.
   */
  readonly wallSeconds: number | null;
  /** GPUs the attempt declared. One when it declared nothing. */
  readonly devices: number;
  /** Initial states the evaluation rolled out, when it evaluated. */
  readonly rollouts: number;
  /** Seconds the evaluation spent driving the rig, when it evaluated. */
  readonly robotSeconds: number;
  /** False for a launch with no outcome: it is not evidence and is not priced. */
  readonly completed: boolean;
}

/** The question the bill is for: the change's shape and the effect worth finding. */
export interface BillQuestion {
  /** Episodes in the dataset the launch would read. */
  readonly datasetEpisodes: number | null;
  /** Seconds one rollout takes, when the history knows. */
  readonly rolloutSeconds: number | null;
  /** Whether the change alters the dataset's schema, which forces a rerecord. */
  readonly changesVocabulary: boolean;
  /** The effect the change is meant to find, in success-rate points. */
  readonly effectPoints: number;
  /** The rate the effect is measured against, when history or the claim supplies one. */
  readonly baselineRate: number | null;
}

export interface BillCell {
  /** The number, or null when the history cannot support it. */
  readonly value: number | null;
  /** The sentence the strip prints in that cell. */
  readonly sentence: string;
}

export interface Bill {
  readonly key: BillKey;
  /** Finished attempts that matched the key. */
  readonly history: number;
  /** True when there was enough history to price anything at all. */
  readonly priced: boolean;
  readonly wall: BillCell;
  readonly gpu: BillCell;
  readonly robot: BillCell;
  readonly rerecord: BillCell;
  readonly referenceSet: BillCell;
  /** The one line under the strip, including the cheapest change that unblocks a stale bill. */
  readonly sentence: string;
}

/** Three finished attempts is the floor: below it a figure is a guess with a decimal point. */
export const BILL_MIN_ATTEMPTS = 3;

/** Two-sided 95% with 80% power: (1.96 + 0.84)². */
const POWER_FACTOR = 7.85;

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

const round = (value: number, places: number): number => Number(value.toFixed(places));

/**
 * The reference set that could resolve an effect, per arm, at 95% confidence and 80% power.
 * A paired design over the same initial states halves it, which is the sentence the amber
 * cell prints: `24 rollouts paired, not 40 unpaired`.
 */
export function referenceSet(baselineRate: number | null, effectPoints: number): { paired: number; unpaired: number } | null {
  if (baselineRate === null || !(effectPoints > 0)) return null;
  const p = Math.min(0.999, Math.max(0.001, baselineRate));
  const delta = effectPoints / 100;
  const unpaired = Math.ceil((2 * POWER_FACTOR * p * (1 - p)) / (delta * delta));
  return { unpaired, paired: Math.ceil(unpaired / 2) };
}

/** The one place the arithmetic lives, so the panel and the tests read the same numbers. */
export function billFor(history: readonly AttemptTiming[], key: BillKey, question: BillQuestion): Bill {
  const matching = history.filter(
    (attempt) =>
      attempt.completed && attempt.key.target === key.target && attempt.key.datasetRepo === key.datasetRepo,
  );

  if (matching.length < BILL_MIN_ATTEMPTS) {
    const reason = `not enough history: ${matching.length} finished ${matching.length === 1 ? 'attempt' : 'attempts'} for ${key.target}${
      key.datasetRepo === null ? '' : ` on ${key.datasetRepo}`
    }, and a figure needs ${BILL_MIN_ATTEMPTS}`;
    const cell: BillCell = { value: null, sentence: 'not enough history' };
    return {
      key,
      history: matching.length,
      priced: false,
      wall: cell,
      gpu: cell,
      robot: cell,
      rerecord: { value: null, sentence: 'not enough history' },
      referenceSet: cell,
      sentence: reason,
    };
  }

  const wallSeconds = median(
    matching.filter((attempt) => attempt.wallSeconds !== null).map((attempt) => attempt.wallSeconds as number),
  );
  const wallHours = wallSeconds === null ? null : wallSeconds / 3600;
  const declared = matching.filter((attempt) => attempt.devices > 0).map((attempt) => attempt.devices);
  const devices = median(declared) ?? 1;
  const gpuHours = wallHours === null ? null : wallHours * devices;

  const robotSeconds = median(matching.filter((attempt) => attempt.robotSeconds > 0).map((attempt) => attempt.robotSeconds));
  const rollouts = median(matching.filter((attempt) => attempt.rollouts > 0).map((attempt) => attempt.rollouts));
  const perRollout =
    question.rolloutSeconds ?? (robotSeconds === null || rollouts === null || rollouts === 0 ? null : robotSeconds / rollouts);
  const robotHours =
    perRollout === null || question.datasetEpisodes === null ? null : (perRollout * question.datasetEpisodes) / 3600;

  const rerecord = question.changesVocabulary ? (question.datasetEpisodes ?? null) : 0;
  const set = referenceSet(question.baselineRate, question.effectPoints);

  const priced = robotHours !== null && set !== null;
  const sentence = priced
    ? `from ${matching.length} finished attempts · the fit and the evaluation are medians of this project's own runs`
    : `priced from ${matching.length} finished attempts · the reference set needs a baseline rate, and this project has not recorded one`;

  return {
    key,
    history: matching.length,
    priced,
    wall: {
      value: wallHours === null ? null : round(wallHours, 1),
      sentence: wallHours === null ? 'no recorded duration' : `${round(wallHours, 1)} wall h`,
    },
    gpu: {
      value: gpuHours === null ? null : round(gpuHours, 1),
      sentence:
        gpuHours === null
          ? 'no recorded duration'
          : `${round(gpuHours, 1)} gpu h${devices === 1 ? ' (one device)' : ` (${devices} devices)`}`,
    },
    robot: {
      value: robotHours === null ? null : round(robotHours, 1),
      sentence: robotHours === null ? 'no rollout time recorded' : `${round(robotHours, 1)} robot h`,
    },
    rerecord: {
      value: rerecord,
      sentence: rerecord === null ? 'dataset size unknown' : `${rerecord} rerecord`,
    },
    referenceSet: {
      value: set === null ? null : set.paired,
      sentence:
        set === null
          ? 'no baseline rate to price'
          : `set of ${set.paired} to resolve ${question.effectPoints} pts`,
    },
    sentence: set === null || !question.changesVocabulary || !Number.isFinite(POWER_FACTOR)
      ? sentence
      : `${sentence} · ${set.paired} rollouts paired, not ${set.unpaired} unpaired`,
  };
}
