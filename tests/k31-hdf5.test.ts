/**
 * K31: robot-learning datasets in HDF5, the three common layouts, written here with the same
 * library the reader uses: robomimic/LIBERO (data/demo_N), ALOHA (one file per episode) and DROID.
 */
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import h5wasm from 'h5wasm/node';
import { beforeAll, describe, expect, it } from 'vitest';
import { hdf5DatasetIndex, hdf5Quality, readHdf5Dataset } from '../src/main/data/hdf5.ts';
import { openDataset } from '../src/main/ipc/helpers.ts';

type Shape = 'smooth' | 'shaky' | 'idle';
const SHAPES: [Shape, number][] = [['smooth', 0.8], ['smooth', 0.9], ['smooth', 1.0], ['smooth', 1.15], ['shaky', 1.0], ['idle', 1.0]];

function trajectory(shape: Shape, speed: number, frames: number, joints: number): Float64Array {
  const out = new Float64Array(frames * joints);
  for (let i = 0; i < frames; i += 1) {
    const progress = shape === 'idle' ? (i < frames * 0.8 ? 0 : (i - frames * 0.8) / (frames * 0.2)) : (i / frames) ** 1.3 * 2 * speed;
    for (let j = 0; j < joints; j += 1) {
      const wobble = shape === 'shaky' ? 0.06 * Math.sin(i * 2.7 + j) : 0;
      out[i * joints + j] = Math.sin(progress + j * 0.4) + wobble;
    }
  }
  return out;
}

beforeAll(async () => {
  await h5wasm.ready;
});

describe('HDF5 datasets', () => {
  it('reads robomimic / LIBERO: one file of demos, joint positions and actions, 20 Hz assumed', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-h5-'));
    const file = new h5wasm.File(path.join(folder, 'lift.hdf5'), 'w');
    const data = file.create_group('data');
    SHAPES.forEach(([shape, speed], index) => {
      const demo = data.create_group(`demo_${index}`);
      const obs = demo.create_group('obs');
      obs.create_dataset({ name: 'robot0_eef_pos', data: trajectory(shape, speed, 100, 3), shape: [100, 3] });
      obs.create_dataset({ name: 'robot0_joint_pos', data: trajectory(shape, speed, 100, 7), shape: [100, 7] });
      demo.create_dataset({ name: 'actions', data: trajectory(shape, speed, 100, 7), shape: [100, 7] });
    });
    file.close();
    const recording = await readHdf5Dataset(folder);
    expect(recording.episodes.map((episode) => episode.name)).toEqual(['lift.hdf5#demo_0', 'lift.hdf5#demo_1', 'lift.hdf5#demo_2', 'lift.hdf5#demo_3', 'lift.hdf5#demo_4', 'lift.hdf5#demo_5']);
    expect(recording.source).toBe('state obs/robot0_joint_pos, action actions');
    expect(recording.episodes[0]!.states[0]).toHaveLength(7);
    expect(recording.fps).toBe(20);
    expect(recording.assumedFps).toMatch(/robomimic's usual 20 Hz was assumed/);
    const quality = await hdf5Quality(folder);
    const flags = new Map(quality.episodes.map((episode) => [episode.episode, episode.flags.map((flag) => flag.code)]));
    for (const clean of [0, 1, 2, 3]) expect(flags.get(clean)).toEqual([]);
    expect(flags.get(4)!.length).toBeGreaterThan(0);
    expect(flags.get(5)).toContain('idle');
  });

  it('reads ALOHA: one file per episode, observations/qpos and action, with the rate the file states', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-h5-'));
    for (let index = 0; index < 3; index += 1) {
      const file = new h5wasm.File(path.join(folder, `episode_${String(index)}.hdf5`), 'w');
      file.create_attribute('fps', 50);
      const observations = file.create_group('observations');
      observations.create_dataset({ name: 'qpos', data: trajectory('smooth', 1 + index / 10, 200, 14), shape: [200, 14] });
      file.create_dataset({ name: 'action', data: trajectory('smooth', 1 + index / 10, 200, 14), shape: [200, 14] });
      file.close();
    }
    const recording = await readHdf5Dataset(folder);
    expect(recording.episodes.map((episode) => episode.name)).toEqual(['episode_0', 'episode_1', 'episode_2']);
    expect(recording.source).toBe('state observations/qpos, action action');
    expect([recording.fps, recording.assumedFps]).toEqual([50, null]);
    const index = await hdf5DatasetIndex(folder);
    expect(index.info.codebaseVersion).toBe('hdf5');
    expect(index.info.totalFrames).toBe(600);
    expect((await openDataset(folder)).episodes).toHaveLength(3);
  });

  it('reads DROID: robot_state joint positions and an action group, per-episode folders', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-h5-'));
    for (const name of ['traj-a', 'traj-b']) {
      mkdirSync(path.join(folder, name));
      const file = new h5wasm.File(path.join(folder, name, 'trajectory.h5'), 'w');
      const state = file.create_group('observation').create_group('robot_state');
      state.create_dataset({ name: 'joint_positions', data: trajectory('smooth', 1, 90, 7), shape: [90, 7] });
      const action = file.create_group('action');
      action.create_dataset({ name: 'cartesian_position', data: trajectory('smooth', 1, 90, 6), shape: [90, 6] });
      action.create_dataset({ name: 'joint_position', data: trajectory('smooth', 1, 90, 7), shape: [90, 7] });
      file.close();
    }
    const recording = await readHdf5Dataset(folder);
    expect(recording.episodes).toHaveLength(2);
    expect(recording.source).toBe('state observation/robot_state/joint_positions, action action/joint_position');
    expect(recording.fps).toBe(15);
  });

  it('ranks the motion itself when there is no action, and says so', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-h5-'));
    const file = new h5wasm.File(path.join(folder, 'states-only.hdf5'), 'w');
    file.create_group('observations').create_dataset({ name: 'qpos', data: trajectory('smooth', 1, 120, 6), shape: [120, 6] });
    file.close();
    const quality = await hdf5Quality(folder);
    expect(quality.sentence).toMatch(/1 had no action data, so their recorded motion was ranked instead/);
  });
});
