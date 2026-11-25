/**
 * The take: one finished episode, as an object with provenance.
 *
 * A take is the atom the whole record is built from, so it carries more than a number. It
 * names the attempt that made it, the episode of the environment it is, whether it
 * succeeded, its reward, how long it took, and the policy and composed config that
 * produced it. **A take that cannot name its attempt is refused**, the same way a claim
 * that cannot name its pin is refused: provenance on the atom is not optional, because
 * every rate in this product is a count of takes and an orphan take makes a count a rumour.
 *
 * The other rule is the quiet one. A take whose success flag is missing has not failed:
 * `we did not record it` and `it failed` are different facts, and a roll-up that folds the
 * first into the second publishes a worse rate than the run earned. So `success` is three
 * valued, the roll-up counts the unrecorded separately, and the rate is computed over the
 * takes that were actually measured — with the count it left out printed beside it.
 */


export const TAKE_VERSION = 1;

/** A take, as the record holds it. */
export interface Take {
  readonly version: 1;
  /** Content hash, so a take can be cited by something other than its position. */
  readonly id: string;
  /** The attempt that produced it. A take without one is refused, never stored. */
  readonly attemptId: string;
  /** Which episode of the environment this is, as the runner numbered it. */
  readonly episode: number;
  readonly seed: number | null;
  readonly env: string | null;
  /**
   * Which episode file carries the evidence. Named by the runner, so the surface can open
   * the take the line is about rather than guessing at a path.
   */
  readonly takeFile: string | null;
  /** True, false, or null when nothing recorded it. Null is not a failure. */
  readonly success: boolean | null;
  /**
   * How much of the task the episode covered, in the runner's own units: the coverage
   * reward the environment reports, not a percentage invented here. This is the number the
   * loop is judged on, because a threshold that almost never fires teaches nothing.
   */
  readonly coverage: number | null;
  readonly steps: number | null;
  readonly ms: number | null;
  readonly policy: string | null;
  /** The composed config the policy ran under, by hash. */
  readonly config: string | null;
  readonly recordedAt: string;
}

/**
 * One row of an attempt's takes folder, as the bridge hands it over.
 *
 * A folder holds whole episode files, states and actions included, and a surface that only
 * counts takes should not be handed a megabyte of pixels to do it. So the bridge carries the
 * facts an iteration joins on — which episode, whether it succeeded, how much it covered,
 * where the file is — and the frames stay on disk until a surface asks for them by path.
 */
export interface TakeSummary {
  readonly episode: number;
  readonly seed: number | null;
  readonly success: boolean | null;
  readonly coverage: number | null;
  readonly path: string;
}

/** Why a take could not be accepted, in the sentence a person reads. */
export interface TakeRefusal {
  readonly code: 'no-attempt' | 'no-episode';
  readonly sentence: string;
}

export interface TakeReading {
  readonly take: Take | null;
  readonly refusal: TakeRefusal | null;
}

function hashOf(parts: readonly (string | number | null)[]): string {
  // A stable, readable identity: the fields that make one take different from another. The
  // record's own hashing is the main process's business; this is enough to cite a take in a
  // sentence without inventing a second cryptographic layer in the renderer.
  return parts.map((part) => (part === null ? '-' : String(part))).join('/');
}

/**
 * One JSON line from the runner, as a take or a refusal.
 *
 * The line protocol is the launcher's: `{ episode, success, reward, ms }`, optionally
 * wrapped as `{ kind: 'take', take: {...} }`. Nothing is invented here; what is added is
 * the identity the line does not carry — the attempt, the policy, the config, when it was
 * heard — and the refusal when the attempt is absent.
 */
export function takeFrom(
  line: unknown,
  context: { readonly attemptId: string | null; readonly policy?: string | null; readonly config?: string | null; readonly at: string },
): TakeReading {
  if (line === null || typeof line !== 'object') {
    return { take: null, refusal: { code: 'no-episode', sentence: 'this line is not a take: it names no episode' } };
  }
  const record = line as Record<string, unknown>;
  // The runner's line may be the take itself, may wrap it under `take`, or may mark it with
  // `kind: 'take'`. One shape is accepted three ways; nothing here invents a fourth.
  // `take` is the runner's *file name*, not an embedded object, so it is only followed when
  // it really is one; the line itself is the take when it names an episode.
  const embedded = record['take'];
  const inner =
    embedded !== null && typeof embedded === 'object'
      ? embedded
      : record['kind'] === 'take' || typeof record['episode'] === 'number'
        ? record
        : null;
  if (inner === null || typeof inner !== 'object') {
    return { take: null, refusal: { code: 'no-episode', sentence: 'this line is not a take: it names no episode' } };
  }
  const fields = inner as Record<string, unknown>;
  const episode = fields['episode'];
  if (typeof episode !== 'number' || !Number.isFinite(episode)) {
    return { take: null, refusal: { code: 'no-episode', sentence: 'this line is not a take: it names no episode' } };
  }
  if (context.attemptId === null || context.attemptId.trim() === '') {
    return {
      take: null,
      refusal: {
        code: 'no-attempt',
        sentence: `episode ${episode} arrived without an attempt, so it cannot be a take: every rate here is a count of takes and a take with no attempt is a count with no author`,
      },
    };
  }

  const success = fields['success'];
  const number = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
  const take: Take = {
    version: TAKE_VERSION,
    id: hashOf([context.attemptId, episode, typeof success === 'boolean' ? String(success) : null, number(fields['ms'])]),
    attemptId: context.attemptId,
    episode,
    seed: number(fields['seed']),
    env: typeof fields['env'] === 'string' ? fields['env'] : null,
    takeFile: typeof fields['take'] === 'string' ? fields['take'] : null,
    success: typeof success === 'boolean' ? success : null,
    coverage: number(fields['reward']) ?? number(fields['coverage']),
    steps: number(fields['steps']),
    ms: number(fields['ms']),
    policy: typeof fields['policy'] === 'string' ? fields['policy'] : (context.policy ?? null),
    config: context.config ?? null,
    recordedAt: context.at,
  };
  return { take, refusal: null };
}

/** The mean of a column of numbers, with the interval its spread allows. */
export interface MeanEstimate {
  readonly mean: number;
  readonly low: number;
  readonly high: number;
  /** How many takes the mean is over. Below two there is no interval and none is claimed. */
  readonly n: number;
}

export interface TakeRollup {
  readonly attemptId: string;
  /** How many takes the attempt produced. */
  readonly takes: number;
  /** Takes that recorded a success. Secondary: coverage is what the loop is judged on. */
  readonly succeeded: number;
  readonly failed: number;
  /** Takes whose success flag nobody recorded. These are not failures. */
  readonly unrecorded: number;
  /** Mean coverage and its interval. Null when no take recorded one. */
  readonly coverage: MeanEstimate | null;
  /** The take that took longest, among those that recorded a duration. */
  readonly slowest: Take | null;
}

/**
 * A mean with a 95 percent interval from its own spread.
 *
 * One take has a mean and no interval, and it says so by returning an interval of the point
 * itself rather than inventing a width: a single episode cannot tell you how much its
 * coverage varies, and an interval drawn from one sample is a fabricated one.
 */
export function meanOf(values: readonly number[]): MeanEstimate | null {
  if (values.length === 0) return null;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  if (values.length === 1) {
    return { mean, low: mean, high: mean, n: 1 };
  }
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  const standardError = Math.sqrt(variance / values.length);
  const half = 1.959963984540054 * standardError;
  return { mean, low: Math.max(0, mean - half), high: Math.min(1, mean + half), n: values.length };
}

export function rollUp(takes: readonly Take[]): TakeRollup {
  const attemptId = takes[0]?.attemptId ?? '';
  const measured = takes.filter((take) => take.success !== null);
  const succeeded = measured.filter((take) => take.success === true).length;
  const timed = takes.filter((take) => take.ms !== null);
  const slowest = timed.reduce<Take | null>(
    (worst, take) => (worst === null || (take.ms ?? 0) > (worst.ms ?? 0) ? take : worst),
    null,
  );
  return {
    attemptId,
    takes: takes.length,
    succeeded,
    failed: measured.length - succeeded,
    unrecorded: takes.length - measured.length,
    coverage: meanOf(takes.flatMap((take) => (take.coverage === null ? [] : [take.coverage]))),
    slowest,
  };
}

/**
 * `10 takes · coverage 0.38 [0.31, 0.46] · 0 succeeded · 1 unrecorded · slowest 41.2 s`
 *
 * Coverage comes first because it is the number the loop compares: success is a threshold
 * that almost never fires, so a run of ten takes reading `0 succeeded` and `0.38 coverage`
 * is a run that is still learning rather than a run that failed. The interval is printed
 * only when there is more than one take to have a spread, and says so when there is not.
 */
export function rollupLine(rollup: TakeRollup): string {
  const parts = [`${rollup.takes} ${rollup.takes === 1 ? 'take' : 'takes'}`];
  if (rollup.coverage === null) {
    parts.push('no take recorded coverage');
  } else if (rollup.coverage.n === 1) {
    parts.push(`coverage ${rollup.coverage.mean.toFixed(2)} (one take, so no interval)`);
  } else {
    parts.push(
      `coverage ${rollup.coverage.mean.toFixed(2)} [${rollup.coverage.low.toFixed(2)}, ${rollup.coverage.high.toFixed(2)}]`,
    );
  }
  const measured = rollup.succeeded + rollup.failed;
  if (measured > 0) {
    parts.push(`${rollup.succeeded} of ${measured} crossed the success threshold`);
  }
  if (rollup.unrecorded > 0) {
    parts.push(`${rollup.unrecorded} unrecorded`);
  }
  if (rollup.slowest !== null && rollup.slowest.ms !== null) {
    parts.push(`slowest ${(rollup.slowest.ms / 1000).toFixed(1)} s`);
  }
  return parts.join(' \u00b7 ');
}

/** One take, as a row: `episode 7 · coverage 0.38 · 2.4 s`, or what is unknown. */
export function takeLine(take: Take): string {
  const parts = [`episode ${take.episode}`];
  parts.push(take.coverage === null ? 'coverage not recorded' : `coverage ${take.coverage.toFixed(2)}`);
  if (take.success === null) parts.push('success not recorded');
  else if (take.success) parts.push('crossed the threshold');
  if (take.steps !== null) parts.push(`${take.steps} steps`);
  if (take.ms !== null) parts.push(`${(take.ms / 1000).toFixed(1)} s`);
  return parts.join(' \u00b7 ');
}

/**
 * The number of episodes a launch promised, read from its own argv.
 *
 * A run that ends with fewer takes than this says so: a lost take is a fact about the run,
 * and the number that promised them is already on the command line the surface prints.
 */
export function episodesFromArgv(argv: readonly string[]): number | null {
  for (let at = 0; at < argv.length; at += 1) {
    const word = argv[at];
    if (word === undefined) continue;
    const inline = /^--episodes=(\d+)$/.exec(word);
    if (inline !== null) return Number(inline[1]);
    if (word === '--episodes') {
      const next = argv[at + 1];
      if (next !== undefined && /^\d+$/.test(next)) return Number(next);
    }
  }
  return null;
}

/**
 * What a run in flight can honestly say about itself.
 *
 * A coverage computed from four takes is provisional and has to look it: `coverage 0.41 so
 * far, 4 takes`. Printed as a result, a moving estimate is the same lie as a stale number,
 * because a person reading it cannot tell whether it is finished.
 */
export function provisionalLine(takes: readonly Take[], expected: number | null): string {
  const rollup = rollUp(takes);
  const plural = rollup.takes === 1 ? 'take' : 'takes';
  const of = expected === null ? '' : ` of ${expected}`;
  if (rollup.coverage === null) {
    return `${rollup.takes}${of} ${plural} so far, and none has recorded coverage yet`;
  }
  return `coverage ${rollup.coverage.mean.toFixed(2)} so far, ${rollup.takes}${of} ${plural}`;
}

/**
 * A run that came back short says so, because a lost take is a fact about the run.
 *
 * `7 of 10 takes came back, and the runner exited 0` — the exit code is printed because a
 * zero exit with three missing takes is the case a person would otherwise never notice.
 */
export function shortRunLine(takes: number, expected: number | null, exitCode: number | null): string | null {
  if (expected === null || takes >= expected) return null;
  const exit = exitCode === null ? 'and its exit code was never recorded' : `and the runner exited ${exitCode}`;
  return `${takes} of ${expected} takes came back, ${exit}`;
}
