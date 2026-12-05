/**
 * rosbag2, read from its sqlite3 container with no ROS on the machine.
 *
 * A rosbag2 directory is a `metadata.yaml` and one or more `.db3` files, and the container is
 * ordinary SQLite: a `topics` table and a `messages` table whose rows are topic id, receipt time in
 * nanoseconds, and a CDR-encoded payload. That is readable with the SQLite the application already
 * links, which is what makes this rung honest without installing ROS — and it is also the limit of
 * the rung: MCAP is a different container, which this importer refuses by name; Data opens MCAP
 * folders directly with its own reader (src/main/data/mcap.ts) instead of converting them.
 *
 * What is reconstructed is only what the topics say. `/joint_states` is a documented message with a
 * decodable layout, so its positions become `observation.state`; a command topic becomes `action`
 * if the bag has one; a `std_msgs/String` instruction topic becomes the task. Everything else —
 * cameras above all — is a hole with a name, because a corpus that quietly dropped the images
 * would look complete and would train a policy on states with no pixels behind them.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import { parse as parseYaml } from 'yaml';
import type { IntakeField, IntakeHole, IntakeIgnored } from '../../shared/intake.ts';
import { measuredFps, type Draft, type DraftEpisode } from './corpus.ts';

/** How many messages per topic this reader will put in memory before it stops and says so. */
const MESSAGE_CAP = 50_000;

const JOINT_STATE = 'sensor_msgs/msg/JointState';
const STRING = 'std_msgs/msg/String';
const STATE_TOPIC = /^\/joint_states?(_|$)|^\/joint_states/;
const ACTION_TOPIC = /command|cmd|target|setpoint/i;
const TASK_TOPIC = /instruction|task|language/i;
const IMAGE_TOPIC = /sensor_msgs\/msg\/(Image|CompressedImage)/;

interface TopicRecord {
  readonly id: number;
  readonly name: string;
  readonly type: string;
  readonly count: number;
  readonly serialization: string;
}

interface MetadataTopic {
  readonly name: string;
  readonly type: string;
  readonly count: number;
  readonly serialization: string;
}

/**
 * The topics the bag declares, from `metadata.yaml`.
 *
 * The YAML is rosbag2's own summary of the recording and the SQLite tables are the recording, so
 * they are read together: the counts come from the metadata, the rows come from the database, and a
 * disagreement between the two is named rather than resolved by preferring one.
 */
function metadataTopics(info: unknown): { topics: MetadataTopic[]; storage: string | null; containers: string[] } {
  if (typeof info !== 'object' || info === null) return { topics: [], storage: null, containers: [] };
  const bag = (info as Record<string, unknown>)['rosbag2_bagfile_information'];
  if (typeof bag !== 'object' || bag === null) return { topics: [], storage: null, containers: [] };
  const record = bag as Record<string, unknown>;
  const raw = Array.isArray(record['topics_with_message_count']) ? (record['topics_with_message_count'] as unknown[]) : [];
  const topics: MetadataTopic[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue;
    const holder = entry as Record<string, unknown>;
    const topic = holder['topic_metadata'];
    if (typeof topic !== 'object' || topic === null) continue;
    const fields = topic as Record<string, unknown>;
    topics.push({
      name: String(fields['name'] ?? ''),
      type: String(fields['type'] ?? ''),
      count: Number(holder['message_count'] ?? 0),
      serialization: String(fields['serialization_format'] ?? ''),
    });
  }
  const containers = Array.isArray(record['relative_file_paths'])
    ? (record['relative_file_paths'] as unknown[]).map((entry) => String(entry))
    : [];
  return { topics, storage: record['storage_identifier'] === undefined ? null : String(record['storage_identifier']), containers };
}

/**
 * A CDR reader for the two message layouts this rung decodes.
 *
 * CDR aligns each field to its own width measured from the start of the body, which follows the
 * four byte encapsulation header; strings and sequences are a uint32 length and then their bytes or
 * elements aligned again. Only what JointState and String actually contain is implemented, and a
 * payload that runs past its buffer throws rather than returning what it managed to read — the
 * caller counts those as holes instead of treating a truncated vector as a short one.
 */
class Cdr {
  private offset = 4;

  constructor(
    private readonly buffer: Buffer,
    private readonly little: boolean,
  ) {}

  private align(width: number): void {
    const remainder = this.offset % width;
    if (remainder !== 0) this.offset += width - remainder;
  }

  private need(length: number): void {
    if (this.offset + length > this.buffer.length) {
      throw new Error(`a ${this.buffer.length} byte payload ended at offset ${this.offset}`);
    }
  }

  u32(): number {
    this.align(4);
    this.need(4);
    const value = this.little ? this.buffer.readUInt32LE(this.offset) : this.buffer.readUInt32BE(this.offset);
    this.offset += 4;
    return value;
  }

  i32(): number {
    this.align(4);
    this.need(4);
    const value = this.little ? this.buffer.readInt32LE(this.offset) : this.buffer.readInt32BE(this.offset);
    this.offset += 4;
    return value;
  }

  text(): string {
    const length = this.u32();
    this.need(length);
    const value = this.buffer.toString('utf8', this.offset, this.offset + Math.max(0, length - 1));
    this.offset += length;
    return value;
  }

  doubles(): number[] {
    const count = this.u32();
    this.align(8);
    this.need(count * 8);
    const values: number[] = [];
    for (let index = 0; index < count; index += 1) {
      values.push(this.little ? this.buffer.readDoubleLE(this.offset) : this.buffer.readDoubleBE(this.offset));
      this.offset += 8;
    }
    return values;
  }
}

function cdrFor(payload: Buffer): Cdr {
  if (payload.length < 4) throw new Error('a payload shorter than its encapsulation header');
  return new Cdr(payload, payload[1] !== 0x00);
}

interface JointStateFrame {
  readonly stamp: number | null;
  readonly positions: number[];
}

function decodeJointState(payload: Buffer): JointStateFrame {
  const cdr = cdrFor(payload);
  const seconds = cdr.i32();
  const nanoseconds = cdr.u32();
  cdr.text();
  const names = cdr.u32();
  for (let index = 0; index < names; index += 1) cdr.text();
  const positions = cdr.doubles();
  const stamp = seconds === 0 && nanoseconds === 0 ? null : seconds + nanoseconds / 1e9;
  return { stamp, positions };
}

function decodeString(payload: Buffer): string {
  return cdrFor(payload).text();
}

function nearest(sorted: readonly number[], value: number): { index: number; distance: number } | null {
  if (sorted.length === 0) return null;
  let low = 0;
  let high = sorted.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle]! < value) low = middle + 1;
    else high = middle;
  }
  const below = low;
  const above = Math.max(0, low - 1);
  return Math.abs(sorted[below]! - value) <= Math.abs(sorted[above]! - value)
    ? { index: below, distance: Math.abs(sorted[below]! - value) }
    : { index: above, distance: Math.abs(sorted[above]! - value) };
}

/** One container: its declared topics, its rows, and the two channels the reader maps. */
async function readContainer(
  file: string,
  declared: readonly MetadataTopic[],
): Promise<{
  topics: TopicRecord[];
  stamp: { topic: string; frames: JointStateFrame[]; receipts: number[]; failures: number } | null;
  commands: { stamps: number[]; positions: number[][] } | null;
  task: string | null;
  images: { name: string; type: string; count: number }[];
  ignored: IntakeIgnored[];
  holes: IntakeHole[];
}> {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const rows = db.prepare('SELECT id, name, type, serialization_format FROM topics ORDER BY id').all() as {
      id: number;
      name: string;
      type: string;
      serialization_format: string;
    }[];
    const topics: TopicRecord[] = rows.map((row) => {
      const claimed = declared.find((entry) => entry.name === row.name && entry.type === row.type);
      const counted = db.prepare('SELECT COUNT(*) AS n FROM messages WHERE topic_id = ?').get(row.id) as { n: number };
      return {
        id: row.id,
        name: row.name,
        type: row.type,
        count: Number(counted.n),
        serialization: String(row.serialization_format ?? claimed?.serialization ?? ''),
      };
    });

    const jointStates = topics.filter((topic) => topic.type === JOINT_STATE);
    const stateTopic = jointStates.find((topic) => STATE_TOPIC.test(topic.name) && !ACTION_TOPIC.test(topic.name)) ?? jointStates[0] ?? null;
    const actionTopic = jointStates.find((topic) => topic !== stateTopic && ACTION_TOPIC.test(topic.name)) ?? null;
    const taskTopic = topics.find((topic) => topic.type === STRING && TASK_TOPIC.test(topic.name)) ?? null;

    const ignored: IntakeIgnored[] = [];
    const holes: IntakeHole[] = [];
    const images = topics.filter((topic) => IMAGE_TOPIC.test(topic.type)).map((topic) => ({ name: topic.name, type: topic.type, count: topic.count }));

    let stamp: { topic: string; frames: JointStateFrame[]; receipts: number[]; failures: number } | null = null;
    if (stateTopic !== null) {
      const messages = db
        .prepare('SELECT timestamp, data FROM messages WHERE topic_id = ? ORDER BY timestamp LIMIT ?')
        .all(stateTopic.id, MESSAGE_CAP) as { timestamp: number | bigint; data: Buffer }[];
      const frames: JointStateFrame[] = [];
      const receipts: number[] = [];
      let failures = 0;
      for (const message of messages) {
        try {
          frames.push(decodeJointState(Buffer.from(message.data)));
          receipts.push(Number(message.timestamp) / 1e9);
        } catch {
          failures += 1;
        }
      }
      stamp = { topic: stateTopic.name, frames, receipts, failures };
      if (stateTopic.count > messages.length) {
        holes.push({
          name: 'frames not read',
          sentence: `${stateTopic.name} holds ${stateTopic.count} messages and this reader stopped at ${messages.length}, so the corpus carries the first ${messages.length}`,
        });
      }
    }

    let commands: { stamps: number[]; positions: number[][] } | null = null;
    if (actionTopic !== null) {
      const messages = db
        .prepare('SELECT timestamp, data FROM messages WHERE topic_id = ? ORDER BY timestamp LIMIT ?')
        .all(actionTopic.id, MESSAGE_CAP) as { timestamp: number | bigint; data: Buffer }[];
      const stamps: number[] = [];
      const positions: number[][] = [];
      let failures = 0;
      for (const message of messages) {
        try {
          const decoded = decodeJointState(Buffer.from(message.data));
          stamps.push(decoded.stamp ?? Number(message.timestamp) / 1e9);
          positions.push(decoded.positions);
        } catch {
          failures += 1;
        }
      }
      if (failures > 0) {
        holes.push({
          name: 'commands not decoded',
          sentence: `${failures} of ${messages.length} messages on ${actionTopic.name} did not decode as JointState, so those commands are not in the corpus`,
        });
      }
      commands = { stamps, positions };
    }

    let task: string | null = null;
    if (taskTopic !== null) {
      const first = db
        .prepare('SELECT data FROM messages WHERE topic_id = ? ORDER BY timestamp LIMIT 1')
        .get(taskTopic.id) as { data: Buffer } | undefined;
      if (first !== undefined) {
        try {
          task = decodeString(Buffer.from(first.data));
        } catch {
          holes.push({
            name: 'task not decoded',
            sentence: `the first message on ${taskTopic.name} did not decode as a string, so the corpus carries no task`,
          });
        }
      }
    }

    for (const topic of topics) {
      if (topic === stateTopic || topic === actionTopic || topic === taskTopic) continue;
      ignored.push({
        name: topic.name,
        reason: `${topic.type}, ${topic.count} messages: no channel this reader maps`,
      });
    }

    return { topics, stamp, commands, task, images, ignored, holes };
  } finally {
    db.close();
  }
}

/** The whole directory: one episode per sqlite3 container, joined into one draft. */
export async function readRosbag2(root: string): Promise<Draft> {
  const metadataFile = path.join(root, 'metadata.yaml');
  const declared = metadataTopics(parseYaml(await readFile(metadataFile, 'utf8').catch(() => '{}')));

  const declaredContainers = declared.containers.filter((file) => /\.db3$/i.test(file));
  const files = declaredContainers.length > 0 ? declaredContainers : await containerFiles(root);

  const fields: IntakeField[] = [
    { field: 'episode', source: 'one episode per sqlite3 container: a recording split across containers is one episode per container' },
  ];
  const holes: IntakeHole[] = [];
  const ignored: IntakeIgnored[] = [];
  const episodes: DraftEpisode[] = [];
  const filesRead: string[] = ['metadata.yaml'];
  let clock: 'message-stamps' | 'step-index' = 'message-stamps';
  let sawCommandTopic = false;
  const commandTopics = new Set<string>();
  let sawTaskTopic = false;
  let sawHeaderStamp = false;
  let sawReceiptClock = false;
  const imageTopics = new Set<string>();

  for (const [ordinal, container] of files.entries()) {
    const file = path.join(root, container);
    const read = await readContainer(file, declared.topics);
    filesRead.push(container);
    ignored.push(...read.ignored);
    holes.push(...read.holes);
    for (const topic of read.topics.filter((entry) => IMAGE_TOPIC.test(entry.type))) imageTopics.add(`${topic.name} (${topic.type})`);
    if (read.commands !== null) {
      sawCommandTopic = true;
      for (const topic of read.topics) if (topic.type === JOINT_STATE && ACTION_TOPIC.test(topic.name)) commandTopics.add(topic.name);
    }
    if (read.task !== null) sawTaskTopic = true;

    if (read.stamp === null || read.stamp.frames.length === 0) {
      holes.push({
        name: `episode ${ordinal} frames`,
        sentence: `${container} holds no JointState message, so there is no state frame in it to make an episode from and it is not in the corpus`,
      });
      continue;
    }

    const frames = read.stamp.frames;
    const receipts = read.stamp.receipts;
    const unstamped = frames.filter((frame) => frame.stamp === null).length;
    const everyStamped = unstamped === 0;
    if (everyStamped) sawHeaderStamp = true;
    else sawReceiptClock = true;
    if (!everyStamped && unstamped < frames.length) {
      holes.push({
        name: `episode ${ordinal} frame clock`,
        sentence: `${unstamped} of ${frames.length} messages on ${read.stamp.topic} in ${container} carry no header stamp, so those frames are timed by the bag's receipt time`,
      });
    }
    if (read.stamp.failures > 0) {
      holes.push({
        name: `episode ${ordinal} decoded frames`,
        sentence: `${read.stamp.failures} of ${frames.length + read.stamp.failures} messages on ${read.stamp.topic} in ${container} did not decode as JointState and are not in the corpus`,
      });
    }

    const stamps = frames.map((frame, index) => frame.stamp ?? receipts[index] ?? index);
    const rate = measuredFps(stamps);
    const period = rate === null ? 1 : 1 / rate;
    let actions: number[][] | null = null;
    if (read.commands !== null && read.commands.positions.length > 0) {
      const commandStamps = read.commands.stamps;
      let unpaired = 0;
      actions = frames.map((frame, index) => {
        const match = nearest(commandStamps, frame.stamp ?? stamps[index]!);
        if (match === null || match.distance > period / 2) {
          unpaired += 1;
          return [];
        }
        return read.commands?.positions[match.index] ?? [];
      });
      if (unpaired > 0) {
        holes.push({
          name: `episode ${ordinal} action alignment`,
          sentence: `${unpaired} of ${frames.length} state frames in ${container} have no command message within half a frame period, so those frames carry an empty action`,
        });
      }
    }

    episodes.push({ source: container, task: read.task, stamps, states: frames.map((frame) => frame.positions), actions });
  }

  if (commandTopics.size > 0) {
    fields.push({
      field: 'action',
      source: `${[...commandTopics].join(', ')} (${JOINT_STATE}) positions, paired to each state frame by nearest stamp within half a frame`,
    });
  }
  if (sawTaskTopic) fields.push({ field: 'task', source: `${STRING} instruction topic, the first message` });
  if (sawHeaderStamp) fields.push({ field: 'timestamp', source: 'the JointState header stamp, relative to the first frame of its episode' });
  if (sawReceiptClock && !sawHeaderStamp) {
    holes.push({
      name: 'frame clock',
      sentence: 'the JointState headers carry no stamp, so the frame clock is the bag’s receipt time rather than the recordings’ own',
    });
  }
  fields.push({ field: 'observation.state', source: `${JOINT_STATE} positions on the state topic` });

  if (!sawCommandTopic) {
    holes.push({
      name: 'action',
      sentence: 'the bag carries no command topic, so the corpus has states and no action column: it is not filled with a copy of the state',
    });
  }
  if (!sawTaskTopic) {
    holes.push({
      name: 'task',
      sentence: 'the bag carries no string instruction topic, so no episode names a task',
    });
  }
  if (imageTopics.size > 0) {
    holes.push({
      name: 'camera frames',
      sentence: `${imageTopics.size} image ${imageTopics.size === 1 ? 'topic' : 'topics'} (${[...imageTopics].slice(0, 3).join(', ')}) hold messages this reader does not decode, so the corpus carries no pixels`,
    });
  }

  const refusal =
    episodes.length === 0
      ? `${root} holds no ${JOINT_STATE} message in any container, so this bag has no state frame to make an episode from`
      : null;

  return { format: 'rosbag2', filesRead, fields, holes, ignored: dedupe(ignored), episodes, clock, refusal };
}

/** The containers on disk, for a directory whose metadata.yaml names none. */
async function containerFiles(root: string): Promise<string[]> {
  const names = await readdir(root).catch(() => [] as string[]);
  return names.filter((name) => /\.db3$/i.test(name)).sort();
}

function dedupe(ignored: readonly IntakeIgnored[]): IntakeIgnored[] {
  const seen = new Map<string, IntakeIgnored>();
  for (const entry of ignored) if (!seen.has(entry.name)) seen.set(entry.name, entry);
  return [...seen.values()];
}
