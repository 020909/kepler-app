/**
 * The run sheet: the four keys a run carries, and what they make it share.
 *
 * The rows are the specification's — `policy act@9f3c`, `set v3.1@b204`, `rig so101-a 71b9`,
 * `serving rtc20` — and every one of them is a fact the record proves. These tests hold the two
 * promises that make the sheet worth reading: a key the record cannot prove prints its absence
 * rather than a default, and a join is the whole value rather than a substring of it, so two
 * checkpoints of one policy never become one experiment.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AttemptRecord } from '../src/shared/attempt.ts';
import type { RigRecord } from '../src/shared/rig.ts';
import { identityRows, rowLine, sharing, sharingLine, short, valueOf, type RunFacts } from '../src/shared/run-sheet.ts';
import { factsOf, protocolDigest, readRunSheet, rigFingerprint, servingDigest, sheetLines } from '../src/main/run-sheet/index.ts';

function facts(over: Partial<RunFacts> = {}): RunFacts {
  return {
    attemptId: 'a1',
    policy: 'act',
    checkpoint: 'sha256:9f3c1a2b',
    set: 'lerobot/pusht',
    rig: 'so101-a 71b9',
    serving: 'rtc20',
    protocol: 'card4f2a',
    ...over,
  };
}

function attempt(id: string, over: Partial<AttemptRecord['uses']> = {}): AttemptRecord {
  return {
    id,
    plan: { argv: ['run', '--env', 'lerobot/pusht'], cwd: '/lab' } as AttemptRecord['plan'],
    uses: { dataset: 'lerobot/pusht', checkpoint: 'sha256:9f3c1a2b', policy: 'act', absence: [], ...over },
    recordedAt: '2026-11-24T10:00:00.000Z',
    endedAt: '2026-11-24T10:05:00.000Z',
  } as AttemptRecord;
}

describe('the four keys', () => {
  it('prints policy as the policy and a shortened checkpoint', () => {
    const rows = identityRows(facts());
    expect(rows.map(rowLine)).toEqual([
      'policy act@9f3c',
      'set lerobot/pusht',
      'rig so101-a 71b9',
      'serving rtc20',
      'protocol card4f2a',
    ]);
  });

  it('keeps a policy with no checkpoint, and a checkpoint with no policy', () => {
    expect(rowLine(identityRows(facts({ checkpoint: null }))[0]!)).toBe('policy act');
    expect(rowLine(identityRows(facts({ policy: null }))[0]!)).toBe('policy 9f3c');
  });

  it('says which fact is missing rather than printing a default', () => {
    const rows = identityRows(facts({ policy: null, checkpoint: null, set: null, rig: null, serving: null, protocol: null }));
    for (const row of rows) {
      expect(row.value).toBeNull();
      expect(rowLine(row)).toBe(`${row.label} unknown`);
      expect(row.absence).not.toBe('');
    }
    expect(rows[0]!.absence).toContain('--policy');
    expect(rows[1]!.absence).toContain('--env');
    expect(rows[2]!.absence).toContain('no rig');
    expect(rows[3]!.absence).toContain('controller parameters');
    expect(rows[4]!.absence).toContain('tasks/');
  });

  it('shortens a digest to the four characters a person cites', () => {
    expect(short('sha256:9f3c1a2b')).toBe('9f3c');
    expect(short('9f3c')).toBe('9f3c');
    expect(short('sha256:')).toBe('sha2');
  });
});

describe('what a key shares', () => {
  it('joins two attempts on the whole value', () => {
    const mine = facts();
    const sameWeights = facts({ attemptId: 'a2' });
    const nextCheckpoint = facts({ attemptId: 'a3', checkpoint: 'sha256:9f3d0000' });
    expect(sharing([mine, sameWeights, nextCheckpoint], 'policy', mine).map((entry) => entry.attemptId)).toEqual(['a2']);
    expect(valueOf(nextCheckpoint, 'policy')).toBe('act@9f3d');
  });

  it('shares nothing when the key cannot be proved, rather than sharing everything unknown', () => {
    const mine = facts({ rig: null });
    const other = facts({ attemptId: 'a2', rig: null });
    expect(sharing([mine, other], 'rig', mine)).toEqual([]);
    expect(sharingLine([], [])).toBe('no other attempt shares this key');
  });

  it('counts the attempts and names the episodes they hold', () => {
    expect(sharingLine([facts({ attemptId: 'a2' })], [1, 2, 5])).toBe('1 attempt share it · episodes 1, 2, 5');
    expect(sharingLine([facts({ attemptId: 'a2' }), facts({ attemptId: 'a3' })], [4])).toBe('2 attempts share it · episodes 4');
    expect(sharingLine([facts({ attemptId: 'a2' })], [])).toContain('none of them recorded an episode');
  });
});

describe('the sheet over a book', () => {
  const sources = (rows: AttemptRecord[], takes: Record<string, { episode: number; params?: Record<string, number> }[]>, rigs = new Map<string, RigRecord>()) => ({
    attempts: rows,
    rigs,
    takesFor: async (id: string) => takes[id] ?? [],
  });

  it('reads the rig from the attempt file and the serving mode from its takes', async () => {
    const rig = { attemptId: 'a1', kind: 'simulated', hostname: 'Alys-MacBook-Pro-2.local' } as unknown as RigRecord;
    const sheet = await readRunSheet(
      sources([attempt('a1')], { a1: [{ episode: 1, params: { chunk: 20, kp: 1.2 } }] }, new Map([['a1', rig]])),
      'a1',
    );
    expect(sheet.rows[0]!.value).toBe('act@9f3c');
    expect(sheet.rows[1]!.value).toBe('lerobot/pusht');
    expect(sheet.rows[2]!.value).toMatch(/^alys-macbook-pro-2 [0-9a-z]{4}$/);
    expect(sheet.rows[3]!.value).toMatch(/^[0-9a-z]{4}$/);
    expect(sheet.rows[4]!.value).toBeNull();
    expect(sheet.compared).toBe(1);
  });

  it('names the attempts that share a key and the episodes they hold', async () => {
    const sheet = await readRunSheet(
      sources(
        [attempt('a1'), attempt('a2'), attempt('a3', { checkpoint: 'sha256:9f3d0000' })],
        {
          a1: [{ episode: 1 }, { episode: 2 }],
          a2: [{ episode: 7 }, { episode: 2 }],
          a3: [{ episode: 9 }],
        },
      ),
      'a1',
    );
    const policy = sheet.siblings.find((entry) => entry.kind === 'policy')!;
    expect(policy.others.map((entry) => entry.attemptId)).toEqual(['a2']);
    expect(policy.others[0]!.episodes).toEqual([2, 7]);
    expect(policy.line).toBe('1 attempt share it · episodes 2, 7');
    const set = sheet.siblings.find((entry) => entry.kind === 'set')!;
    expect(set.others.map((entry) => entry.attemptId)).toEqual(['a2', 'a3']);
    expect(set.line).toBe('2 attempts share it · episodes 2, 7, 9');
  });

  it('marks a run that served two parameter sets instead of picking one', () => {
    expect(servingDigest([{ episode: 1, params: { chunk: 20 } }, { episode: 2, params: { chunk: 20 } }])).toMatch(/^[0-9a-z]{4}$/);
    expect(servingDigest([{ episode: 1, params: { chunk: 20 } }, { episode: 2, params: { chunk: 8 } }])).toMatch(/^[0-9a-z]{4}\+1$/);
    expect(servingDigest([{ episode: 1 }])).toBeNull();
    expect(servingDigest([{ episode: 1, params: {} }])).toBeNull();
  });

  it('fingerprints a rig by its device serial when it has one, and its host when it does not', () => {
    const device = { attemptId: 'a1', kind: 'device', device: { serials: { left: 'SO101-A' } } } as unknown as RigRecord;
    expect(rigFingerprint(device)).toMatch(/^so101-a [0-9a-z]{4}$/);
    expect(rigFingerprint(null)).toBeNull();
  });

  it('refuses an attempt the book does not hold', async () => {
    await expect(readRunSheet(sources([attempt('a1')], {}), 'nobody')).rejects.toThrow('not an attempt in this book');
  });

  it('prints one line per row with what it shares', async () => {
    const sheet = await readRunSheet(sources([attempt('a1'), attempt('a2')], { a1: [{ episode: 3, params: { chunk: 20 } }], a2: [{ episode: 3, params: { chunk: 20 } }] }), 'a1');
    const lines = sheetLines(sheet);
    expect(lines).toHaveLength(5);
    expect(lines[0]).toBe('policy act@9f3c · 1 attempt share it · episodes 3');
    expect(lines[1]).toBe('set lerobot/pusht · 1 attempt share it · episodes 3');
    expect(lines[2]).toContain('rig unknown');
    expect(lines[3]).toContain('serving');
    expect(lines[4]).toContain('protocol unknown');
    expect(lines[3]).toContain('1 attempt share it');
  });
});

describe('facts from a record', () => {
  it('reads the command words, the rig file and the takes, and nothing else', () => {
    const made = factsOf(attempt('a1'), null, [{ episode: 1, params: { chunk: 20 } }]);
    expect(made).toMatchObject({ attemptId: 'a1', policy: 'act', checkpoint: 'sha256:9f3c1a2b', set: 'lerobot/pusht', rig: null, protocol: null });
    expect(made.serving).toMatch(/^[0-9a-z]{4}$/);
  });
});

describe('the protocol key', () => {

  it('reads a digest of the card in the folder the run ran in', async () => {
    const folder = await mkdtemp(path.join(tmpdir(), 'kepler-card-'));
    await mkdir(path.join(folder, 'tasks'), { recursive: true });
    await writeFile(
      path.join(folder, 'tasks', 'index.yaml'),
      'task: stack the blocks\ngoal: stack them\nvariations:\n  - vary: block position\ntakes: 4\nsuccess:\n  key: is_success\n',
    );
    const digest = await protocolDigest(folder);
    expect(digest).toMatch(/^card[0-9a-z]{4}$/);

    const one = { ...attempt('a1'), plan: { argv: ['run'], cwd: folder } } as AttemptRecord;
    const sheet = await readRunSheet(
      { attempts: [one], rigs: new Map<string, RigRecord>(), takesFor: async () => [] },
      'a1',
    );
    expect(sheet.rows[4]).toEqual({ kind: 'protocol', label: 'protocol', value: digest, absence: null });

    await rm(folder, { recursive: true, force: true });
  });

  it('says which fact is missing when the folder holds no card, rather than guessing one', async () => {
    const empty = await mkdtemp(path.join(tmpdir(), 'kepler-nocard-'));
    const one = { ...attempt('a1'), plan: { argv: ['run'], cwd: empty } } as AttemptRecord;
    const sheet = await readRunSheet(
      { attempts: [one], rigs: new Map<string, RigRecord>(), takesFor: async () => [] },
      'a1',
    );
    expect(sheet.rows[4]!.value).toBeNull();
    expect(sheet.rows[4]!.absence).toContain('holds no tasks/ card');
    expect(await protocolDigest(empty)).toBeNull();
    expect(await protocolDigest('   ')).toBeNull();
    await rm(empty, { recursive: true, force: true });
  });

  it('shares the protocol between two attempts in one folder and not between two folders', async () => {
    const left = await mkdtemp(path.join(tmpdir(), 'kepler-left-'));
    const right = await mkdtemp(path.join(tmpdir(), 'kepler-right-'));
    for (const [folder, goal] of [[left, 'stack them'], [right, 'fold the cloth']] as const) {
      await mkdir(path.join(folder, 'tasks'), { recursive: true });
      await writeFile(
        path.join(folder, 'tasks', 'index.yaml'),
        `task: stack the blocks\ngoal: ${goal}\nvariations:\n  - vary: block position\ntakes: 4\nsuccess:\n  key: is_success\n`,
      );
    }
    const rows = [
      { ...attempt('a1'), plan: { argv: ['run'], cwd: left } } as AttemptRecord,
      { ...attempt('a2'), plan: { argv: ['run'], cwd: left } } as AttemptRecord,
      { ...attempt('a3'), plan: { argv: ['run'], cwd: right } } as AttemptRecord,
    ];
    const sheet = await readRunSheet({ attempts: rows, rigs: new Map<string, RigRecord>(), takesFor: async () => [] }, 'a1');
    const protocol = sheet.siblings.find((entry) => entry.kind === 'protocol')!;
    expect(protocol.others.map((entry) => entry.attemptId)).toEqual(['a2']);
    await rm(left, { recursive: true, force: true });
    await rm(right, { recursive: true, force: true });
  });
});
