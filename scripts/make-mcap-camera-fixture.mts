/**
 * Writes fixtures/mcap/camera/take-cam.mcap: a 4-second ROS 2 recording with /joint_states at 30 Hz
 * and a camera, /camera/color/image_raw/compressed (sensor_msgs/CompressedImage, PNG) at 10 Hz,
 * whose frame i draws a bar i pixels wide, so a test can tell which frame came back.
 *   node --experimental-strip-types scripts/make-mcap-camera-fixture.mts
 */
import { mkdir, open } from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { McapWriter } from '@mcap/core';
import { FileHandleWritable } from '@mcap/nodejs';
import { parse } from '@foxglove/rosmsg';
import { MessageWriter } from '@foxglove/rosmsg2-serialization';

const JOINT_STATE = 'std_msgs/Header header\nstring[] name\nfloat64[] position\nfloat64[] velocity\nfloat64[] effort\n================================================================================\nMSG: std_msgs/Header\nbuiltin_interfaces/Time stamp\nstring frame_id\n================================================================================\nMSG: builtin_interfaces/Time\nint32 sec\nuint32 nanosec';
const COMPRESSED = 'std_msgs/Header header\nstring format\nuint8[] data\n================================================================================\nMSG: std_msgs/Header\nbuiltin_interfaces/Time stamp\nstring frame_id\n================================================================================\nMSG: builtin_interfaces/Time\nint32 sec\nuint32 nanosec';

/** A grey PNG, 64 by 48, with a white bar `bar` pixels wide: the smallest honest PNG encoder. */
function png(bar: number): Uint8Array {
  const width = 64;
  const height = 48;
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width + 1)] = 0;
    for (let x = 0; x < width; x += 1) raw[y * (width + 1) + 1 + x] = x < bar ? 255 : 60;
  }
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
  header[9] = 0;
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

const out = path.resolve('fixtures/mcap/camera');
await mkdir(out, { recursive: true });
const handle = await open(path.join(out, 'take-cam.mcap'), 'w');
const writer = new McapWriter({ writable: new FileHandleWritable(handle) });
await writer.start({ profile: 'ros2', library: 'kepler-fixture' });
const s1 = await writer.registerSchema({ name: 'sensor_msgs/msg/JointState', encoding: 'ros2msg', data: new TextEncoder().encode(JOINT_STATE) });
const s2 = await writer.registerSchema({ name: 'sensor_msgs/msg/CompressedImage', encoding: 'ros2msg', data: new TextEncoder().encode(COMPRESSED) });
const joints = await writer.registerChannel({ topic: '/joint_states', schemaId: s1, messageEncoding: 'cdr', metadata: new Map() });
const camera = await writer.registerChannel({ topic: '/camera/color/image_raw/compressed', schemaId: s2, messageEncoding: 'cdr', metadata: new Map() });
const w1 = new MessageWriter(parse(JOINT_STATE, { ros2: true }));
const w2 = new MessageWriter(parse(COMPRESSED, { ros2: true }));
const base = 1_765_000_000_000_000_000n;
for (let i = 0; i < 120; i += 1) {
  const time = base + BigInt(Math.round((i / 30) * 1e9));
  await writer.addMessage({ channelId: joints, sequence: i, logTime: time, publishTime: time, data: w1.writeMessage({ header: { stamp: { sec: 0, nanosec: 0 }, frame_id: '' }, name: ['a', 'b'], position: [Math.sin(i / 20), Math.cos(i / 20)], velocity: [], effort: [] }) });
  if (i % 3 === 0) {
    const frame = i / 3;
    await writer.addMessage({ channelId: camera, sequence: frame, logTime: time, publishTime: time, data: w2.writeMessage({ header: { stamp: { sec: 0, nanosec: 0 }, frame_id: 'camera' }, format: 'png', data: png(frame) }) });
  }
}
await writer.end();
console.log('wrote', path.join(out, 'take-cam.mcap'));
