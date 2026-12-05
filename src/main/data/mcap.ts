/**
 * Robot recordings in MCAP (K31): the default recording format of ROS 2 and NVIDIA Isaac ROS, so
 * where most robot teams' data already lives.
 *
 * A recording folder is read as a dataset: every `.mcap` file under it (a ROS 2 bag folder holds
 * one or more) is one episode, in name order. From each Kepler takes two streams:
 *
 *   state    a `sensor_msgs/msg/JointState` topic (its `position`), preferring `/joint_states`
 *   action   a command topic, by name (command, cmd, action, target, leader, teleop), as
 *            JointState, Float64/Float32MultiArray, JointTrajectory or Twist; held to the state's
 *            timestamps. With no command topic the recorded motion itself is ranked, and the
 *            dataset says so.
 *
 * Messages are decoded from ROS 2's CDR (with the schema the file carries) or JSON; any other
 * encoding is named and skipped. The quality ranking and the episode comparison then run on these
 * signals exactly as they do on a LeRobot dataset.
 */
import { open, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { McapIndexedReader } from '@mcap/core';
import { FileHandleReadable } from '@mcap/nodejs';
import { loadDecompressHandlers } from '@mcap/support';
import { parse } from '@foxglove/rosmsg';
import { MessageReader } from '@foxglove/rosmsg2-serialization';
import type { DatasetIndex } from '../../shared/lerobot.ts';
import { encodePng } from './png.ts';
import { rankQuality, type DatasetQuality, type EpisodeSignal } from './quality.ts';

export interface McapTopic {
  readonly topic: string;
  readonly schema: string;
  readonly encoding: string;
  readonly messages: number;
}

export interface McapEpisode {
  readonly file: string;
  readonly stateTopic: string | null;
  readonly actionTopic: string | null;
  readonly timestamps: readonly number[];
  readonly states: readonly (readonly number[])[];
  readonly actions: readonly (readonly number[])[];
  readonly rateHz: number;
  /** K31: why this recording could not be read; it keeps its place so episode i stays file i. */
  readonly error?: string;
}

const ACTION_NAME = /command|cmd|action|target|leader|teleop|goal/i;
const VECTOR_SCHEMAS = /JointState$|Float64MultiArray$|Float32MultiArray$|JointTrajectory$|Twist$/;

let handlers: Awaited<ReturnType<typeof loadDecompressHandlers>> | null = null;

async function withReader<T>(file: string, use: (reader: McapIndexedReader) => Promise<T>): Promise<T> {
  handlers ??= await loadDecompressHandlers();
  const handle = await open(file, 'r');
  try {
    const reader = await McapIndexedReader.Initialize({ readable: new FileHandleReadable(handle), decompressHandlers: handlers });
    return await use(reader);
  } finally {
    await handle.close();
  }
}

/**
 * K31: the camera in a recording. ROS 2 cameras usually publish `sensor_msgs/CompressedImage`, whose
 * `data` is a whole JPEG or PNG and whose `format` says which, so a frame is shown as it was
 * recorded, with nothing re-encoded. Raw `sensor_msgs/Image` frames (beta) are encoded to PNG.
 */
export interface McapFrame {
  readonly topic: string;
  readonly mime: 'image/jpeg' | 'image/png';
  readonly bytes: Uint8Array;
  /** Seconds from the recording's first message to this frame's. */
  readonly at: number;
}

const COMPRESSED = /CompressedImage$/;
/** Beta: raw `sensor_msgs/Image` (Isaac ROS and most drivers publish it uncompressed), shown as PNG. */
const RAW_IMAGE = /^sensor_msgs\/(msg\/)?Image$/;

export async function mcapCameras(file: string): Promise<string[]> {
  const topics = (await mcapTopics(file)).filter((one) => one.messages > 0);
  const compressed = topics.filter((one) => COMPRESSED.test(one.schema)).map((one) => one.topic).sort();
  const raw = topics.filter((one) => RAW_IMAGE.test(one.schema)).map((one) => one.topic).sort();
  /** Colour before depth, so the first camera shown is the one a person would look at. */
  const colourFirst = (a: string, b: string): number => Number(/depth/i.test(a)) - Number(/depth/i.test(b));
  return [...compressed.sort(colourFirst), ...raw.sort(colourFirst)];
}

/** The widest a raw frame is drawn; wider frames are sampled down so a 1920 px camera stays quick. */
const RAW_MAX_WIDTH = 960;

/**
 * Beta: a raw `sensor_msgs/Image` as a PNG. rgb8, bgr8, rgba8, bgra8 and mono8 are read as they are;
 * mono16 / 16UC1 (depth) is scaled to its own range. Anything else (Bayer, YUV, float depth) is null.
 */
export type RawImage = { width?: number; height?: number; encoding?: string; step?: number; is_bigendian?: number; data?: Uint8Array };

export function rawImagePng(image: RawImage): Uint8Array | null {
  const pixels = rawImagePixels(image);
  return pixels === null ? null : encodePng(pixels.width, pixels.height, pixels.channels, pixels.pixels);
}

/** The pixels of a raw image, RGB or grey, sampled down past RAW_MAX_WIDTH. */
export function rawImagePixels(image: RawImage): { width: number; height: number; channels: 1 | 3; pixels: Uint8Array } | null {
  const width = Number(image.width);
  const height = Number(image.height);
  const data = image.data;
  if (!(width > 0) || !(height > 0) || !(data instanceof Uint8Array)) return null;
  const encoding = String(image.encoding ?? '').toLowerCase();
  const layout: Record<string, { bytes: number; order: readonly number[] | null }> = {
    rgb8: { bytes: 3, order: [0, 1, 2] },
    bgr8: { bytes: 3, order: [2, 1, 0] },
    rgba8: { bytes: 4, order: [0, 1, 2] },
    bgra8: { bytes: 4, order: [2, 1, 0] },
    mono8: { bytes: 1, order: null },
    '8uc1': { bytes: 1, order: null },
    mono16: { bytes: 2, order: null },
    '16uc1': { bytes: 2, order: null },
  };
  const read = layout[encoding];
  if (read === undefined) return null;
  const step = Number(image.step) > 0 ? Number(image.step) : width * read.bytes;
  if (data.length < step * (height - 1) + width * read.bytes) return null;
  const every = Math.max(1, Math.ceil(width / RAW_MAX_WIDTH));
  const outW = Math.floor(width / every);
  const outH = Math.floor(height / every);
  const channels = read.order === null ? 1 : 3;
  const out = new Uint8Array(outW * outH * channels);
  let low = 65535;
  let high = 0;
  if (read.bytes === 2) {
    for (let y = 0; y < height; y += every) for (let x = 0; x < width; x += every) {
      const at = y * step + x * 2;
      const value = image.is_bigendian ? (data[at]! << 8) | data[at + 1]! : data[at]! | (data[at + 1]! << 8);
      if (value > 0) { low = Math.min(low, value); high = Math.max(high, value); }
    }
  }
  const span = Math.max(1, high - low);
  for (let oy = 0; oy < outH; oy += 1) {
    for (let ox = 0; ox < outW; ox += 1) {
      const at = oy * every * step + ox * every * read.bytes;
      const to = (oy * outW + ox) * channels;
      if (read.order !== null) {
        out[to] = data[at + read.order[0]!]!;
        out[to + 1] = data[at + read.order[1]!]!;
        out[to + 2] = data[at + read.order[2]!]!;
      } else if (read.bytes === 1) {
        out[to] = data[at]!;
      } else {
        const value = image.is_bigendian ? (data[at]! << 8) | data[at + 1]! : data[at]! | (data[at + 1]! << 8);
        out[to] = value === 0 ? 0 : Math.round(((value - low) / span) * 255);
      }
    }
  }
  return { width: outW, height: outH, channels: channels as 1 | 3, pixels: out };
}

/** The frame on a camera topic in force at `seconds` into the recording (the latest at or before it). */
export async function mcapFrameAt(file: string, seconds: number, topic?: string): Promise<McapFrame | null> {
  const cameras = await mcapCameras(file);
  const chosen = topic !== undefined && cameras.includes(topic) ? topic : cameras[0];
  if (chosen === undefined) return null;
  return withReader(file, async (reader) => {
    const start = reader.statistics?.messageStartTime ?? null;
    if (start === null) return null;
    const channel = [...reader.channelsById.values()].find((one) => one.topic === chosen)!;
    const schema = reader.schemasById.get(channel.schemaId);
    const decode =
      channel.messageEncoding === 'cdr' && schema?.encoding === 'ros2msg'
        ? ((decoder) => (data: Uint8Array) => decoder.readMessage(data) as { format?: string; data?: Uint8Array; width?: number; height?: number; encoding?: string; step?: number; is_bigendian?: number })(new MessageReader(parse(new TextDecoder().decode(schema.data), { ros2: true })))
        : null;
    if (decode === null) return null;
    /** Past the end means the last frame, not the first: the target stops at the recording's end. */
    const end = reader.statistics?.messageEndTime ?? null;
    const asked = start + BigInt(Math.max(0, Math.round(seconds * 1e9)));
    const target = end !== null && asked > end ? end : asked;
    /** A window behind the target, so a seek reads a second or two of frames, not the whole bag. */
    const from = target > start + 2_000_000_000n ? target - 2_000_000_000n : start;
    let best: { logTime: bigint; data: Uint8Array } | null = null;
    for await (const message of reader.readMessages({ topics: [chosen], startTime: from, endTime: target })) {
      best = { logTime: message.logTime, data: message.data };
    }
    if (best === null) {
      for await (const message of reader.readMessages({ topics: [chosen], startTime: start })) {
        best = { logTime: message.logTime, data: message.data };
        break;
      }
    }
    if (best === null) return null;
    const image = decode(best.data);
    if (RAW_IMAGE.test(schema?.name ?? '')) {
      const png = rawImagePng(image);
      return png === null ? null : { topic: chosen, mime: 'image/png' as const, bytes: png, at: Number(best.logTime - start) / 1e9 };
    }
    const bytes = image.data instanceof Uint8Array ? image.data : null;
    if (bytes === null || bytes.length < 4) return null;
    /** The format string is free text ("jpeg", "png", "rgb8; jpeg compressed bgr8"); the bytes decide. */
    const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
    if (!png && !jpeg) return null;
    return { topic: chosen, mime: png ? 'image/png' : 'image/jpeg', bytes, at: Number(best.logTime - start) / 1e9 };
  });
}

/** Every `.mcap` under a folder (two levels: a folder of bag folders), or the file itself. */
export async function mcapFiles(root: string): Promise<string[]> {
  const info = await stat(root).catch(() => null);
  if (info === null) return [];
  if (info.isFile()) return root.endsWith('.mcap') ? [root] : [];
  const found: string[] = [];
  for (const name of (await readdir(root)).sort()) {
    const full = path.join(root, name);
    const entry = await stat(full).catch(() => null);
    if (entry?.isFile() === true && name.endsWith('.mcap')) found.push(full);
    else if (entry?.isDirectory() === true && !name.startsWith('.')) {
      for (const inner of (await readdir(full).catch(() => [] as string[])).sort()) if (inner.endsWith('.mcap')) found.push(path.join(full, inner));
    }
  }
  return found;
}

export async function isMcapRecording(root: string): Promise<boolean> {
  return (await mcapFiles(root)).length > 0;
}

export async function mcapTopics(file: string): Promise<McapTopic[]> {
  return withReader(file, async (reader) => {
    const counts = reader.statistics?.channelMessageCounts;
    return [...reader.channelsById.values()].map((channel) => ({
      topic: channel.topic,
      schema: reader.schemasById.get(channel.schemaId)?.name ?? '',
      encoding: channel.messageEncoding,
      messages: Number(counts?.get(channel.id) ?? 0n),
    }));
  });
}

/** The numbers a message carries, by its type: joint positions, an array's data, a twist. */
export function vectorOf(schema: string, message: unknown): number[] | null {
  const value = message as Record<string, unknown>;
  const numbers = (list: unknown): number[] | null =>
    Array.isArray(list) || ArrayBuffer.isView(list) ? Array.from(list as ArrayLike<number>, Number) : null;
  if (/JointState$/.test(schema)) return numbers(value['position']);
  if (/MultiArray$/.test(schema)) return numbers(value['data']);
  if (/JointTrajectory$/.test(schema)) {
    const points = value['points'] as { positions?: unknown }[] | undefined;
    return points !== undefined && points.length > 0 ? numbers(points[0]!.positions) : null;
  }
  if (/Twist$/.test(schema)) {
    const linear = value['linear'] as Record<string, number> | undefined;
    const angular = value['angular'] as Record<string, number> | undefined;
    return linear === undefined || angular === undefined ? null : [linear['x'] ?? 0, linear['y'] ?? 0, linear['z'] ?? 0, angular['x'] ?? 0, angular['y'] ?? 0, angular['z'] ?? 0];
  }
  return numbers(value['position']) ?? numbers(value['data']);
}

export function chooseTopics(topics: readonly McapTopic[]): { state: string | null; action: string | null } {
  const usable = topics.filter((one) => VECTOR_SCHEMAS.test(one.schema) || one.encoding === 'json');
  const states = usable.filter((one) => /JointState$/.test(one.schema) && !ACTION_NAME.test(one.topic));
  const state = (states.find((one) => /joint_states/.test(one.topic)) ?? states[0])?.topic ?? null;
  const action = usable.find((one) => one.topic !== state && ACTION_NAME.test(one.topic))?.topic ?? null;
  return { state, action };
}

export async function readMcapEpisode(file: string): Promise<McapEpisode> {
  const chosen = chooseTopics(await mcapTopics(file));
  return withReader(file, async (reader) => {
    const decoders = new Map<number, (data: Uint8Array) => unknown>();
    const schemaOf = new Map<number, string>();
    for (const channel of reader.channelsById.values()) {
      if (channel.topic !== chosen.state && channel.topic !== chosen.action) continue;
      const schema = reader.schemasById.get(channel.schemaId);
      schemaOf.set(channel.id, schema?.name ?? '');
      if (channel.messageEncoding === 'cdr' && schema?.encoding === 'ros2msg') {
        const decoder = new MessageReader(parse(new TextDecoder().decode(schema.data), { ros2: true }));
        decoders.set(channel.id, (data) => decoder.readMessage(data));
      } else if (channel.messageEncoding === 'json') {
        decoders.set(channel.id, (data) => JSON.parse(new TextDecoder().decode(data)) as unknown);
      }
    }
    const stateRows: { t: number; v: number[] }[] = [];
    const actionRows: { t: number; v: number[] }[] = [];
    const topics = [chosen.state, chosen.action].filter((one): one is string => one !== null);
    let first: bigint | null = null;
    for await (const message of reader.readMessages({ topics })) {
      const decode = decoders.get(message.channelId);
      if (decode === undefined) continue;
      const vector = vectorOf(schemaOf.get(message.channelId) ?? '', decode(message.data));
      if (vector === null || vector.length === 0) continue;
      first ??= message.logTime;
      const t = Number(message.logTime - first) / 1e9;
      const topic = reader.channelsById.get(message.channelId)!.topic;
      (topic === chosen.state ? stateRows : actionRows).push({ t, v: vector });
    }
    /** The action in force at each state's time (the latest one sent), or the motion itself. */
    const actions: number[][] = [];
    let at = -1;
    for (const row of stateRows) {
      while (at + 1 < actionRows.length && actionRows[at + 1]!.t <= row.t) at += 1;
      actions.push(actionRows.length === 0 ? row.v : (actionRows[Math.max(0, at)]!.v));
    }
    const span = stateRows.length > 1 ? stateRows[stateRows.length - 1]!.t - stateRows[0]!.t : 0;
    return {
      file,
      stateTopic: chosen.state,
      actionTopic: actionRows.length === 0 ? null : chosen.action,
      timestamps: stateRows.map((row) => row.t),
      states: stateRows.map((row) => row.v),
      actions,
      rateHz: span > 0 ? (stateRows.length - 1) / span : 0,
    };
  });
}

/** Beta: one budget for the table and the ranking, and one read shared by both until a file changes. */
const READ_BUDGET_MS = 60_000;
let cachedRead: { key: string; read: { episodes: McapEpisode[]; total: number } } | null = null;

export async function readMcapRecording(root: string, budgetMs = READ_BUDGET_MS): Promise<{ episodes: McapEpisode[]; total: number }> {
  const files = await mcapFiles(root);
  const stamps = await Promise.all(files.map(async (file) => {
    const info = await stat(file).catch(() => null);
    return `${file}:${info?.size ?? 0}:${info?.mtimeMs ?? 0}`;
  }));
  const key = `${root}|${budgetMs}|${stamps.join('|')}`;
  if (cachedRead?.key === key) return cachedRead.read;
  const read = await readMcapFiles(files, budgetMs);
  cachedRead = { key, read };
  return read;
}

async function readMcapFiles(files: readonly string[], budgetMs: number): Promise<{ episodes: McapEpisode[]; total: number }> {
  const started = Date.now();
  const episodes: McapEpisode[] = [];
  for (const file of files) {
    if (Date.now() - started > budgetMs) break;
    /**
     * A bag the recorder never closed (a crash, a pulled cable, a recording still running) has no
     * summary or index. It stays in the list, empty and named, rather than failing the folder.
     */
    try {
      episodes.push(await readMcapEpisode(file));
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error);
      episodes.push({ file, stateTopic: null, actionTopic: null, timestamps: [], states: [], actions: [], rateHz: 0, error: said });
    }
  }
  return { episodes, total: files.length };
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? 0 : sorted[Math.floor(sorted.length / 2)]!;
}

/** The same quality ranking a LeRobot dataset gets, on a folder of MCAP recordings. */
export async function mcapQuality(root: string, budgetMs = READ_BUDGET_MS): Promise<DatasetQuality> {
  const { episodes, total } = await readMcapRecording(root, budgetMs);
  const fps = Math.round(median(episodes.filter((episode) => episode.error === undefined).map((episode) => episode.rateHz)));
  const broken = episodes.filter((episode) => episode.error !== undefined);
  const signals: EpisodeSignal[] = episodes.map((episode, index) => ({ episode: index, timestamps: episode.timestamps, states: episode.states, actions: episode.actions }));
  const ranked = rankQuality(signals.filter((signal) => signal.actions.length > 0), fps);
  const flagged = ranked.filter((episode) => episode.flags.length > 0).length;
  const unread = Math.max(0, total - episodes.length);
  const noAction = episodes.filter((episode) => episode.actionTopic === null && episode.error === undefined).length;
  return {
    root,
    fps,
    episodes: ranked,
    unread,
    line: flagged === 0 ? `No quality flags in ${String(ranked.length)} recordings` : `${String(flagged)} of ${String(ranked.length)} recordings flagged`,
    sentence: `Kepler read ${String(ranked.length)} MCAP recordings (state ${episodes[0]?.stateTopic ?? 'none'}${episodes[0]?.actionTopic ? `, action ${episodes[0].actionTopic}` : ''}) at about ${String(fps)} Hz and ranked them for idle time, frozen joints, smoothness, shaky motion, dropped frames, clipped commands and length.${noAction > 0 ? ` ${String(noAction)} had no command topic, so their recorded motion was ranked instead.` : ''}${unread > 0 ? ` ${String(unread)} were not read within the time budget.` : ''}${broken.length > 0 ? ` ${String(broken.length)} could not be read (${broken.map((episode) => path.basename(episode.file)).slice(0, 3).join(', ')}${broken.length > 3 ? ', …' : ''}): a recording the recorder never closed has no index; \`mcap recover\` repairs it.` : ''}`,
  };
}

/** A folder of MCAP recordings in the shape the Data screen reads, one episode per file. */
export async function mcapDatasetIndex(root: string): Promise<DatasetIndex> {
  const { episodes } = await readMcapRecording(root);
  if (episodes.length === 0) throw new Error(`there is no .mcap recording under ${root}`);
  if (episodes.every((episode) => episode.error !== undefined)) throw new Error(`no recording under ${root} could be read: ${episodes[0]!.error!}`);
  const fps = Math.round(median(episodes.filter((episode) => episode.error === undefined).map((episode) => episode.rateHz)));
  let from = 0;
  const rows = episodes.map((episode, index) => {
    const length = episode.timestamps.length;
    const row = {
      index,
      length,
      tasks: [path.basename(episode.file, '.mcap')],
      datasetFrom: from,
      datasetTo: from + length,
      dataChunk: 0,
      dataFile: index,
      videos: {},
    };
    from += length;
    return row;
  });
  const width = episodes[0]?.states[0]?.length ?? 0;
  return {
    root,
    info: {
      codebaseVersion: 'mcap',
      robotType: 'ros2',
      totalEpisodes: rows.length,
      totalFrames: from,
      totalTasks: rows.length,
      chunksSize: rows.length,
      fps,
      dataPath: '{episode}.mcap',
      videoPath: null,
      splits: {},
      features: {
        'observation.state': { dtype: 'float32', shape: [width], names: null, isVideo: false },
        action: { dtype: 'float32', shape: [episodes[0]?.actions[0]?.length ?? width], names: null, isVideo: false },
      },
      videoKeys: [],
      generated: null,
    } as unknown as DatasetIndex['info'],
    episodes: rows,
    tasks: rows.map((row) => row.tasks[0]!),
    dataFiles: episodes.map((episode) => path.relative(root, episode.file) || path.basename(episode.file)),
    episodeFiles: [],
  };
}
