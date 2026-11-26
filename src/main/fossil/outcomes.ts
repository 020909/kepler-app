/**
 * Every evaluation's per-episode outcome, in one read.
 *
 * The episode table's evidence order needs one question answered per row — did this episode fail —
 * and the header needs a second — did the same episode fail in another run. Both are read from the
 * evaluations' own `per_episode` lists rather than from an aggregate, because an aggregate has
 * already thrown the episodes away.
 *
 * This is one additive read serving the episode station's arrival: it names, per evaluation, the
 * outcome of every episode that evaluation scored, and nothing else. It computes no rate, because a
 * rate is `wilson` over the counts the index already carries.
 */
import path from 'node:path';
import { ingestFossils } from './index.ts';
import { readRolloutOutcomes } from './rollouts.ts';

export interface EpisodeOutcomes {
  readonly id: number;
  readonly attemptId: number;
  /** The evaluation's file, relative to the root, so a surface can name the run it came from. */
  readonly file: string;
  readonly rollouts: number;
  /** The outcome per episode: true when every rollout on it failed, null when nothing recorded one. */
  readonly failed: readonly (readonly [number, boolean | null])[];
  /** Why this evaluation named no outcomes, when it named none. */
  readonly refusal: string | null;
}

export interface OutcomesRead {
  readonly root: string;
  readonly evaluations: readonly EpisodeOutcomes[];
}

export async function readOutcomes(root: string): Promise<OutcomesRead> {
  if (typeof root !== 'string' || root.trim() === '') {
    throw new Error('Kepler needs a folder to read outcomes from');
  }
  const index = await ingestFossils({ root });
  const evaluations: EpisodeOutcomes[] = [];
  for (const evaluation of index.evaluations) {
    const read = await readRolloutOutcomes(index.root, evaluation.file).catch(() => null);
    evaluations.push({
      id: evaluation.id,
      attemptId: evaluation.attemptId,
      file: path.normalize(evaluation.file),
      rollouts: evaluation.rollouts,
      failed: read === null ? [] : [...read.failed.entries()].sort((left, right) => left[0] - right[0]),
      refusal: read === null ? `the evaluation at ${evaluation.file} could not be read` : read.refusal,
    });
  }
  return { root: index.root, evaluations };
}
