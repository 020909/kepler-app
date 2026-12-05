/**
 * K31: ROS 2 recordings in MCAP, read as a dataset. The files are written here with the MCAP and
 * ROS 2 libraries the reader uses, so the bytes are what `ros2 bag record -s mcap` produces in kind:
 * a sensor_msgs/msg/JointState stream and a std_msgs/msg/Float64MultiArray command stream, CDR.
 */
import { mkdtempSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { McapWriter } from '@mcap/core';
import { FileHandleWritable } from '@mcap/nodejs';
import { parse } from '@foxglove/rosmsg';
import { MessageWriter } from '@foxglove/rosmsg2-serialization';
import { describe, expect, it } from 'vitest';
import { chooseTopics, mcapDatasetIndex, mcapFiles, mcapQuality, readMcapEpisode } from '../src/main/data/mcap.ts';
import { openDataset } from '../src/main/ipc/helpers.ts';

const JOINT_STATE = `std_msgs/Header header
string[] name
float64[] position
float64[] velocity
float64[] effort
================================================================================
MSG: std_msgs/Header
builtin_interfaces/Time stamp
string frame_id
================================================================================
MSG: builtin_interfaces/Time
int32 sec
uint32 nanosec`;

const MULTI_ARRAY = `std_msgs/MultiArrayLayout layout
float64[] data
================================================================================
MSG: std_msgs/MultiArrayLayout
std_msgs/MultiArrayDimension[] dim
uint32 data_offset
================================================================================
MSG: std_msgs/MultiArrayDimension
string label
uint32 size
uint32 stride`;

type Shape = 'smooth' | 'shaky' | 'idle';

async function record(file: string, shape: Shape, withCommand = true, speed = 1): Promise<void> {
  const handle = await open(file, 'w');
  const writer = new McapWriter({ writable: new FileHandleWritable(handle) });
  await writer.start({ profile: 'ros2', library: 'kepler-test' });
  const stateSchema = await writer.registerSchema({ name: 'sensor_msgs/msg/JointState', encoding: 'ros2msg', data: new TextEncoder().encode(JOINT_STATE) });
  const commandSchema = await writer.registerSchema({ name: 'std_msgs/msg/Float64MultiArray', encoding: 'ros2msg', data: new TextEncoder().encode(MULTI_ARRAY) });
  const stateChannel = await writer.registerChannel({ topic: '/joint_states', schemaId: stateSchema, messageEncoding: 'cdr', metadata: new Map() });
  const commandChannel = await writer.registerChannel({ topic: '/arm/command', schemaId: commandSchema, messageEncoding: 'cdr', metadata: new Map() });
  const stateWriter = new MessageWriter(parse(JOINT_STATE, { ros2: true }));
  const commandWriter = new MessageWriter(parse(MULTI_ARRAY, { ros2: true }));
  const rate = 30;
  for (let i = 0; i < 120; i += 1) {
    const t = i / rate;
    const progress = shape === 'idle' ? (i < 100 ? 0 : (i - 100) / 20) : ((t / 4) ** 1.3) * speed;
    const wobble = shape === 'shaky' ? 0.08 * Math.sin(i * 2.7) : 0;
    const position = [Math.sin(progress) + wobble, Math.cos(progress) - wobble, progress * 0.5];
    const time = BigInt(1_700_000_000_000_000_000 + Math.round(t * 1e9));
    const sec = Math.floor(Number(time / 1_000_000_000n));
    await writer.addMessage({
      channelId: stateChannel,
      sequence: i,
      logTime: time,
      publishTime: time,
      data: stateWriter.writeMessage({ header: { stamp: { sec, nanosec: 0 }, frame_id: '' }, name: ['j1', 'j2', 'j3'], position, velocity: [], effort: [] }),
    });
    if (withCommand) {
      await writer.addMessage({
        channelId: commandChannel,
        sequence: i,
        logTime: time,
        publishTime: time,
        data: commandWriter.writeMessage({ layout: { dim: [], data_offset: 0 }, data: position.map((value) => value + 0.01) }),
      });
    }
  }
  await writer.end();
  await handle.close();
}

describe('MCAP recordings as a dataset', () => {
  it('picks the joint state and the command topic, and reads them as signals', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-mcap-'));
    await record(path.join(folder, 'take-01.mcap'), 'smooth');
    const episode = await readMcapEpisode(path.join(folder, 'take-01.mcap'));
    expect([episode.stateTopic, episode.actionTopic]).toEqual(['/joint_states', '/arm/command']);
    expect(episode.timestamps).toHaveLength(120);
    expect(episode.states[0]).toHaveLength(3);
    expect(episode.actions[5]![0]).toBeCloseTo(episode.states[5]![0]! + 0.01, 9);
    expect(Math.round(episode.rateHz)).toBe(30);
    expect(chooseTopics([{ topic: '/tf', schema: 'tf2_msgs/msg/TFMessage', encoding: 'cdr', messages: 1 }])).toEqual({ state: null, action: null });
  });

  it('opens a folder of recordings in the shape the Data screen reads, one episode per file', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-mcap-'));
    for (const [name, shape] of [['a-smooth', 'smooth'], ['b-shaky', 'shaky'], ['c-idle', 'idle']] as const) await record(path.join(folder, `${name}.mcap`), shape);
    expect((await mcapFiles(folder)).map((file) => path.basename(file))).toEqual(['a-smooth.mcap', 'b-shaky.mcap', 'c-idle.mcap']);
    const index = await mcapDatasetIndex(folder);
    expect(index.info.totalEpisodes).toBe(3);
    expect(index.info.fps).toBe(30);
    expect(index.episodes.map((episode) => episode.tasks[0])).toEqual(['a-smooth', 'b-shaky', 'c-idle']);
    expect(index.episodes[1]!.datasetFrom).toBe(120);
    /** Opening the folder in Data goes the same way. */
    expect((await openDataset(folder)).info.codebaseVersion).toBe('mcap');
  });

  it('ranks recordings with the same quality checks, worst first', async () => {
    /** Smoothness is judged against the rest of the dataset, which needs at least five recordings. */
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-mcap-'));
    /** Real takes differ a little in pace, so the smooth ones are not identical copies. */
    const takes = [['a', 'smooth', 0.8], ['b', 'smooth', 0.9], ['c', 'smooth', 1.0], ['d', 'smooth', 1.15], ['e', 'shaky', 1.0], ['f', 'idle', 1.0]] as const;
    for (const [name, shape, speed] of takes) await record(path.join(folder, `${name}.mcap`), shape, true, speed);
    const quality = await mcapQuality(folder);
    expect(quality.episodes).toHaveLength(6);
    const byEpisode = new Map(quality.episodes.map((episode) => [episode.episode, episode.flags.map((flag) => flag.code)]));
    for (const smooth of [0, 1, 2, 3]) expect(byEpisode.get(smooth)).toEqual([]);
    expect(byEpisode.get(4)!.length).toBeGreaterThan(0);
    expect(byEpisode.get(5)).toContain('idle');
    expect(quality.episodes.slice(0, 2).map((episode) => episode.episode).sort()).toEqual([4, 5]);
    expect(quality.sentence).toMatch(/state \/joint_states, action \/arm\/command/);
  });

  it('ranks the recorded motion when there is no command topic, and says so', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'kepler-mcap-'));
    await record(path.join(folder, 'only-state.mcap'), 'smooth', false);
    const quality = await mcapQuality(folder);
    expect(quality.sentence).toMatch(/1 had no command topic, so their recorded motion was ranked instead/);
  });
});
