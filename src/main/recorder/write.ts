/**
 * Writing a recording as the take table the gates already read.
 *
 * A recording is not a fourth format. It is a LeRobot v3 table, the same layout `src/main/lerobot`
 * reads and `src/main/lerobot/write.ts` writes for a generated dataset, so the six audit checks, the
 * episode table and the ledger light up over a session exactly as they do over an imported corpus.
 * What is different is the provenance block: a table that says `kepler.kind: "generated"` reads as a
 * generator's output, and one that says nothing reads as a recording nobody can trace. So a
 * recording writes `kepler.kind: "recorded"` with the driver, the cameras, the clock and every take's
 * own row, taken at the session's start rather than reconstructed after it.
 *
 * Three deliberate choices:
 *
 * **The journal is the record.** Every take is appended to `journal/take-<n>.jsonl` as its frames
 * arrive, and the table is a projection of the journals. That is what makes an interrupted take
 * readable: a process that dies mid-take leaves a journal, and the next open projects it as an
 * `incomplete` take instead of losing it. It also means the table can always be rebuilt from what
 * actually happened rather than from what the last flush happened to write.
 *
 * **The flush is staged and swapped.** The table is built in `<session>/dataset.staging-<pid>` and
 * renamed over `<session>/dataset`, the way the intake conversion is, so a reader never sees a table
 * whose metadata and data disagree. A crash inside that window leaves no table at all, and a missing
 * folder refuses by name — which is a better failure than a table that loads and lies.
 *
 * **The declared rate is the driver's, never the measured one.** `info.json`'s `fps` is the rate the
 * driver claims, because the audit's cadence check exists to compare a declaration against what the
 * stamps did. A declared rate computed from the same stamps would pass itself on every dataset.
 */
import { appendFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { RecordingProvenance, ClosedTake, LandedFrame, RecordedTake, TakeStatus } from '../../shared/recorder.ts';
import { recordedTakesFrom } from '../../shared/recorder.ts';
import { parquetBytes } from '../lerobot/write.ts';

/** The provenance, written the moment a session opens, before the first frame exists. */
export const SESSION_FILE = 'session.json';
/** One append-only file per take, named for its index. */
export const JOURNAL_FOLDER = 'journal';
/** The table a person opens; the only folder a reader should ever be pointed at. */
export const DATASET_FOLDER = 'dataset';

export function journalPath(sessionDir: string, index: number): string {
  return path.join(sessionDir, JOURNAL_FOLDER, `take-${String(index).padStart(6, '0')}.jsonl`);
}

export function datasetRootOf(sessionDir: string): string {
  return path.join(sessionDir, DATASET_FOLDER);
}

/** One line of a take's journal. `start` and `close` bracket the frames. */
type JournalLine =
  | { readonly kind: 'start'; readonly at: string; readonly task: string }
  | { readonly kind: 'frame'; readonly frame: LandedFrame }
  | { readonly kind: 'close'; readonly at: string; readonly status: TakeStatus; readonly reason: string | null; readonly cutShort: string | null };

/** Opens a take's journal. A session that opens a take twice reuses the file rather than two. */
export async function openJournal(sessionDir: string, take: { readonly index: number; readonly at: string; readonly task: string }): Promise<void> {
  await mkdir(path.join(sessionDir, JOURNAL_FOLDER), { recursive: true });
  const line: JournalLine = { kind: 'start', at: take.at, task: take.task };
  await writeFile(journalPath(sessionDir, take.index), `${JSON.stringify(line)}\n`, 'utf8');
}

/** Appends one frame. Called for every frame, so it is one append rather than a rewrite. */
export async function appendFrame(sessionDir: string, index: number, frame: LandedFrame): Promise<void> {
  const line: JournalLine = { kind: 'frame', frame };
  await appendFile(journalPath(sessionDir, index), `${JSON.stringify(line)}\n`, 'utf8');
}

/** Closes a take's journal with how it ended. */
export async function closeJournal(
  sessionDir: string,
  take: { readonly index: number; readonly at: string; readonly status: TakeStatus; readonly reason: string | null; readonly cutShort: string | null },
): Promise<void> {
  const line: JournalLine = { kind: 'close', at: take.at, status: take.status, reason: take.reason, cutShort: take.cutShort };
  await appendFile(journalPath(sessionDir, take.index), `${JSON.stringify(line)}\n`, 'utf8');
}

/** What a journal holds: the take as it happened, and whether it was ever closed. */
export interface JournalReading {
  readonly index: number;
  readonly task: string;
  readonly startedAt: string;
  readonly frames: readonly LandedFrame[];
  readonly close: { readonly at: string; readonly status: TakeStatus; readonly reason: string | null; readonly cutShort: string | null } | null;
}

function frameFrom(raw: unknown): LandedFrame | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const fields = raw as Record<string, unknown>;
  const numbers = (value: unknown): number[] | null =>
    Array.isArray(value) && value.every((entry) => typeof entry === 'number') ? (value as number[]) : null;
  const timestamp = fields['timestamp'];
  const observation = numbers(fields['observation']);
  const action = numbers(fields['action']);
  const receivedAt = fields['receivedAt'];
  if (typeof timestamp !== 'number' || observation === null || action === null || typeof receivedAt !== 'number') return null;
  const reward = fields['reward'];
  const success = fields['success'];
  return {
    timestamp,
    observation,
    action,
    reward: typeof reward === 'number' ? reward : null,
    success: typeof success === 'boolean' ? success : null,
    receivedAt,
  };
}

/**
 * Reads one journal.
 *
 * A line this build cannot read is skipped rather than fatal: a journal is appended to while a
 * process is writing, so the last line of a crashed one may be half written, and a take that lost
 * its last frame is still a take. The count of skipped lines travels on the reading so a recovery can
 * say it happened instead of quietly repairing the record.
 */
export async function readJournal(file: string): Promise<{ readonly reading: JournalReading; readonly unreadable: number } | null> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return null;
  }
  const index = Number(/take-(\d+)\.jsonl$/.exec(file)?.[1] ?? Number.NaN);
  if (!Number.isFinite(index)) return null;
  let task = '';
  let startedAt = '';
  const frames: LandedFrame[] = [];
  let close: JournalReading['close'] = null;
  let unreadable = 0;
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      unreadable += 1;
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null) {
      unreadable += 1;
      continue;
    }
    const record = parsed as Record<string, unknown>;
    if (record['kind'] === 'start') {
      task = typeof record['task'] === 'string' ? record['task'] : '';
      startedAt = typeof record['at'] === 'string' ? record['at'] : '';
      continue;
    }
    if (record['kind'] === 'frame') {
      const frame = frameFrom(record['frame']);
      if (frame === null) unreadable += 1;
      else frames.push(frame);
      continue;
    }
    if (record['kind'] === 'close') {
      const status = record['status'];
      if (status !== 'kept' && status !== 'discarded' && status !== 'incomplete') {
        unreadable += 1;
        continue;
      }
      close = {
        at: typeof record['at'] === 'string' ? record['at'] : startedAt,
        status,
        reason: typeof record['reason'] === 'string' ? record['reason'] : null,
        cutShort: typeof record['cutShort'] === 'string' ? record['cutShort'] : null,
      };
    }
  }
  return { reading: { index, task, startedAt, frames, close }, unreadable };
}

function rowOf(reading: JournalReading, provenance: RecordingProvenance): RecordedTake {
  const first = reading.frames[0] ?? null;
  const last = reading.frames[reading.frames.length - 1] ?? null;
  const seconds = first === null || last === null ? 0 : Math.max(0, last.timestamp - first.timestamp);
  const endedAt =
    reading.close?.at ??
    (last === null ? reading.startedAt : new Date(last.receivedAt * 1000).toISOString());
  return {
    index: reading.index,
    status: reading.close?.status ?? 'incomplete',
    reason: (reading.close?.reason as RecordedTake['reason']) ?? null,
    cutShort:
      reading.close?.cutShort ??
      (reading.close === null ? 'the recorder stopped before this take was closed' : null),
    task: reading.task === '' ? provenance.task : reading.task,
    frames: reading.frames.length,
    seconds: Number(seconds.toFixed(6)),
    firstStamp: first === null ? null : first.timestamp,
    lastStamp: last === null ? null : last.timestamp,
    startedAt: reading.startedAt,
    endedAt,
    successFired: reading.frames.some((frame) => frame.success === true),
    successReported: reading.frames.some((frame) => frame.success !== null),
    dropped: 0,
  };
}

/** Every take a session folder holds, read from the journals rather than from the table. */
export async function readSession(sessionDir: string): Promise<{ readonly provenance: RecordingProvenance; readonly takes: readonly ClosedTake[] } | null> {
  let provenance: RecordingProvenance;
  try {
    provenance = JSON.parse(await readFile(path.join(sessionDir, SESSION_FILE), 'utf8')) as RecordingProvenance;
  } catch {
    return null;
  }
  let names: string[];
  try {
    names = await readdir(path.join(sessionDir, JOURNAL_FOLDER));
  } catch {
    return { provenance, takes: [] };
  }
  const takes: ClosedTake[] = [];
  for (const name of names.filter((entry) => /^take-\d+\.jsonl$/.test(entry)).sort()) {
    const read = await readJournal(path.join(sessionDir, JOURNAL_FOLDER, name));
    if (read === null) continue;
    takes.push({ row: rowOf(read.reading, provenance), frames: read.reading.frames });
  }
  return { provenance, takes };
}

export async function writeSession(sessionDir: string, provenance: RecordingProvenance): Promise<void> {
  await mkdir(sessionDir, { recursive: true });
  await writeFile(path.join(sessionDir, SESSION_FILE), `${JSON.stringify(provenance, null, 2)}\n`, 'utf8');
}

/**
 * The rate the frames actually came at: one over the median gap between source stamps.
 *
 * It is recorded for a person to read, and it is deliberately *not* what `info.json` declares: that
 * number is the driver's claim, so the cadence check has two sides to compare.
 */
export function measuredFps(frames: readonly LandedFrame[]): number | null {
  const deltas: number[] = [];
  for (let index = 1; index < frames.length; index += 1) {
    const delta = frames[index]!.timestamp - frames[index - 1]!.timestamp;
    if (Number.isFinite(delta) && delta > 0) deltas.push(delta);
  }
  if (deltas.length === 0) return null;
  deltas.sort((left, right) => left - right);
  return Number((1 / deltas[Math.floor(deltas.length / 2)]!).toFixed(4));
}

interface Column {
  readonly name: string;
  readonly data: readonly unknown[];
  readonly type?: string;
  readonly list?: string;
}

/**
 * A string as bytes in this realm.
 *
 * hyparquet-writer checks `instanceof Uint8Array` on the bytes it is handed, and under jsdom that
 * binding is the window's rather than the module's, so a string encoded by the writer itself can
 * fail the check on an encoder from the other realm. Encoding here, with the constructor the check
 * will use, is what lets the same writer run in the application, in a node test and in a jsdom one.
 */
const utf8 = (text: string): Uint8Array => Uint8Array.from(new TextEncoder().encode(text));

function vectorColumn(name: string, rows: readonly (readonly unknown[])[], element: string): Column {
  return { name, data: rows.map((row) => [...row]), list: element };
}

/**
 * Writes the session as a v3 table and returns where it landed.
 *
 * Every closed take is an episode, kept, discarded and incomplete alike: a dataset that dropped the
 * discarded ones would be a dataset that inflates every rate computed over it, and the brief's whole
 * point is that the record is where honesty starts. The take's own status travels in the metadata,
 * so the ledger can count `4 takes · 1 kept · 3 rejected` and name what the three were.
 */
export async function flush(
  sessionDir: string,
  provenance: RecordingProvenance,
  takes: readonly ClosedTake[],
): Promise<{ readonly root: string; readonly frames: number }> {
  await mkdir(sessionDir, { recursive: true });
  const destination = datasetRootOf(sessionDir);
  const staging = path.join(sessionDir, `dataset.staging-${process.pid}`);
  await rm(staging, { recursive: true, force: true });
  await mkdir(path.join(staging, 'meta', 'episodes', 'chunk-000'), { recursive: true });
  await mkdir(path.join(staging, 'data', 'chunk-000'), { recursive: true });

  const width = takes.find((take) => take.frames.length > 0)?.frames[0]?.observation.length ?? provenance.jointNames.length;
  const actionWidth = takes.find((take) => take.frames.length > 0)?.frames[0]?.action.length ?? width;
  const tasks = [...new Set(takes.map((take) => take.row.task).filter((task) => task.trim() !== ''))];
  const taskIndex = new Map(tasks.map((task, at) => [task, at]));

  const episodeIndex: unknown[] = [];
  const frameIndex: unknown[] = [];
  const stampColumn: number[] = [];
  const taskColumn: unknown[] = [];
  const stateRows: (readonly number[])[] = [];
  const actionRows: (readonly number[])[] = [];
  const rewardRows: number[] = [];
  const successRows: boolean[] = [];
  const episodeRows = {
    index: [] as number[],
    length: [] as number[],
    taskIndex: [] as number[],
    tasks: [] as string[][],
    from: [] as number[],
    to: [] as number[],
  };
  let frames = 0;

  for (const take of takes) {
    const start = take.frames[0]?.timestamp ?? 0;
    const from = frames;
    for (const [at, frame] of take.frames.entries()) {
      episodeIndex.push(take.row.index);
      frameIndex.push(at);
      stampColumn.push(Number((frame.timestamp - start).toFixed(6)));
      taskColumn.push(taskIndex.get(take.row.task) ?? -1);
      stateRows.push(frame.observation);
      actionRows.push(frame.action);
      rewardRows.push(frame.reward ?? Number.NaN);
      successRows.push(frame.success === true);
    }
    frames += take.frames.length;
    episodeRows.index.push(take.row.index);
    episodeRows.length.push(take.frames.length);
    episodeRows.taskIndex.push(taskIndex.get(take.row.task) ?? -1);
    episodeRows.tasks.push(take.row.task === '' ? [] : [take.row.task]);
    episodeRows.from.push(from);
    episodeRows.to.push(frames);
  }

  const info = {
    codebase_version: 'v3.0',
    robot_type: provenance.driver.name,
    total_episodes: takes.length,
    total_frames: frames,
    total_tasks: tasks.length,
    chunks_size: 1000,
    fps: provenance.declaredFps,
    splits: takes.length === 0 ? {} : { train: `0:${takes.length}` },
    data_path: 'data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet',
    video_path: null,
    frames_per_episode: Math.max(...takes.map((take) => take.frames.length), 0),
    features: {
      'observation.state': { dtype: 'float32', shape: [width], names: [provenance.jointNames] },
      action: { dtype: 'float32', shape: [actionWidth], names: [provenance.jointNames] },
      reward: { dtype: 'float32', shape: [1], names: null },
      success: { dtype: 'bool', shape: [1], names: null },
      timestamp: { dtype: 'float32', shape: [1], names: null },
      frame_index: { dtype: 'int64', shape: [1], names: null },
      episode_index: { dtype: 'int64', shape: [1], names: null },
      task_index: { dtype: 'int64', shape: [1], names: null },
    },
    kepler: {
      ...provenance,
      takes: takes.map((take) => take.row),
    },
  };
  await writeFile(path.join(staging, 'meta', 'info.json'), `${JSON.stringify(info, null, 2)}\n`, 'utf8');

  await writeFile(
    path.join(staging, 'meta', 'tasks.parquet'),
    parquetBytes([
      { name: 'task_index', data: tasks.map((_, at) => BigInt(at)), type: 'INT64' },
      { name: 'task', data: tasks.map(utf8), type: 'STRING' },
    ]),
  );

  const episodeColumns: Column[] = [
    { name: 'episode_index', data: episodeRows.index.map((value) => BigInt(value)), type: 'INT64' },
    { name: 'length', data: episodeRows.length.map((value) => BigInt(value)), type: 'INT64' },
    { name: 'task_index', data: episodeRows.taskIndex.map((value) => BigInt(value)), type: 'INT64' },
    { name: 'dataset_from_index', data: episodeRows.from.map((value) => BigInt(value)), type: 'INT64' },
    { name: 'dataset_to_index', data: episodeRows.to.map((value) => BigInt(value)), type: 'INT64' },
    { name: 'data/chunk_index', data: episodeRows.index.map(() => BigInt(0)), type: 'INT64' },
    { name: 'data/file_index', data: episodeRows.index.map(() => BigInt(0)), type: 'INT64' },
    vectorColumn('tasks', episodeRows.tasks.map((list) => list.map(utf8)), 'STRING'),
  ];
  await writeFile(path.join(staging, 'meta', 'episodes', 'chunk-000', 'file-000.parquet'), parquetBytes(episodeColumns));

  const dataColumns: Column[] = [
    { name: 'episode_index', data: episodeIndex.map((value) => BigInt(Number(value))), type: 'INT64' },
    { name: 'frame_index', data: frameIndex.map((value) => BigInt(Number(value))), type: 'INT64' },
    { name: 'timestamp', data: stampColumn, type: 'DOUBLE' },
    { name: 'task_index', data: taskColumn.map((value) => BigInt(Number(value))), type: 'INT64' },
    vectorColumn('observation.state', stateRows, 'FLOAT'),
    vectorColumn('action', actionRows, 'FLOAT'),
    { name: 'reward', data: rewardRows, type: 'DOUBLE' },
    { name: 'success', data: successRows, type: 'BOOLEAN' },
  ];
  await writeFile(path.join(staging, 'data', 'chunk-000', 'file-000.parquet'), parquetBytes(dataColumns));

  await rm(destination, { recursive: true, force: true });
  await rename(staging, destination);
  return { root: destination, frames };
}

/** The take rows a recording already carries, for a reader that only wants the statuses. */
export async function recordedTakesIn(root: string): Promise<RecordedTake[] | null> {
  try {
    const info = JSON.parse(await readFile(path.join(root, 'meta', 'info.json'), 'utf8')) as { kepler?: { takes?: unknown } };
    return recordedTakesFrom(info.kepler?.takes);
  } catch {
    return null;
  }
}
