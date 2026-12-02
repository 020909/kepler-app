/**
 * The record of what an agent did, in the profile beside the ledger.
 *
 * One table, append only, keyed by a run: every row says in a sentence what happened and carries
 * the payload a reader would check it against — the diff, the argv, the exit code. The rule the
 * surface is built on is that **an agent action that cannot be shown did not happen**, so the row
 * is written before the action's result is returned, never after.
 *
 * The second table is the undo stack. It lives here rather than in the session's memory because
 * undo must survive a window that closed between the write and the regret, and a stack that only
 * exists in a process is a stack that has already forgotten.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { TranscriptEntry, TranscriptKind } from '../../shared/code.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS agent_entry (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  say TEXT NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS agent_entry_run ON agent_entry(run_id, seq);
CREATE TABLE IF NOT EXISTS agent_write (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  file TEXT NOT NULL,
  kind TEXT NOT NULL,
  before TEXT,
  after TEXT,
  at TEXT NOT NULL,
  undone_at TEXT,
  group_id TEXT
);
CREATE INDEX IF NOT EXISTS agent_write_run ON agent_write(run_id, at);
`;

interface EntryRow {
  seq: number;
  run_id: string;
  at: string;
  kind: TranscriptKind;
  say: string;
  data: string;
}

export interface WriteRow {
  readonly id: string;
  readonly runId: string;
  readonly file: string;
  readonly kind: 'create' | 'modify' | 'delete';
  readonly before: string | null;
  readonly after: string | null;
  readonly at: string;
  readonly undoneAt: string | null;
  /**
   * The one proposal this write belongs to, when the proposal touched several files.
   *
   * Null for a single-file write, so an undo of the old kind reads exactly as it did. A group is
   * undone as a group or not at all: a half-restored proposal is three files disagreeing with each
   * other about which edit they are in.
   */
  readonly groupId: string | null;
}

export interface Append {
  readonly runId: string;
  readonly kind: TranscriptKind;
  readonly say: string;
  readonly data?: Readonly<Record<string, unknown>>;
  readonly at?: string;
}

const view = (row: EntryRow): TranscriptEntry => ({
  seq: row.seq,
  runId: row.run_id,
  at: row.at,
  kind: row.kind,
  say: row.say,
  data: JSON.parse(row.data) as Record<string, unknown>,
});

export class TranscriptStore {
  readonly #db: Database.Database;
  readonly #clock: () => Date;

  constructor(file: string, clock: () => Date = () => new Date()) {
    mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    this.#db = new Database(file);
    this.#db.pragma('journal_mode = WAL');
    this.#db.exec(SCHEMA);
    /**
     * A profile written before groups existed gains the column in place rather than being dropped:
     * the undo stack is the record of edits a person may still want back, and a migration that
     * rebuilt the table would delete them.
     */
    const columns = this.#db.prepare('PRAGMA table_info(agent_write)').all() as { name: string }[];
    if (!columns.some((column) => column.name === 'group_id')) {
      this.#db.exec('ALTER TABLE agent_write ADD COLUMN group_id TEXT');
    }
    this.#clock = clock;
  }

  close(): void {
    this.#db.close();
  }

  /** Append one row. The returned entry is what the pane prints, so the two cannot disagree. */
  append(input: Append): TranscriptEntry {
    const at = input.at ?? this.#clock().toISOString();
    const data = JSON.stringify(input.data ?? {});
    const result = this.#db
      .prepare('INSERT INTO agent_entry (run_id, at, kind, say, data) VALUES (?, ?, ?, ?, ?)')
      .run(input.runId, at, input.kind, input.say, data);
    return { seq: Number(result.lastInsertRowid), runId: input.runId, at, kind: input.kind, say: input.say, data: JSON.parse(data) as Record<string, unknown> };
  }

  /** A run's rows in the order they happened. `limit` takes the newest and restores the order. */
  entries(runId: string, limit = 400): TranscriptEntry[] {
    const rows = this.#db
      .prepare('SELECT * FROM agent_entry WHERE run_id = ? ORDER BY seq DESC LIMIT ?')
      .all(runId, limit) as EntryRow[];
    return rows.map(view).reverse();
  }

  runs(limit = 20): { runId: string; first: string; last: string; entries: number }[] {
    return (
      this.#db
        .prepare(
          `SELECT run_id AS runId, MIN(at) AS first, MAX(at) AS last, COUNT(*) AS entries
             FROM agent_entry GROUP BY run_id ORDER BY last DESC LIMIT ?`,
        )
        .all(limit) as { runId: string; first: string; last: string; entries: number }[]
    );
  }

  /** Record a write so it can be undone, and hand back the row the undo will read. */
  recordWrite(input: Omit<WriteRow, 'id' | 'at' | 'undoneAt' | 'groupId'> & { id?: string; groupId?: string | null }): WriteRow {
    const id = input.id ?? `w-${randomUUID()}`;
    const at = this.#clock().toISOString();
    const groupId = input.groupId ?? null;
    this.#db
      .prepare('INSERT INTO agent_write (id, run_id, file, kind, before, after, at, group_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, input.runId, input.file, input.kind, input.before, input.after, at, groupId);
    return { ...input, id, at, undoneAt: null, groupId };
  }

  writes(runId: string, limit = 50): WriteRow[] {
    const rows = this.#db
      .prepare('SELECT * FROM agent_write WHERE run_id = ? ORDER BY at DESC, rowid DESC LIMIT ?')
      .all(runId, limit) as {
      id: string;
      run_id: string;
      file: string;
      kind: WriteRow['kind'];
      before: string | null;
      after: string | null;
      at: string;
      undone_at: string | null;
      group_id: string | null;
    }[];
    return rows.map((row) => ({
      id: row.id,
      runId: row.run_id,
      file: row.file,
      kind: row.kind,
      before: row.before,
      after: row.after,
      at: row.at,
      undoneAt: row.undone_at,
      groupId: row.group_id,
    }));
  }

  /** The last write that has not been undone, which is the one an undo restores. */
  lastWrite(runId: string): WriteRow | null {
    return this.writes(runId, 200).find((row) => row.undoneAt === null) ?? null;
  }

  /**
   * The writes one undo has to reverse: the newest write, and every write beside it from the same
   * proposal, oldest first so a restore walks the group in the order it was written.
   *
   * A group is read as a unit rather than as "the last three rows", because a single-file write
   * between two groups would otherwise be swallowed into one of them.
   */
  lastWriteGroup(runId: string): WriteRow[] {
    const newest = this.lastWrite(runId);
    if (newest === null) return [];
    if (newest.groupId === null) return [newest];
    return this.writes(runId, 200)
      .filter((row) => row.undoneAt === null && row.groupId === newest.groupId)
      .reverse();
  }

  markUndone(id: string): void {
    this.#db.prepare('UPDATE agent_write SET undone_at = ? WHERE id = ?').run(this.#clock().toISOString(), id);
  }
}

/** One line of a replay: what happened, in the record's own words. */
export interface ReplayStep {
  readonly seq: number;
  readonly at: string;
  readonly kind: TranscriptKind;
  readonly say: string;
}

/**
 * The record as a run a person can read back.
 *
 * This is deliberately not a summary: every row is returned in order with its own sentence, so a
 * run replayed from it says what it read, what it proposed, what was accepted and what ran, with
 * nothing inferred. A `proposal` row that no `accepted` or `rejected` row follows is a proposal
 * nobody answered, and it should read as one.
 */
export function replay(entries: readonly TranscriptEntry[]): ReplayStep[] {
  return entries.map((entry) => ({ seq: entry.seq, at: entry.at, kind: entry.kind, say: entry.say }));
}

/** What the run did, counted from the record rather than from the caller's belief. */
export function tally(entries: readonly TranscriptEntry[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entry of entries) counts[entry.kind] = (counts[entry.kind] ?? 0) + 1;
  return counts;
}
