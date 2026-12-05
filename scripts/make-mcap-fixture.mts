/**
 * Writes fixtures/mcap/arm-takes: eight short ROS 2 recordings (JointState at 30 Hz and a
 * Float64MultiArray command), six clean, one shaky, one that idles, for the Data screen's MCAP path.
 *   node --experimental-strip-types scripts/make-mcap-fixture.mts
 */
import { open } from 'node:fs/promises';
import path from 'node:path';
import { McapWriter } from '@mcap/core';
import { FileHandleWritable } from '@mcap/nodejs';
import { parse } from '@foxglove/rosmsg';
import { MessageWriter } from '@foxglove/rosmsg2-serialization';

const JOINT_STATE = 'std_msgs/Header header\nstring[] name\nfloat64[] position\nfloat64[] velocity\nfloat64[] effort\n================================================================================\nMSG: std_msgs/Header\nbuiltin_interfaces/Time stamp\nstring frame_id\n================================================================================\nMSG: builtin_interfaces/Time\nint32 sec\nuint32 nanosec';
const MULTI_ARRAY = 'std_msgs/MultiArrayLayout layout\nfloat64[] data\n================================================================================\nMSG: std_msgs/MultiArrayLayout\nstd_msgs/MultiArrayDimension[] dim\nuint32 data_offset\n================================================================================\nMSG: std_msgs/MultiArrayDimension\nstring label\nuint32 size\nuint32 stride';

const out = path.resolve('fixtures/mcap/arm-takes');
const takes: [string, 'smooth' | 'shaky' | 'idle', number][] = [
  ['take-01', 'smooth', 0.8], ['take-02', 'smooth', 0.9], ['take-03', 'shaky', 1.0], ['take-04', 'smooth', 1.0],
  ['take-05', 'smooth', 1.1], ['take-06', 'idle', 1.0], ['take-07', 'smooth', 1.2], ['take-08', 'smooth', 0.95],
];
for (const [name, shape, speed] of takes) {
  const handle = await open(path.join(out, `${name}.mcap`), 'w');
  const writer = new McapWriter({ writable: new FileHandleWritable(handle) });
  await writer.start({ profile: 'ros2', library: 'kepler-fixture' });
  const s1 = await writer.registerSchema({ name: 'sensor_msgs/msg/JointState', encoding: 'ros2msg', data: new TextEncoder().encode(JOINT_STATE) });
  const s2 = await writer.registerSchema({ name: 'std_msgs/msg/Float64MultiArray', encoding: 'ros2msg', data: new TextEncoder().encode(MULTI_ARRAY) });
  const c1 = await writer.registerChannel({ topic: '/joint_states', schemaId: s1, messageEncoding: 'cdr', metadata: new Map() });
  const c2 = await writer.registerChannel({ topic: '/arm/command', schemaId: s2, messageEncoding: 'cdr', metadata: new Map() });
  const w1 = new MessageWriter(parse(JOINT_STATE, { ros2: true }));
  const w2 = new MessageWriter(parse(MULTI_ARRAY, { ros2: true }));
  for (let i = 0; i < 150; i += 1) {
    const t = i / 30;
    const progress = shape === 'idle' ? (i < 110 ? 0 : (i - 110) / 30) : (t / 5) ** 1.3 * speed;
    const wobble = shape === 'shaky' ? 0.06 * Math.sin(i * 2.7) : 0;
    const position = [Math.sin(progress) + wobble, Math.cos(progress) - wobble, progress * 0.5, 0.2 * Math.sin(progress * 2), 0.04 + 0.03 * Math.tanh((progress - 0.6) * 6)];
    const time = BigInt(1_765_000_000_000_000_000 + Math.round(t * 1e9));
    await writer.addMessage({ channelId: c1, sequence: i, logTime: time, publishTime: time, data: w1.writeMessage({ header: { stamp: { sec: 0, nanosec: 0 }, frame_id: '' }, name: ['shoulder', 'elbow', 'wrist_pitch', 'wrist_roll', 'gripper'], position, velocity: [], effort: [] }) });
    await writer.addMessage({ channelId: c2, sequence: i, logTime: time, publishTime: time, data: w2.writeMessage({ layout: { dim: [], data_offset: 0 }, data: position.map((value) => value + 0.01) }) });
  }
  await writer.end();
  await handle.close();
}
console.log(`wrote ${String(takes.length)} recordings to ${out}`);
