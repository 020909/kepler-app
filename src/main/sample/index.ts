/**
 * The sample, read from the corpus instead of named in a fixture.
 *
 * Every number in the comparison is scored over a sample, and the sample was the last thing on
 * screen that came from nowhere: `SamplePanel` rendered a shape whose states nothing had read. This
 * reads the initial states the dataset itself holds — the first row of each episode's data, digested
 * so the same state is the same state twice — and sorts them by how often the evaluation's own
 * rollouts failed on them.
 *
 * Three facts stay unknown rather than comfortable, because a sample that claims to be held out
 * when nothing says so is the error the panel exists to catch: `heldOut`, the candidate revision a
 * state came from, and a frame. The panel already prints each absence as a sentence, and this is
 * where the absence is made.
 */
import path from 'node:path';
import { dataFilePath, readDatasetIndex } from '../lerobot/index.ts';
import { readParquetRows } from '../lerobot/parquet.ts';
import { hashBytes } from '../hashing/blake3.ts';
import { readRolloutOutcomes } from '../fossil/rollouts.ts';
import type { DatasetIndex, Episode } from '../../shared/lerobot.ts';
import { sampleRefusalSentence, type SampleState, type SampleView } from '../../shared/design.ts';

export interface SampleRequest {
  /** The dataset folder whose episodes are the sample. */
  readonly root: string;
  /** The evaluation whose per-episode outcomes order the states, when there is one. */
  readonly evaluation?: string | null;
}

export interface SampleRead {
  readonly root: string;
  readonly evaluation: string | null;
  /** The sample the corpus holds, or null when nothing could be read. */
  readonly sample: SampleView | null;
  /** Why there is no sample, in the words a surface prints. */
  readonly refusal: string | null;
}

/**
 * The columns that carry an episode's initial state, in the order a v3 export writes them.
 *
 * The row is read whole rather than column-filtered, because a parquet reader asked for a column the
 * file does not have refuses the whole read: one missing name would have made every episode
 * unreadable and looked like a dataset with no states at all.
 */
const STATE_COLUMNS = ['observation.state', 'state', 'action'];

/**
 * A stable digest of one initial state.
 *
 * The numbers are rounded to six places before hashing, because a float written twice by two
 * readers can differ in the last bits and a digest that changes with the platform would make "the
 * same state" mean nothing. The digest is what keys the state, not the episode index.
 */
function digestOf(values: readonly number[]): Promise<string> {
  const rounded = values.map((value) => Number(value.toFixed(6)));
  return hashBytes(new TextEncoder().encode(JSON.stringify(rounded))).then((hash) => `blake3-${hash}`);
}

/** The first state vector an episode writes, or null when the columns hold no numbers. */
async function initialStateOf(index: DatasetIndex, episode: Episode): Promise<readonly number[] | null> {
  // `dataFilePath` expands the dataset's own template, which is relative to the folder it came from.
  const file = path.resolve(index.root, dataFilePath(index.info, episode.dataChunk, episode.dataFile));
  let rows: Record<string, unknown>[] = [];
  try {
    rows = await readParquetRows(file, undefined, { start: episode.datasetFrom, end: episode.datasetFrom + 1 });
  } catch {
    return null;
  }
  const row = rows[0];
  if (row === undefined) return null;
  for (const column of STATE_COLUMNS) {
    const value = row[column];
    if (Array.isArray(value)) {
      const numbers = value.filter((entry): entry is number => typeof entry === 'number' && Number.isFinite(entry));
      if (numbers.length > 0) return numbers;
    }
  }
  return null;
}

/**
 * The sample the dataset holds: one state per episode, ordered by the evaluation's failures.
 *
 * An episode whose initial state could not be read contributes no state rather than a zeroed one,
 * and the count says how many were read, so `12 states` over a dataset of twenty episodes is a fact
 * a reader can see rather than a shortfall hidden behind a number.
 */
export async function readDatasetSample(request: SampleRequest): Promise<SampleRead> {
  const root = request.root;
  if (typeof root !== 'string' || root.trim() === '') {
    throw new Error('Kepler needs a dataset folder to read a sample from');
  }
  const evaluation = request.evaluation ?? null;

  let index: DatasetIndex;
  try {
    index = await readDatasetIndex(root);
  } catch (error) {
    return {
      root,
      evaluation,
      sample: null,
      refusal: `this folder holds no dataset this build can read, so there is no sample to show: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
  if (index.episodes.length === 0) {
    return { root, evaluation, sample: null, refusal: 'this dataset declares no episodes, so it holds no initial states' };
  }

  const outcomes =
    evaluation === null ? null : await readRolloutOutcomes(index.root, evaluation).catch(() => null);
  if (evaluation !== null && (outcomes === null || outcomes.refusal !== null)) {
    // The ordering is a fact about the evaluation, not about the states: a sample read without it is
    // still a sample, so this is not a refusal — the states come back unordered and say so.
    return {
      root: index.root,
      evaluation,
      sample: await build(index, null),
      refusal: null,
    };
  }

  const sample = await build(index, outcomes?.failed ?? null);
  return { root: index.root, evaluation, sample, refusal: null };
}

async function build(
  index: DatasetIndex,
  failed: ReadonlyMap<number, boolean | null> | null,
): Promise<SampleView | null> {
  const states: SampleState[] = [];
  for (const episode of index.episodes) {
    const initial = await initialStateOf(index, episode);
    if (initial === null) continue;
    const outcome = failed?.get(episode.index) ?? null;
    states.push({
      id: await digestOf(initial),
      index: episode.index,
      failures: outcome === true ? 1 : 0,
      trials: outcome === null ? 0 : 1,
      thumbnail: null,
      frame: null,
    });
  }
  if (states.length === 0) return null;

  const tasks = [...new Set(index.episodes.flatMap((episode) => episode.tasks))].sort();
  return {
    // The id names the thing the number was measured over: this corpus, by the reader that read it.
    id: `${index.info.robotType}-episodes`,
    version: index.info.codebaseVersion,
    recordedAt: "from the dataset's own index",
    rig: index.info.robotType,
    instructions: tasks.length === 0 ? 'no instruction is recorded on these episodes' : tasks.join(' · '),
    candidateRevision: 'the open dataset',
    validity: {
      count: states.length,
      // Neither of these is knowable from a dataset alone, and both are the facts the panel exists
      // for. `null` is the sentence "unknown", printed rather than defaulted.
      heldOut: null,
      fromCandidateRevision: null,
    },
    states,
    excluded: [],
  };
}

export { sampleRefusalSentence };
