// @vitest-environment node
/**
 * The expectation.
 *
 * The field is the easy half. What is tested here is the half that makes it a feature: an
 * expectation that names episodes nobody has is refused before the run, the overlapping case
 * reads `consistent, no action` because the product must be able to say nothing happened, and
 * a run that never returns is a debt that is shown rather than closed on a timer.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ABANDON_REASONS,
  EXPECTATION_OVERDUE_DAYS,
  compareExpectation,
  isAbandonReason,
  validateExpectation,
} from '../src/shared/expectation.ts';
import type { Expectation, ObservedResult } from '../src/shared/expectation.ts';
import { checkExpectation } from '../src/main/expectation/index.ts';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

let workspace: string;
let dataset: string;

const ENTRY: Expectation = {
  attemptId: '413',
  expectedRate: 68,
  tolerancePoints: 4,
  episodes: [4, 5],
  writtenAt: new Date('2026-11-25T09:00:00.000Z').toISOString(),
};

const OVERLAPPING: ObservedResult = { attemptId: '413', rate: 71, low: 64.5, high: 77 };
const ABOVE: ObservedResult = { attemptId: '413', rate: 84, low: 80, high: 88 };

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-expectation-'));
  dataset = path.join(workspace, 'lab');
  await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', dataset], { cwd: root });
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('the entry check', () => {
  it('refuses an expectation that names an episode the dataset does not hold, by number', () => {
    const refusal = validateExpectation({ ...ENTRY, episodes: [4, 401] }, [0, 1, 2, 3, 4]);
    expect(refusal?.code).toBe('episode-not-in-reference');
    expect(refusal?.sentence).toContain('401');
    expect(refusal?.sentence).toMatch(/a wish rather than a prediction/);
  });

  it('refuses a rate that is not a success rate, and an interval with no width', () => {
    expect(validateExpectation({ ...ENTRY, expectedRate: 0 }, [4])?.code).toBe('rate-out-of-range');
    expect(validateExpectation({ ...ENTRY, tolerancePoints: 0 }, [4])?.code).toBe('tolerance-not-positive');
  });

  it('refuses against the dataset the run would actually read', async () => {
    const answer = await checkExpectation({ root: dataset, entry: { ...ENTRY, episodes: [9999] } });
    expect(answer.refusal?.code).toBe('episode-not-in-reference');
    expect(answer.comparison).toBeNull();
    /** The episodes that do exist, so the panel can offer them instead of a text box. */
    expect(answer.referenceEpisodes.length).toBeGreaterThan(0);
  });

  it('accepts an expectation that rests on episodes the dataset holds', async () => {
    const answer = await checkExpectation({ root: dataset, entry: ENTRY });
    expect(answer.refusal).toBeNull();
    expect(answer.comparison?.kind).toBe('unconfirmed');
  });
});

describe('the comparison', () => {
  it('says consistent, no action when the intervals overlap', () => {
    const compared = compareExpectation(ENTRY, OVERLAPPING, 'finished');
    expect(compared.kind).toBe('consistent');
    expect(compared.sentence).toContain('expected 68 [64,72], got 71 [64.5,77]');
    expect(compared.sentence).toMatch(/consistent, no action/);
    expect(compared.acceptable).toBe(true);
  });

  it('names the delta when the result is outside the expected interval', () => {
    const compared = compareExpectation(ENTRY, ABOVE, 'finished');
    expect(compared.kind).toBe('above');
    expect(compared.deltaPoints).toBe(16);
    expect(compared.sentence).toMatch(/\+16 points, above what was expected/);
    expect(compared.acceptable).toBe(true);
  });

  it('carries what surprised the engineer, and only when they said it', () => {
    const withNote = compareExpectation({ ...ENTRY, note: 'wrong about the wrist camera' }, OVERLAPPING, 'finished');
    expect(withNote.sentence).toContain('wrong about the wrist camera');
    const without = compareExpectation(ENTRY, OVERLAPPING, 'finished');
    expect(without.sentence).not.toMatch(/, $/);
  });

  it('will not accept an iteration before the run has returned', () => {
    const compared = compareExpectation(ENTRY, null, 'running');
    expect(compared.kind).toBe('unconfirmed');
    expect(compared.acceptable).toBe(false);
  });
});

describe('an expectation for a run that never returns', () => {
  /** The rule, stated as a test: a debt is shown, never silently closed. */
  it('calls the row overdue after the window rather than abandoning it', () => {
    const late = Date.parse(ENTRY.writtenAt) + (EXPECTATION_OVERDUE_DAYS + 1) * 86_400_000;
    const compared = compareExpectation(ENTRY, null, 'running', late);
    expect(compared.kind).toBe('unconfirmed');
    expect(compared.sentence).toMatch(/overdue, and Kepler will not close it for you/);
    expect(compared.acceptable).toBe(false);
  });

  it('is not overdue inside the window', () => {
    const soon = Date.parse(ENTRY.writtenAt) + 86_400_000;
    expect(compareExpectation(ENTRY, null, 'running', soon).sentence).not.toMatch(/overdue/);
  });

  it('is closed only by a person, with a reason from a closed list', () => {
    const closed = compareExpectation(ENTRY, null, 'abandoned');
    expect(closed.kind).toBe('abandoned');
    expect(closed.sentence).toMatch(/recorded debt/);
    expect(closed.acceptable).toBe(false);
    expect(ABANDON_REASONS).toContain('run-never-returned');
    expect(isAbandonReason('felt like it')).toBe(false);
  });
});
