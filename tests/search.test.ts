// @vitest-environment node
/**
 * The index's arithmetic, with no database and no window: what a query is worth, and what the three
 * signals do when they disagree.
 *
 * The tests are written against the sentences and the ordering the drawer prints, because the claim
 * being made is about what a person reads: a search that finds the attempt whose note says the word
 * and misses the one on the same rig with one knob moved has found a string, and this is where that
 * distinction is either true or false.
 */
import { describe, expect, it } from 'vitest';
import {
  changesFor,
  cosine,
  documentOf,
  rankDocuments,
  rigTimeline,
  sentenceFor,
  tokenise,
  wordsOf,
  type IndexDocument,
} from '../src/shared/search.ts';
import type { CorpusRow } from '../src/shared/corpus.ts';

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
    rig: {
      version: 1,
      attemptId: '413',
      hostname: 'laptop-a',
      platform: 'darwin 25.0.0',
      arch: 'x64',
      cpu: 'Intel',
      cores: 8,
      memoryGb: 16,
      python: '3.11.9',
      pythonPath: '/env/bin/python',
      torch: null,
      gpu: null,
      recordedAt: '2026-11-25T10:00:00.000Z',
    },
    rigAbsence: null,
    ...overrides,
  };
}

const COMPOSED = new Map<string, ReadonlyMap<string, string>>([
  ['book:413', new Map([['training.device', 'cpu'], ['seed', '1'], ['steps', '1000']])],
  ['book:414', new Map([['training.device', 'cuda'], ['seed', '1'], ['steps', '1000']])],
  ['book:415', new Map([['training.device', 'cuda'], ['seed', '2'], ['steps', '1000']])],
]);

function documents(): readonly IndexDocument[] {
  const rows = [
    row({ id: '413' }),
    row({ id: '414', note: 'read me/pusht after the device moved' }),
    row({ id: '415', note: 'a rerun with a different seed' }),
  ];
  const family = new Map(rows.map((entry) => [`book:${entry.id}`, 'act']));
  const changes = changesFor(rows, COMPOSED, family);
  return rows.map((entry) =>
    documentOf(entry, { change: changes.get(`book:${entry.id}`) ?? [], policy: 'act' }),
  );
}

describe('the index', () => {
  it('splits a defect and its spelling into one term', () => {
    expect(tokenise('state-duplicated')).toEqual(['state', 'duplicated']);
    expect(tokenise('state_duplicated on the wrist')).toEqual(['state', 'duplicated', 'on', 'the', 'wrist']);
  });

  it('names the change that distinguished an attempt from its parent, and leaves the first under a config alone', () => {
    const changes = changesFor(
      [row({ id: '413' }), row({ id: '414', recordedAt: '2026-11-25T11:00:00.000Z' })],
      COMPOSED,
      new Map([
        ['book:413', 'act'],
        ['book:414', 'act'],
      ]),
    );
    expect(changes.get('book:413')).toBeUndefined();
    expect(changes.get('book:414')).toEqual(['training.device=cuda']);
  });

  it('ranks an attempt on the same rig and the same change above one that merely shares the words', () => {
    const answer = rankDocuments(documents(), { like: 'book:413' });
    expect(answer.hits.length).toBeGreaterThan(0);
    /** 414 shares the seed and moved the device, which is what "like this one" is asked about. */
    expect(answer.hits[0]?.id).toBe('414');
    expect(answer.hits[0]?.because).toContain('the same rig');
  });

  it('does not answer a rig question with an attempt that ran somewhere else', () => {
    const away = documents().map((document) =>
      document.id === '415' ? { ...document, rig: 'laptop-b' } : document,
    );
    const answer = rankDocuments(away, { text: 'seed', rig: 'laptop-b' });
    expect(answer.hits.map((hit) => hit.id)).toEqual(['415']);
    expect(answer.sentence).toContain('on this rig');
  });

  it('answers a query that matches nothing with how much it searched', () => {
    const answer = rankDocuments(documents(), { text: 'skew' });
    expect(answer.hits).toEqual([]);
    expect(answer.sentence).toBe('nothing in 3 attempts mentions "skew"');
  });

  it('rates two attempts that moved the same knob as alike even when the values differ', () => {
    const moved = documents().map((document) =>
      document.id === '415' ? { ...document, change: ['seed=9'] } : document,
    );
    const target = moved.map((document) => (document.id === '414' ? { ...document, change: ['seed=2'] } : document));
    const answer = rankDocuments(target, { like: 'book:414' });
    const hit = answer.hits.find((entry) => entry.id === '415');
    expect(hit).toBeDefined();
    expect(hit?.changeScore).toBeGreaterThan(0);
  });

  it('names the method every time, because a score without one is a number nobody can check', () => {
    const answer = rankDocuments(documents(), { text: 'device' });
    expect(answer.method).toContain('fts5');
    expect(answer.method).toContain('cosine');
  });

  it('counts a term the corpus does not hold as zero rather than as a nearest neighbour', () => {
    const answer = rankDocuments(documents(), { text: 'quaternion' });
    expect(answer.hits).toEqual([]);
    expect(answer.searched).toBe(3);
  });

  it('reads the rig timeline by machine, with the policy families on each', () => {
    const lines = rigTimeline(documents());
    expect(lines).toHaveLength(1);
    expect(lines[0]?.rig).toBe('laptop-a');
    expect(lines[0]?.policies).toEqual([{ policy: 'act', attempts: 3, last: '2026-11-25T10:00:00.000Z' }]);
  });

  it('gives an absent change the sentence rather than an empty diff', () => {
    const answer = rankDocuments(documents(), { like: 'book:413' });
    const hit = answer.hits.find((entry) => entry.id === '414');
    expect(hit?.change).toEqual(['training.device=cuda']);
  });

  it('puts every word a document carries into its vocabulary, defects included', () => {
    const document = documentOf(row(), { defects: ['joint-lag'], change: ['seed=2'] });
    const words = wordsOf(document);
    expect(words).toContain('joint');
    expect(words).toContain('lag');
    expect(words).toContain('2');
    /** The hyphen is a separator, so the defect is two terms and a query spelled either way finds it. */
    expect(words).not.toContain('joint-lag');
  });

  it('scores two vectors with nothing in common at zero instead of NaN', () => {
    expect(cosine(new Map([['a', 1]]), new Map([['b', 1]]))).toBe(0);
    expect(cosine(new Map(), new Map())).toBe(0);
  });

  it('says so when the attempt a similar query names is not in the record', () => {
    const sentence = sentenceFor(documents(), documents(), [], { like: 'book:999' });
    expect(sentence).toBe('nothing in 3 attempts carries the attempt book:999');
  });
});
