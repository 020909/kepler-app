// @vitest-environment node
/**
 * Stage-2 asset discovery: URDF, MJCF, Xacro/USD, LeRobot and rosbag2.
 *
 * The URDF becomes a shared Embodiment and a report row; the MJCF is read as XML for counts and
 * never compiled; Xacro and USD are executable-load unknowns; the MCAP is refused by name; the
 * LeRobot info is read through the existing reader; the rosbag metadata is read through the yaml
 * parser. A node_modules fixture proves the walk does not enter it.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discoverAssets } from '../src/main/discovery/assets.ts';

const URDF = ['<robot name="two-link">', '  <link name="base"/>', '  <link name="arm"/>', '  <joint name="shoulder" type="revolute">', '    <parent link="base"/>', '    <child link="arm"/>', '    <origin xyz="0 0 0" rpy="0 0 0"/>', '    <axis xyz="0 0 1"/>', '    <limit lower="-1" upper="1"/>', '  </joint>', '</robot>', ''].join('\n');
const MJCF = '<mujoco model="desk"><worldbody><body name="arm"><joint name="shoulder" type="hinge"/></body></worldbody></mujoco>\n';
const INFO = JSON.stringify({
  codebase_version: 'v3.0',
  robot_type: 'so101',
  total_episodes: 2,
  total_frames: 20,
  total_tasks: 1,
  chunks_size: 1000,
  fps: 10,
  data_path: 'data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet',
  video_path: null,
  features: {},
  splits: {},
});

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kepler-assets-'));
  await mkdir(path.join(root, 'data', 'meta'), { recursive: true });
  await mkdir(path.join(root, 'bag'), { recursive: true });
  await mkdir(path.join(root, 'node_modules', 'hidden'), { recursive: true });
  const files: readonly [string, string][] = [
    ['robot.urdf', URDF],
    ['scene.mjcf', MJCF],
    ['robot.xacro', '<robot name="x"/>\n'],
    ['model.usda', '#usda 1.0\n'],
    ['raw.mcap', 'not an mcap, just the name'],
    ['data/meta/info.json', INFO],
    ['bag/metadata.yaml', 'rosbag2_bagfile_information:\n  message_count: 12\n'],
    ['node_modules/hidden/robot.urdf', URDF],
  ];
  for (const [name, text] of files) await writeFile(path.join(root, name), text, 'utf8');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('stage-2 asset discovery', () => {
  it('parses a URDF into a report row and a shared embodiment with a source line', async () => {
    const discovery = await discoverAssets({ root });
    const robot = discovery.report.robots[0];
    expect(robot?.name.value).toBe('two-link');
    expect(robot?.source.value).toBe('robot.urdf');
    expect(robot?.links.value).toBe(2);
    expect(robot?.joints.value).toBe(1);
    const urdf = discovery.embodiments.find((entry) => entry.provenance.file === 'robot.urdf');
    expect(urdf?.id).toBe('two-link');
    expect(urdf?.joints[0]?.provenance).toMatchObject({ source: 'parsed', file: 'robot.urdf' });
    expect(urdf?.joints[0]?.provenance).toHaveProperty('line');
    // The MJCF beside it is an embodiment too, so the physical checks read both formats.
    expect(discovery.embodiments.some((entry) => entry.provenance.file === 'scene.mjcf')).toBe(true);
    expect(discovery.report.robots.some((entry) => entry.source.value?.includes('node_modules'))).toBe(false);
  });

  it('reads an MJCF as XML, without compiling it, and names the simulator it implies', async () => {
    const discovery = await discoverAssets({ root });
    const world = discovery.report.worlds.find((entry) => entry.id === 'world:scene.mjcf');
    expect(world?.format.value).toBe('mjcf');
    expect(world?.path.value).toBe('scene.mjcf');
    expect(world?.reason).toContain('1 bodies');
    expect(world?.reason).toContain('1 joints');
    const simulator = discovery.report.simulators.find((entry) => entry.id === 'simulator:mujoco');
    expect(simulator?.engine.value).toBe('mujoco');
    expect(simulator?.version.status).toBe('unknown');
  });

  it('reports Xacro, USD and MCAP as things this walk cannot load', async () => {
    const discovery = await discoverAssets({ root });
    const xacro = discovery.report.unknowns.find((entry) => entry.path === 'robot.xacro');
    const usd = discovery.report.unknowns.find((entry) => entry.path === 'model.usda');
    const mcap = discovery.report.unknowns.find((entry) => entry.path === 'raw.mcap');
    expect(xacro?.needed).toBe('executable-load');
    expect(usd?.needed).toBe('executable-load');
    expect(mcap?.needed).toBe('adapter');
    expect(discovery.report.unknowns.every((entry) => entry.evidence.length === 1)).toBe(true);
  });

  it('reads the LeRobot info and the rosbag metadata through the existing readers', async () => {
    const discovery = await discoverAssets({ root });
    const lerobot = discovery.report.datasets.find((entry) => entry.format.value === 'lerobot');
    const bag = discovery.report.datasets.find((entry) => entry.format.value === 'rosbag2');
    expect(lerobot?.episodes.value).toBe(2);
    expect(lerobot?.fps.value).toBe(10);
    expect(lerobot?.id).toBe('dataset:data');
    expect(bag?.id).toBe('dataset:bag');
    expect(bag?.episodes.status).toBe('unknown');
    expect(discovery.report.bounds.filesScanned).toBeGreaterThanOrEqual(7);
    expect(discovery.report.bounds.bytesRead).toBeGreaterThan(0);
  });
});
