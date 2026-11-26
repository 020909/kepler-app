/**
 * Reading two artefacts' joint traces off a dataset (spec 2.14).
 *
 * The two artefacts are two episodes of the folder that is open — a candidate run's episode and the
 * baseline's, or two trials of one policy. Each episode's `observation.state` is the joint vector at
 * every frame, and that is all the ledger needs: a per-frame reading of every joint, at the rate the
 * dataset declares.
 *
 * Nothing here decides anything. The segmentation, the warp and the sigma band live in
 * `src/shared/events.ts`, so the ledger a test reads over synthetic frames is computed by the same
 * code a person reads in the window.
 */
import path from 'node:path';
import type { Artefact } from '../../shared/events.ts';
import { readDatasetIndex } from '../lerobot/index.ts';
import { templatePath } from '../takes/index.ts';
import { hasColumn, parquetColumns, readParquetRows, toNumber } from '../lerobot/parquet.ts';

export interface ArtefactRequest {
  readonly root: string;
  /** Episode indices, in the order the ledger should read them: left, then right. */
  readonly episodes: readonly number[];
}

export interface ArtefactPair {
  readonly left: Artefact;
  readonly right: Artefact;
  /** Why there is no pair to align, when there is none. */
  readonly refusal: string | null;
}

function vector(value: unknown): number[] {
  if (Array.isArray(value)) return value.map((one) => Number(one));
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? parsed.map((one) => Number(one)) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** The joint frames of one episode, in frame order. */
export async function readArtefact(root: string, episodeIndex: number, label: string): Promise<{ artefact: Artefact | null; refusal: string | null }> {
  let index;
  try {
    index = await readDatasetIndex(root);
  } catch (error) {
    return { artefact: null, refusal: error instanceof Error ? error.message : String(error) };
  }
  const episode = index.episodes.find((one) => one.index === episodeIndex);
  if (episode === undefined) {
    return { artefact: null, refusal: `${root} holds no episode ${episodeIndex}, so there is nothing to align` };
  }
  const file = path.join(root, templatePath(index.info.dataPath, episode.dataChunk, episode.dataFile));
  const columns = await parquetColumns(file).catch(() => new Set<string>());
  if (!hasColumn(columns, 'observation.state')) {
    return { artefact: null, refusal: `${file} has no observation.state column, so episode ${episodeIndex} carries no joint reading` };
  }
  const rows = await readParquetRows(file, ['episode_index', 'observation.state']);
  const mine = rows.filter((row) => toNumber(row['episode_index']) === episodeIndex);
  const frames = mine.map((row) => vector(row['observation.state'])).filter((state) => state.length > 0);
  if (frames.length === 0) {
    return { artefact: null, refusal: `episode ${episodeIndex} records no joint frame in ${file}` };
  }
  const width = frames[0]!.length;
  // `names` is a list of lists in the metadata: one row of joint names for the state feature.
  const names = index.info.features['observation.state']?.names?.[0] ?? [];
  const jointNames = Array.from({ length: width }, (_, at) => names[at] ?? `joint_${at}`);
  return {
    artefact: { label, jointNames, fps: index.info.fps > 0 ? index.info.fps : 30, frames },
    refusal: null,
  };
}

/** Both artefacts, or the sentence saying which one is not there. */
export async function readArtefactPair(request: ArtefactRequest): Promise<ArtefactPair> {
  const [first, second] = request.episodes;
  if (first === undefined || second === undefined) {
    const refusal = 'two episodes are needed to align anything, and fewer than two were named';
    const empty: Artefact = { label: 'none', jointNames: [], fps: 0, frames: [] };
    return { left: empty, right: empty, refusal };
  }
  const left = await readArtefact(request.root, first, `episode ${first}`);
  if (left.refusal !== null || left.artefact === null) {
    const empty: Artefact = { label: 'none', jointNames: [], fps: 0, frames: [] };
    return { left: empty, right: empty, refusal: left.refusal };
  }
  const right = await readArtefact(request.root, second, `episode ${second}`);
  if (right.refusal !== null || right.artefact === null) {
    return { left: left.artefact, right: { label: 'none', jointNames: [], fps: 0, frames: [] }, refusal: right.refusal };
  }
  if (left.artefact.frames[0]!.length !== right.artefact.frames[0]!.length) {
    return {
      left: left.artefact,
      right: right.artefact,
      refusal: `${left.artefact.label} records ${left.artefact.frames[0]!.length} joints and ${right.artefact.label} records ${right.artefact.frames[0]!.length}, so there is no joint to compare across them`,
    };
  }
  return { left: left.artefact, right: right.artefact, refusal: null };
}
