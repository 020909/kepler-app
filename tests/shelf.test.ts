// @vitest-environment node
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parameterCount, readShelf } from '../src/main/shelf/index.ts';
import {
  actionsFor,
  cellLine,
  diffCells,
  formatBytes,
  shelfBudgetLine,
  shelfLine,
  shelfRefusal,
  type ShelfCell,
} from '../src/shared/shelf.ts';

/**
 * A safetensors file whose header declares `shapes`, written as the format writes it: eight bytes
 * of little-endian header length, then that many bytes of JSON, then the data. Only the header is
 * ever read, so the data here is a marker rather than megabytes of floats.
 */
function safetensors(shapes: Record<string, readonly number[]>): Buffer {
  const header: Record<string, unknown> = {};
  let offset = 0;
  for (const [name, shape] of Object.entries(shapes)) {
    const bytes = shape.reduce((product, size) => product * size, 1) * 4;
    header[name] = { dtype: 'F32', shape, data_offsets: [offset, offset + bytes] };
    offset += bytes;
  }
  const json = Buffer.from(JSON.stringify(header), 'utf8');
  const prefix = Buffer.alloc(8);
  prefix.writeBigUInt64LE(BigInt(json.length));
  return Buffer.concat([prefix, json, Buffer.alloc(offset)]);
}

const WEIGHTS_SHAPES = { 'model.layers.0.weight': [4, 4], 'model.layers.0.bias': [4] };

let workspace = '';

beforeAll(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-shelf-'));
});

afterAll(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('the parameter count comes from the header', () => {
  it('is the product of every tensor shape, without the metadata object', async () => {
    const file = path.join(workspace, 'count.safetensors');
    await writeFile(file, safetensors({ ...WEIGHTS_SHAPES, __metadata__: [] as unknown as number[] }));
    expect(await parameterCount(file)).toBe(20);
  });

  it('answers null for a file that is not safetensors, rather than guessing', async () => {
    const file = path.join(workspace, 'junk.safetensors');
    await writeFile(file, 'not a header at all');
    expect(await parameterCount(file)).toBeNull();
  });

  it('answers null for a file that is not there', async () => {
    expect(await parameterCount(path.join(workspace, 'missing.safetensors'))).toBeNull();
  });

  it('refuses a header that claims more bytes than the file holds', async () => {
    const file = path.join(workspace, 'overrun.safetensors');
    const prefix = Buffer.alloc(8);
    prefix.writeBigUInt64LE(4096n);
    await writeFile(file, Buffer.concat([prefix, Buffer.from('{"a":1}', 'utf8')]));
    expect(await parameterCount(file)).toBeNull();
  });
});

describe('a shelf is a run folder read, not a list of file names', () => {
  it('separates a resumable step from a weights-only one and a record', async () => {
    const root = path.join(workspace, 'resume-run');
    await mkdir(root, { recursive: true });
    const full = path.join(root, 'checkpoints', '020000');
    await mkdir(full, { recursive: true });
    await writeFile(path.join(full, 'model.safetensors'), safetensors(WEIGHTS_SHAPES));
    await writeFile(path.join(full, 'optimizer.pt'), 'adam state');
    await writeFile(path.join(full, 'training_state.pt'), 'sampler offset');
    await writeFile(path.join(full, 'metrics.json'), JSON.stringify({ coverage: 0.61 }));
    await writeFile(path.join(full, 'marks.txt'), 'held the cube\nstalled at 400\n');
    const weights = path.join(root, 'checkpoints', '030000');
    await mkdir(weights, { recursive: true });
    await writeFile(path.join(weights, 'model.safetensors'), safetensors(WEIGHTS_SHAPES));
    await writeFile(path.join(root, 'train_config.json'), '{"batch_size":8}');

    const report = await readShelf(root);

    expect(report.absence).toBeNull();
    const [first, second] = report.cells;
    expect(first.name).toBe('020000');
    expect(first.step).toBe(20000);
    expect(first.kind).toBe('resume');
    expect(first.parameters).toBe(20);
    expect(first.metric).toBeCloseTo(0.61);
    expect(first.marks).toEqual(['held the cube', 'stalled at 400']);
    expect(first.configHash).not.toBeNull();
    expect(second.kind).toBe('weights-only');
    expect(second.metric).toBeNull();
    expect(second.marks).toEqual([]);
    expect(report.bytes).toBe(report.cells.reduce((total, cell) => total + cell.bytes, 0));
    expect(report.bytes).toBeGreaterThan(0);
  });

  it('reports `last` as the step it points at, not as a second checkpoint', async () => {
    const root = path.join(workspace, 'link-run');
    await mkdir(path.join(root, 'checkpoints'), { recursive: true });
    await mkdir(path.join(root, 'checkpoints', '010000'), { recursive: true });
    await writeFile(path.join(root, 'checkpoints', '010000', 'model.safetensors'), safetensors(WEIGHTS_SHAPES));
    await symlink(path.join(root, 'checkpoints', '010000'), path.join(root, 'checkpoints', 'last'));

    const report = await readShelf(root);

    expect(report.cells.map((cell) => cell.name)).toEqual(['010000']);
  });

  it('says which absence it is: a run that wrote no checkpoints, or no run at all', async () => {
    const bare = path.join(workspace, 'bare-run');
    await mkdir(bare, { recursive: true });
    const noCheckpoints = await readShelf(bare);
    expect(noCheckpoints.cells).toEqual([]);
    expect(noCheckpoints.absence).toContain('holds no checkpoints folder');

    const gone = await readShelf(path.join(workspace, 'never-was'));
    expect(gone.absence).toContain('is not there');
  });

  it('echoes the budget it was measured against', async () => {
    const root = path.join(workspace, 'budget-run');
    await mkdir(path.join(root, 'checkpoints', '001000'), { recursive: true });
    await writeFile(path.join(root, 'checkpoints', '001000', 'model.safetensors'), safetensors(WEIGHTS_SHAPES));

    const report = await readShelf(root, { budgetBytes: 32 });

    expect(report.budgetBytes).toBe(32);
    expect(shelfBudgetLine(report)).toContain('over');
    const generous = await readShelf(root, { budgetBytes: 1_000_000 });
    expect(shelfBudgetLine(generous)).toContain('left');
    expect(shelfBudgetLine(await readShelf(root))).toContain('no budget is declared');
  });
});

describe('what a cell offers follows from the files beside its weights', () => {
  const cell = (kind: ShelfCell['kind']): ShelfCell => ({
    step: 20000,
    name: '020000',
    path: '/tmp/020000',
    bytes: 84 * 1024 * 1024,
    writtenAt: '2026-11-26T00:00:00.000Z',
    kind,
    parameters: 20,
    metric: 0.61,
    marks: [],
    configHash: null,
  });

  it('offers a resume only when the optimizer and the training state are there', () => {
    expect(actionsFor(cell('resume'))).toContain('resume');
    expect(actionsFor(cell('weights-only'))).not.toContain('resume');
    expect(actionsFor(cell('record'))).toEqual(['export', 'delete']);
  });

  it('names the files a resume is missing rather than saying it is not resumable', () => {
    expect(shelfRefusal(cell('resume'), 'resume')).toBeNull();
    expect(shelfRefusal(cell('weights-only'), 'resume')).toContain('optimizer');
    expect(shelfRefusal(cell('empty'), 'resume')).toContain('nothing to resume from');
    expect(shelfRefusal(cell('empty'), 'diff')).toContain('nothing to compare');
  });

  it('reads as one line a person can act on', () => {
    expect(cellLine(cell('resume'))).toBe('step 20000 \u00b7 84 MB \u00b7 resumable \u00b7 metric 0.61 \u00b7 0.0 M parameters');
    expect(shelfLine({ root: '', cells: [], bytes: 0, budgetBytes: null, elapsedMs: 0, absence: null })).toBe(
      'no checkpoint on disk',
    );
    expect(formatBytes(1536)).toBe('2 kB');
  });

  it('differences two cells on the fields a shelf can read', () => {
    const same = diffCells(cell('resume'), cell('resume'));
    expect(same.same).toBe(true);
    const moved = diffCells(cell('resume'), { ...cell('weights-only'), step: 30000, metric: 0.72 });
    expect(moved.same).toBe(false);
    expect(moved.lines).toEqual(['step 20000 \u2192 30000', 'resume \u2192 weights-only', 'metric 0.610 \u2192 0.720']);
  });
});
