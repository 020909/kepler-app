/**
 * The expectation, checked at entry and compared on return.
 *
 * One call: the entry refusal when the episodes a person named are not in the dataset the run
 * would use, and the comparison that the brief prints when the run comes back. Both are pure
 * functions in `src/shared/expectation.ts`; this reads the reference set and hands it over, so
 * the panel never decides whether an episode exists.
 */
import type { Expectation, ExpectationAnswer, ExpectationRequest } from '../../shared/expectation.ts';
import { compareExpectation, validateExpectation } from '../../shared/expectation.ts';
import { readDatasetIndex } from '../lerobot/index.ts';

export async function checkExpectation(request: ExpectationRequest): Promise<ExpectationAnswer> {
  if (typeof request?.root !== 'string' || request.root.trim() === '') {
    throw new Error('Kepler needs the dataset the run will read, so an expectation can be checked against it');
  }
  const index = await readDatasetIndex(request.root);
  const referenceEpisodes = index.episodes.map((episode) => episode.index);

  const refusal = validateExpectation(request.entry, referenceEpisodes);
  if (refusal !== null) {
    return { refusal, comparison: null, referenceEpisodes };
  }

  const expectation: Expectation = {
    ...request.entry,
    writtenAt: request.entry.writtenAt ?? new Date().toISOString(),
  };
  const comparison = compareExpectation(
    expectation,
    request.observed ?? null,
    request.state ?? (request.observed === null || request.observed === undefined ? 'running' : 'finished'),
    request.nowMs ?? Date.now(),
  );
  return { refusal: null, comparison, referenceEpisodes };
}
