/**
 * The design store: the six fields a number carries, written once and frozen.
 *
 * The card composes those six fields into a sentence, and a sentence is not a record. This is
 * where the row lives, keyed by the sample it was written for, so a number shown later can be
 * read back against the design that produced it rather than against whatever the card can
 * reconstruct from the shape of the run.
 *
 * A design is written **before** the evaluation starts and cannot change afterwards. The first
 * write wins, and a second, different design for the same sample is refused: an evaluation
 * whose design could be edited mid-flight is an evaluation whose number means nothing.
 */
import Database from 'better-sqlite3';
import { hashBytes } from '../hashing/blake3.ts';
import { canonicalJson } from '../claim/index.ts';
import type { DesignRecord, DesignSampleRef, EvaluationDesign } from '../../shared/design.ts';

export type { DesignRecord };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS design (
  sample_id TEXT NOT NULL,
  sample_version TEXT NOT NULL,
  id TEXT NOT NULL,
  pairing TEXT NOT NULL,
  per_arm INTEGER NOT NULL,
  statistic TEXT NOT NULL,
  strata TEXT NOT NULL,
  resolves_points REAL NOT NULL,
  recorded_at TEXT NOT NULL,
  sample_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (sample_id, sample_version)
);
`;

interface Row {
  sample_id: string;
  sample_version: string;
  id: string;
  pairing: EvaluationDesign['pairing'];
  per_arm: number;
  statistic: string;
  strata: string;
  resolves_points: number;
  recorded_at: string;
  sample_count: number;
}

const hexOf = (id: string): string => id.replace(/^blake3-/, '');

/** The nine fields a design is, in a fixed order, so its id is its content and nothing else. */
function contentOf(design: EvaluationDesign): unknown {
  return {
    sample: { id: design.sample.id, version: design.sample.version },
    pairing: design.pairing,
    perArm: design.perArm,
    statistic: design.statistic,
    strata: design.strata.map((entry) => ({ name: entry.name, levels: entry.levels })),
    resolvesPoints: design.resolvesPoints,
  };
}

export async function designId(design: EvaluationDesign): Promise<string> {
  return hashBytes(new TextEncoder().encode(canonicalJson(contentOf(design))));
}

/**
 * Which of the six fields a second design changed.
 *
 * The order is the order the card prints them in, so the sentence reads like the line a person was
 * looking at when they changed their mind.
 */
export function changedField(was: EvaluationDesign, now: EvaluationDesign): string {
  if (was.sample.id !== now.sample.id || was.sample.version !== now.sample.version) return 'the sample';
  if (was.pairing !== now.pairing) return 'the arm pairing';
  if (was.perArm !== now.perArm) return 'the number per arm';
  if (was.statistic !== now.statistic) return 'the statistic';
  if (canonicalJson(was.strata) !== canonicalJson(now.strata)) return 'the strata';
  if (was.resolvesPoints !== now.resolvesPoints) return 'the smallest difference it resolves';
  return 'nothing it prints, so the two ids differ on something the card does not show';
}

const recordOf = (row: Row): DesignRecord => ({
  id: row.id,
  design: {
    sample: { id: row.sample_id, version: row.sample_version },
    pairing: row.pairing,
    perArm: row.per_arm,
    statistic: row.statistic,
    strata: JSON.parse(row.strata) as EvaluationDesign['strata'],
    resolvesPoints: row.resolves_points,
  },
  recordedAt: row.recorded_at,
  sampleCount: row.sample_count,
});

export interface DesignBookOptions {
  readonly file: string;
  readonly clock?: () => Date;
}

export class DesignBook {
  private readonly db: Database.Database;
  private readonly clock: () => Date;

  constructor(options: DesignBookOptions) {
    this.db = new Database(options.file);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(SCHEMA);
    this.clock = options.clock ?? (() => new Date());
  }

  /** The design in force for a sample, or null when nobody wrote one. */
  read(sample: DesignSampleRef): DesignRecord | null {
    const row = this.db
      .prepare('SELECT * FROM design WHERE sample_id = ? AND sample_version = ?')
      .get(sample.id, sample.version) as Row | undefined;
    return row === undefined ? null : recordOf(row);
  }

  /**
   * Writes the design, or returns the one already in force when it is the same design.
   *
   * A second design that differs in any field is refused rather than merged: two people writing
   * two designs for one sample is exactly the argument a number cannot survive, so it stops here
   * with the sentence that says which row is in force.
   */
  async record(design: EvaluationDesign, sampleCount = 0): Promise<DesignRecord> {
    const existing = this.read(design.sample);
    if (existing !== null) {
      const same = canonicalJson(contentOf(existing.design)) === canonicalJson(contentOf(design));
      if (same) return existing;
      // The refusal names the field that differs, because "the design already exists" is not a
      // sentence a person can act on: they need to know which of the six moved.
      const moved = changedField(existing.design, design);
      throw new Error(
        `sample/${design.sample.id}@${design.sample.version} already has a design written at ` +
          `${existing.recordedAt} (${existing.id}), and this one changes ${moved}; a design is ` +
          'written before the evaluation starts and frozen after',
      );
    }
    const at = this.clock().toISOString();
    const id = await designId(design);
    this.db
      .prepare(
        `INSERT INTO design (sample_id, sample_version, id, pairing, per_arm, statistic, strata,
           resolves_points, recorded_at, sample_count)
         VALUES (@sample_id, @sample_version, @id, @pairing, @per_arm, @statistic, @strata,
           @resolves_points, @recorded_at, @sample_count)`,
      )
      .run({
        sample_id: design.sample.id,
        sample_version: design.sample.version,
        id,
        pairing: design.pairing,
        per_arm: design.perArm,
        statistic: design.statistic,
        strata: JSON.stringify(design.strata),
        resolves_points: design.resolvesPoints,
        recorded_at: at,
        sample_count: sampleCount,
      });
    return this.read(design.sample)!;
  }

  /** Every design on file, newest first: a page that lists what the record holds. */
  list(limit = 50): DesignRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM design ORDER BY recorded_at DESC, rowid DESC LIMIT ?')
      .all(limit) as Row[];
    return rows.map(recordOf);
  }

  /**
   * Whether a claim's design pin names the design in force, for the design in hand.
   *
   * All three have to agree: the row for this sample, the design the caller holds, and the pin
   * the claim carries. A pin that matches the row while the design in hand does not is a claim
   * about a different design, which is the case this exists to catch.
   */
  async matches(design: EvaluationDesign, pin: string): Promise<boolean> {
    const record = this.read(design.sample);
    if (record === null) return false;
    const id = hexOf(await designId(design));
    return hexOf(record.id) === id && id === hexOf(pin);
  }

  close(): void {
    this.db.close();
  }
}
