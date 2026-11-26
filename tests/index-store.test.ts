// @vitest-environment node
/**
 * The index on disk, over a temporary profile: the first write, the write that changes nothing, the
 * row a corpus no longer holds, and the term that matches nothing.
 *
 * The claim under test is the one that makes a stored index worth keeping: a document is written only
 * when its own text changed, and a key the corpus has forgotten is gone rather than left behind for a
 * search to find and a reader to fail to open.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SearchIndex, searchFile } from '../src/main/search/index.ts';
import { documentOf } from '../src/shared/search.ts';
import type { CorpusRow } from '../src/shared/corpus.ts';

let workspace: string;
let index: SearchIndex;

function row(overrides: Partial<CorpusRow> = {}): CorpusRow {
  return {
    id: '413',
    source: 'book',
    service: 'this machine',
    state: 'exited',
    dataset: 'me/pusht',
    config: 'fit.json',
    configFile: '/lab/fit.json',
    checkpoint: null,
    recordedAt: '2026-11-25T10:00:00.000Z',
    note: 'read me/pusht',
    takes: 3,
    takesAbsence: null,
    evaluations: 0,
    rate: null,
    rig: null,
    rigAbsence: 'no rig was written for this attempt',
    ...overrides,
  };
}

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-index-'));
  index = new SearchIndex({ file: searchFile(workspace) });
});

afterEach(async () => {
  index.close();
  await rm(workspace, { recursive: true, force: true });
});

describe('the index on disk', () => {
  it('writes every document once and answers a term that one of them holds', () => {
    const documents = [
      documentOf(row({ id: '413', note: 'a camera stall at the wrist' })),
      documentOf(row({ id: '414', note: 'a rerun with a different seed' })),
    ];
    const sync = index.sync(documents);
    expect(sync).toEqual({ written: 2, removed: 0, total: 2 });

    const matched = index.match('stall');
    expect([...matched.keys()]).toEqual(['book:413']);
    expect(matched.get('book:413')).toBe(1);
  });

  it('writes nothing the second time, because nothing in the text changed', () => {
    const documents = [documentOf(row({ note: 'a camera stall at the wrist' }))];
    index.sync(documents);
    const again = index.sync(documents);
    expect(again).toEqual({ written: 0, removed: 0, total: 1 });
  });

  it('rewrites a document whose text changed, and finds it by the new word rather than the old', () => {
    index.sync([documentOf(row({ note: 'a camera stall at the wrist' }))]);
    const changed = index.sync([documentOf(row({ note: 'a joint lag at the wrist' }))]);
    expect(changed.written).toBe(1);
    expect([...index.match('stall').keys()]).toEqual([]);
    expect([...index.match('lag').keys()]).toEqual(['book:413']);
  });

  it('forgets a key the corpus no longer holds', () => {
    index.sync([documentOf(row({ id: '413', note: 'a stall' })), documentOf(row({ id: '414', note: 'a stall' }))]);
    const removed = index.sync([documentOf(row({ id: '413', note: 'a stall' }))]);
    expect(removed).toEqual({ written: 0, removed: 1, total: 1 });
    expect([...index.match('stall').keys()]).toEqual(['book:413']);
  });

  it('finds a defect spelled with a hyphen by either of its words', () => {
    index.sync([documentOf(row(), { defects: ['state-duplicated'] })]);
    expect([...index.match('state').keys()]).toEqual(['book:413']);
    expect([...index.match('duplicated').keys()]).toEqual(['book:413']);
    expect([...index.match('state-duplicated').keys()]).toEqual(['book:413']);
  });

  it('answers nothing for a term the corpus does not hold, rather than something', () => {
    index.sync([documentOf(row({ note: 'a camera stall' }))]);
    expect(index.match('quaternion').size).toBe(0);
    expect(index.match('').size).toBe(0);
  });

  it('requires every word of a query, so two words from two attempts match neither', () => {
    index.sync([
      documentOf(row({ id: '413', note: 'a camera stall' })),
      documentOf(row({ id: '414', note: 'joint lag' })),
    ]);
    expect(index.match('stall joint').size).toBe(0);
    expect([...index.match('camera stall').keys()]).toEqual(['book:413']);
  });
});
