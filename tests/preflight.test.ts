// @vitest-environment node
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parquetWriteBuffer } from 'hyparquet-writer';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rehearse } from '../src/main/preflight/index.ts';
import {
  PREFLIGHT_BUDGET_MS,
  PREFLIGHT_ROWS,
  preflightLine,
  preflightRefusal,
  preflightRowLine,
  type PreflightReport,
} from '../src/shared/preflight.ts';

/**
 * A v3 dataset small enough to write in a test, read back by the product's own reader, so the
 * dataset row of a rehearsal is answered by the same code a person's folder reaches rather than
 * by a stub that agrees with the assertion.
 */
function element(type: string): Record<string, unknown> {
  return type === 'STRING' ? { type: 'BYTE_ARRAY', converted_type: 'UTF8' } : { type };
}

function parquet(columns: readonly Record<string, unknown>[]): Buffer {
  const schema: Record<string, unknown>[] = [{ name: 'root', num_children: columns.length }];
  for (const column of columns) {
    const nested = column['schema'];
    if (Array.isArray(nested)) schema.push(...(nested as Record<string, unknown>[]));
    else schema.push({ name: String(column['name']), ...element(String(column['type'] ?? 'DOUBLE')), repetition_type: 'REQUIRED' });
  }
  const buffer = parquetWriteBuffer({
    columnData: columns.map((column) => ({ name: String(column['name']), data: column['data'] as never })),
    schema: schema as never,
  });
  return Buffer.from(buffer instanceof ArrayBuffer ? buffer : new Uint8Array(buffer as ArrayBufferLike));
}

let root = '';

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kepler-preflight-'));
  await mkdir(path.join(root, 'meta/episodes/chunk-000'), { recursive: true });
  await mkdir(path.join(root, 'data/chunk-000'), { recursive: true });
  await writeFile(
    path.join(root, 'meta/info.json'),
    JSON.stringify({
      codebase_version: 'v3.0',
      robot_type: 'panda',
      total_episodes: 1,
      total_frames: 4,
      total_tasks: 1,
      chunks_size: 1000,
      fps: 10,
      splits: {},
      data_path: 'data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet',
      video_path: null,
      features: { 'observation.state': { dtype: 'float32', shape: [8] } },
    }),
  );
  await writeFile(
    path.join(root, 'meta/tasks.parquet'),
    parquet([
      { name: 'task_index', data: [0] },
      { name: 'task', data: ['push'], type: 'STRING' },
    ]),
  );
  await writeFile(
    path.join(root, 'meta/episodes/chunk-000/file-000.parquet'),
    parquet([
      { name: 'episode_index', data: [0] },
      { name: 'length', data: [4] },
      { name: 'task_index', data: [0] },
      { name: 'data/chunk_index', data: [0] },
      { name: 'data/file_index', data: [0] },
    ]),
  );
  await writeFile(
    path.join(root, 'data/chunk-000/file-000.parquet'),
    parquet([
      { name: 'episode_index', data: [0, 0, 0, 0] },
      { name: 'frame_index', data: [0, 1, 2, 3] },
    ]),
  );
});

afterAll(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
});

const REPORT: PreflightReport = {
  root: '/lab/takes',
  rows: [
    { id: 'dataset', state: 'pass', sentence: '10 episodes, 1 task, 10 fps' },
    { id: 'config', state: 'pass', sentence: '12 values composed, 2 targets resolved' },
    { id: 'checkpoint', state: 'fail', sentence: 'checkpoint: there is nothing at /lab/step-20000' },
    { id: 'interpreter', state: 'pass', sentence: '/env/bin/python answers 3.11.9' },
    { id: 'framework', state: 'pass', sentence: 'torch 2.7.1' },
    { id: 'shape', state: 'absent', sentence: 'neither the config nor the dataset names a policy' },
    { id: 'target', state: 'pass', sentence: 'me/act is a kernel slug this launcher can push to' },
  ],
  elapsedMs: 3210,
  budgetMs: PREFLIGHT_BUDGET_MS,
  complete: true,
};

describe('what a rehearsal says', () => {
  it('answers the seven rows the spec names, in that order', () => {
    expect(PREFLIGHT_ROWS).toEqual(['dataset', 'config', 'checkpoint', 'interpreter', 'framework', 'shape', 'target']);
    expect(REPORT.rows.map((row) => row.id)).toEqual([...PREFLIGHT_ROWS]);
  });

  it('counts each state rather than printing a verdict word', () => {
    const line = preflightLine(REPORT);
    expect(line).toBe('7 rows \u00b7 5 pass \u00b7 1 fails \u00b7 1 not named \u00b7 rehearsed in 3.2 s of 40 s');
    expect(line).not.toMatch(/ready|ok|green|fail(ed)? the run/i);
  });

  it('stops a submit by naming the field that failed, quoting the row', () => {
    expect(preflightRefusal(REPORT)).toBe(
      'preflight: checkpoint: checkpoint: there is nothing at /lab/step-20000',
    );
  });

  it('says how many other rows failed when one failure is not the only one', () => {
    const two: PreflightReport = {
      ...REPORT,
      rows: REPORT.rows.map((row) => (row.id === 'shape' ? { ...row, state: 'fail' as const, sentence: 'shape mismatch' } : row)),
    };
    expect(preflightRefusal(two)).toContain('and 1 more row below');
  });

  it('refuses nothing when no row failed', () => {
    const clean: PreflightReport = { ...REPORT, rows: REPORT.rows.map((row) => ({ ...row, state: 'pass' as const })) };
    expect(preflightRefusal(clean)).toBeNull();
    expect(preflightLine(clean)).toContain('7 pass');
  });

  it('says a rehearsal was cut short rather than letting it read as a pass', () => {
    const cut: PreflightReport = { ...REPORT, elapsedMs: 40_000, complete: false };
    expect(preflightLine(cut)).toContain('the budget cut it short');
  });

  it('writes a row as one line a person can read', () => {
    expect(preflightRowLine(REPORT.rows[2]!)).toContain('checkpoint \u00b7 fail \u00b7');
  });

  it('is forty seconds, and says so in the line it prints', () => {
    expect(PREFLIGHT_BUDGET_MS).toBe(40_000);
  });
});

describe('the rehearsal over a folder', () => {
  it('resolves the dataset it is pointed at', async () => {
    const report = await rehearse({ root });
    const dataset = report.rows.find((row) => row.id === 'dataset');
    expect(dataset?.state).toBe('pass');
    expect(dataset?.sentence).toBe('1 episodes, 1 tasks, 10 fps');
  });

  it('says what was not named instead of failing a check that had no subject', async () => {
    const report = await rehearse({ root });
    const byId = new Map(report.rows.map((row) => [row.id, row]));
    expect(byId.get('config')?.state).toBe('absent');
    expect(byId.get('checkpoint')?.state).toBe('absent');
    expect(byId.get('target')?.state).toBe('absent');
  });

  it('answers a dataset that is not there with a sentence rather than an exception', async () => {
    const report = await rehearse({ root: path.join(root, 'nowhere') });
    const dataset = report.rows.find((row) => row.id === 'dataset');
    expect(dataset?.state).toBe('unknown');
    expect(dataset?.sentence).toContain('meta/info.json');
  });

  it('keeps going after a row fails, because three other reasons hide behind the first', async () => {
    const report = await rehearse({ root: path.join(root, 'nowhere'), slug: 'not-a-slug' });
    expect(report.rows.length).toBe(PREFLIGHT_ROWS.length);
    expect(report.rows.find((row) => row.id === 'target')?.state).toBe('fail');
  });

  it('fails a checkpoint path that holds nothing', async () => {
    const report = await rehearse({ root, checkpoint: path.join(root, 'step-20000') });
    const checkpoint = report.rows.find((row) => row.id === 'checkpoint');
    expect(checkpoint?.state).toBe('fail');
    expect(checkpoint?.sentence).toContain('there is nothing at');
  });

  it('calls a state-less dataset unknown on the shape row rather than matching nothing to nothing', async () => {
    const report = await rehearse({ root: path.join(root, 'nowhere') });
    const shape = report.rows.find((row) => row.id === 'shape');
    expect(shape?.state).toBe('unknown');
  });

  it('marks the rows it never reached when the budget is already spent', async () => {
    const report = await rehearse({ root }, { budgetMs: 0 });
    expect(report.complete).toBe(false);
    expect(report.rows.every((row) => row.state === 'unknown')).toBe(true);
  });
});
