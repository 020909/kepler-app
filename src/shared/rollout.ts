/**
 * A rollout request, and the command it becomes.
 *
 * The application never imports torch and never runs an environment in its own process. A
 * rollout is a job: this side says what it wants run, the python says what happened, and the
 * two meet on JSON lines. Keeping the argv here means the launch surface prints exactly what
 * the child receives, which is the promise step 26 made with its verbatim command.
 */

/** The controllers the runner ships. None of them is a model: a learned policy replaces the
 * controller inside `sim/rollout.py` without changing this type or the protocol. */
export type RolloutPolicy = 'expert' | 'random' | 'zero' | 'checkpoint';

export interface RolloutRequest {
  /** The interpreter. The environment is the user's own, never one this application installs. */
  readonly python: string;
  /** The checkout the runner lives in, so the command works from any working directory. */
  readonly repoRoot: string;
  readonly episodes: number;
  readonly seed: number;
  readonly policy: RolloutPolicy;
  /** The checkpoint a learned policy reads. Required when the policy is `checkpoint`. */
  readonly checkpoint?: string | undefined;
  /** Where the takes are written. One file per episode, named by episode number. */
  readonly out: string;
  /** The episode's own limit, in environment steps. Absent means the runner's default. */
  readonly maxSteps?: number | undefined;
  /** The composed config the controller reads its constants from. Absent means its defaults. */
  readonly config?: string | undefined;
}

/** The command, in the order a child receives it. */
export function rolloutArgv(request: RolloutRequest): string[] {
  const argv = [
    request.python,
    `${request.repoRoot}/sim/rollout.py`,
    '--episodes',
    String(request.episodes),
    '--seed',
    String(request.seed),
    '--policy',
    request.policy,
    '--out',
    request.out,
  ];
  if (request.checkpoint !== undefined) argv.push('--checkpoint', request.checkpoint);
  if (request.maxSteps !== undefined) argv.push('--max-steps', String(request.maxSteps));
  if (request.config !== undefined) argv.push('--config', request.config);
  return argv;
}
