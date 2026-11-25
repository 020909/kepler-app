// @vitest-environment node
/**
 * A claim, judged by a person, and the judgement still there after a restart.
 *
 * The verdict system was built with one target and its own comment said a second kind was additive.
 * This is that kind, and it is proven the way the product proves an attempt's verdict: through the
 * request the channel calls, read back from a ledger opened fresh, with the evidence the judgement
 * rested on recorded in the row rather than looked up later.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ledger } from '../src/main/ai/ledger.ts';
import { verdictRequest } from '../src/main/ipc.ts';
import { activityFeed, NOT_REVIEWED, queueSentence, reviewQueue } from '../src/shared/review.ts';
import { readClaimLedger } from '../src/main/claim/index.ts';
import type { Claim } from '../src/shared/claim.ts';

let folder: string;
let ledgerFile: string;
let ledger: Ledger;

const claimAt = (id: string, evidence: string | null): Claim => ({
  version: 1,
  id,
  writtenAt: '2026-11-25T10:00:00.000Z',
  pins: evidence === null ? [] : [{ name: 'evidence', value: evidence, why: 'the takes this number was computed from' }],
  missing: [],
  status: 'complete',
  number: {
    metric: 'success',
    successes: 50,
    trials: 74,
    reported: 0.68,
    recomputed: 0.68,
    agrees: true,
    rate: 0.675,
    low: 0.56,
    high: 0.77,
    confidence: 0.95,
    method: 'wilson',
  },
  design: { pairing: 'unpaired', stopping: 'fixed-horizon', strata: 2, preregistered: true },
  referenceSetRoot: `${folder}/episodes`,
  assisted_by: null,
  proposals: [],
  incompleteReason: null,
  exclusions: [],
  exclusionsSentence: null,
});

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'kepler-claim-verdict-'));
  ledgerFile = path.join(folder, 'profile', 'kepler.db');
  await writeFile(
    path.join(folder, 'claims.jsonl'),
    `${JSON.stringify(claimAt('blake3-aaa111', 'blake3-evidence-1'))}\n${JSON.stringify(claimAt('blake3-bbb222', 'blake3-evidence-2'))}\n`,
  );
  ledger = new Ledger(ledgerFile);
});

afterEach(async () => {
  ledger.close();
  await rm(folder, { recursive: true, force: true });
});

const judge = (id: string, value: 'pass' | 'fail' | 'warn' | 'unknown', reason: string, extra = {}) =>
  verdictRequest(
    {
      root: folder,
      target: { kind: 'claim', id, evidence: null },
      value,
      reason: reason as never,
      actor: 'aly',
      ...extra,
    },
    ledger,
  );

describe('judging a claim', () => {
  it('records the evidence the claim rested on, not what the surface asserted', async () => {
    const verdict = await judge('blake3-aaa111', 'fail', 'number-disagrees');
    expect(verdict.target).toEqual({ kind: 'claim', id: 'blake3-aaa111', evidence: 'blake3-evidence-1' });
    expect(verdict.reason).toBe('number-disagrees');
    expect(verdict.actor).toBe('aly');
  });

  it('is still there in a ledger opened fresh, which is what surviving a restart means', async () => {
    await judge('blake3-aaa111', 'fail', 'number-disagrees');
    const reopened = new Ledger(ledgerFile);
    try {
      const states = reopened.verdictsFor(folder);
      expect(states).toHaveLength(1);
      expect(states[0]!.target).toEqual({ kind: 'claim', id: 'blake3-aaa111', evidence: 'blake3-evidence-1' });
      expect(states[0]!.current?.value).toBe('fail');
      expect(states[0]!.current?.reason).toBe('number-disagrees');
      expect(states[0]!.current?.actor).toBe('aly');
      expect(states[0]!.current?.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    } finally {
      reopened.close();
    }
  });

  it('changes its mind as a second row naming the first, never as an edit', async () => {
    const first = await judge('blake3-aaa111', 'fail', 'number-disagrees');
    const second = await judge('blake3-aaa111', 'pass', 'claim-holds', { supersedes: first.id });
    const states = ledger.verdictsFor(folder);
    expect(states[0]!.history.map((row) => row.value)).toEqual(['fail', 'pass']);
    expect(states[0]!.current?.id).toBe(second.id);
    expect(states[0]!.current?.value).toBe('pass');
  });

  it('keeps a claim verdict and an episode verdict apart', async () => {
    await judge('blake3-aaa111', 'fail', 'number-disagrees');
    const states = ledger.verdictsFor(folder);
    expect(states.map((state) => state.target.kind)).toEqual(['claim']);
    expect(states.every((state) => state.target.kind !== 'claim' || typeof state.target.id === 'string')).toBe(true);
  });
});

describe('a profile written before claims could be judged', () => {
  it('gains the column it needs and keeps the episode verdicts it had', async () => {
    const { default: Database } = await import('better-sqlite3');
    const old = path.join(folder, 'old-profile', 'kepler.db');
    await mkdir(path.dirname(old), { recursive: true });
    const database = new Database(old);
    /** The shape before `target_evidence` existed: an integer id and no evidence column. */
    database.exec(`CREATE TABLE verdict (
      id TEXT PRIMARY KEY,
      root TEXT NOT NULL,
      target_kind TEXT NOT NULL,
      target_id INTEGER NOT NULL,
      value TEXT NOT NULL,
      reason TEXT NOT NULL,
      actor TEXT NOT NULL,
      at TEXT NOT NULL,
      supersedes TEXT
    )`);
    database
      .prepare('INSERT INTO verdict (id, root, target_kind, target_id, value, reason, actor, at, supersedes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run('v-old', folder, 'episode', 3, 'pass', 'grasp-slipped', 'aly', '2026-11-25T09:00:00.000Z', null);
    database.close();

    const upgraded = new Ledger(old);
    try {
      const before = upgraded.verdictsFor(folder);
      expect(before.map((state) => state.target)).toEqual([{ kind: 'episode', id: 3 }]);
      const verdict = upgraded.recordVerdict({
        root: folder,
        target: { kind: 'claim', id: 'blake3-aaa111', evidence: 'blake3-evidence-1' },
        value: 'pass',
        reason: 'claim-holds',
        actor: 'aly',
      });
      expect(verdict.target.kind).toBe('claim');
      const after = upgraded.verdictsFor(folder);
      expect(after.map((state) => state.target.kind)).toEqual(['episode', 'claim']);
    } finally {
      upgraded.close();
    }
  });
});

describe('what the channel refuses', () => {
  it('refuses a claim this folder does not hold, by naming it', async () => {
    await expect(judge('blake3-zzz999', 'pass', 'claim-holds')).rejects.toThrow('holds no claim blake3-zzz999');
  });

  it('refuses an episode reason on a claim, because a claim is not wrong that way', async () => {
    await expect(judge('blake3-aaa111', 'fail', 'grasp-slipped')).rejects.toThrow('not on the claim reason list');
  });

  it('refuses a judgement with nobody behind it', async () => {
    await expect(judge('blake3-aaa111', 'pass', 'claim-holds', { actor: '  ' })).rejects.toThrow(
      'a verdict names the person who recorded it',
    );
  });
});

describe('the review queue', () => {
  it('takes a judged claim out of the queue and says so, rather than letting it vanish', async () => {
    await judge('blake3-aaa111', 'fail', 'number-disagrees');
    const claims = await readClaimLedger(folder);
    const verdicts = ledger.verdictsFor(folder).flatMap((state) => state.history);
    const rows = reviewQueue({ claims, episodes: [], verdicts, root: folder });
    expect(rows.map((row) => row.id)).toEqual(['claim:blake3-bbb222']);
    expect(queueSentence(rows, 1)).toContain('1 claim judged, in the feed');
  });

  it('leaves the judgement where the claim is read: the feed names the claim it was about', async () => {
    await judge('blake3-aaa111', 'fail', 'number-disagrees');
    const verdicts = ledger.verdictsFor(folder).flatMap((state) => state.history);
    const feed = activityFeed({ attempts: [], claims: await readClaimLedger(folder), verdicts });
    const line = feed.find((entry) => entry.kind === 'verdict');
    expect(line?.line).toBe('verdict fail · claim aaa111 · number-disagrees · aly');
  });

  it('keeps an unjudged claim in the queue with the cost the record gives it', async () => {
    const claims = await readClaimLedger(folder);
    const rows = reviewQueue({ claims, episodes: [], verdicts: [], root: folder });
    expect(rows.find((row) => row.id === 'claim:blake3-bbb222')?.verdictAbsence).toBe(NOT_REVIEWED);
  });
});
