/**
 * The attempt book: what was launched, and what is still knowable about it.
 *
 * The row is written before the child starts, so an attempt that never recorded itself is an
 * attempt that never ran. The state is the one thing that can be wrong after a crash, which is
 * why `reconcile` exists: a row that says `running` whose process is gone becomes `unknown`
 * with its identity intact, because a lost process is not a lost attempt.
 *
 * The bill and the expectations attach here, by attempt id and never by shape: two attempts of
 * the same config are two attempts, and a row that could be found by what it looks like would
 * give a price to the wrong run.
 */
import Database from 'better-sqlite3';
import { commandLine, runUses } from '../../shared/attempt.ts';
import type { BillKey } from '../../shared/bill.ts';
import type { QuotaRecord } from '../../shared/quota.ts';
import type {
  AttemptAttachments,
  AttemptRecord,
  AttemptState,
  LaunchPlan,
  TakeOutcome,
} from '../../shared/attempt.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS attempt (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  argv TEXT NOT NULL,
  cwd TEXT NOT NULL,
  config_file TEXT NOT NULL,
  command_line TEXT NOT NULL,
  pid INTEGER,
  recorded_at TEXT NOT NULL,
  started_at INTEGER,
  ended_at TEXT,
  exit_code INTEGER,
  lines INTEGER NOT NULL DEFAULT 0,
  take TEXT,
  bill_key TEXT,
  expectation_ids TEXT,
  note TEXT,
  dataset TEXT,
  checkpoint TEXT,
  policy TEXT,
  gpu INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS attempt_recorded ON attempt(recorded_at);
`;

interface Row {
  id: string;
  state: AttemptState;
  argv: string;
  cwd: string;
  config_file: string;
  command_line: string;
  pid: number | null;
  recorded_at: string;
  started_at: number | null;
  ended_at: string | null;
  exit_code: number | null;
  lines: number;
  take: string | null;
  bill_key: string | null;
  expectation_ids: string | null;
  note: string | null;
  dataset: string | null;
  checkpoint: string | null;
  policy: string | null;
  gpu: number;
}

const record = (row: Row): AttemptRecord => {
  /** The command's own words: a stored column and the argv cannot disagree, because the argv decides. */
  const named = runUses(JSON.parse(row.argv) as string[]);
  return {
    id: row.id,
    gpu: row.gpu === 1,
    state: row.state,
    plan: {
      attemptId: row.id,
      argv: JSON.parse(row.argv) as string[],
      cwd: row.cwd,
      configFile: row.config_file,
    },
    startedAt: row.started_at,
    exitCode: row.exit_code,
    refusal: row.state === 'refused' ? row.note : null,
    lines: row.lines,
    take: row.take === null ? null : (JSON.parse(row.take) as TakeOutcome),
    attachments: {
      billKey: row.bill_key === null ? null : (JSON.parse(row.bill_key) as BillKey),
      expectationIds: row.expectation_ids === null ? null : (JSON.parse(row.expectation_ids) as readonly string[]),
    },
    note: row.note,
    /** The same derivation a fresh row gets, so an older profile and a new one read alike. */
    uses: { dataset: row.dataset, checkpoint: row.checkpoint, policy: row.policy, absence: named.absence },
    recordedAt: row.recorded_at,
    endedAt: row.ended_at,
  };
};

/** Whether a pid is still somebody. Signal 0 asks the kernel without touching the process. */
export function alive(pid: number | null): boolean {
  if (pid === null) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export interface AttemptBookOptions {
  /** The database file. The application keeps one, in its own profile. */
  readonly file: string;
  /** Defaults to the real clock, so a test can pin it. */
  readonly clock?: () => Date;
}

export class AttemptBook {
  private readonly db: Database.Database;
  private readonly clock: () => Date;

  constructor(options: AttemptBookOptions) {
    this.db = new Database(options.file);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(SCHEMA);
    /**
     * A profile written before the record named what a run used keeps working: the columns are added
     * if they are missing and every existing row is read back from **its own argv**, which is the same
     * derivation a new row gets. `user_version` marks the migration done so a second open does not
     * walk the book again.
     */
    const columns = this.db.prepare('PRAGMA table_info(attempt)').all() as { name: string }[];
    if (!columns.some((column) => column.name === 'dataset')) {
      this.db.exec('ALTER TABLE attempt ADD COLUMN dataset TEXT');
      this.db.exec('ALTER TABLE attempt ADD COLUMN checkpoint TEXT');
      this.db.exec('ALTER TABLE attempt ADD COLUMN policy TEXT');
      const rows = this.db.prepare('SELECT id, argv FROM attempt').all() as { id: string; argv: string }[];
      const write = this.db.prepare('UPDATE attempt SET dataset = @dataset, checkpoint = @checkpoint, policy = @policy WHERE id = @id');
      for (const row of rows) {
        const uses = runUses(JSON.parse(row.argv) as string[]);
        write.run({ id: row.id, dataset: uses.dataset, checkpoint: uses.checkpoint, policy: uses.policy });
      }
    }
    /**
     * The column a budget needs. A profile written before attempts recorded their card keeps working:
     * every older row reads `0`, which is the truth for a run whose record never said otherwise.
     */
    const columnsAfterGpu = this.db.prepare('PRAGMA table_info(attempt)').all() as { name: string }[];
    if (!columnsAfterGpu.some((column) => column.name === 'gpu')) {
      this.db.exec('ALTER TABLE attempt ADD COLUMN gpu INTEGER NOT NULL DEFAULT 0');
    }
    this.clock = options.clock ?? (() => new Date());
  }

  /**
   * The row, written before anything is spawned.
   *
   * The id comes from the plan, so the surface names the attempt before the start is confirmed
   * and the record says the same name afterwards. A second row under the same name is refused
   * by the primary key rather than quietly replacing the first.
   */
  plan(plan: LaunchPlan): AttemptRecord {
    const at = this.clock().toISOString();
    if (this.has(plan.attemptId)) {
      throw new Error(`${plan.attemptId} is already an attempt in this book`);
    }
    const uses = runUses(plan.argv);
    this.db
      .prepare(
        `INSERT INTO attempt (id, state, argv, cwd, config_file, command_line, pid, recorded_at, started_at,
           ended_at, exit_code, lines, take, bill_key, expectation_ids, note, dataset, checkpoint, policy, gpu)
         VALUES (@id, @state, @argv, @cwd, @config_file, @command_line, NULL, @recorded_at, NULL, NULL, NULL, 0,
           NULL, NULL, NULL, NULL, @dataset, @checkpoint, @policy, @gpu)`,
      )
      .run({
        id: plan.attemptId,
        state: 'starting' satisfies AttemptState,
        argv: JSON.stringify(plan.argv),
        cwd: plan.cwd,
        config_file: plan.configFile,
        command_line: commandLine(plan),
        recorded_at: at,
        /** What the command names, written with the row: the record is what a person asks afterwards. */
        dataset: uses.dataset,
        checkpoint: uses.checkpoint,
        policy: uses.policy,
        gpu: plan.gpu === true ? 1 : 0,
      });
    return this.read(plan.attemptId);
  }

  /** The child exists now: the pid is part of the record, so a crash can be diagnosed. */
  started(id: string, pid: number): AttemptRecord {
    this.db
      .prepare("UPDATE attempt SET state = 'running', pid = ?, started_at = ? WHERE id = ?")
      .run(pid, this.clock().getTime(), id);
    return this.read(id);
  }

  /** A line the child wrote. Counted rather than kept: the record holds outcomes, not logs. */
  counted(id: string): AttemptRecord {
    this.db.prepare('UPDATE attempt SET lines = lines + 1 WHERE id = ?').run(id);
    return this.read(id);
  }

  /**
   * How it ended, which is the only state a watched process can leave behind.
   *
   * The end time is written once and never moved: the week's GPU time is counted to that moment, so
   * asking a finished job again must not charge the hours between. The code and the last take are
   * still filled in, because a remote job is seen to end in one poll and given its exit code in the
   * same one, and a second report that knows the code must not be dropped to protect the clock.
   */
  exited(id: string, exitCode: number | null, take: TakeOutcome | null = null): AttemptRecord {
    this.db
      .prepare("UPDATE attempt SET state = 'exited', exit_code = ?, ended_at = COALESCE(ended_at, ?), take = ? WHERE id = ?")
      .run(exitCode, this.clock().toISOString(), take === null ? null : JSON.stringify(take), id);
    return this.read(id);
  }

  /** A child that could not be started at all still leaves a row that says so. */
  refused(id: string, note: string): AttemptRecord {
    this.db
      .prepare("UPDATE attempt SET state = 'refused', ended_at = ?, note = ? WHERE id = ?")
      .run(this.clock().toISOString(), note, id);
    return this.read(id);
  }

  /**
   * What a service said about a job that is not a process.
   *
   * A remote attempt has no pid to watch, so its state comes from asking: queued and running are
   * reported as starting and running, and a job nobody can see any more becomes `unknown` with the
   * reason rather than staying `running` because nobody asked again.
   */
  observed(id: string, state: AttemptState, note: string | null): AttemptRecord {
    const ended = state === 'unknown' || state === 'exited' || state === 'refused';
    /**
     * A remote attempt is never spawned, so nothing else would ever give it a start time — and a
     * session's duration is what the quota counts. It is stamped when the record first sees it
     * **running**, and never moved afterwards, because the first sighting is the best evidence there is.
     *
     * Not when it is `starting`. A free-tier GPU has a queue, and a job can sit in it for half an
     * hour; Kaggle bills the session, and the session opens when the job starts, not when it was
     * queued. Counting the queue as GPU time turned four minutes of card into nine-tenths of an hour
     * in this build's own ledger, which is the kind of number a person plans a week around.
     */
    const seen = state === 'running' ? this.clock().getTime() : null;
    this.db
      .prepare('UPDATE attempt SET state = ?, note = ?, ended_at = ?, started_at = COALESCE(started_at, ?) WHERE id = ?')
      .run(state, note, ended ? this.clock().toISOString() : null, seen, id);
    return this.read(id);
  }

  /**
   * The rows that took a GPU, for the quota arithmetic.
   *
   * An open row answers `endedAt: null`, which is the fact the budget turns on: quota burns while the
   * session is open, so a row that has not ended is still spending.
   */
  gpuRecords(): QuotaRecord[] {
    const rows = this.db
      .prepare("SELECT started_at, ended_at, recorded_at FROM attempt WHERE gpu = 1")
      .all() as { started_at: number | null; ended_at: string | null; recorded_at: string }[];
    return rows.map((row) => ({
      startedAt: row.started_at,
      endedAt: row.ended_at,
      recordedAt: row.recorded_at,
      gpu: true,
    }));
  }

  /** How much a remote job said, counted the same way a child's lines are. */
  seen(id: string, lines: number): AttemptRecord {
    this.db.prepare('UPDATE attempt SET lines = ? WHERE id = ?').run(lines, id);
    return this.read(id);
  }

  /** The bill's key and the expectations, attached to one attempt by its identity. */
  attach(id: string, attachments: AttemptAttachments): AttemptRecord {
    if (!this.has(id)) throw new Error(`${id} is not an attempt in this book`);
    this.db
      .prepare('UPDATE attempt SET bill_key = ?, expectation_ids = ? WHERE id = ?')
      .run(
        attachments.billKey === undefined || attachments.billKey === null ? null : JSON.stringify(attachments.billKey),
        attachments.expectationIds === undefined || attachments.expectationIds === null
          ? null
          : JSON.stringify(attachments.expectationIds),
        id,
      );
    return this.read(id);
  }

  /**
   * Rows that claim to be running whose process is gone.
   *
   * Called when the application starts. A row whose pid is still alive is left alone: another
   * window may own it, and a harness may have launched a child that outlives this one.
   */
  reconcile(): AttemptRecord[] {
    const running = this.db
      .prepare("SELECT * FROM attempt WHERE state IN ('starting', 'running')")
      .all() as Row[];
    const lost: AttemptRecord[] = [];
    for (const row of running) {
      if (alive(row.pid)) continue;
      this.db
        .prepare("UPDATE attempt SET state = 'unknown', ended_at = ?, note = ? WHERE id = ?")
        .run(
          this.clock().toISOString(),
          row.pid === null
            ? 'the attempt was recorded but no process was ever attached to it'
            : `the process ${row.pid} is gone and nothing recorded how it ended`,
          row.id,
        );
      lost.push(this.read(row.id));
    }
    return lost;
  }

  read(id: string): AttemptRecord {
    const row = this.db.prepare('SELECT * FROM attempt WHERE id = ?').get(id) as Row | undefined;
    if (row === undefined) throw new Error(`${id} is not an attempt in this book`);
    return record(row);
  }

  has(id: string): boolean {
    return this.db.prepare('SELECT 1 FROM attempt WHERE id = ?').get(id) !== undefined;
  }

  /** Newest first: a board lists what happened last. */
  list(limit = 50): AttemptRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM attempt ORDER BY recorded_at DESC, rowid DESC LIMIT ?')
      .all(limit) as Row[];
    return rows.map(record);
  }

  count(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM attempt').get() as { n: number };
    return row.n;
  }

  close(): void {
    this.db.close();
  }
}
