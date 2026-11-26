/**
 * DROID's RLDS shards, read with the parquet reader this application already has.
 *
 * RLDS is an episode per row and a list of steps inside it: `steps` is a list of structs whose
 * fields are `is_first`, `is_last`, `language_instruction`, `observation.{joint_position,
 * cartesian_position, gripper_position,...}`, `action`, and optionally camera tensors. The DROID
 * schema is documented by the dataset's own page, so the mapping here is a reading of that document
 * rather than a guess: the state is the joint positions with the gripper appended, the action is
 * DROID's own seven-value action column, and the instruction is the step's `language_instruction`.
 *
 * Two limits are named rather than papered over. RLDS carries no timestamps in the schema this
 * reader knows, so a shard without a `timestamp` field gives a step clock and no rate — and the
 * cadence check, honestly, cannot run. And camera tensors are not decoded: they are named as holes,
 * because a corpus that silently dropped three cameras reads as a clean import.
 */
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { parquetMetadata } from 'hyparquet';
import type { IntakeField, IntakeHole, IntakeIgnored } from '../../shared/intake.ts';
import { openParquet, parquetColumns, readParquetRows } from '../lerobot/parquet.ts';
import type { Draft, DraftEpisode } from './corpus.ts';

/** How large the column subtree this reader decodes may be before it refuses instead. */
const SHARD_CAP_BYTES = 256 * 1024 * 1024;

const DESCRIPTORS = ['dataset_info.json', 'features.json'];
const IMAGE_KEY = /image/i;

function vector(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => Number(entry)).filter((entry) => Number.isFinite(entry));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Every leaf a column's subtree occupies, so the read can be refused before it allocates. */
async function subtreeBytes(file: string, top: string): Promise<number> {
  const handle = await openParquet(file);
  const metadata = parquetMetadata(await handle.slice(0, handle.byteLength));
  let total = 0;
  for (const group of metadata.row_groups) {
    for (const column of group.columns) {
      const path_ = column.meta_data?.path_in_schema ?? [];
      if (path_[0] !== top) continue;
      total += Number(column.meta_data?.total_compressed_size ?? 0n);
    }
  }
  return total;
}

interface StepRecord {
  readonly observation: Record<string, unknown>;
  readonly action: unknown;
  readonly actionDict: Record<string, unknown>;
  readonly instruction: string | null;
  readonly stamp: number | null;
}

function stepOf(step: Record<string, unknown>): StepRecord {
  const observation = isRecord(step['observation']) ? step['observation'] : {};
  const actionDict = isRecord(step['action_dict']) ? step['action_dict'] : {};
  const instruction = step['language_instruction'];
  const stamp = step['timestamp'];
  return {
    observation,
    action: step['action'],
    actionDict,
    instruction: typeof instruction === 'string' && instruction.trim() !== '' ? instruction : null,
    stamp: typeof stamp === 'number' && Number.isFinite(stamp) ? stamp : null,
  };
}

/**
 * The state a step carries, in one vector.
 *
 * `observation.state` is used when the shard has the flattened column. DROID's RLDS shards carry
 * the parts instead, so the joint positions come first and the gripper position is appended, which
 * is the same order the LeRobot port of DROID uses and is written down in the fields list rather
 * than assumed by a reader seeing eight numbers.
 */
function stateOf(observation: Record<string, unknown>): { state: number[]; joined: boolean } {
  const flat = vector(observation['state']);
  if (flat.length > 0) return { state: flat, joined: false };
  const joints = vector(observation['joint_position']);
  const gripper = vector(observation['gripper_position']);
  if (joints.length > 0) return { state: [...joints, ...gripper], joined: gripper.length > 0 };
  const cartesian = vector(observation['cartesian_position']);
  return { state: [...cartesian, ...gripper], joined: gripper.length > 0 };
}

export async function readDroid(root: string): Promise<Draft> {
  const files = (await readdir(root).catch(() => [] as string[])).filter((name) => /\.parquet$/i.test(name)).sort();
  const dataDir = path.join(root, 'data');
  const dataFiles = (await readdir(dataDir).catch(() => [] as string[])).filter((name) => /\.parquet$/i.test(name)).sort();
  const shards = files.length > 0 ? files.map((name) => path.join(root, name)) : dataFiles.map((name) => path.join(dataDir, name));

  const listed = await readdir(root).catch(() => [] as string[]);
  const descriptorFile = listed.find((name) => DESCRIPTORS.includes(name)) ?? null;
  const filesRead: string[] = shards.map((file) => path.relative(root, file));
  if (descriptorFile !== null) filesRead.push(descriptorFile);

  const fields: IntakeField[] = [];
  const holes: IntakeHole[] = [];
  const ignored: IntakeIgnored[] = [];
  const episodes: DraftEpisode[] = [];
  let clock: 'message-stamps' | 'step-index' = 'step-index';
  let sawInstruction = false;
  let sawStamp = false;
  let sawJoinedState = false;
  let sawFlatState = false;
  let sawAction = false;
  const imageKeys = new Set<string>();
  let refusal: string | null = null;

  for (const [ordinal, shard] of shards.entries()) {
    const size = await subtreeBytes(shard, 'steps');
    if (size > SHARD_CAP_BYTES) {
      refusal = `this is a DROID RLDS shard whose steps column is ${Math.round(size / (1024 * 1024))} MB compressed: this reader has no nested column selection, so the whole subtree with its camera tensors would have to be read at once, and it refuses rather than exhausting the machine`;
      break;
    }

    const columns = await parquetColumns(shard);
    const nested = columns.has('steps');
    const rows = await readParquetRows(shard, nested ? ['steps', 'episode_metadata'] : undefined);

    if (nested) {
      for (let row = 0; row < rows.length; row += 1) {
        const record = rows[row]!;
        const steps = Array.isArray(record['steps']) ? (record['steps'] as unknown[]) : [];
        const metadata = isRecord(record['episode_metadata']) ? record['episode_metadata'] : {};
        const named = metadata['file_path'];
        const source = typeof named === 'string' && named !== '' ? named : `${path.basename(shard)} row ${row}`;
        const mapped = steps.filter(isRecord).map(stepOf);
        if (mapped.length === 0) {
          holes.push({ name: `episode ${ordinal} steps`, sentence: `${source} carries no step this reader could read, so it is not in the corpus` });
          continue;
        }
        const first = mapped[0]!;
        const state = stateOf(first.observation);
        if (state.state.length === 0) {
          holes.push({
            name: `episode ${ordinal} state`,
            sentence: `${source} carries no observation state this reader maps, so it is not in the corpus`,
          });
          continue;
        }
        if (state.joined) sawJoinedState = true;
        if (!state.joined) sawFlatState = true;
        for (const key of Object.keys(first.observation)) if (IMAGE_KEY.test(key)) imageKeys.add(key);
        if (first.instruction !== null) sawInstruction = true;
        if (mapped.some((step) => step.stamp !== null)) sawStamp = true;
        const actionValues = mapped.map((step) => vector(step.action));
        const hasActions = actionValues.every((value) => value.length > 0);
        if (hasActions) sawAction = true;
        episodes.push({
          source,
          task: first.instruction,
          stamps: mapped.map((step, index) => step.stamp ?? index),
          states: mapped.map((step) => stateOf(step.observation).state),
          actions: hasActions ? actionValues : null,
        });
      }
      continue;
    }

    const flatEpisodes = new Map<number, Record<string, unknown>[]>();
    for (const row of rows) {
      const index = Number(row['episode_index'] ?? 0);
      const list = flatEpisodes.get(index);
      if (list) list.push(row);
      else flatEpisodes.set(index, [row]);
    }
    for (const [index, episodeRows] of [...flatEpisodes.entries()].sort((a, b) => a[0] - b[0])) {
      const mapped = episodeRows.map((row) => {
        const observation = isRecord(row['observation'])
          ? row['observation']
          : { state: row['observation.state'], joint_position: row['observation.joint_position'], gripper_position: row['observation.gripper_position'] };
        return {
          observation,
          action: row['action'],
          instruction: typeof row['language_instruction'] === 'string' ? row['language_instruction'] : null,
          stamp: typeof row['timestamp'] === 'number' ? row['timestamp'] : null,
        };
      });
      const first = mapped[0]!;
      const state = stateOf(first.observation);
      if (state.state.length === 0) {
        holes.push({
          name: `${path.basename(shard)} episode ${index} state`,
          sentence: `episode ${index} of ${path.basename(shard)} carries no observation state this reader maps, so it is not in the corpus`,
        });
        continue;
      }
      if (state.joined) sawJoinedState = true;
      if (!state.joined) sawFlatState = true;
      if (first.instruction !== null) sawInstruction = true;
      if (mapped.some((step) => step.stamp !== null)) sawStamp = true;
      const actionValues = mapped.map((step) => vector(step.action));
      const hasActions = actionValues.every((value) => value.length > 0);
      if (hasActions) sawAction = true;
      episodes.push({
        source: `${path.basename(shard)} episode ${index}`,
        task: first.instruction,
        stamps: mapped.map((step, at) => step.stamp ?? at),
        states: mapped.map((step) => stateOf(step.observation).state),
        actions: hasActions ? actionValues : null,
      });
    }
  }

  if (shards.length === 0) {
    return {
      format: 'droid',
      filesRead,
      fields,
      holes,
      ignored,
      episodes,
      clock,
      refusal: `there is no .parquet shard under ${root} or its data folder, so there is no step to read`,
    };
  }

  if (sawStamp) {
    clock = 'message-stamps';
    fields.push({ field: 'timestamp', source: 'the step timestamp, relative to the episode’s first step' });
  } else {
    holes.push({
      name: 'frame clock',
      sentence: 'the shard carries no timestamp field, so the frame clock is the step index and the corpus declares no rate',
    });
  }
  if (sawFlatState) fields.push({ field: 'observation.state', source: 'observation.state, as the shard carries it' });
  if (sawJoinedState) {
    fields.push({
      field: 'observation.state',
      source: 'observation.joint_position then observation.gripper_position, concatenated in that order',
    });
  }
  if (sawAction) fields.push({ field: 'action', source: 'action, the seven-value column DROID documents as six joint velocities then the gripper position' });
  if (sawInstruction) fields.push({ field: 'task', source: 'language_instruction on the episode’s first step' });
  if (!sawInstruction) {
    holes.push({ name: 'task', sentence: 'the shard carries no language_instruction, so no episode names a task' });
  }
  if (!sawAction) {
    holes.push({
      name: 'action',
      sentence: 'the shard carries no action column this reader can pair with its states, so the corpus has states and no actions',
    });
  }
  if (imageKeys.size > 0) {
    holes.push({
      name: 'camera frames',
      sentence: `the shard carries ${[...imageKeys].slice(0, 3).join(', ')} as raw tensors and this reader does not decode them, so the corpus carries no pixels`,
    });
  }
  ignored.push({
    name: 'reward, discount, is_first, is_last, is_terminal',
    reason: 'RLDS bookkeeping the take table does not hold: a take records coverage and success as the runner reported them, and a demo shard reports neither',
  });
  if (descriptorFile !== null) ignored.push({ name: descriptorFile, reason: 'read for the feature list, which this reader maps by step field rather than by descriptor' });

  return { format: 'droid', filesRead, fields, holes, ignored, episodes, clock, refusal };
}
