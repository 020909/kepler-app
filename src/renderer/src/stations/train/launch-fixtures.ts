import type { AttemptView, LaunchPlan } from './launch';

/**
 * The one launch the demo shows, and the four attempts that follow it.
 *
 * The command is a real `lerobot-train` line, quoted the way a person would paste it, so
 * the surface is exercised on the thing it will actually print rather than on a short
 * string that fits on one line. Its attempt identity is the number the expectation above
 * it already names.
 */
export const LAUNCH_PLAN: LaunchPlan = {
  attemptId: 'attempt 414',
  argv: [
    'lerobot-train',
    '--policy.type=act',
    '--dataset.repo_id=kepler/pusht-20',
    '--output_dir=outputs/train/414',
    '--policy.device=cuda',
    '--env.type=aloha',
    '--wandb.enable=false',
  ],
  cwd: '~/Desktop/kepler-app',
  configFile: 'outputs/train/414/config.json',
};

/** When the fixture attempt was seen to start, so an elapsed line reads the same each run. */
const STARTED = Date.now() - 22 * 60 * 1000;

export const LAUNCH_FIXTURES = {
  ready: {
    plan: LAUNCH_PLAN,
    state: 'ready',
    startedAt: null,
    exitCode: null,
    refusal: null,
  },
  running: {
    plan: LAUNCH_PLAN,
    state: 'running',
    startedAt: STARTED,
    exitCode: null,
    refusal: null,
  },
  exited: {
    plan: LAUNCH_PLAN,
    state: 'exited',
    startedAt: STARTED,
    exitCode: 1,
    refusal: null,
  },
  unknown: {
    plan: LAUNCH_PLAN,
    state: 'unknown',
    startedAt: STARTED,
    exitCode: null,
    refusal: null,
  },
} as const satisfies Record<string, AttemptView>;

export type LaunchFixtureName = keyof typeof LAUNCH_FIXTURES;

export const LAUNCH_FIXTURE_NAMES = Object.keys(LAUNCH_FIXTURES) as LaunchFixtureName[];

export function isLaunchFixtureName(value: unknown): value is LaunchFixtureName {
  return typeof value === 'string' && value in LAUNCH_FIXTURES;
}

export function launchFromHash(hash: string): AttemptView | null {
  const name = new URLSearchParams(hash.replace(/^#/, '')).get('launch');
  return isLaunchFixtureName(name) ? LAUNCH_FIXTURES[name] : null;
}
