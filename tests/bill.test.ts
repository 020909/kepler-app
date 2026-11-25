// @vitest-environment node
/**
 * The bill for knowing.
 *
 * The arithmetic is pure, so most of this is arithmetic: a median is a median, three attempts
 * is the floor, and an effect of zero points is not a question. The two tests that read a real
 * folder assert the rule that matters more than any formula — a number is only printed when
 * the record carries it, and `no recorded duration` is a sentence rather than a zero.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BILL_MIN_ATTEMPTS, billFor, referenceSet } from '../src/shared/bill.ts';
import type { AttemptTiming, BillKey, BillQuestion } from '../src/shared/bill.ts';
import { computeBill, dominantKey, readAttempts } from '../src/main/bill/index.ts';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

const KEY: BillKey = { target: 'diffusion', datasetRepo: 'lerobot/pusht' };
const QUESTION: BillQuestion = {
  datasetEpisodes: 200,
  rolloutSeconds: null,
  changesVocabulary: false,
  effectPoints: 3,
  baselineRate: 0.654,
};

function attempt(at: number, overrides: Partial<AttemptTiming> = {}): AttemptTiming {
  return {
    key: { ...KEY },
    wallSeconds: 3600 * (1 + at),
    devices: 1,
    rollouts: 50,
    robotSeconds: 10 * 50,
    completed: true,
    ...overrides,
  };
}

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-bill-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('the reference set', () => {
  it('halves for a paired design, which is the sentence that changes behaviour', () => {
    const set = referenceSet(0.654, 3);
    expect(set).not.toBeNull();
    expect(set!.paired).toBe(Math.ceil(set!.unpaired / 2));
    expect(set!.paired).toBeLessThan(set!.unpaired);
  });

  it('refuses to price an effect of zero points', () => {
    expect(referenceSet(0.5, 0)).toBeNull();
  });

  it('needs a baseline rate, because an effect on nothing is not a question', () => {
    expect(referenceSet(null, 3)).toBeNull();
  });
});

describe('the bill', () => {
  it('says not enough history below three finished attempts rather than a plausible figure', () => {
    const bill = billFor([attempt(0), attempt(1)], KEY, QUESTION);
    expect(bill.history).toBe(2);
    expect(bill.priced).toBe(false);
    expect(bill.wall.sentence).toBe('not enough history');
    expect(bill.sentence).toMatch(new RegExp(`a figure needs ${BILL_MIN_ATTEMPTS}`));
  });

  it('prices from the median of finished attempts, not their mean', () => {
    const bill = billFor([attempt(0), attempt(1), attempt(9)], KEY, QUESTION);
    expect(bill.history).toBe(3);
    expect(bill.wall.value).toBe(2);
  });

  it('counts an unfinished launch as no evidence at all', () => {
    const bill = billFor([attempt(0), attempt(1), attempt(2, { completed: false })], KEY, QUESTION);
    expect(bill.history).toBe(2);
    expect(bill.priced).toBe(false);
  });

  it('prices a different target or dataset as a different history', () => {
    const other = attempt(0, { key: { target: 'act', datasetRepo: 'lerobot/pusht' } });
    const elsewhere = attempt(0, { key: { target: 'diffusion', datasetRepo: 'lerobot/libero' } });
    const bill = billFor([attempt(0), attempt(1), other, elsewhere], KEY, QUESTION);
    expect(bill.history).toBe(2);
  });

  it('says no recorded duration rather than zero hours', () => {
    const bill = billFor(
      [attempt(0, { wallSeconds: null }), attempt(1, { wallSeconds: null }), attempt(2, { wallSeconds: null })],
      KEY,
      QUESTION,
    );
    expect(bill.wall.value).toBeNull();
    expect(bill.wall.sentence).toBe('no recorded duration');
    expect(bill.gpu.value).toBeNull();
  });

  it('prices a rerecord only when the change alters the vocabulary', () => {
    const flat = billFor([attempt(0), attempt(1), attempt(2)], KEY, QUESTION);
    const schema = billFor([attempt(0), attempt(1), attempt(2)], KEY, { ...QUESTION, changesVocabulary: true });
    expect(flat.rerecord.value).toBe(0);
    expect(schema.rerecord.value).toBe(200);
    expect(schema.sentence).toMatch(/rollouts paired, not \d+ unpaired/);
  });

  it('prices robot hours from the history when the question has no per-rollout time', () => {
    const bill = billFor([attempt(0), attempt(1), attempt(2)], KEY, QUESTION);
    expect(bill.robot.value).toBeCloseTo((10 * 200) / 3600, 1);
  });
});

describe('reading a lab', () => {
  it('reads the generated lab and prices what it carries', async () => {
    const lab = path.join(workspace, 'lab');
    await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', lab], { cwd: root });

    const attempts = await readAttempts(lab);
    expect(attempts.length).toBeGreaterThan(0);
    const key = dominantKey(attempts);
    expect(key).not.toBeNull();

    const bill = await computeBill({ root: lab, key: key!, question: QUESTION });
    /** The lab has evaluations with their own seconds and no training duration: the bill says both. */
    expect(bill.wall.sentence).toBe('no recorded duration');
    expect(bill.history).toBeGreaterThanOrEqual(BILL_MIN_ATTEMPTS);
    expect(bill.rerecord.value).toBe(0);
  });

  it('refuses a bill with no effect to price', async () => {
    await expect(
      computeBill({ root: workspace, question: { ...QUESTION, effectPoints: 0 } }),
    ).rejects.toThrow(/prices an effect/);
  });
});
