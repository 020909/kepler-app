/**
 * The launch surface: what will run, what it will cost, and what happened after.
 *
 * A run starts as an attempt with an identity, not as a command somebody typed into a
 * shell, and the surface has to show all three before anything begins: the exact command
 * line Kepler will execute, verbatim, because the application must never run something it
 * cannot show; the bill and the expectation beside it, so the price and the prediction are
 * in the same glance; and a start that is two acts, like everything else that changes state.
 *
 * The hard case is the one after the process. An attempt whose process nobody can see is
 * not a failed attempt: the fit may still be alive on a cluster. Saying `failed` there
 * would be a stale claim wearing the clothes of a fresh one, so the state is `unknown` and
 * it says so in its own words.
 */

export interface LaunchPlan {
  /** The attempt this would create, named before it starts. */
  readonly attemptId: string;
  /** The command line, as the launcher will run it. Printed verbatim. */
  readonly argv: readonly string[];
  readonly cwd: string;
  /** The config the attempt resolves against, so the printed line is not the whole story. */
  readonly configFile: string;
}

export type AttemptState = 'ready' | 'starting' | 'running' | 'exited' | 'unknown' | 'refused';

export interface AttemptView {
  readonly plan: LaunchPlan;
  readonly state: AttemptState;
  /** When the process was seen to start, in epoch milliseconds. */
  readonly startedAt: number | null;
  /** The exit code, when the process is gone and something watched it go. */
  readonly exitCode: number | null;
  /** The sentence the attempt carries when it was refused before it ran. */
  readonly refusal: string | null;
}

/** The command as one line a person can copy, quoted only where a shell would need it. */
export function commandLine(plan: LaunchPlan): string {
  const quote = (part: string): string => (/^[A-Za-z0-9_./:=+-]+$/.test(part) ? part : `'${part.replaceAll("'", "'\\''")}'`);
  return plan.argv.map(quote).join(' ');
}

/** How long it has been running, in the coarse words a person reads. */
export function elapsedLine(startedAt: number | null, nowMs: number): string | null {
  if (startedAt === null) return null;
  const seconds = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

/**
 * What the attempt says about itself.
 *
 * `unknown` is the state this surface exists to be honest about: the process is not
 * visible and the record does not know whether it is alive. Calling that failed would be
 * the exact failure the product is built to catch, so it says what it knows and stops.
 */
export function attemptLine(attempt: AttemptView, nowMs: number): string {
  switch (attempt.state) {
    case 'ready':
      return 'nothing has run yet: this is the command the start button would execute';
    case 'starting':
      return `starting ${attempt.plan.attemptId}`;
    case 'running': {
      const elapsed = elapsedLine(attempt.startedAt, nowMs);
      return elapsed === null
        ? `${attempt.plan.attemptId} is running`
        : `${attempt.plan.attemptId} is running, ${elapsed} since it started`;
    }
    case 'exited':
      return attempt.exitCode === null
        ? `${attempt.plan.attemptId} exited, and no exit code was recorded`
        : `${attempt.plan.attemptId} exited with code ${attempt.exitCode}`;
    case 'unknown':
      return `${attempt.plan.attemptId} is unknown: Kepler cannot see its process, so it cannot say whether the fit is still alive. It may have exited, and closing it here would be a guess`;
    case 'refused':
      return attempt.refusal ?? `${attempt.plan.attemptId} was refused before it started`;
  }
}

/** Whether the start control may be pressed at all. */
export function canStart(attempt: AttemptView): boolean {
  return attempt.state === 'ready' || attempt.state === 'exited';
}

export type StartStep = 'idle' | 'confirm';

/**
 * The start is two acts, like every other gesture that changes state: the first press
 * opens the confirm step and the second runs it, so a single keystroke or a stray click
 * can never launch a fit that costs a GPU day.
 */
export function nextStartStep(step: StartStep): StartStep {
  return step === 'idle' ? 'confirm' : 'idle';
}

/**
 * A launcher, as far as this surface needs one: give it a plan, get back the attempt.
 * E2's attempt object replaces this shape when it lands, and this is the only place the
 * surface assumes anything about it.
 */
export type Launcher = (plan: LaunchPlan) => Promise<AttemptView>;

/**
 * Nothing exists and nothing tried to: this build has no launcher at all.
 *
 * Kept apart from `refusedSentence` on purpose. A wired build that could not reach its
 * launcher produces the other sentence, and collapsing the two would let a build that
 * tried and failed wear the sentence that means it was never wired.
 */
export function unwiredSentence(plan: LaunchPlan): string {
  return `nothing started: this build has no launcher, so ${plan.attemptId} does not exist yet`;
}

/** The launcher was reached and said no. Its own reason is the sentence, verbatim. */
export function refusedSentence(plan: LaunchPlan, reason: unknown): string {
  const said =
    reason instanceof Error ? reason.message.trim() : typeof reason === 'string' ? reason.trim() : '';
  return said === ''
    ? `the launcher refused: ${plan.attemptId} was not started, and it gave no reason`
    : `the launcher refused: ${said}`;
}
