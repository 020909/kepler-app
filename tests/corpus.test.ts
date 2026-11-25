// @vitest-environment node
/**
 * The corpus: the table, the questions asked of it, and what it says when it cannot answer.
 *
 * The reader is held against a book and a lab folder written to disk, because the failures this
 * slice exists to prevent are all in the reading: a folder that is gone turning into a zero, a
 * training that was never evaluated looking like one that was, and a filter quietly excluding a
 * row whose field is unknown instead of saying so.
 */
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readCorpus } from '../src/main/corpus/index.ts';
import { AttemptBook } from '../src/main/attempts/index.ts';
import {
  corpusSummary,
  emptyCorpusSentence,
  filterCorpus,
  valuesOf,
  type CorpusRow,
} from '../src/shared/corpus.ts';
import type { FossilIndexView } from '../src/shared/fossil.ts';

let workspace: string;
let book: AttemptBook;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-corpus-'));
  book = new AttemptBook({ file: path.join(workspace, 'attempts.db') });
});

afterEach(async () => {
  book.close();
  await rm(workspace, { recursive: true, force: true });
});

function plan(id: string, configFile = '/lab/config/fit.yaml') {
  return { attemptId: id, argv: ['python', 'train.py'], cwd: workspace, configFile };
}

function labIndex(): FossilIndexView {
  return {
    root: '/lab',
    indexFile: '/lab/index.json',
    files: [],
    notes: [],
    attempts: [
      {
        id: 412,
        kind: 'train',
        job: 'pusht',
        path: 'outputs/train/412',
        stamp: '2025-01-20/13-04-11',
        startedAtMs: Date.UTC(2025, 0, 20, 13, 4, 11),
        clockSource: 'directory-name',
        order: 0,
        config: { datasetRepo: 'lerobot/pusht', policyType: 'act' },
        file: 'outputs/train/412/train_config.json',
      },
      {
        id: 413,
        kind: 'train',
        job: 'pusht',
        path: 'outputs/train/413',
        stamp: '2025-01-21/09-12-03',
        startedAtMs: Date.UTC(2025, 0, 21, 9, 12, 3),
        clockSource: 'directory-name',
        order: 1,
        config: { datasetRepo: 'lerobot/pusht', policyType: 'diffusion' },
        file: 'outputs/train/413/train_config.json',
      },
    ],
    evaluations: [
      {
        id: 1,
        attemptId: 412,
        file: 'outputs/eval/1',
        rollouts: 500,
        successes: 327,
        rate: 65.4,
        seedMin: 1000,
        seedMax: 1499,
        seedsContiguous: true,
        checkpointId: null,
        evalSeconds: null,
        statedRate: null,
      },
    ],
    totals: { attempts: 2, evaluations: 1, rollouts: 500 },
    ms: 1,
  } as unknown as FossilIndexView;
}

describe('reading the corpus', () => {
  it('joins the book and the lab, and names which record each row came from', async () => {
    book.plan(plan('413'));
    const rows = await readCorpus({
      book,
      takesOf: async () => 10,
      index: labIndex(),
    });
    expect(rows.map((row) => `${row.source}:${row.id}`)).toEqual(['book:413', 'fossil:#412', 'fossil:#413']);
    const [launched, evaluated, notEvaluated] = rows;
    expect(launched!.takes).toBe(10);
    expect(launched!.service).toBe('this machine');
    expect(launched!.config).toBe('fit.yaml');
    // The book records no dataset for an attempt it launched, and the row says so rather than
    // borrowing the one the lab folder happens to hold.
    expect(launched!.dataset).toBeNull();
    expect(launched!.note).toContain('names no dataset');

    expect(evaluated!.state).toBe('evaluated');
    expect(evaluated!.dataset).toBe('lerobot/pusht');
    expect(evaluated!.evaluations).toBe(1);
    expect(evaluated!.rate?.value).toBeCloseTo(0.654, 3);
    // A lab folder holds evaluations rather than take files, and the row carries that sentence.
    expect(evaluated!.takes).toBeNull();
    expect(evaluated!.takesAbsence).toContain('evaluations rather than take files');

    // A training nobody evaluated has a folder and no number, and says so in those words.
    expect(notEvaluated!.state).toBe('unevaluated');
    expect(notEvaluated!.rate).toBeNull();
    expect(notEvaluated!.note).toContain('never evaluated');
  });

  it('turns a takes folder that is gone into a sentence rather than a zero', async () => {
    book.plan(plan('414'));
    const rows = await readCorpus({
      book,
      takesOf: async () => {
        throw new Error('the takes folder for 414 is gone: /tmp/nope');
      },
      index: null,
    });
    expect(rows[0]!.takes).toBeNull();
    expect(rows[0]!.takesAbsence).toContain('is gone');
    // And the summary counts it rather than folding it into the total.
    expect(corpusSummary(rows).sentence).toContain('1 row does not say how many takes');
  });

  it('says what it could not read rather than reporting an empty take list', async () => {
    book.plan(plan('415'));
    const rows = await readCorpus({ book, index: null });
    expect(rows[0]!.takesAbsence).toBe('this build exposes no take reader, so the folder was not read');
  });
});

describe('asking the corpus a question', () => {
  const rows: readonly CorpusRow[] = [
    {
      id: '413',
      source: 'book',
      service: 'this machine',
      state: 'exited',
      dataset: 'lerobot/pusht',
      config: 'fit.yaml',
      checkpoint: null,
      recordedAt: '2026-11-25T14:00:00.000Z',
      note: null,
      takes: 10,
      takesAbsence: null,
      evaluations: 0,
      rate: null,
      rig: null,
      rigAbsence: 'no rig was written for this attempt',
    },
    {
      id: '#412',
      source: 'fossil',
      service: 'lab',
      state: 'evaluated',
      dataset: 'lerobot/pusht',
      config: 'train_config.json',
      checkpoint: null,
      recordedAt: '2025-01-20T13:04:11.000Z',
      note: '1 evaluation scored it',
      takes: null,
      takesAbsence: 'read from a lab folder',
      evaluations: 1,
      rate: null,
      rig: null,
      rigAbsence: 'no rig was written for this attempt',
    },
    {
      id: 'fit-pusht-m9x',
      source: 'book',
      service: 'kaggle',
      state: 'running',
      dataset: null,
      config: 'fit.json',
      checkpoint: null,
      recordedAt: '2026-11-25T15:00:00.000Z',
      note: null,
      takes: null,
      takesAbsence: 'the service holds the folder',
      evaluations: 0,
      rate: null,
      rig: null,
      rigAbsence: 'no rig was written for this attempt',
    },
  ];

  it('answers by dataset, config, checkpoint and outcome', () => {
    expect(filterCorpus(rows, { dataset: 'pusht' })).toHaveLength(2);
    expect(filterCorpus(rows, { config: 'fit' })).toHaveLength(2);
    expect(filterCorpus(rows, { outcome: 'running' }).map((row) => row.id)).toEqual(['fit-pusht-m9x']);
    // A checkpoint nobody names is not an answer to a question about a checkpoint.
    expect(filterCorpus(rows, { checkpoint: 'a11f3c9' })).toHaveLength(0);
  });

  it('answers free text over the fields a person would type, and says it is a substring', () => {
    expect(filterCorpus(rows, { text: 'kaggle' }).map((row) => row.id)).toEqual(['fit-pusht-m9x']);
    expect(filterCorpus(rows, { text: 'scored it' }).map((row) => row.id)).toEqual(['#412']);
    // Three, because the text covers the id as well as the dataset: a fit's id carries its
    // kernel's name, which is exactly what a person typing 'pusht' is looking for.
    expect(filterCorpus(rows, { text: 'pusht' })).toHaveLength(3);
    expect(filterCorpus(rows, {})).toHaveLength(3);
  });

  it('lists the values a filter can be picked from, and no nulls among them', () => {
    expect(valuesOf(rows, 'dataset')).toEqual(['lerobot/pusht']);
    expect(valuesOf(rows, 'state')).toEqual(['evaluated', 'exited', 'running']);
    expect(valuesOf(rows, 'checkpoint')).toEqual([]);
  });

  it('leads with what was read, not with what the filter left', () => {
    const summary = corpusSummary(rows, { dataset: 'pusht' });
    expect(summary.total).toBe(3);
    expect(summary.shown).toBe(2);
    expect(summary.sentence).toContain('3 attempts');
    expect(summary.sentence).toContain('2 shown');
    expect(summary.sentence).toContain('2 rows do not say how many takes');
  });

  it('states how much it searched when nothing matched', () => {
    expect(emptyCorpusSentence(rows, { text: 'skew' })).toBe('nothing in 3 attempts mentions "skew"');
    expect(emptyCorpusSentence([], {})).toBe('nothing is recorded yet');
  });
});
