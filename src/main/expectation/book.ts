/**
 * The expectation store: three typed columns on the attempt, written before the run and frozen.
 *
 * The box on the launch form is where a person types what they expect; this is where it stops being
 * a form. `expectedRate`, `tolerancePoints` and `episodes` are columns rather than one sentence
 * because the brief computes the delta from them, and a sentence cannot be subtracted from a rate.
 *
 * The first write wins. An expectation that could be edited after the run came back is not a
 * prediction, it is a description of what happened, so a second write for the same attempt is
 * refused by name rather than merged — and a person who has genuinely changed their mind has a new
 * attempt, which is a row of its own.
 *
 * Confirmation is separate from the write and happens once, at the moment somebody accepts the
 * iteration. It records the time and, when the result was outside the band they named, the one
 * sentence of free prose the product allows.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { ExpectationRecord, ExpectationWrite } from '../../shared/expectation.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS expectation (
  attempt_id TEXT PRIMARY KEY,
  change TEXT NOT NULL,
  expected_rate REAL NOT NULL,
  tolerance_points REAL NOT NULL,
  episodes TEXT NOT NULL,
  written_at TEXT NOT NULL,
  confirmed_at TEXT,
  surprise TEXT
);
`;

interface Row {
  attempt_id: string;
  change: string;
  expected_rate: number;
  tolerance_points: number;
  episodes: string;
  written_at: string;
  confirmed_at: string | null;
  surprise: string | null;
}

const recordOf = (row: Row): ExpectationRecord => ({
  attemptId: row.attempt_id,
  change: row.change,
  expectedRate: row.expected_rate,
  tolerancePoints: row.tolerance_points,
  episodes: JSON.parse(row.episodes) as readonly number[],
  writtenAt: row.written_at,
  confirmedAt: row.confirmed_at,
  surprise: row.surprise,
});

export interface ExpectationBookOptions {
  readonly file: string;
  readonly clock?: () => Date;
}

export class ExpectationBook {
  private readonly db: Database.Database;
  private readonly clock: () => Date;

  constructor(options: ExpectationBookOptions) {
    // The profile folder exists on a machine that has launched the application once and not on a
    // first launch, and a store that throws on the first launch takes its registrar down with it.
    mkdirSync(path.dirname(options.file), { recursive: true });
    this.db = new Database(options.file);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(SCHEMA);
    this.clock = options.clock ?? (() => new Date());
  }

  /** The expectation on one attempt, or null when nobody wrote one. */
  read(attemptId: string): ExpectationRecord | null {
    const row = this.db.prepare('SELECT * FROM expectation WHERE attempt_id = ?').get(attemptId) as Row | undefined;
    return row === undefined ? null : recordOf(row);
  }

  /** Every expectation these attempts carry, in the order asked for, skipping the ones with none. */
  readMany(attemptIds: readonly string[], limit = 50): readonly ExpectationRecord[] {
    const rows: ExpectationRecord[] = [];
    for (const attemptId of attemptIds.slice(0, limit)) {
      const record = this.read(attemptId);
      if (record !== null) rows.push(record);
    }
    return rows;
  }

  /**
   * Writes the expectation, or returns the one already on the attempt when it is the same entry.
   *
   * A second entry that differs in any column is refused with the sentence that says when the first
   * one was written: the whole value of the row is that it was a prediction made before the number.
   */
  write(entry: ExpectationWrite): ExpectationRecord {
    const existing = this.read(entry.attemptId);
    if (existing !== null) {
      const same =
        existing.change === entry.change &&
        existing.expectedRate === entry.expectedRate &&
        existing.tolerancePoints === entry.tolerancePoints &&
        existing.episodes.join(',') === [...entry.episodes].join(',');
      if (same) return existing;
      throw new Error(
        `#${entry.attemptId} already carries an expectation written at ${existing.writtenAt}; ` +
          'an expectation is typed before the run and frozen after, so a changed one is a new attempt',
      );
    }
    this.db
      .prepare(
        `INSERT INTO expectation (attempt_id, change, expected_rate, tolerance_points, episodes,
           written_at, confirmed_at, surprise)
         VALUES (@attempt_id, @change, @expected_rate, @tolerance_points, @episodes, @written_at, NULL, NULL)`,
      )
      .run({
        attempt_id: entry.attemptId,
        change: entry.change,
        expected_rate: entry.expectedRate,
        tolerance_points: entry.tolerancePoints,
        episodes: JSON.stringify(entry.episodes),
        written_at: this.clock().toISOString(),
      });
    return this.read(entry.attemptId) as ExpectationRecord;
  }

  /**
   * Records that a person accepted the iteration beside this expectation.
   *
   * Refused when there is no expectation to confirm, because accepting an iteration nobody made a
   * prediction about is the state the row exists to keep visible. Confirming twice is not an error:
   * the first confirmation is the record, and the second returns it unchanged.
   */
  confirm(attemptId: string, surprise: string | null): ExpectationRecord {
    const existing = this.read(attemptId);
    if (existing === null) {
      throw new Error(
        `#${attemptId} has no expectation on its record, so there is nothing to confirm: an iteration ` +
          'is accepted beside a prediction, not instead of one',
      );
    }
    if (existing.confirmedAt !== null) return existing;
    const said = surprise === null || surprise.trim() === '' ? null : surprise.trim();
    this.db
      .prepare('UPDATE expectation SET confirmed_at = ?, surprise = ? WHERE attempt_id = ?')
      .run(this.clock().toISOString(), said, attemptId);
    return this.read(attemptId) as ExpectationRecord;
  }

  /** Every expectation on file, newest first: what the record holds about predictions. */
  list(limit = 50): readonly ExpectationRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM expectation ORDER BY written_at DESC, rowid DESC LIMIT ?')
      .all(limit) as Row[];
    return rows.map(recordOf);
  }
}
