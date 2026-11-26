// @vitest-environment node
/**
 * The UMI rung, against a zarr store this test writes byte by byte.
 *
 * A zarr array is a `.zarray` JSON and raw chunk files, so the fixture is the container rather than
 * an imitation of it: float32 chunks written straight to disk, and `meta/episode_ends` to say where
 * each demonstration stops. The reader decodes the end-effector channels into a state, splits on the
 * episode ends, and names what it cannot decode — a compressed chunk is a hole, not a vector of
 * zeros — and the mp4s beside the arrays are named rather than pretended away.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectIntake } from '../src/main/intake/detect.ts';
import { convertIntake } from '../src/main/intake/index.ts';
import { readDatasetIndex } from '../src/main/lerobot/index.ts';

let workspace: string;

async function folder(): Promise<string> {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-intake-umi-'));
  return workspace;
}

afterEach(async () => {
  if (workspace !== undefined) await rm(workspace, { recursive: true, force: true });
});

interface ArraySpec {
  readonly name: string;
  readonly shape: readonly number[];
  readonly dtype: string;
  readonly values: readonly number[];
  readonly compressor?: { id: string } | null;
}

async function writeArray(root: string, spec: ArraySpec): Promise<void> {
  const directory = path.join(root, spec.name);
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, '.zarray'),
    JSON.stringify({
      zarr_format: 2,
      shape: spec.shape,
      chunks: spec.shape,
      dtype: spec.dtype,
      compressor: spec.compressor ?? null,
      fill_value: 0,
      order: 'C',
      filters: null,
    }),
    'utf8',
  );
  const width = spec.dtype === '<f4' ? 4 : 8;
  const buffer = Buffer.alloc(spec.values.length * width);
  spec.values.forEach((value, index) => {
    if (spec.dtype === '<f4') buffer.writeFloatLE(value, index * 4);
    else if (spec.dtype === '<i8') buffer.writeBigInt64LE(BigInt(value), index * 8);
    else buffer.writeDoubleLE(value, index * 8);
  });
  const suffix = spec.shape.length === 2 ? '0.0' : '0';
  await writeFile(path.join(directory, suffix), buffer);
}

const FRAMES = 6;

async function zarrStore(root: string): Promise<void> {
  await writeFile(path.join(root, 'dataset.json'), JSON.stringify({ task: 'pick the cup', camera_names: ['wrist'], robot_type: 'umi' }), 'utf8');
  const range = Array.from({ length: FRAMES }, (_unused, index) => index);
  await writeArray(root, { name: 'data/robot0_eef_pos', shape: [FRAMES, 3], dtype: '<f4', values: range.flatMap((index) => [index / 10, 0, 0.4]) });
  await writeArray(root, { name: 'data/robot0_eef_rot_axis_angle', shape: [FRAMES, 3], dtype: '<f4', values: range.flatMap(() => [0, 0, 0]) });
  await writeArray(root, { name: 'data/robot0_gripper_width', shape: [FRAMES, 1], dtype: '<f4', values: range.map((index) => index / 100) });
  await writeArray(root, { name: 'data/action', shape: [FRAMES, 7], dtype: '<f4', values: range.flatMap((index) => [index / 20, 0, 0.4, 0, 0, 0, 0.5]) });
  await writeArray(root, { name: 'meta/episode_ends', shape: [2], dtype: '<i8', values: [3, 6] });
  await writeFile(path.join(root, 'wrist.mp4'), Buffer.from([0, 0, 0, 0x18]));
}

describe('the UMI rung', () => {
  it('decides a zarr store from its descriptor and its arrays', async () => {
    const root = await folder();
    await zarrStore(root);
    const detection = await detectIntake(root);
    expect(detection.format).toBe('umi');
    expect(detection.evidence).toContain('dataset.json');
    expect(detection.evidence).toContain('zarr arrays');
  });

  it('splits on episode_ends into two takes and names the clock and pixels it does not carry', async () => {
    const root = await folder();
    await zarrStore(root);
    const report = await convertIntake({ root, userData: path.join(root, 'profile') });

    expect(report.converted).toBe(true);
    expect(report.episodes).toHaveLength(2);
    expect(report.episodes[0]).toMatchObject({ frames: 3, task: 'pick the cup' });
    expect(report.frames).toBe(6);
    expect(report.fields.find((field) => field.field === 'observation.state')?.source).toBe(
      'data/robot0_eef_pos then data/robot0_eef_rot_axis_angle then data/robot0_gripper_width, concatenated in that order',
    );

    const holes = report.holes.map((hole) => hole.name);
    expect(holes).toContain('frame clock');
    expect(holes).toContain('camera frames');
    expect(report.holes.find((hole) => hole.name === 'camera frames')?.sentence).toContain('1 video file');

    const index = await readDatasetIndex(report.destination!);
    expect(index.episodes).toHaveLength(2);
    expect(index.episodes[1]?.length).toBe(3);
  });

  it('names a compressed array instead of decoding it as zeros', async () => {
    const root = await folder();
    await zarrStore(root);
    await writeArray(root, { name: 'data/robot0_eef_vel', shape: [FRAMES, 3], dtype: '<f4', values: [], compressor: { id: 'zstd' } });
    const report = await convertIntake({ root, userData: path.join(root, 'profile') });
    expect(report.converted).toBe(true);
    const hole = report.holes.find((entry) => entry.name === 'array data/robot0_eef_vel');
    expect(hole?.sentence).toContain('chunks compressed with zstd');
    expect(hole?.sentence).toContain('so its data is not in the corpus');
  });

  it('says the store is one episode when it carries no episode_ends', async () => {
    const root = await folder();
    await writeFile(path.join(root, 'dataset.json'), '{"task":"pick the cup"}\n', 'utf8');
    await writeArray(root, { name: 'data/robot0_eef_pos', shape: [4, 3], dtype: '<f4', values: Array.from({ length: 12 }, (_unused, index) => index / 10) });
    const report = await convertIntake({ root, userData: path.join(root, 'profile') });
    expect(report.converted).toBe(true);
    expect(report.episodes).toHaveLength(1);
    expect(report.holes.map((hole) => hole.name)).toContain('episode boundaries');
    expect(report.holes.map((hole) => hole.name)).toContain('action');
  });

  it('refuses a store whose arrays are none of the channels it maps', async () => {
    const root = await folder();
    await writeFile(path.join(root, 'dataset.json'), '{"task":"pick the cup"}\n', 'utf8');
    await writeArray(root, { name: 'data/something_else', shape: [4, 2], dtype: '<f4', values: [1, 2, 3, 4, 5, 6, 7, 8] });
    const report = await convertIntake({ root, userData: path.join(root, 'profile') });
    expect(report.converted).toBe(false);
    expect(report.refusal).toContain('none of them is an end-effector state channel');
  });
});
