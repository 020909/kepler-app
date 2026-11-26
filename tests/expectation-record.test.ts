// @vitest-environment node
/**
 * The expectation as a record: three typed columns written before the run, frozen, and confirmed
 * once — and the gate that decides whether an iteration can be accepted beside them.
 *
 * The store is a real sqlite file in a temporary folder, the way the design book is tested: a
 * record whose write is only exercised in memory is a record nobody has proved survives a restart.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ExpectationBook } from '../src/main/expectation/book.ts';
import {
  acceptGate,
  compareExpectation,
  type ExpectationRecord,
  type ObservedResult,
} from '../src/shared/expectation.ts';

let root = '';
let book: ExpectationBook;

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kepler-expectation-'));
  let tick = 0;
  book = new ExpectationBook({
    file: path.join(root, 'expectations.db'),
    clock: () => new Date(Date.UTC(2026, 10, 26, 9, 0, tick++)),
  });
});

afterAll(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
});

const ENTRY = {
  attemptId: '413',
  change: 'retargeted the wrist camera to the recipe view',
  expectedRate: 68,
  tolerancePoints: 4,
  episodes: [401, 402, 588],
};

const record = (overrides: Partial<ExpectationRecord> = {}): ExpectationRecord => ({
  ...ENTRY,
  writtenAt: '2026-11-26T09:00:00.000Z',
  confirmedAt: null,
  surprise: null,
  ...overrides,
});

const observed = (rate: number, low: number, high: number): ObservedResult => ({ attemptId: '413', rate, low, high });

describe('the expectation on the attempt', () => {
  it('keeps three typed columns and the change, and reads them back after a restart', () => {
    const written = book.write(ENTRY);
    expect(written.expectedRate).toBe(68);
    expect(written.tolerancePoints).toBe(4);
    expect(written.episodes).toEqual([401, 402, 588]);
    expect(written.change).toContain('wrist camera');
    expect(written.confirmedAt).toBeNull();

    const reopened = new ExpectationBook({ file: path.join(root, 'expectations.db') });
    expect(reopened.read('413')).toEqual(written);
  });

  it('returns the same row for the same entry, and refuses a changed one by name', () => {
    const again = book.write(ENTRY);
    expect(again.writtenAt).toBe(book.read('413')?.writtenAt);
    expect(() => book.write({ ...ENTRY, expectedRate: 75 })).toThrow(/an expectation is typed before the run and frozen after/);
    expect(() => book.write({ ...ENTRY, episodes: [401] })).toThrow(/#413 already carries an expectation written at/);
    // A refused write leaves the first row exactly as it was.
    expect(book.read('413')?.expectedRate).toBe(68);
  });

  it('confirms once, keeps the sentence a miss requires, and refuses to confirm nothing', () => {
    expect(() => book.confirm('999', null)).toThrow(/has no expectation on its record/);
    const confirmed = book.confirm('413', '  the wrist camera saw the block  ');
    expect(confirmed.confirmedAt).not.toBeNull();
    expect(confirmed.surprise).toBe('the wrist camera saw the block');
    const again = book.confirm('413', 'a different sentence');
    expect(again.surprise).toBe('the wrist camera saw the block');
  });

  it('lists what the record holds about predictions, newest first', () => {
    book.write({ ...ENTRY, attemptId: '414', expectedRate: 55 });
    const listed = book.list();
    expect(listed.map((entry) => entry.attemptId)).toContain('414');
    expect(listed.length).toBeGreaterThanOrEqual(2);
  });
});

describe('the gate that decides whether an iteration can be accepted', () => {
  it('is closed with no expectation at all, and says that rather than waiting', () => {
    const gate = acceptGate(null, null, '');
    expect(gate.open).toBe(false);
    expect(gate.line).toContain('no expectation is on this attempt');
  });

  it('is closed while the run has not returned, and open when the intervals overlap', () => {
    const waiting = acceptGate(record(), compareExpectation(record(), null, 'running'), '');
    expect(waiting.open).toBe(false);
    expect(waiting.line).toContain('waiting for the run to return');

    const consistent = acceptGate(record(), compareExpectation(record(), observed(71, 68, 74), 'finished'), '');
    expect(consistent.open).toBe(true);
    expect(consistent.line).toContain('expected this and it is what happened');
  });

  it('will not accept a confident miss until the sentence exists', () => {
    const comparison = compareExpectation(record(), observed(58, 55, 61), 'finished');
    expect(comparison.kind).toBe('below');
    const closed = acceptGate(record(), comparison, '   ');
    expect(closed.open).toBe(false);
    expect(closed.line).toContain('say what surprised you first');
    const open = acceptGate(record(), comparison, 'the grip closed on air');
    expect(open.open).toBe(true);
  });

  it('is closed after a confirmation, because the row is already on the record', () => {
    const confirmed = record({ confirmedAt: '2026-11-26T09:10:00.000Z' });
    const gate = acceptGate(confirmed, compareExpectation(confirmed, observed(71, 68, 74), 'finished'), '');
    expect(gate.confirmed).toBe(true);
    expect(gate.open).toBe(false);
  });

  it('says a run that exited without an evaluation has no answer, rather than still running', () => {
    const comparison = compareExpectation(record(), null, 'unscored');
    expect(comparison.kind).toBe('unconfirmed');
    expect(comparison.sentence).toContain('exited and no evaluation has scored it');
    expect(comparison.sentence).not.toContain('has not returned yet');
  });
});
