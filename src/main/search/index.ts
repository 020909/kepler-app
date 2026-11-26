/**
 * The index on disk: a SQLite file in the profile, with an FTS5 table over the words each attempt
 * carries.
 *
 * It exists as a file rather than as a scan of the corpus for one reason, and it is the reason the
 * spec gives for the whole feature: this is the one thing in the product worth more in month six than
 * in week one. A memory that is rebuilt from whatever folders happen to be open answers a smaller
 * question every time somebody reorganises a disk.
 *
 * Two rules keep a stored index from becoming a stored lie. A document is written only when its own
 * text changed — the row keeps a hash of what was indexed, so a re-read costs no writes — and a key
 * the corpus no longer holds is deleted rather than left behind to be found by a search and then fail
 * to open. The ranking itself is not here: `shared/search.ts` owns the weights, so the same arithmetic
 * runs in a test with no database, and this file's only opinion is which attempts contain a term.
 */
import Database from 'better-sqlite3';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { IndexDocument } from '../../shared/search.ts';
import { wordsOf } from '../../shared/search.ts';

/** Where the index lives inside the profile, beside the ledger and the books. */
export function searchFile(userData: string): string {
  return path.join(userData, 'search.db');
}

const SCHEMA = `
CREATE VIRTUAL TABLE IF NOT EXISTS doc USING fts5(key UNINDEXED, body, tokenize = 'unicode61 remove_diacritics 2');
CREATE TABLE IF NOT EXISTS doc_hash (key TEXT PRIMARY KEY, hash TEXT NOT NULL);
`;

export interface SyncResult {
  readonly written: number;
  readonly removed: number;
  readonly total: number;
}

export class SearchIndex {
  readonly #db: Database.Database;

  constructor(options: { readonly file: string }) {
    this.#db = new Database(options.file);
    this.#db.pragma('journal_mode = WAL');
    this.#db.exec(SCHEMA);
  }

  /**
   * Writes what changed and forgets what is gone.
   *
   * The whole corpus is handed over every time, because the corpus is what the record holds right
   * now: a sync that took a delta would need somebody to remember the last delta, and a remembered
   * delta is the stale number this product exists to catch.
   */
  sync(documents: readonly IndexDocument[]): SyncResult {
    const hash = (document: IndexDocument): string =>
      createHash('sha256')
        .update(`${[...wordsOf(document)].sort().join(' ')}\n${document.state}\n${document.at ?? ''}`)
        .digest('hex');

    const known = new Map(
      (this.#db.prepare('SELECT key, hash FROM doc_hash').all() as { key: string; hash: string }[]).map((row) => [row.key, row.hash]),
    );

    const remove = this.#db.prepare('DELETE FROM doc WHERE key = ?');
    const forget = this.#db.prepare('DELETE FROM doc_hash WHERE key = ?');
    const insert = this.#db.prepare('INSERT INTO doc (key, body) VALUES (?, ?)');
    const remember = this.#db.prepare('INSERT OR REPLACE INTO doc_hash (key, hash) VALUES (?, ?)');

    let written = 0;
    let removed = 0;
    const kept = new Set<string>();
    const write = this.#db.transaction((list: readonly IndexDocument[]) => {
      for (const document of list) {
        kept.add(document.key);
        const next = hash(document);
        if (known.get(document.key) === next) continue;
        remove.run(document.key);
        insert.run(document.key, wordsOf(document).join(' '));
        remember.run(document.key, next);
        written += 1;
      }
      for (const key of known.keys()) {
        if (kept.has(key)) continue;
        remove.run(key);
        forget.run(key);
        removed += 1;
      }
    });
    write(documents);

    const total = (this.#db.prepare('SELECT COUNT(*) AS n FROM doc_hash').get() as { n: number }).n;
    return { written, removed, total };
  }

  /**
   * The attempts that contain every term, with FTS5's own `bm25` as the text signal.
   *
   * `bm25` is negative and better when smaller, which is SQLite's convention rather than a mistake:
   * the map this returns is already flipped so that larger is better, and normalised to [0, 1] so it
   * can sit beside a cosine in one weighted sum.
   */
  match(text: string): ReadonlyMap<string, number> {
    const terms = text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length > 0);
    if (terms.length === 0) return new Map();
    const phrase = terms.map((term) => `"${term}"`).join(' AND ');
    let rows: { key: string; score: number }[];
    try {
      rows = this.#db
        .prepare('SELECT key, bm25(doc) AS score FROM doc WHERE doc MATCH ? ORDER BY score')
        .all(phrase) as { key: string; score: number }[];
    } catch {
      return new Map();
    }
    if (rows.length === 0) return new Map();
    const best = Math.min(...rows.map((row) => row.score));
    const worst = Math.max(...rows.map((row) => row.score));
    const span = worst - best;
    return new Map(
      rows.map((row) => [row.key, span === 0 ? 1 : (worst - row.score) / span]),
    );
  }

  close(): void {
    this.#db.close();
  }
}
