/**
 * Deciding what a folder is, from what is on disk.
 *
 * The ladder's first rung is detection and not a format menu, because the person handing a folder
 * over has usually not been told what it contains — a session folder from a rig is a pile of
 * recordings whose container is a detail of whoever set the rig up. So the decision is made from
 * marker files, and the marker is reported with the decision: a surface that says `rosbag2` and
 * cannot say why is asking to be believed.
 *
 * `.kepler` is skipped everywhere. A converted corpus is written into the folder it came from
 * (`.kepler/intake`, beside the pins), so a second detection over that folder would otherwise find
 * the LeRobot table this ladder had just written and report the folder as native.
 */
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { IntakeDetection, IntakeFormat } from '../../shared/intake.ts';

const SKIP = new Set(['.kepler', '.git', 'node_modules']);

const ZARR_MARKERS = new Set(['.zarray', '.zgroup']);
const DROID_DESCRIPTORS = ['dataset_info.json', 'features.json'];
const PARQUET = /\.parquet$/i;
const DB3 = /\.db3$/i;
const MCAP = /\.mcap$/i;
const ROS1_BAG = /\.bag$/i;
const ALOHA_EPISODE = /^episode_?\d+.*\.hdf5$/i;

async function entries(directory: string): Promise<{ files: string[]; dirs: string[] }> {
  let names: string[];
  try {
    names = await readdir(directory);
  } catch {
    return { files: [], dirs: [] };
  }
  const files: string[] = [];
  const dirs: string[] = [];
  for (const name of names) {
    if (SKIP.has(name) || name.startsWith('.')) continue;
    const info = await stat(path.join(directory, name)).catch(() => null);
    if (info === null) continue;
    if (info.isDirectory()) dirs.push(name);
    else files.push(name);
  }
  return { files: files.sort(), dirs: dirs.sort() };
}

async function fileExists(file: string): Promise<boolean> {
  return stat(file).then((info) => info.isFile()).catch(() => false);
}

/**
 * A zarr array is a directory carrying one of the two format markers.
 *
 * The walk is three deep because a replay store is nested: UMI writes `data/<channel>/.zarray` and
 * `meta/episode_ends/.zarray`, so a search one level down finds a group and calls it nothing.
 */
async function zarrArrays(directory: string, prefix: string, depth: number, found: string[]): Promise<string[]> {
  if (depth > 3) return found;
  for (const marker of ZARR_MARKERS) {
    if (await fileExists(path.join(directory, marker))) {
      found.push(prefix === '' ? path.basename(directory) : prefix);
      return found;
    }
  }
  const inside = await entries(directory);
  for (const dir of inside.dirs) {
    await zarrArrays(path.join(directory, dir), prefix === '' ? dir : `${prefix}/${dir}`, depth + 1, found);
  }
  return found;
}

/** Parquet shards either sit in the folder or one level down, which is where the RLDS builders put them. */
async function parquetShards(root: string, files: readonly string[], dirs: readonly string[]): Promise<{ dir: string; shards: string[] } | null> {
  const here = files.filter((file) => PARQUET.test(file));
  if (here.length > 0) return { dir: root, shards: here };
  for (const dir of dirs) {
    const inside = await entries(path.join(root, dir));
    const shards = inside.files.filter((file) => PARQUET.test(file));
    if (shards.length > 0) return { dir: path.join(root, dir), shards };
  }
  return null;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

const UNKNOWN_SENTENCE =
  'no format this build knows: it looked for meta/info.json (LeRobot v3), metadata.yaml with a .db3 or .mcap (rosbag2), ' +
  'dataset_info.json beside .parquet shards (DROID RLDS), dataset.json or zarr arrays (UMI), and episode_*.hdf5 (legacy ALOHA)';

/**
 * The format, the evidence that decided it, and every other marker that was also there.
 *
 * `also` exists because a folder is not always one thing: a lab that recorded through its own
 * scripts and then ported one experiment leaves both shapes side by side. The ladder takes the
 * first rung it matched and says which of the others it walked past, rather than pretending the
 * second shape was not there.
 */
export async function detectIntake(root: string): Promise<IntakeDetection> {
  if (typeof root !== 'string' || root.trim() === '') throw new Error('Kepler needs a folder to read');
  const info = await stat(root).catch(() => null);
  if (info === null || !info.isDirectory()) {
    throw new Error(`there is no folder at ${root}, so there is nothing to read`);
  }

  const { files, dirs } = await entries(root);
  const markers: { format: IntakeFormat; evidence: string; refusal: string | null }[] = [];

  if (await fileExists(path.join(root, 'meta', 'info.json'))) {
    markers.push({
      format: 'lerobot',
      evidence: 'meta/info.json is a LeRobot v3 descriptor',
      refusal: null,
    });
  }

  const db3 = files.filter((file) => DB3.test(file));
  const mcap = files.filter((file) => MCAP.test(file));
  const metadata = files.includes('metadata.yaml');
  if (metadata && db3.length > 0) {
    markers.push({
      format: 'rosbag2',
      evidence: `metadata.yaml and ${plural(db3.length, 'sqlite3 container', 'sqlite3 containers')} (${db3.slice(0, 3).join(', ')})`,
      refusal: null,
    });
  }
  if (metadata && mcap.length > 0 && db3.length === 0) {
    markers.push({
      format: 'mcap',
      evidence: `metadata.yaml and ${plural(mcap.length, 'MCAP container', 'MCAP containers')} (${mcap.slice(0, 3).join(', ')})`,
      refusal:
        `this is a rosbag2 directory whose container is MCAP (${mcap[0]}): the reader handles the sqlite3 container, and ` +
        'reading MCAP needs its summary section, chunk index and schema records, which this build has not implemented',
    });
  }

  const bags = files.filter((file) => ROS1_BAG.test(file));
  if (bags.length > 0) {
    markers.push({
      format: 'rosbag1',
      evidence: plural(bags.length, 'ROS 1 bag', 'ROS 1 bags') + ` (${bags.slice(0, 3).join(', ')})`,
      refusal:
        `this is a ROS 1 bag (${bags[0]}): this build reads rosbag2's sqlite3 container, and the ROS 1 bag's ` +
        'chunked records are not implemented in it',
    });
  }

  const shards = await parquetShards(root, files, dirs);
  if (shards !== null) {
    const descriptors = (await entries(shards.dir)).files.filter((file) => DROID_DESCRIPTORS.includes(file));
    if (descriptors.length > 0) {
      markers.push({
        format: 'droid',
        evidence: `${plural(shards.shards.length, 'parquet shard', 'parquet shards')} and ${descriptors[0]}`,
        refusal: null,
      });
    }
  }

  /**
   * The zarr walk is the only one that reads a tree, so it runs when there is a reason to: a
   * descriptor names it, or nothing cheaper matched. A LeRobot dataset has a thousand chunk folders
   * three levels down, and walking them to look for `.zarray` files would cost the picker a second
   * of nothing on every open.
   */
  const arrays = files.includes('dataset.json') || markers.length === 0 ? await zarrArrays(root, '', 0, []) : [];
  if (files.includes('dataset.json') || arrays.length > 0) {
    const parts: string[] = [];
    if (files.includes('dataset.json')) parts.push('dataset.json');
    if (arrays.length > 0) parts.push(plural(arrays.length, 'zarr array', 'zarr arrays'));
    markers.push({ format: 'umi', evidence: parts.join(' and '), refusal: null });
  }

  const episodes = files.filter((file) => ALOHA_EPISODE.test(file));
  if (episodes.length > 0) {
    markers.push({
      format: 'aloha',
      evidence: plural(episodes.length, 'episode HDF5 file', 'episode HDF5 files') + ` (${episodes.slice(0, 3).join(', ')})`,
      refusal: null,
    });
  }

  const first = markers[0];
  if (first === undefined) {
    return {
      root,
      format: 'unknown',
      evidence: UNKNOWN_SENTENCE,
      also: [],
      native: false,
      refusal: UNKNOWN_SENTENCE,
    };
  }
  return {
    root,
    format: first.format,
    evidence: first.evidence,
    also: markers.slice(1).map((marker) => `${marker.format}: ${marker.evidence}`),
    native: first.format === 'lerobot',
    refusal: first.refusal,
  };
}
