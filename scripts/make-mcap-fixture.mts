/**
 * Writes fixtures/mcap/arm-takes: eight short ROS 2 recordings (JointState at 30 Hz, a
 * Float64MultiArray command, and since K31 a camera, sensor_msgs/CompressedImage PNG at 10 Hz),
 * six clean, one shaky, one that idles, for the Data screen's MCAP path. The camera is not filmed:
 * each frame draws the arm top-down from that moment's joint angles, so a shaky take shakes and an
 * idle take waits on screen as they do in the plot.
 *   node --experimental-strip-types scripts/make-mcap-fixture.mts
 */
import { open } from 'node:fs/promises';
import zlib from 'node:zlib';
import path from 'node:path';
import { McapWriter } from '@mcap/core';
import { FileHandleWritable } from '@mcap/nodejs';
import { parse } from '@foxglove/rosmsg';
import { MessageWriter } from '@foxglove/rosmsg2-serialization';

const JOINT_STATE = 'std_msgs/Header header\nstring[] name\nfloat64[] position\nfloat64[] velocity\nfloat64[] effort\n================================================================================\nMSG: std_msgs/Header\nbuiltin_interfaces/Time stamp\nstring frame_id\n================================================================================\nMSG: builtin_interfaces/Time\nint32 sec\nuint32 nanosec';
const MULTI_ARRAY = 'std_msgs/MultiArrayLayout layout\nfloat64[] data\n================================================================================\nMSG: std_msgs/MultiArrayLayout\nstd_msgs/MultiArrayDimension[] dim\nuint32 data_offset\n================================================================================\nMSG: std_msgs/MultiArrayDimension\nstring label\nuint32 size\nuint32 stride';

const COMPRESSED = 'std_msgs/Header header\nstring format\nuint8[] data\n================================================================================\nMSG: std_msgs/Header\nbuiltin_interfaces/Time stamp\nstring frame_id\n================================================================================\nMSG: builtin_interfaces/Time\nint32 sec\nuint32 nanosec';

/** A grey PNG, top-down: the base, the upper arm and forearm as thick strokes, the gripper as a dot. */
function armFrame(position: readonly number[]): Uint8Array {
  const width = 160;
  const height = 120;
  const pixels = new Uint8Array(width * height).fill(28);
  for (let y = 0; y < height; y += 8) for (let x = 0; x < width; x += 1) pixels[y * width + x] = 36;
  const dot = (cx: number, cy: number, r: number, value: number): void => {
    for (let y = Math.floor(cy - r); y <= cy + r; y += 1) {
      for (let x = Math.floor(cx - r); x <= cx + r; x += 1) {
        if (x >= 0 && y >= 0 && x < width && y < height && (x - cx) ** 2 + (y - cy) ** 2 <= r * r) pixels[y * width + x] = value;
      }
    }
  };
  const stroke = (x0: number, y0: number, x1: number, y1: number, r: number, value: number): void => {
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
    for (let i = 0; i <= steps; i += 1) dot(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, r, value);
  };
  const base = { x: 80, y: 100 };
  const shoulder = Math.atan2(position[0]!, position[1]!) - Math.PI / 2;
  const elbow = { x: base.x + 42 * Math.cos(shoulder), y: base.y + 42 * Math.sin(shoulder) };
  const fore = shoulder + position[2]! * 1.4;
  const wrist = { x: elbow.x + 34 * Math.cos(fore), y: elbow.y + 34 * Math.sin(fore) };
  dot(base.x, base.y, 9, 120);
  stroke(base.x, base.y, elbow.x, elbow.y, 4, 210);
  stroke(elbow.x, elbow.y, wrist.x, wrist.y, 3, 235);
  dot(wrist.x, wrist.y, 3 + (position[4]! - 0.01) * 60, 255);
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y += 1) raw.set(pixels.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body) >>> 0);
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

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
  const s3 = await writer.registerSchema({ name: 'sensor_msgs/msg/CompressedImage', encoding: 'ros2msg', data: new TextEncoder().encode(COMPRESSED) });
  const c3 = await writer.registerChannel({ topic: '/camera/image_raw/compressed', schemaId: s3, messageEncoding: 'cdr', metadata: new Map() });
  const w3 = new MessageWriter(parse(COMPRESSED, { ros2: true }));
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
    if (i % 3 === 0) {
      await writer.addMessage({ channelId: c3, sequence: i / 3, logTime: time, publishTime: time, data: w3.writeMessage({ header: { stamp: { sec: 0, nanosec: 0 }, frame_id: 'camera' }, format: 'png', data: armFrame(position) }) });
    }
  }
  await writer.end();
  await handle.close();
}
console.log(`wrote ${String(takes.length)} recordings to ${out}`);
