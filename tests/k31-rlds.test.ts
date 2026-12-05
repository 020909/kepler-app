/**
 * K31: RLDS / Open X-Embodiment, read without TensorFlow. The shards are written here byte for
 * byte as TFDS writes them: TFRecord framing with masked CRC32C around tf.train.Example protos.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { crc32c, maskedCrc, parseExample, readRldsDataset, rldsDatasetIndex, rldsFrameAt, rldsQuality, tfrecords } from '../src/main/data/rlds.ts';
import { encodePng } from '../src/main/data/png.ts';
import { openDataset } from '../src/main/ipc/helpers.ts';

// A minimal protobuf writer for tf.train.Example ---------------------------------------------------
const varint = (value: number): number[] => {
  const out: number[] = [];
  let v = value;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return out;
};
const field = (number: number, bytes: number[]): number[] => [...varint((number << 3) | 2), ...varint(bytes.length), ...bytes];
const floatList = (values: readonly number[]): number[] => {
  const packed = new Uint8Array(values.length * 4);
  const view = new DataView(packed.buffer);
  values.forEach((value, i) => view.setFloat32(i * 4, value, true));
  return field(2, field(1, [...packed]));
};
const intList = (values: readonly number[]): number[] => field(3, field(1, values.flatMap(varint)));
const bytesList = (values: readonly Uint8Array[]): number[] => field(1, values.flatMap((value) => field(1, [...value])));
function example(features: Record<string, number[]>): Uint8Array {
  const map = Object.entries(features).flatMap(([key, feature]) => field(1, [...field(1, [...new TextEncoder().encode(key)]), ...field(2, feature)]));
  return new Uint8Array(field(1, map));
}
function shard(records: readonly Uint8Array[]): Uint8Array {
  const parts: number[] = [];
  for (const record of records) {
    const header = new Uint8Array(8);
    new DataView(header.buffer).setBigUint64(0, BigInt(record.length), true);
    const crc = (bytes: Uint8Array): number[] => {
      const out = new Uint8Array(4);
      new DataView(out.buffer).setUint32(0, maskedCrc(bytes), true);
      return [...out];
    };
    parts.push(...header, ...crc(header), ...record, ...crc(record));
  }
  return new Uint8Array(parts);
}

type Shape = 'smooth' | 'shaky' | 'idle';
function episode(shape: Shape, speed: number, steps = 60): Uint8Array {
  const state: number[] = [];
  const world: number[] = [];
  const gripper: number[] = [];
  for (let i = 0; i < steps; i += 1) {
    const progress = shape === 'idle' ? (i < steps * 0.8 ? 0 : (i - steps * 0.8) / (steps * 0.2)) : (i / steps) ** 1.3 * 2 * speed;
    const wobble = shape === 'shaky' ? 0.06 * Math.sin(i * 2.7) : 0;
    const joints = [0, 1, 2, 3, 4, 5, 6].map((j) => Math.sin(progress + j * 0.4) + wobble);
    state.push(...joints);
    world.push(joints[0]!, joints[1]!, joints[2]!);
    gripper.push(Math.tanh((progress - 1) * 4));
  }
  return example({
    'steps/is_first': intList(Array.from({ length: steps }, (_, i) => (i === 0 ? 1 : 0))),
    'steps/observation/image': bytesList([new Uint8Array([1, 2, 3])]),
    'steps/observation/state': floatList(state),
    'steps/action/gripper_closedness_action': floatList(gripper),
    'steps/action/world_vector': floatList(world),
  });
}

describe('RLDS / Open X-Embodiment', () => {
  it('checks TFRecord framing with CRC32C and refuses a corrupt record', () => {
    expect(crc32c(new TextEncoder().encode('123456789'))).toBe(0xe3069283);
    const bytes = shard([new Uint8Array([1, 2, 3])]);
    expect([...tfrecords(bytes)]).toHaveLength(1);
    bytes[13] ^= 0xff;
    expect(() => [...tfrecords(bytes, 'x.tfrecord')]).toThrow(/record 0 is corrupt/);
  });

  it('decodes a tf.train.Example: floats, int64s and bytes', () => {
    const features = parseExample(example({ a: floatList([1.5, -2]), b: intList([3, 0]), c: bytesList([new Uint8Array([9])]) }));
    expect(features.get('a')?.floats).toEqual([1.5, -2]);
    expect(features.get('b')?.ints).toEqual([3, 0]);
    expect(features.get('c')?.bytes?.[0]).toEqual(new Uint8Array([9]));
  });

  it('reads a TFDS folder as episodes, joins split actions, ranks them, and opens in Data', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-rlds-'));
    const version = path.join(root, 'fractal', '0.1.0');
    mkdirSync(version, { recursive: true });
    writeFileSync(path.join(version, 'dataset_info.json'), JSON.stringify({ name: 'fractal' }));
    const takes: [Shape, number][] = [['smooth', 0.8], ['smooth', 0.9], ['smooth', 1.0], ['smooth', 1.15], ['shaky', 1.0], ['idle', 1.0]];
    writeFileSync(path.join(version, 'fractal-train.tfrecord-00000-of-00002'), shard(takes.slice(0, 3).map(([shape, speed]) => episode(shape, speed))));
    writeFileSync(path.join(version, 'fractal-train.tfrecord-00001-of-00002'), shard(takes.slice(3).map(([shape, speed]) => episode(shape, speed))));
    const recording = await readRldsDataset(root);
    expect(recording.episodes).toHaveLength(6);
    expect(recording.source).toBe('state steps/observation/state, action steps/action/gripper_closedness_action + steps/action/world_vector');
    expect(recording.episodes[0]!.actions[0]).toHaveLength(4);
    expect(recording.episodes[0]!.states[0]).toHaveLength(7);
    expect([recording.fps, recording.assumedFps]).toEqual([10, "RLDS carries no frame rate, so Open X-Embodiment's common 10 Hz was assumed."]);
    const quality = await rldsQuality(root);
    const flags = new Map(quality.episodes.map((entry) => [entry.episode, entry.flags.map((flag) => flag.code)]));
    for (const clean of [0, 1, 2, 3]) expect(flags.get(clean)).toEqual([]);
    expect(flags.get(4)!.length).toBeGreaterThan(0);
    expect(flags.get(5)).toContain('idle');
    expect((await rldsDatasetIndex(root)).info.codebaseVersion).toBe('rlds');
    expect((await openDataset(root)).episodes).toHaveLength(6);
  });

  it("shows each step's camera image as stored, at the episode's time", async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-rlds-camera-'));
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, 'dataset_info.json'), JSON.stringify({ name: 'cams', fps: 5 }));
    /** Frame f of an episode is a 4x2 grey PNG whose first pixel is f * 10. */
    const take = (steps: number): Uint8Array => {
      const frames = Array.from({ length: steps }, (_, f) => encodePng(4, 2, 1, new Uint8Array(8).fill(0).map((_, i) => (i === 0 ? f * 10 : 0))));
      return example({
        'steps/is_first': intList(Array.from({ length: steps }, (_, i) => (i === 0 ? 1 : 0))),
        'steps/observation/image': bytesList(frames),
        'steps/observation/wrist_image': bytesList(frames),
        'steps/observation/state': floatList(Array.from({ length: steps * 2 }, (_, i) => Math.sin(i))),
        'steps/action': floatList(Array.from({ length: steps * 2 }, (_, i) => Math.cos(i))),
      });
    };
    writeFileSync(path.join(root, 'cams-train.tfrecord-00000-of-00001'), shard([take(10), take(20)]));
    const frame = (await rldsFrameAt(root, 1, 1.2))!;
    expect(frame.cameras).toEqual(['steps/observation/image', 'steps/observation/wrist_image']);
    expect(frame.topic).toBe('steps/observation/image');
    expect(frame.mime).toBe('image/png');
    expect(frame.at).toBe(1.2);
    /** Step 6 at 5 Hz: the PNG is returned byte for byte as stored. */
    expect(Buffer.from(frame.bytes).equals(Buffer.from(encodePng(4, 2, 1, new Uint8Array(8).map((_, i) => (i === 0 ? 60 : 0)))))).toBe(true);
    expect((await rldsFrameAt(root, 0, 99))!.at).toBe(1.8);
    expect((await rldsFrameAt(root, 0, 0, 'steps/observation/wrist_image'))!.topic).toBe('steps/observation/wrist_image');
    expect(await rldsFrameAt(root, 5, 0)).toBeNull();
  });

  it('reads a shard up to a damaged record instead of failing the dataset', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-rlds-damaged-'));
    writeFileSync(path.join(root, 'dataset_info.json'), JSON.stringify({ name: 'x' }));
    const whole = shard([episode('smooth', 1), episode('smooth', 0.9), episode('idle', 1)]);
    /** Cut inside the third record: what a copy interrupted half way leaves. */
    writeFileSync(path.join(root, 'x-train.tfrecord-00000-of-00001'), whole.subarray(0, whole.length - 200));
    const recording = await readRldsDataset(root);
    expect(recording.episodes).toHaveLength(2);
    expect(recording.source).toMatch(/1 shard read up to a damaged record/);
  });
});
