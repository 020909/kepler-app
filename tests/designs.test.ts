// @vitest-environment node
/**
 * The design row: written once, frozen, and read back as the design that produced a number.
 *
 * Three properties, each of which fails quietly if it is not held: the row survives the app,
 * a second design for the same sample is refused rather than merged, and the card's sentence is
 * composed from the stored row rather than from the shape of a run.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignBook, designId } from '../src/main/designs/index.ts';
import { designLine, DESIGN_UNKNOWN } from '../src/shared/design.ts';
import type { EvaluationDesign } from '../src/shared/design.ts';

let workspace: string;
let book: DesignBook;

const design = (overrides: Partial<EvaluationDesign> = {}): EvaluationDesign => ({
  sample: { id: 'libero-object-r3', version: 'v3-2026-11-14' },
  pairing: 'paired',
  perArm: 50,
  statistic: 'Wilson 95',
  strata: [
    { name: 'task', levels: 4 },
    { name: 'rig', levels: 2 },
  ],
  resolvesPoints: 11,
  ...overrides,
});

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-designs-'));
  book = new DesignBook({ file: path.join(workspace, 'designs.db') });
});

afterEach(async () => {
  book.close();
  await rm(workspace, { recursive: true, force: true });
});

describe('the design row', () => {
  it('is written with a content id and read back with every field intact', async () => {
    const written = await book.record(design());
    expect(written.id).toBe(await designId(design()));
    const read = book.read(design().sample);
    expect(read).toEqual(written);
    expect(read?.design.strata).toEqual([
      { name: 'task', levels: 4 },
      { name: 'rig', levels: 2 },
    ]);
    expect(read?.design.perArm).toBe(50);
  });

  it('survives the application that wrote it', async () => {
    await book.record(design());
    book.close();
    book = new DesignBook({ file: path.join(workspace, 'designs.db') });
    expect(book.read(design().sample)?.design.statistic).toBe('Wilson 95');
  });

  it('is the same row when the same design is written twice', async () => {
    const first = await book.record(design());
    const second = await book.record(design());
    expect(second.id).toBe(first.id);
    expect(second.recordedAt).toBe(first.recordedAt);
    expect(book.list()).toHaveLength(1);
  });

  it('is frozen: a different design for the same sample is refused, and the first stays', async () => {
    const first = await book.record(design());
    await expect(book.record(design({ perArm: 20 }))).rejects.toThrow(
      /already has a design written at .*a design is written before the evaluation starts and frozen after/,
    );
    expect(book.read(design().sample)?.design.perArm).toBe(first.design.perArm);
  });

  it('lets two versions of the same sample carry two designs', async () => {
    await book.record(design());
    const later = await book.record(
      design({ sample: { id: 'libero-object-r3', version: 'v4-2026-11-20' }, perArm: 100 }),
    );
    expect(later.design.perArm).toBe(100);
    expect(book.list()).toHaveLength(2);
    expect(book.read({ id: 'libero-object-r3', version: 'v3-2026-11-14' })?.design.perArm).toBe(50);
  });
});

describe('the card reads the row', () => {
  it('composes its sentence from the stored design rather than from a shape it inferred', async () => {
    const written = await book.record(design());
    const read = book.read(written.design.sample)!;
    expect(designLine(read.design, 40)).toBe('50 per arm · paired on 40 states · Wilson 95 · strata task 4, rig 2 · resolves 11 pp');
  });

  it('says design unknown only when there is no row, which is a different fact from a bad design', () => {
    expect(book.read({ id: 'nothing-here', version: 'v1' })).toBeNull();
    expect(DESIGN_UNKNOWN).toBe('design unknown');
  });
});

describe('the claim and the row agree', () => {
  it('matches a claim design pin against the stored row, and only when it is the same design', async () => {
    const written = await book.record(design());
    expect(await book.matches(design(), written.id)).toBe(true);
    expect(await book.matches(design({ statistic: 'Newcombe 95' }), written.id)).toBe(false);
    expect(await book.matches(design(), await designId(design({ perArm: 10 })))).toBe(false);
  });
});
