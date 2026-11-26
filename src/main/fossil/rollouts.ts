/**
 * The per-episode outcomes an evaluation recorded, which is the half of a discriminating query that
 * was never reachable.
 *
 * A corpus row is `{ episode, matched, failed }` and the product could produce the first two from
 * its own tables; `failed` only exists in the evaluation's `per_episode` list, which the ingest
 * parsed and then folded into counts. This reads it back without folding: one rollout per row, and
 * one outcome per episode.
 *
 * An episode counts as **failed only when every rollout on it failed**. One success is a success,
 * and an episode whose rollouts are all missing an outcome stays `null` rather than being counted
 * as a failure — a subset whose failures were inferred from silence is a number nobody measured.
 */
import path from 'node:path';
import { readFossil, summariseEvalInfo } from './read.ts';
import type { Rollout } from '../../shared/fossil.ts';

export interface RolloutRead {
  /** Every rollout the evaluation recorded, in file order. */
  readonly rollouts: readonly Rollout[];
  /** The outcome per episode: true when every rollout failed, null when nothing recorded one. */
  readonly failed: ReadonlyMap<number, boolean | null>;
  /** Why nothing could be read, when the file was not an evaluation this build understands. */
  readonly refusal: string | null;
}

export async function readRolloutOutcomes(root: string, file: string): Promise<RolloutRead> {
  const target = path.isAbsolute(file) ? file : path.join(root, file);
  const parsed = await readFossil<unknown>(target).catch(() => null);
  if (parsed === null) {
    return { rollouts: [], failed: new Map(), refusal: `there is no evaluation at ${target}, so no episode in it has an outcome` };
  }
  if (parsed.value === null) {
    return {
      rollouts: [],
      failed: new Map(),
      refusal: `the evaluation at ${target} could not be read: ${parsed.note ?? 'no reason recorded'}`,
    };
  }
  const summary = summariseEvalInfo(parsed.value);
  if (summary === null) {
    return {
      rollouts: [],
      failed: new Map(),
      refusal: `${target} holds no per_episode list, so no episode in it has an outcome this build can read`,
    };
  }

  // Read the outcomes from the file itself rather than from the summary's parsed booleans, because
  // `success` is folded to `false` when the key is missing and a missing outcome is not a failure.
  const episodes = (parsed.value as Record<string, unknown>)['per_episode'] as unknown[];
  const rollouts: Rollout[] = [];
  const byEpisode = new Map<number, (boolean | null)[]>();
  for (const entry of episodes) {
    const row = (entry ?? {}) as Record<string, unknown>;
    const episode = finiteOrNull(row['episode_ix']) ?? finiteOrNull(row['episode_index']) ?? 0;
    const success = typeof row['success'] === 'boolean' ? row['success'] : null;
    rollouts.push({
      episodeIx: episode,
      seed: finiteOrNull(row['seed']) ?? Number.NaN,
      success: success === true,
      sumReward: finiteOrNull(row['sum_reward']) ?? Number.NaN,
      maxReward: finiteOrNull(row['max_reward']) ?? Number.NaN,
    });
    byEpisode.set(episode, [...(byEpisode.get(episode) ?? []), success]);
  }
  const failed = new Map<number, boolean | null>();
  for (const [episode, outcomes] of byEpisode) {
    const known = outcomes.filter((outcome) => outcome !== null);
    failed.set(episode, known.length === 0 ? null : known.every((outcome) => outcome === false));
  }
  return { rollouts, failed, refusal: null };
}

/** The sentence a reader gets when an evaluation named no outcomes at all. */
export function outcomesSentence(read: RolloutRead): string {
  if (read.refusal !== null) return read.refusal;
  const episodes = read.failed.size;
  const failures = [...read.failed.values()].filter((one) => one === true).length;
  return `${read.rollouts.length} ${read.rollouts.length === 1 ? 'rollout' : 'rollouts'} over ${episodes} ${
    episodes === 1 ? 'episode' : 'episodes'
  }, ${failures} of them failed in every rollout`;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
