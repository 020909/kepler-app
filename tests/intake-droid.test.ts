// @vitest-environment node
/**
 * The DROID rung, against a shard written in the RLDS shape DROID documents.
 *
 * The fixture is an episode per row with a `steps` list of structs — the layout the dataset's own
 * schema page names — written with the parquet writer this repository already carries. The reader
 * has to take the joint positions and the gripper as one state vector, take DROID's own action
 * column, read the instruction off the first step, and then say plainly that the shard records no
 * timestamps and no decodable pixels rather than filling either with something plausible.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parquetWriteFile } from 'hyparquet-writer';
import { afterEach, describe, expect, it } from 'vitest';
import { detectIntake } from '../src/main/intake/detect.ts';
import { convertIntake } from '../src/main/intake/index.ts';
import { readDatasetIndex } from '../src/main/lerobot/index.ts';
import { auditDataset } from '../src/main/audit/index.ts';

const JOINTS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7];
const ACTION = [0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.5];

function step(index: number): Record<string, unknown> {
  return {
    observation: {
      joint_position: JOINTS.map((value) => value + index / 100),
      cartesian_position: [0, 0, 0.4, 0, 0, 0],
      gripper_position: [index / 10],
      wrist_image_left: new Uint8Array([1, 2, 3, 4]),
    },
    action: ACTION.map((value) => value + index / 100),
    language_instruction: 'open the drawer',
    is_first: index === 0,
    is_last: index === 4,
  };
}

const NESTED_SCHEMA = [
  { name: 'root', num_children: 2 },
  { name: 'episode_metadata', repetition_type: 'REQUIRED', num_children: 1 },
  { name: 'file_path', type: 'BYTE_ARRAY', converted_type: 'UTF8', repetition_type: 'REQUIRED' },
  { name: 'steps', repetition_type: 'REQUIRED', converted_type: 'LIST', num_children: 1 },
  { name: 'list', repetition_type: 'REPEATED', num_children: 1 },
  { name: 'element', repetition_type: 'REQUIRED', num_children: 5 },
  { name: 'is_first', type: 'BOOLEAN', repetition_type: 'REQUIRED' },
  { name: 'is_last', type: 'BOOLEAN', repetition_type: 'REQUIRED' },
  { name: 'language_instruction', type: 'BYTE_ARRAY', converted_type: 'UTF8', repetition_type: 'REQUIRED' },
  { name: 'observation', repetition_type: 'REQUIRED', num_children: 4 },
  { name: 'joint_position', repetition_type: 'REQUIRED', converted_type: 'LIST', num_children: 1 },
  { name: 'list', repetition_type: 'REPEATED', num_children: 1 },
  { name: 'element', type: 'DOUBLE', repetition_type: 'REQUIRED' },
  { name: 'cartesian_position', repetition_type: 'REQUIRED', converted_type: 'LIST', num_children: 1 },
  { name: 'list', repetition_type: 'REPEATED', num_children: 1 },
  { name: 'element', type: 'DOUBLE', repetition_type: 'REQUIRED' },
  { name: 'gripper_position', repetition_type: 'REQUIRED', converted_type: 'LIST', num_children: 1 },
  { name: 'list', repetition_type: 'REPEATED', num_children: 1 },
  { name: 'element', type: 'DOUBLE', repetition_type: 'REQUIRED' },
  { name: 'wrist_image_left', type: 'BYTE_ARRAY', repetition_type: 'OPTIONAL' },
  { name: 'action', repetition_type: 'REQUIRED', converted_type: 'LIST', num_children: 1 },
  { name: 'list', repetition_type: 'REPEATED', num_children: 1 },
  { name: 'element', type: 'DOUBLE', repetition_type: 'REQUIRED' },
];

async function rldsShard(root: string): Promise<void> {
  await parquetWriteFile({
    filename: path.join(root, 'droid-00000-of-00001.parquet'),
    columnData: [
      { name: 'episode_metadata', data: [{ file_path: 'success/2023-01-01/recording-1' }, { file_path: 'success/2023-01-01/recording-2' }] },
      {
        name: 'steps',
        data: [
          [0, 1, 2, 3, 4].map(step),
          [0, 1, 2, 3, 4].map(step),
        ],
      },
    ],
    schema: NESTED_SCHEMA,
  });
  await writeFile(
    path.join(root, 'dataset_info.json'),
    JSON.stringify({ dataset_name: 'droid_100', features: { steps: { observation: {}, action: {} } } }),
    'utf8',
  );
}

let workspace: string;

async function folder(): Promise<string> {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-intake-droid-'));
  return workspace;
}

afterEach(async () => {
  if (workspace !== undefined) await rm(workspace, { recursive: true, force: true });
});

describe('the DROID rung', () => {
  it('decides an RLDS shard from its parquet and descriptor', async () => {
    const root = await folder();
    await rldsShard(root);
    const detection = await detectIntake(root);
    expect(detection.format).toBe('droid');
    expect(detection.evidence).toBe('1 parquet shard and dataset_info.json');
  });

  it('maps state, action and instruction, and names the clock and the pixels it does not carry', async () => {
    const root = await folder();
    await rldsShard(root);
    const report = await convertIntake({ root, userData: path.join(root, 'profile') });

    expect(report.converted).toBe(true);
    expect(report.episodes).toHaveLength(2);
    expect(report.episodes[0]).toMatchObject({ source: 'success/2023-01-01/recording-1', frames: 5, task: 'open the drawer' });
    expect(report.frames).toBe(10);
    expect(report.fields.find((field) => field.field === 'observation.state')?.source).toContain('joint_position then observation.gripper_position');
    expect(report.fields.find((field) => field.field === 'action')?.source).toContain('seven-value');

    const holes = report.holes.map((hole) => hole.name);
    expect(holes).toContain('frame clock');
    expect(holes).toContain('camera frames');
    expect(holes).not.toContain('task');
    expect(holes).not.toContain('action');

    const index = await readDatasetIndex(report.destination!);
    expect(index.episodes).toHaveLength(2);
    expect(index.info.fps).toBe(0);
    expect(index.episodes[0]?.tasks).toEqual(['open the drawer']);

    const audit = await auditDataset({ root: report.destination! });
    expect(audit.frames).toBe(10);
    expect(audit.byKind.cadence).toBe(0);
  });

  it('reads a flattened shard as steps with a real clock and a measured rate', async () => {
    const root = await folder();
    const rows: Record<string, unknown>[] = [];
    for (let episode = 0; episode < 2; episode += 1) {
      for (let index = 0; index < 8; index += 1) {
        rows.push({
          episode_index: episode,
          observation: { state: JOINTS.map((value) => value + index / 50) },
          action: ACTION,
          language_instruction: 'stack the blocks',
          timestamp: index / 15,
        });
      }
    }
    await parquetWriteFile({
      filename: path.join(root, 'shard.parquet'),
      columnData: [
        { name: 'episode_index', data: Int32Array.from(rows.map((row) => row['episode_index'] as number)) },
        { name: 'timestamp', data: Float64Array.from(rows.map((row) => row['timestamp'] as number)) },
        { name: 'language_instruction', data: rows.map((row) => row['language_instruction'] as string) },
        { name: 'observation.state', data: rows.map((row) => (row['observation'] as { state: number[] }).state) },
        { name: 'action', data: rows.map((row) => row['action'] as number[]) },
      ],
      schema: [
        { name: 'root', num_children: 5 },
        { name: 'episode_index', type: 'INT32', repetition_type: 'REQUIRED' },
        { name: 'timestamp', type: 'DOUBLE', repetition_type: 'REQUIRED' },
        { name: 'language_instruction', type: 'BYTE_ARRAY', converted_type: 'UTF8', repetition_type: 'REQUIRED' },
        { name: 'observation.state', repetition_type: 'OPTIONAL', converted_type: 'LIST', num_children: 1 },
        { name: 'list', repetition_type: 'REPEATED', num_children: 1 },
        { name: 'element', type: 'DOUBLE', repetition_type: 'REQUIRED' },
        { name: 'action', repetition_type: 'OPTIONAL', converted_type: 'LIST', num_children: 1 },
        { name: 'list', repetition_type: 'REPEATED', num_children: 1 },
        { name: 'element', type: 'DOUBLE', repetition_type: 'REQUIRED' },
      ],
    });
    await writeFile(path.join(root, 'dataset_info.json'), '{"dataset_name":"flat"}\n', 'utf8');

    const report = await convertIntake({ root, userData: path.join(root, 'profile') });
    expect(report.converted).toBe(true);
    expect(report.episodes).toHaveLength(2);
    expect(report.frames).toBe(16);
    expect(report.holes.map((hole) => hole.name)).not.toContain('frame clock');
    const index = await readDatasetIndex(report.destination!);
    expect(index.info.fps).toBe(15);
  });

  it('names the missing fields rather than converting a shard with no state', async () => {
    const root = await folder();
    await writeFile(path.join(root, 'dataset_info.json'), '{"dataset_name":"empty"}\n', 'utf8');
    await parquetWriteFile({
      filename: path.join(root, 'shard.parquet'),
      columnData: [{ name: 'language_instruction', data: ['open the drawer'], type: 'STRING' }],
    });
    const report = await convertIntake({ root, userData: path.join(root, 'profile') });
    expect(report.converted).toBe(false);
    expect(report.refusal).toContain('produced no episode');
  });
});
