// @vitest-environment node
/**
 * The ledger: what a dataset's takes add up to, and what the refused ones were refused for.
 *
 * The counts are arithmetic over the table's own rows and the judgements come from the folder's
 * verdict ledger, so these tests hold three promises: a take nobody judged is `unjudged` rather
 * than kept, a rejection carries its closed-list code, and a dataset that cannot be read says so
 * instead of reporting a ledger of zero takes.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parquetWriteBuffer } from 'hyparquet-writer';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readTakeLedger } from '../src/main/take-ledger/index.ts';
import {
  cadenceLine,
  cadenceOf,
  countsOf,
  judgementOf,
  ledgerAbsence,
  ledgerLine,
  reasonLine,
  reasonsOf,
  type LedgerTake,
} from '../src/shared/take-ledger.ts';

const FRAMES = 8;
const JOINT_ROWS = 3;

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

/** Episode 1's arm stands still from frame 2 for five frames; the other two never repeat. */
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

function take(over: Partial<LedgerTake> = {}): LedgerTake {
  return { take: 0, verdict: 'pass', reason: null, stalled: false, ...over };
}

describe('the counts', () => {
  it('splits the takes into kept, rejected and unjudged, and never folds the last into the first', () => {
    const counts = countsOf([
      take({ take: 0, verdict: 'pass' }),
      take({ take: 1, verdict: 'warn', reason: 'joint-lag' }),
      take({ take: 2, verdict: 'fail', reason: 'camera-stall' }),
      take({ take: 3, verdict: 'none', stalled: true }),
      take({ take: 4, verdict: 'unknown' }),
    ]);
    expect(counts).toEqual({ started: 5, kept: 2, rejected: 1, unjudged: 2, stalls: 1 });
    expect(ledgerLine(counts)).toBe('5 takes · 2 kept · 1 rejected · 2 unjudged · 1 stall');
  });

  it('reads an empty dataset as no takes rather than a kept rate of one', () => {
    const counts = countsOf([]);
    expect(ledgerLine(counts)).toBe('0 takes · 0 kept · 0 rejected · 0 stalls');
    expect(ledgerAbsence(null, counts)).toBe('this dataset holds no takes, so there is nothing to count');
  });

  it('carries the refusal codes, most frequent first', () => {
    const reasons = reasonsOf([
      take({ verdict: 'fail', reason: 'camera-stall' }),
      take({ verdict: 'fail', reason: 'camera-stall' }),
      take({ verdict: 'fail', reason: 'grasp-slipped' }),
      take({ verdict: 'fail', reason: null }),
      take({ verdict: 'pass' }),
    ]);
    expect(reasons).toEqual([
      { reason: 'camera-stall', count: 2 },
      { reason: 'grasp-slipped', count: 1 },
      { reason: 'no reason recorded', count: 1 },
    ]);
    expect(reasonLine(reasons)).toBe('2 camera-stall · 1 grasp-slipped · 1 no reason recorded');
    expect(reasonLine([])).toBe('no take is rejected');
  });

  it('says what a take is, including a caveat and an unjudged one', () => {
    expect(judgementOf(take({ verdict: 'pass' }))).toBe('kept');
    expect(judgementOf(take({ verdict: 'warn', reason: 'joint-lag' }))).toBe('kept with a caveat · joint-lag');
    expect(judgementOf(take({ verdict: 'fail', reason: 'camera-stall' }))).toBe('rejected · camera-stall');
    expect(judgementOf(take({ verdict: 'fail' }))).toBe('rejected · no reason recorded');
    expect(judgementOf(take({ verdict: 'none' }))).toBe('unjudged');
  });
});

describe('the cadence', () => {
  it('measures each channel from frames and seconds, and skips a take that states neither', () => {
    const readings = cadenceOf(
      [
        { frames: 100, seconds: 10 },
        { frames: 99, seconds: 10 },
        { frames: 0, seconds: 0 },
      ],
      ['observation.images.wrist', 'observation.images.overhead'],
      10,
    );
    expect(readings).toHaveLength(2);
    expect(readings[0]).toEqual({
      channel: 'observation.images.wrist',
      declared: 10,
      slowest: 9.9,
      fastest: 10,
      measured: 2,
    });
    expect(cadenceLine(readings[0]!)).toBe('observation.images.wrist · declared 10 fps · measured 9.9-10.0 fps over 2 takes');
  });

  it('names the joint channel when the dataset carries no video, and says so when nothing is measurable', () => {
    const readings = cadenceOf([], [], 10);
    expect(readings).toHaveLength(1);
    expect(readings[0]!.channel).toBe('observation.state');
    expect(cadenceLine(readings[0]!)).toBe('observation.state · declared 10 fps · no take states enough to measure it');
  });
});

describe('the ledger over a dataset', () => {
  let root = '';

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'kepler-ledger-'));
    await mkdir(path.join(root, 'meta/episodes/chunk-000'), { recursive: true });
    await mkdir(path.join(root, 'data/chunk-000'), { recursive: true });
    await writeFile(
      path.join(root, 'meta/info.json'),
      JSON.stringify({
        codebase_version: 'v3.0',
        robot_type: 'panda',
        total_episodes: 3,
        total_frames: 3 * FRAMES,
        total_tasks: 1,
        chunks_size: 1000,
        fps: 10,
        splits: { train: '0:3' },
        data_path: 'data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet',
        video_path: 'videos/chunk-{chunk_index:03d}/{video_key}/episode_{episode_index:06d}.mp4',
        features: {
          'observation.state': { dtype: 'float32', shape: [JOINT_ROWS] },
          'observation.images.wrist': { dtype: 'video', shape: [480, 640, 3] },
        },
      }),
    );
    await writeFile(
      path.join(root, 'meta/tasks.parquet'),
      parquet([
        { name: 'task_index', data: [0] },
        { name: 'task', data: ['stack the blocks'], type: 'STRING' },
      ]),
    );
    await writeFile(
      path.join(root, 'meta/episodes/chunk-000/file-000.parquet'),
      parquet([
        { name: 'episode_index', data: [0, 1, 2] },
        { name: 'length', data: [FRAMES, FRAMES, FRAMES] },
        { name: 'task_index', data: [0, 0, 0] },
        { name: 'dataset_from_index', data: [0, FRAMES, FRAMES * 2] },
        { name: 'dataset_to_index', data: [FRAMES, FRAMES * 2, FRAMES * 3] },
        { name: 'data/chunk_index', data: [0, 0, 0] },
        { name: 'data/file_index', data: [0, 0, 0] },
        listColumn('tasks', [[0].map(() => 'stack the blocks'), ['stack the blocks'], ['stack the blocks']], 'STRING'),
        { name: 'timestamp', data: [0, 0, 0] },
        listColumn('stats/observation.state/min', [[0, 0, 0], [0, 0, 0], [0, 0, 0]]),
      ]),
    );
    const rows: Record<string, unknown>[] = [];
    for (let episode = 0; episode < 3; episode += 1) {
      for (let frame = 0; frame < FRAMES; frame += 1) {
        rows.push({
          'observation.state': states(episode)[frame]!,
          action: [0.1, 0.1, 0.1],
          timestamp: frame / 10,
          frame_index: frame,
          episode_index: episode,
          index: episode * FRAMES + frame,
          task_index: 0,
        });
      }
    }
    await writeFile(
      path.join(root, 'data/chunk-000/file-000.parquet'),
      parquet([
        listColumn('observation.state', rows.map((row) => row['observation.state'] as number[])),
        listColumn('action', rows.map((row) => row['action'] as number[])),
        { name: 'timestamp', data: rows.map((row) => row['timestamp']) },
        { name: 'frame_index', data: rows.map((row) => row['frame_index']) },
        { name: 'episode_index', data: rows.map((row) => row['episode_index']) },
        { name: 'index', data: rows.map((row) => row['index']) },
        { name: 'task_index', data: rows.map((row) => row['task_index']) },
      ]),
    );
  });

  afterAll(async () => {
    if (root !== '') await rm(root, { recursive: true, force: true });
  });

  it('counts the takes the dataset holds and joins the folder judgements onto them', async () => {
    const ledger = await readTakeLedger({
      root,
      verdicts: new Map([
        [0, { value: 'pass', reason: 'claim-holds' }],
        [1, { value: 'fail', reason: 'camera-stall' }],
      ]),
    });
    expect(ledger.absence).toBeNull();
    expect(ledger.counts.started).toBe(3);
    expect(ledger.counts.kept).toBe(1);
    expect(ledger.counts.rejected).toBe(1);
    expect(ledger.counts.unjudged).toBe(1);
    expect(ledger.line).toBe('3 takes · 1 kept · 1 rejected · 1 unjudged · 1 stall');
    expect(ledger.reasonLine).toBe('1 camera-stall');
    expect(ledger.takes.find((one) => one.take === 1)).toEqual({
      take: 1,
      verdict: 'fail',
      reason: 'camera-stall',
      stalled: true,
    });
    expect(ledger.cadence.map((reading) => reading.channel)).toEqual(['observation.images.wrist']);
  });

  it('reports every take unjudged when the folder holds no verdicts, rather than every take kept', async () => {
    const ledger = await readTakeLedger({ root });
    expect(ledger.counts).toEqual({ started: 3, kept: 0, rejected: 0, unjudged: 3, stalls: 1 });
    expect(ledger.reasonLine).toBe('no take is rejected');
  });

  it('says why there is no ledger when there is no dataset to read', async () => {
    const missing = await readTakeLedger({ root: path.join(root, 'nowhere') });
    expect(missing.absence).toContain('info.json');
    expect(missing.counts.started).toBe(0);

    const none = await readTakeLedger({ root: '   ' });
    expect(none.absence).toBe('no dataset is open, so there is no ledger to count');
  });
});
