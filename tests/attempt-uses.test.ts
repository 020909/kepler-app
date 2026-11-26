// @vitest-environment node
/**
 * What a run used, from the record alone.
 *
 * A command line says what a run did. It does not say what it read, which checkpoint was behind the
 * policy, or which controller ran — and those three are what make two runs the same experiment or
 * two different ones. A person asking about a run from last week has only the record, so the record
 * carries them, read from **the command the run actually ran** rather than from what a surface meant
 * to send.
 *
 * The absence is the part worth testing hardest: a field the command does not name is null with its
 * own sentence, never a guess from a path and never a silent blank.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runUses, type LaunchPlan } from '../src/shared/attempt.ts';
import { rolloutArgv } from '../src/shared/rollout.ts';
import { AttemptBook } from '../src/main/attempts/index.ts';

let workspace: string;

beforeAll(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-uses-'));
});

afterAll(async () => {
  await rm(workspace, { recursive: true, force: true });
});

const plan = (attemptId: string): LaunchPlan => ({
  attemptId,
  argv: rolloutArgv({
    python: 'python3',
    repoRoot: '/repo',
    episodes: 2,
    seed: 1000,
    policy: 'checkpoint',
    checkpoint: '/repo/fits/run-7/checkpoint.json',
    out: '/repo/takes',
  }),
  cwd: '/repo',
  configFile: '/repo/sim/rollout.py',
});

describe('what the command names', () => {
  it('reads the policy and the checkpoint from the argv', () => {
    const uses = runUses(plan('a').argv);
    expect(uses.policy).toBe('checkpoint');
    expect(uses.checkpoint).toBe('/repo/fits/run-7/checkpoint.json');
    /** The environment is a constant of the runner rather than a flag, and the record says so. */
    expect(uses.dataset).toBeNull();
    expect(uses.absence).toEqual(['its command names no --env, so the record cannot say what this run read']);
  });

  it('reads a dataset when the command names one, and says nothing about it then', () => {
    const uses = runUses(['python3', 'run.py', '--env', 'gym_pusht/PushT-v0', '--policy', 'expert']);
    expect(uses).toEqual({
      dataset: 'gym_pusht/PushT-v0',
      checkpoint: null,
      policy: 'expert',
      absence: ['its command names no --checkpoint, so this run carried no learned checkpoint'],
    });
  });

  it('states every absence on a command that names nothing, rather than three blanks', () => {
    const uses = runUses(['kaggle:submit', '--out', '/tmp/out']);
    expect([uses.dataset, uses.checkpoint, uses.policy]).toEqual([null, null, null]);
    expect(uses.absence).toHaveLength(3);
    expect(uses.absence.join(' ')).toContain('--env');
    expect(uses.absence.join(' ')).toContain('--checkpoint');
    expect(uses.absence.join(' ')).toContain('--policy');
  });

  it('does not read a flag that is a prefix of another', () => {
    const uses = runUses(['python3', 'run.py', '--policys', 'nope', '--checkpoints', 'nope']);
    expect(uses.policy).toBeNull();
    expect(uses.checkpoint).toBeNull();
  });
});

describe('the record', () => {
  it('writes them with the row and reads them back from a second process', async () => {
    const file = path.join(workspace, 'round-trip.db');
    const first = new AttemptBook({ file });
    first.plan(plan('attempt-round-trip'));
    first.close();

    const second = new AttemptBook({ file });
    const stored = second.read('attempt-round-trip');
    expect(stored.uses.policy).toBe('checkpoint');
    expect(stored.uses.checkpoint).toBe('/repo/fits/run-7/checkpoint.json');
    expect(stored.uses.dataset).toBeNull();
    expect(stored.uses.absence).toHaveLength(1);
    second.close();
  });

  it('gains the columns and reads an older profile back from its own argv', async () => {
    const file = path.join(workspace, 'older.db');
    /** A book written before the record named what a run used: the old table, and one row in it. */
    const legacy = new Database(file);
    legacy.exec(`CREATE TABLE attempt (
      id TEXT PRIMARY KEY, state TEXT NOT NULL, argv TEXT NOT NULL, cwd TEXT NOT NULL,
      config_file TEXT NOT NULL, command_line TEXT NOT NULL, pid INTEGER, recorded_at TEXT NOT NULL,
      started_at INTEGER, ended_at TEXT, exit_code INTEGER, lines INTEGER NOT NULL DEFAULT 0,
      take TEXT, bill_key TEXT, expectation_ids TEXT, note TEXT)`);
    const argv = ['python3', '/repo/sim/rollout.py', '--policy', 'expert', '--env', 'gym_pusht/PushT-v0'];
    legacy
      .prepare('INSERT INTO attempt (id, state, argv, cwd, config_file, command_line, recorded_at, lines) VALUES (?,?,?,?,?,?,?,?)')
      .run('attempt-old', 'exited', JSON.stringify(argv), '/repo', '/repo/sim/rollout.py', argv.join(' '), '2026-11-20T00:00:00.000Z', 0);
    legacy.close();

    const book = new AttemptBook({ file });
    const old = book.read('attempt-old');
    expect(old.uses.dataset).toBe('gym_pusht/PushT-v0');
    expect(old.uses.policy).toBe('expert');
    expect(old.uses.checkpoint).toBeNull();
    expect(old.uses.absence).toEqual(['its command names no --checkpoint, so this run carried no learned checkpoint']);
    /** And it survives a second open, which is the case a migration done twice would break. */
    book.close();
    const again = new AttemptBook({ file });
    expect(again.read('attempt-old').uses.policy).toBe('expert');
    again.close();
  });
});
