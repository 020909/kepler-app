// @vitest-environment node
/**
 * The rosbag2 rung, against a real sqlite3 container this test builds.
 *
 * The fixture is the container rosbag2 writes, not a JSON stand-in: two tables, CDR payloads, and a
 * `metadata.yaml` that names the one container. The conversion then has to produce a take table the
 * existing reader and the existing audit both read, so the assertions are on `readDatasetIndex` and
 * `auditDataset` rather than on the converter's own idea of what it wrote.
 */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { detectIntake } from '../src/main/intake/detect.ts';
import { convertIntake } from '../src/main/intake/index.ts';
import { readDatasetIndex } from '../src/main/lerobot/index.ts';
import { auditDataset } from '../src/main/audit/index.ts';

/** A CDR body writer, with the alignment rules the decoder reads back. */
class CdrWriter {
  private readonly buffer = Buffer.alloc(64 * 1024);
  private offset = 4;

  constructor() {
    this.buffer[0] = 0x00;
    this.buffer[1] = 0x01;
  }

  private align(width: number): void {
    const remainder = this.offset % width;
    if (remainder !== 0) this.offset += width - remainder;
  }

  i32(value: number): this {
    this.align(4);
    this.buffer.writeInt32LE(value, this.offset);
    this.offset += 4;
    return this;
  }

  u32(value: number): this {
    this.align(4);
    this.buffer.writeUInt32LE(value, this.offset);
    this.offset += 4;
    return this;
  }

  text(value: string): this {
    const bytes = Buffer.from(`${value}\0`, 'utf8');
    this.u32(bytes.length);
    bytes.copy(this.buffer, this.offset);
    this.offset += bytes.length;
    return this;
  }

  doubles(values: readonly number[]): this {
    this.u32(values.length);
    this.align(8);
    for (const value of values) {
      this.buffer.writeDoubleLE(value, this.offset);
      this.offset += 8;
    }
    return this;
  }

  bytes(): Buffer {
    return Buffer.from(this.buffer.subarray(0, this.offset));
  }
}

function jointState(seconds: number, positions: readonly number[], names: readonly string[]): Buffer {
  const writer = new CdrWriter().i32(Math.floor(seconds)).u32(Math.round((seconds % 1) * 1e9)).text('base');
  writer.u32(names.length);
  for (const name of names) writer.text(name);
  return writer.doubles(positions).bytes();
}

function textMessage(value: string): Buffer {
  return new CdrWriter().text(value).bytes();
}

interface Topic {
  readonly name: string;
  readonly type: string;
  readonly messages: { readonly stamp: number; readonly data: Buffer }[];
}

interface BagOptions {
  readonly topics: readonly Topic[];
  readonly container?: string;
}

/** The container and the YAML rosbag2 writes beside it. */
async function writeRosbag2(root: string, options: BagOptions): Promise<void> {
  await mkdir(root, { recursive: true });
  const container = options.container ?? 'bag_0.db3';
  const db = new Database(path.join(root, container));
  db.exec(
    'CREATE TABLE topics (id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, serialization_format TEXT NOT NULL, offered_qos_profiles TEXT NOT NULL)',
  );
  db.exec('CREATE TABLE messages (id INTEGER PRIMARY KEY, topic_id INTEGER NOT NULL, timestamp INTEGER NOT NULL, data BLOB NOT NULL)');
  const insertTopic = db.prepare('INSERT INTO topics (id, name, type, serialization_format, offered_qos_profiles) VALUES (?, ?, ?, ?, ?)');
  const insertMessage = db.prepare('INSERT INTO messages (topic_id, timestamp, data) VALUES (?, ?, ?)');
  const declared: string[] = [];
  options.topics.forEach((topic, index) => {
    insertTopic.run(index + 1, topic.name, topic.type, 'cdr', '');
    for (const message of topic.messages) insertMessage.run(index + 1, Math.round(message.stamp * 1e9), message.data);
    declared.push(
      `    - topic_metadata:\n        name: ${topic.name}\n        type: ${topic.type}\n        serialization_format: cdr\n        offered_qos_profiles: ""\n      message_count: ${topic.messages.length}`,
    );
  });
  db.close();
  const total = options.topics.reduce((sum, topic) => sum + topic.messages.length, 0);
  await writeFile(
    path.join(root, 'metadata.yaml'),
    `rosbag2_bagfile_information:
  version: 5
  storage_identifier: sqlite3
  relative_file_paths:
    - ${container}
  message_count: ${total}
  topics_with_message_count:
${declared.join('\n')}
  compression_format: ""
  compression_mode: ""
`,
    'utf8',
  );
}

const JOINTS = ['shoulder', 'elbow', 'wrist', 'gripper'];

function walk(count: number, rate: number, offset = 0): { stamp: number; positions: number[] }[] {
  const frames = [];
  for (let index = 0; index < count; index += 1) {
    const stamp = offset + index / rate;
    frames.push({ stamp, positions: [Math.sin(index / 10), Math.cos(index / 10), index / 100, index / 50] });
  }
  return frames;
}

let workspace: string;

async function folder(): Promise<string> {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-intake-bag-'));
  return workspace;
}

afterEach(async () => {
  if (workspace !== undefined) await rm(workspace, { recursive: true, force: true });
});

describe('the rosbag2 rung', () => {
  it('decides a sqlite3 directory is rosbag2 from its metadata and its container', async () => {
    const root = await folder();
    await writeRosbag2(root, {
      topics: [
        { name: '/joint_states', type: 'sensor_msgs/msg/JointState', messages: walk(3, 10).map((frame) => ({ stamp: frame.stamp, data: jointState(frame.stamp, frame.positions, JOINTS) })) },
      ],
    });
    const detection = await detectIntake(root);
    expect(detection.format).toBe('rosbag2');
    expect(detection.evidence).toBe('metadata.yaml and 1 sqlite3 container (bag_0.db3)');
    expect(detection.refusal).toBeNull();
  });

  it('converts the states, names the action and task it could not carry, and lands where the audit reads', async () => {
    const root = await folder();
    const frames = walk(40, 10);
    await writeRosbag2(root, {
      topics: [
        {
          name: '/joint_states',
          type: 'sensor_msgs/msg/JointState',
          messages: frames.map((frame) => ({ stamp: frame.stamp, data: jointState(frame.stamp, frame.positions, JOINTS) })),
        },
        { name: '/camera/color', type: 'sensor_msgs/msg/Image', messages: [{ stamp: 0, data: Buffer.from([0, 0, 0, 0]) }] },
      ],
    });

    const report = await convertIntake({ root, userData: path.join(root, 'profile') });
    expect(report.converted).toBe(true);
    expect(report.format).toBe('rosbag2');
    expect(report.episodes).toHaveLength(1);
    expect(report.episodes[0]).toMatchObject({ source: 'bag_0.db3', frames: 40, task: null });
    expect(report.frames).toBe(40);
    expect(report.fields.map((field) => field.field)).toContain('observation.state');
    const holes = report.holes.map((hole) => hole.name);
    expect(holes).toContain('action');
    expect(holes).toContain('task');
    expect(holes).toContain('camera frames');
    expect(report.holes.find((hole) => hole.name === 'camera frames')?.sentence).toContain('/camera/color');

    const index = await readDatasetIndex(report.destination!);
    expect(index.episodes).toHaveLength(1);
    expect(index.episodes[0]!.length).toBe(40);
    expect(index.info.fps).toBe(10);

    const audit = await auditDataset({ root: report.destination! });
    expect(audit.episodes).toBe(1);
    expect(audit.frames).toBe(40);
    expect(report.checks?.total).toBe(audit.flags.length);
    expect(report.checks?.byKind.cadence).toBe(0);
  });

  it('pairs a command topic into an action column and reads an instruction topic as the task', async () => {
    const root = await folder();
    const frames = walk(20, 20);
    await writeRosbag2(root, {
      topics: [
        {
          name: '/joint_states',
          type: 'sensor_msgs/msg/JointState',
          messages: frames.map((frame) => ({ stamp: frame.stamp, data: jointState(frame.stamp, frame.positions, JOINTS) })),
        },
        {
          name: '/joint_commands',
          type: 'sensor_msgs/msg/JointState',
          messages: frames.map((frame) => ({ stamp: frame.stamp + 0.01, data: jointState(frame.stamp, frame.positions.map((value) => value + 0.5), JOINTS) })),
        },
        { name: '/instruction', type: 'std_msgs/msg/String', messages: [{ stamp: 0, data: textMessage('put the cube in the box') }] },
      ],
    });

    const report = await convertIntake({ root, userData: path.join(root, 'profile') });
    expect(report.converted).toBe(true);
    expect(report.episodes[0]?.task).toBe('put the cube in the box');
    expect(report.holes.map((hole) => hole.name)).not.toContain('action');

    const index = await readDatasetIndex(report.destination!);
    expect(index.episodes[0]?.tasks).toEqual(['put the cube in the box']);
    expect(report.fields.find((field) => field.field === 'action')?.source).toContain('/joint_commands');
  });

  it('lets the gates fire on a converted corpus whose clock jitters, which is the point of converting', async () => {
    const root = await folder();
    const frames = walk(12, 10).map((frame, index) => ({ ...frame, stamp: frame.stamp + (index === 6 ? 0.4 : 0) }));
    await writeRosbag2(root, {
      topics: [
        {
          name: '/joint_states',
          type: 'sensor_msgs/msg/JointState',
          messages: frames.map((frame) => ({ stamp: frame.stamp, data: jointState(frame.stamp, frame.positions, JOINTS) })),
        },
      ],
    });
    const report = await convertIntake({ root, userData: path.join(root, 'profile') });
    expect(report.converted).toBe(true);
    expect(report.checks?.byKind.cadence).toBe(1);
    expect(report.checks?.first[0]?.detail).toContain('arrives');
  });

  it('refuses an MCAP container by name, saying what the reader would need', async () => {
    const root = await folder();
    await writeFile(path.join(root, 'bag_0.mcap'), Buffer.from([0x89, 0x4d, 0x43, 0x41, 0x50, 0x30]));
    await writeFile(
      path.join(root, 'metadata.yaml'),
      'rosbag2_bagfile_information:\n  storage_identifier: mcap\n  relative_file_paths:\n    - bag_0.mcap\n  topics_with_message_count: []\n',
      'utf8',
    );
    const report = await convertIntake({ root, userData: path.join(root, 'profile') });
    expect(report.converted).toBe(false);
    expect(report.format).toBe('mcap');
    expect(report.refusal).toContain('MCAP');
    expect(report.refusal).toContain('sqlite3');
    expect(report.refusal).toContain('not implemented');
  });

  it('refuses a bag with no JointState message rather than writing an empty episode', async () => {
    const root = await folder();
    await writeRosbag2(root, {
      topics: [{ name: '/instruction', type: 'std_msgs/msg/String', messages: [{ stamp: 0, data: textMessage('hello') }] }],
    });
    const report = await convertIntake({ root, userData: path.join(root, 'profile') });
    expect(report.converted).toBe(false);
    expect(report.refusal).toContain('no sensor_msgs/msg/JointState message');
  });
});
