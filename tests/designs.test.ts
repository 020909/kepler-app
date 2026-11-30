// @vitest-environment node
/**
 * The design row: written once, frozen, and read back as the design that produced a number.
 *
 * Three properties, each of which fails quietly if it is not held: the row survives the app,
 * a second design for the same sample is refused rather than merged, and the card's sentence is
 * composed from the stored row rather than from the shape of a run.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import Database from 'better-sqlite3';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignBook, designId } from '../src/main/designs/index.ts';
import { designLine, DESIGN_UNKNOWN, membershipOf } from '../src/shared/design.ts';
import { changedField } from '../src/main/designs/index.ts';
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
  unit: 'episode',
  nesting: 'training-seed',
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
    expect(designLine(read.design, 40)).toBe(
      '50 per arm · paired on 40 states · Wilson 95 · strata task 4, rig 2 · resolves 11 pp · episodes nested in training seeds',
    );
  });

  it('keeps the count of states the design was written over, and reads it back with the row', async () => {
    const written = await book.record(design({ sample: { id: 'counted', version: 'v1' } }), 40);
    expect(written.sampleCount).toBe(40);
    const read = book.read({ id: 'counted', version: 'v1' });
    expect(read?.sampleCount).toBe(40);
    // The card's sentence is composed from the record's own count, not from whatever is open.
    expect(designLine(read!.design, read!.sampleCount)).toContain('paired on 40 states');
  });

  it('names the field a second design changed, so the refusal can be acted on', async () => {
    await book.record(design());
    await expect(book.record(design({ statistic: 'Newcombe 95' }))).rejects.toThrow(/changes the statistic/);
    await expect(book.record(design({ strata: [{ name: 'task', levels: 5 }] }))).rejects.toThrow(/changes the strata/);
    await expect(book.record(design({ resolvesPoints: 9 }))).rejects.toThrow(/changes the smallest difference it resolves/);
    expect(changedField(design(), design({ pairing: 'unpaired' }))).toBe('the arm pairing');
    expect(changedField(design(), design({ perArm: 12 }))).toBe('the number per arm');
    expect(changedField(design(), design({ unit: 'state' }))).toBe('what one independent observation is');
    expect(changedField(design(), design({ nesting: 'scene' }))).toBe('what the observation is nested in');
    await expect(book.record(design({ unit: 'state' }))).rejects.toThrow(/changes what one independent observation is/);
    await expect(book.record(design({ nesting: 'scene' }))).rejects.toThrow(/changes what the observation is nested in/);
  });

  it('counts membership from the sample\'s own states and the evaluation\'s own episodes', () => {
    const sample = {
      states: Array.from({ length: 50 }, (_, index) => ({ index })),
      excluded: [
        { episode: 3 },
        { episode: 11 },
        { episode: 40 },
        { episode: 44 },
      ],
    };
    // The evaluation named 47 of the 50 episodes and four of those are quarantined, so 43 are in the
    // number, 4 are out by an exclusion, and 3 were never run — the counts the record's own numbers
    // produce, rather than a fixture's.
    const scored = Array.from({ length: 49 }, (_, at) => at).filter((episode) => episode !== 7 && episode !== 9);
    const membership = membershipOf(sample, scored);
    expect(membership).toEqual({ scored: 43, total: 50, quarantined: 4, notRun: 3 });
    expect(membership.scored + membership.quarantined + membership.notRun).toBe(membership.total);
    // An episode the evaluation never named is not run, not a zero.
    expect(membershipOf(sample, []).notRun).toBe(46);
    expect(membershipOf(sample, []).scored).toBe(0);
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

describe('the seventh and eighth fields', () => {
  it('are stored with the row and named by the sentence', async () => {
    const written = await book.record(design({ unit: 'episode', nesting: 'training-seed' }));
    expect(written.design.unit).toBe('episode');
    expect(written.design.nesting).toBe('training-seed');
    expect(designLine(written.design, 40)).toContain('episodes nested in training seeds');
  });

  it('refuse a new design that does not say what one independent observation is', async () => {
    await expect(book.record(design({ unit: null }))).rejects.toThrow(/one independent observation/);
    await expect(book.record(design({ nesting: null }))).rejects.toThrow(/nested in/);
    expect(book.list()).toHaveLength(0);
  });

  it('read a row written before the field existed as unknown rather than defaulting it', async () => {
    await book.record(design());
    book.close();
    // The row a build before 30 November 2026 wrote: the columns exist and hold nothing.
    const raw = new Database(path.join(workspace, 'designs.db'));
    raw.prepare('UPDATE design SET unit = NULL, nesting = NULL').run();
    raw.close();
    book = new DesignBook({ file: path.join(workspace, 'designs.db') });

    const read = book.read(design().sample)!;
    expect(read.design.unit).toBeNull();
    expect(read.design.nesting).toBeNull();
    expect(designLine(read.design, 40)).toContain('unit and nesting not stated');
  });
});
