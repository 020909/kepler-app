// @vitest-environment node
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parquetWriteBuffer } from 'hyparquet-writer';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  STALL_MIN_FRAMES,
  STALL_TOLERANCE,
  TakeQueryBook,
  longestFreeze,
  readTakeTable,
} from '../src/main/takes/index.ts';
import {
  addFilter,
  chipName,
  defaultTakeQuery,
  opsFor,
  querySentence,
  removeFilter,
  runTakeQuery,
  setFilter,
  type TakeRow,
} from '../src/shared/takes.ts';

/**
 * A v3 dataset with three episodes: one where the gripper holds, one where it does not, and one
 * whose instruction differs. Written by the same parquet writer the demo folder uses and read
 * back by the product's own reader, so the table a test asserts over is one a real folder would
 * produce rather than a literal retyped here.
 */
const FRAMES = 8;
const JOINT_ROWS = 3;
const TASKS = ['stack the blocks', 'fold the cloth', 'stack the blocks'];

function element(type: string): Record<string, unknown> {
  return type === 'STRING' ? { type: 'BYTE_ARRAY', converted_type: 'UTF8' } : { type };
}

function listColumn(name: string, rows: unknown[][], elementType = 'DOUBLE'): Record<string, unknown> {
  return {
    name,
    data: rows,
    schema: [
      { name, repetition_type: 'REQUIRED', num_children: 1, converted_type: 'LIST' },
      { name: 'list', repetition_type: 'REPEATED', num_children: 1 },
      { name: 'element', ...element(elementType), repetition_type: 'REQUIRED' },
    ],
  };
}

function parquet(columns: readonly Record<string, unknown>[]): Buffer {
  const schema: Record<string, unknown>[] = [{ name: 'root', num_children: columns.length }];
  for (const column of columns) {
    const nested = column['schema'];
    if (Array.isArray(nested)) schema.push(...(nested as Record<string, unknown>[]));
    else
      schema.push({
        name: String(column['name']),
        ...element(String(column['type'] ?? 'DOUBLE')),
        repetition_type: 'REQUIRED',
      });
  }
  const buffer = parquetWriteBuffer({
    columnData: columns.map((column) => ({ name: String(column['name']), data: column['data'] as never })),
    schema: schema as never,
  });
  return Buffer.from(buffer instanceof ArrayBuffer ? buffer : new Uint8Array(buffer as ArrayBufferLike));
}

/** Episode 1's arm stands still from frame 2 for five frames; the others never repeat. */
function states(episode: number): number[][] {
  const frames: number[][] = [];
  let frozen: number[] | null = null;
  for (let frame = 0; frame < FRAMES; frame += 1) {
    const held = episode === 1 && frame >= 2 && frame < 2 + 5;
    if (held && frozen !== null) {
      frames.push([...frozen]);
      continue;
    }
    const pose = [frame * 0.1 + episode, frame * 0.2, frame * 0.3];
    frozen = pose;
    frames.push(pose);
  }
  return frames;
}

let root = '';

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kepler-takes-'));
  await mkdir(path.join(root, 'meta/episodes/chunk-000'), { recursive: true });
  await mkdir(path.join(root, 'data/chunk-000'), { recursive: true });

  const info = {
    codebase_version: 'v3.0',
    robot_type: 'panda',
    total_episodes: 3,
    total_frames: 3 * FRAMES,
    total_tasks: 2,
    chunks_size: 1000,
    fps: 10,
    splits: { train: '0:3' },
    data_path: 'data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet',
    video_path: null,
    features: {
      'observation.state': { dtype: 'float32', shape: [JOINT_ROWS] },
    },
  };
  await writeFile(path.join(root, 'meta/info.json'), JSON.stringify(info));

  await writeFile(
    path.join(root, 'meta/tasks.parquet'),
    parquet([
      { name: 'task_index', data: TASKS.map((_, at) => at) },
      { name: 'task', data: TASKS, type: 'STRING' },
    ]),
  );

  await writeFile(
    path.join(root, 'meta/episodes/chunk-000/file-000.parquet'),
    parquet([
      { name: 'episode_index', data: [0, 1, 2] },
      { name: 'length', data: [FRAMES, FRAMES, FRAMES] },
      { name: 'task_index', data: [0, 1, 0] },
      { name: 'dataset_from_index', data: [0, FRAMES, FRAMES * 2] },
      { name: 'dataset_to_index', data: [FRAMES, FRAMES * 2, FRAMES * 3] },
      { name: 'data/chunk_index', data: [0, 0, 0] },
      { name: 'data/file_index', data: [0, 0, 0] },
      listColumn('tasks', TASKS.map((task) => [task]), 'STRING'),
    ]),
  );

  const allStates: number[][] = [...states(0), ...states(1), ...states(2)];
  await writeFile(
    path.join(root, 'data/chunk-000/file-000.parquet'),
    parquet([
      { name: 'episode_index', data: [0, 1, 2].flatMap((episode) => Array.from({ length: FRAMES }, () => episode)) },
      { name: 'frame_index', data: [0, 1, 2].flatMap(() => Array.from({ length: FRAMES }, (_, frame) => frame)) },
      listColumn('observation.state', allStates),
    ]),
  );
});

afterAll(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
});

describe('the longest stall in a take', () => {
  it('measures the run and where it starts', () => {
    expect(longestFreeze([[0, 0], [1, 1], [1, 1], [1, 1], [1, 1], [2, 2]])).toEqual({ frames: 4, from: 1 });
  });

  it('answers one frame for an arm that never stops', () => {
    expect(longestFreeze([[0], [1], [2], [3]]).frames).toBe(1);
  });

  it('treats an empty take as no stall rather than an error', () => {
    expect(longestFreeze([])).toEqual({ frames: 0, from: -1 });
  });

  /** Measured on libero: no joint repeats a value bitwise, while the arm holds within 1e-4. */
  it('counts a stillness that drifts by encoder noise as a stall', () => {
    const held = [[0.5, 1], [0.50002, 1.00001], [0.50001, 1.00002], [0.50003, 1], [0.9, 1]];
    expect(longestFreeze(held)).toEqual({ frames: 4, from: 0 });
  });

  it('is not stalled when a single joint is still moving', () => {
    const moving = [[0.5, 1], [0.5, 1.001], [0.5, 1.002], [0.5, 1.003]];
    expect(longestFreeze(moving).frames).toBe(1);
  });

  it('says the tolerance it uses, so the column can be argued with', () => {
    expect(STALL_TOLERANCE).toBe(1e-4);
  });
});

describe('the take table over a real dataset', () => {
  it('reads every episode the dataset declares, with the task and the frames', async () => {
    const table = await readTakeTable(root);
    expect(table.absence).toBeNull();
    expect(table.read).toBe(3);
    expect(table.total).toBe(3);
    expect(table.complete).toBe(true);
    expect(table.rows.map((row) => row.take_id)).toEqual([0, 1, 2]);
    expect(table.rows[1]?.task).toBe('fold the cloth');
    expect(table.rows[0]?.frames).toBe(FRAMES);
    expect(table.rows[0]?.seconds).toBeCloseTo(FRAMES / 10, 6);
  });

  it('finds the one take that stalled, and the frame it started at', async () => {
    const table = await readTakeTable(root);
    const held = table.rows.filter((row) => row.stalled === true);
    expect(held.map((row) => row.take_id)).toEqual([1]);
    /** Frame 1 is where the arm stopped: frames 1 through 5 carry one pose. */
    expect(held[0]?.worst_frame).toBe(1);
    expect(table.rows[0]?.stalled).toBe(false);
  });

  it('carries the largest absolute joint reading, from the frames rather than a summary', async () => {
    const table = await readTakeTable(root);
    /** Episode 2's first joint runs 2.0 … 2.7, which is the largest reading in the folder. */
    expect(table.rows[2]?.max_joint_margin).toBeCloseTo(2.7, 5);
    expect(table.rows[0]?.max_joint_margin).toBeCloseTo(2.1, 5);
  });

  it('says how much of the dataset it read when the read is bounded', async () => {
    const table = await readTakeTable(root, { limit: 2 });
    expect(table.read).toBe(2);
    expect(table.total).toBe(3);
    expect(table.complete).toBe(false);
  });

  it('joins the verdicts a person recorded', async () => {
    const table = await readTakeTable(root, { verdicts: new Map([[2, 'pass']]) });
    expect(table.rows.find((row) => row.take_id === 2)?.verdict).toBe('pass');
    expect(table.rows.find((row) => row.take_id === 0)?.verdict).toBe('none');
    expect(table.keptRate?.value).toBe(1);
  });

  it('refuses a folder that is not a dataset, in a sentence rather than an exception', async () => {
    const table = await readTakeTable(path.join(root, 'nowhere'));
    expect(table.rows).toEqual([]);
    expect(table.absence).toContain('meta/info.json');
  });
});

const ROWS: readonly TakeRow[] = [
  { take_id: 0, task: 'stack the blocks', frames: 60, seconds: 6, stalled: true, max_joint_margin: 1.2, verdict: 'pass', worst_frame: 20 },
  { take_id: 1, task: 'fold the cloth', frames: 60, seconds: 6, stalled: false, max_joint_margin: 0.8, verdict: 'fail', worst_frame: null },
  { take_id: 2, task: 'stack the blocks', frames: 90, seconds: 9, stalled: true, max_joint_margin: 1.9, verdict: 'none', worst_frame: 12 },
];

describe('the query a person builds', () => {
  it('answers "every take where the gripper stalled and the task was stack the blocks"', () => {
    let built = addFilter(defaultTakeQuery(), 'stalled');
    built = setFilter(built, 0, { value: 'true' });
    built = addFilter(built, 'task');
    built = setFilter(built, 1, { op: 'contains', value: 'stack' });
    const result = runTakeQuery(ROWS, built);
    expect(result.refusal).toBeNull();
    expect(result.rows.map((row) => row.take_id)).toEqual([0, 2]);
    expect(result.matched).toBe(2);
    expect(querySentence(built)).toBe('stalled is true and task contains "stack"');
  });

  it('compares numbers with the operators its kind allows', () => {
    const built = setFilter(addFilter(defaultTakeQuery(), 'max_joint_margin'), 0, { op: '>', value: '1' });
    expect(runTakeQuery(ROWS, built).rows.map((row) => row.take_id)).toEqual([0, 2]);
  });

  it('offers no comparison a column cannot take', () => {
    expect(opsFor('task')).toEqual(['=', '!=', 'contains']);
    expect(opsFor('stalled')).toEqual(['=', '!=']);
    expect(opsFor('frames')).not.toContain('contains');
  });

  it('refuses a comparison the column cannot take, naming the column', () => {
    const built = setFilter(addFilter(defaultTakeQuery(), 'stalled'), 0, { op: '>', value: 'true' });
    const result = runTakeQuery(ROWS, built);
    expect(result.rows).toEqual([]);
    expect(result.refusal).toContain('stalled');
  });

  it('refuses a value that is not a number', () => {
    const built = setFilter(addFilter(defaultTakeQuery(), 'frames'), 0, { value: 'many' });
    expect(runTakeQuery(ROWS, built).refusal).toContain('frames is a number');
  });

  it('refuses a boolean that is neither', () => {
    const built = setFilter(addFilter(defaultTakeQuery(), 'stalled'), 0, { value: 'yes' });
    expect(runTakeQuery(ROWS, built).refusal).toContain('true or false');
  });

  it('never treats a null cell as a match, so an unanswerable column filters nothing', () => {
    const unknown: TakeRow = { ...ROWS[0]!, take_id: 9, stalled: null, max_joint_margin: null };
    const built = setFilter(addFilter(defaultTakeQuery(), 'stalled'), 0, { value: 'false' });
    const result = runTakeQuery([...ROWS, unknown], built);
    expect(result.rows.map((row) => row.take_id)).toEqual([1]);
  });

  it('caps the rows and orders them both ways', () => {
    const limited = { ...defaultTakeQuery(), limit: 2 };
    expect(runTakeQuery(ROWS, limited).rows.map((row) => row.take_id)).toEqual([0, 1]);
    expect(runTakeQuery(ROWS, limited).matched).toBe(3);
    expect(runTakeQuery(ROWS, { ...limited, order: 'desc' }).rows.map((row) => row.take_id)).toEqual([2, 1]);
  });

  it('drops a filter without disturbing the others', () => {
    let built = addFilter(defaultTakeQuery(), 'task');
    built = addFilter(built, 'frames');
    expect(removeFilter(built, 0).where.map((filter) => filter.column)).toEqual(['frames']);
  });

  it('names a chip by its question rather than by its position', () => {
    const held = setFilter(addFilter(defaultTakeQuery(), 'stalled'), 0, { value: 'true' });
    expect(chipName(held)).toBe('stalled');
    const notHeld = setFilter(addFilter(defaultTakeQuery(), 'stalled'), 0, { value: 'false' });
    expect(chipName(notHeld)).toBe('stalled not');
    expect(chipName(defaultTakeQuery())).toBe('every take');
  });
});

describe('the saved questions', () => {
  it('saves a question under a name, replaces it by that name, and removes it by id', async () => {
    const file = path.join(await mkdtemp(path.join(tmpdir(), 'kepler-chips-')), 'take-queries.json');
    const book = new TakeQueryBook(file);
    expect(book.list()).toEqual([]);

    const query = setFilter(addFilter(defaultTakeQuery(), 'stalled'), 0, { value: 'true' });
    const chip = book.save({ name: 'stalled gripper', query });
    expect(chip.name).toBe('stalled gripper');
    expect(chipName(query)).toBe('stalled');
    expect(book.list()).toHaveLength(1);

    const again = book.save({ name: 'stalled gripper', query });
    expect(again.id).toBe(chip.id);
    expect(book.list()).toHaveLength(1);

    expect(book.remove(chip.id)).toEqual([]);
    expect(book.list()).toEqual([]);
  });

  it('refuses a chip with no name, because two chips a person cannot tell apart are one chip', async () => {
    const file = path.join(await mkdtemp(path.join(tmpdir(), 'kepler-chips-')), 'take-queries.json');
    expect(() => new TakeQueryBook(file).save({ name: '   ', query: defaultTakeQuery() })).toThrow(/name/);
  });

  it('keeps the query it was saved with, so a chip is the question and not a result', async () => {
    const file = path.join(await mkdtemp(path.join(tmpdir(), 'kepler-chips-')), 'take-queries.json');
    const book = new TakeQueryBook(file);
    const query = setFilter(addFilter(defaultTakeQuery(), 'frames'), 0, { op: '>=', value: '60' });
    book.save({ name: 'long takes', query });
    const [chip] = new TakeQueryBook(file).list();
    expect(chip?.query.where).toEqual([{ column: 'frames', op: '>=', value: '60' }]);
    expect(chip?.query.select).toEqual(defaultTakeQuery().select);
  });
});

describe('the stall threshold', () => {
  it('is three frames, so a two-frame stillness is not a stall', () => {
    expect(STALL_MIN_FRAMES).toBe(3);
    expect(longestFreeze([[1], [1], [2], [3]]).frames).toBe(2);
  });
});
