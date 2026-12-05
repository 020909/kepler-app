import { sequence, wilson } from '../stats/index.ts';
import { episodeKey, readModelTestFolder } from './score.ts';

/**
 * K31: the Real robot sheet's live reading, after every trial an operator scores. Alone, the rate
 * with its 95% interval so far. Against an earlier real run on the same starts, the paired
 * sequential rule Kepler's simulated comparisons stop by: once it is decided, more trials will not
 * change the answer and the operator can stop, which is real robot time saved.
 */
export interface LiveReading {
  readonly line: string;
  readonly sentence: string;
  readonly decided: boolean;
}

export async function liveReal(
  trials: readonly { readonly task: string; readonly seed: number; readonly success: boolean | null }[],
  against: { readonly folder: string; readonly modelId: string } | null,
): Promise<LiveReading> {
  const scored = trials.filter((trial): trial is { task: string; seed: number; success: boolean } => trial.success !== null);
  if (scored.length === 0) return { line: 'No trials scored yet', sentence: 'Score a start with S, F or N.', decided: false };
  const wins = scored.filter((trial) => trial.success).length;
  const interval = await wilson(wins, scored.length);
  const pct = (value: number): string => `${(value * 100).toFixed(0)}%`;
  const alone = `${String(wins)} of ${String(scored.length)} · ${pct(interval.low)}–${pct(interval.high)}`;
  if (against === null) {
    return { line: alone, sentence: `${String(wins)} of ${String(scored.length)} scored trials succeeded; the 95% interval so far is ${pct(interval.low)} to ${pct(interval.high)}.`, decided: false };
  }
  const earlier = new Map(
    (await readModelTestFolder(against.folder)).rows.filter((row) => row.label === 'a').map((row) => [episodeKey(row), row.success]),
  );
  let better = 0;
  let worse = 0;
  let same = 0;
  for (const trial of scored) {
    const theirs = earlier.get(episodeKey({ label: 'a', task_group: trial.task, task_id: 0, episode: 0, seed: trial.seed, success: trial.success, sum_reward: 0, max_reward: 0, video: null }));
    if (theirs === undefined) continue;
    if (trial.success && !theirs) better += 1;
    else if (!trial.success && theirs) worse += 1;
    else same += 1;
  }
  const pairs = better + worse + same;
  if (pairs === 0) {
    return { line: `${alone} · no shared starts with ${against.modelId}`, sentence: `None of the starts scored so far were run on ${against.modelId}; use the same tasks and seeds to compare.`, decided: false };
  }
  const budget = Math.max(trials.length, pairs);
  const reading = await sequence({ wins: better, losses: worse, ties: same, budget });
  if (reading.decided) {
    const winner = better > worse ? 'this checkpoint' : against.modelId;
    return {
      line: `Decided: ${winner} is better · you can stop`,
      sentence: `On ${String(pairs)} shared starts, ${String(better)} succeeded only on this checkpoint and ${String(worse)} only on ${against.modelId}. The sequential rule has decided, so more trials will not change the answer.`,
      decided: true,
    };
  }
  return {
    line: `${alone} · not decided yet (${String(better)} vs ${String(worse)})`,
    sentence: `On ${String(pairs)} shared starts, ${String(better)} succeeded only on this checkpoint and ${String(worse)} only on ${against.modelId}; ${String(same)} went the same way. Not decided yet${reading.resolvesAt === null ? '' : `; at this rate it decides around ${String(reading.resolvesAt)} pairs`}.`,
    decided: false,
  };
}
