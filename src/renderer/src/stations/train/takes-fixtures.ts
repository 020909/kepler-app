import { takeFrom, type Take, type TakeRefusal } from '../../../../shared/take';

/**
 * One attempt's takes, built through the same reader the launcher's lines go through.
 *
 * The lines are the runner's own shape — `{kind: 'take', episode, success, reward, ms,
 * steps, take}` — so what the panel shows is what the protocol produces. The coverage
 * values are the ones a scripted controller actually reaches on PushT, and none of them
 * crosses the environment's success threshold, which is why the roll-up leads with coverage
 * and treats success as a secondary fact.
 */
const LINES: readonly Record<string, unknown>[] = [0.3, 0.32, 0.34, 0.36, 0.38, 0.4, 0.42, 0.44, 0.46, 0.48].map(
  (coverage, episode) => ({
    kind: 'take',
    episode,
    success: episode === 4 ? true : false,
    reward: coverage,
    ms: episode === 5 ? 41200 : 2100 + episode * 40,
    steps: 300,
    take: `episode-${String(episode).padStart(4, '0')}.json`,
  }),
);

/** The last line lost its success flag, which is the case the roll-up keeps out of failures. */
const WITHOUT_FLAG: readonly Record<string, unknown>[] = LINES.map((line, at) =>
  at === LINES.length - 1 ? { ...line, success: undefined } : line,
);

function read(
  lines: readonly Record<string, unknown>[],
  attemptId: string | null,
): { takes: Take[]; refusals: TakeRefusal[] } {
  const takes: Take[] = [];
  const refusals: TakeRefusal[] = [];
  lines.forEach((line, at) => {
    const reading = takeFrom(line, {
      attemptId,
      policy: 'act',
      config: 'a11f3c9',
      at: `2026-11-25T09:${String(10 + at).padStart(2, '0')}:00Z`,
    });
    if (reading.take !== null) takes.push(reading.take);
    if (reading.refusal !== null) refusals.push(reading.refusal);
  });
  return { takes, refusals };
}

const GOOD = read(WITHOUT_FLAG, 'attempt 415');
const ORPHANED = read(LINES, null);

export const TAKES_FIXTURES = {
  measured: { takes: GOOD.takes, refusals: [], live: null },
  orphaned: { takes: [], refusals: ORPHANED.refusals, live: null },
  empty: { takes: [], refusals: [], live: null },
  // Four of ten takes have landed and the run is still going.
  live: { takes: GOOD.takes.slice(0, 4), refusals: [], live: { running: true, expected: 10, exitCode: null, sawStart: true } },
  // The runner exited zero with seven of ten takes. A lost take is a fact about the run.
  short: { takes: GOOD.takes.slice(0, 7), refusals: [], live: { running: false, expected: 10, exitCode: 0, sawStart: true } },
} as const;

export type TakesFixtureName = keyof typeof TAKES_FIXTURES;

export function takesFromHash(hash: string): (typeof TAKES_FIXTURES)[TakesFixtureName] | null {
  const name = new URLSearchParams(hash.replace(/^#/, '')).get('takes');
  return name === 'measured' || name === 'orphaned' || name === 'empty' || name === 'live' || name === 'short'
    ? TAKES_FIXTURES[name]
    : null;
}
