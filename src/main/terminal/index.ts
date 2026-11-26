/**
 * The pty host and its book.
 *
 * `node-pty` is imported by the application, never by this module: a caller supplies the
 * spawn, so the suite holds the record's arithmetic without a native module, and the
 * application supplies the real pty in the one place that already imports Electron.
 *
 * The row is written before the shell starts, the same way an attempt is, so a session that
 * never recorded itself is a session that never ran. What the record keeps is deliberately
 * small — the command, the folder, the iteration, the lines the person submitted, the tail of
 * the output and how it ended — because the record is asked questions months later, and a
 * record that keeps a whole log is a record nobody can query.
 */
import Database from 'better-sqlite3';
import { realpath, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { tailOf, type TerminalOpenRequest, type TerminalSession, type TerminalState } from '../../shared/terminal.ts';

/** What the host needs from a pty, in the shape node-pty's process satisfies. */
export interface PtyLike {
  readonly pid: number;
  onData(listener: (data: string) => void): void;
  onExit(listener: (event: { exitCode: number; signal?: number }) => void): void;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
}

export type PtySpawn = (
  file: string,
  args: readonly string[],
  options: { cwd: string; cols: number; rows: number; env: Record<string, string> },
) => PtyLike;

/** The in-memory cap, twice the record's tail: a shell can print faster than SQLite wants. */
const BUFFER_LINES = 400;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS terminal_session (
  id TEXT PRIMARY KEY,
  argv TEXT NOT NULL,
  cwd TEXT NOT NULL,
  iteration TEXT,
  state TEXT NOT NULL,
  started_at INTEGER,
  ended_at INTEGER,
  exit_code INTEGER,
  output TEXT NOT NULL DEFAULT '',
  commands TEXT NOT NULL DEFAULT '[]',
  note TEXT
);
CREATE INDEX IF NOT EXISTS terminal_started ON terminal_session(started_at);
`;

interface Row {
  id: string;
  argv: string;
  cwd: string;
  iteration: string | null;
  state: TerminalState;
  started_at: number | null;
  ended_at: number | null;
  exit_code: number | null;
  output: string;
  commands: string;
  note: string | null;
}

const view = (row: Row): TerminalSession => ({
  id: row.id,
  argv: JSON.parse(row.argv) as string[],
  cwd: row.cwd,
  iteration: row.iteration,
  state: row.state,
  startedAt: row.started_at,
  endedAt: row.ended_at,
  exitCode: row.exit_code,
  output: row.output,
  commands: JSON.parse(row.commands) as string[],
  note: row.note,
});

const clamp = (value: number, low: number, high: number): number =>
  Number.isFinite(value) ? Math.min(high, Math.max(low, Math.round(value))) : low;

export interface TerminalHostOptions {
  /** The database file. The application keeps one in its own profile. */
  readonly file: string;
  readonly spawn: PtySpawn;
  /** The shell to run. Defaults to the environment's own, then `/bin/sh`. */
  readonly shell?: string;
  /** The environment the shell starts with. */
  readonly env?: Record<string, string>;
  /** Called for every chunk the shell prints, so the drawer streams instead of polling. */
  readonly onOutput?: (id: string, data: string) => void;
  /** Defaults to the real clock, so a test can pin it. */
  readonly clock?: () => Date;
}

export class TerminalHost {
  private readonly db: Database.Database;
  private readonly spawn: PtySpawn;
  private readonly shell: string;
  private readonly env: Record<string, string>;
  private readonly onOutput: (id: string, data: string) => void;
  private readonly clock: () => Date;
  /** The sessions this process holds, with the output not yet old enough to drop. */
  private readonly live = new Map<string, { pty: PtyLike; output: string; commands: string[] }>();

  constructor(options: TerminalHostOptions) {
    this.db = new Database(options.file);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(SCHEMA);
    this.spawn = options.spawn;
    this.shell = options.shell ?? process.env['SHELL'] ?? '/bin/sh';
    this.env = { ...process.env, TERM: 'xterm-256color', ...options.env } as Record<string, string>;
    this.onOutput = options.onOutput ?? (() => undefined);
    this.clock = options.clock ?? (() => new Date());
  }

  /** Opens a shell in a folder, and returns the row it wrote before the shell existed. */
  async open(request: TerminalOpenRequest): Promise<TerminalSession> {
    const cwd = await this.folder(request.root);
    const cols = clamp(request.cols, 20, 400);
    const rows = clamp(request.rows, 5, 200);
    const id = randomUUID();
    const argv = [this.shell, '-l'];
    const at = this.clock().getTime();
    this.db
      .prepare(
        `INSERT INTO terminal_session (id, argv, cwd, iteration, state, started_at, ended_at, exit_code,
           output, commands, note)
         VALUES (@id, @argv, @cwd, @iteration, 'running', @started_at, NULL, NULL, '', '[]', NULL)`,
      )
      .run({ id, argv: JSON.stringify(argv), cwd, iteration: request.iteration, started_at: at });

    let pty: PtyLike;
    try {
      pty = this.spawn(this.shell, ['-l'], { cwd, cols, rows, env: this.env });
    } catch (reason) {
      const note = reason instanceof Error ? reason.message : String(reason);
      this.db
        .prepare("UPDATE terminal_session SET state = 'unknown', note = ?, ended_at = ? WHERE id = ?")
        .run(`the shell could not start: ${note}`, this.clock().getTime(), id);
      return this.read(id);
    }

    const held = { pty, output: '', commands: [] as string[] };
    this.live.set(id, held);
    pty.onData((data) => {
      held.output = tailOf(`${held.output}${data}`, BUFFER_LINES);
      this.onOutput(id, data);
    });
    pty.onExit(({ exitCode }) => {
      if (!this.live.has(id)) return;
      this.live.delete(id);
      this.db
        .prepare("UPDATE terminal_session SET state = 'exited', exit_code = ?, ended_at = ?, output = ? WHERE id = ?")
        .run(typeof exitCode === 'number' ? exitCode : null, this.clock().getTime(), tailOf(held.output), id);
    });
    return this.read(id);
  }

  /** Keystrokes, exactly as the terminal received them. */
  write(id: string, data: string): void {
    this.live.get(id)?.pty.write(data);
  }

  /** A line the person submitted, kept with the session and the iteration it was typed at. */
  command(id: string, line: string): TerminalSession {
    const held = this.live.get(id);
    const text = line.trim();
    if (held === undefined || text === '') return this.read(id);
    held.commands.push(text);
    this.db
      .prepare('UPDATE terminal_session SET commands = ?, output = ? WHERE id = ?')
      .run(JSON.stringify(held.commands), tailOf(held.output), id);
    return this.read(id);
  }

  resize(id: string, cols: number, rows: number): void {
    this.live.get(id)?.pty.resize(clamp(cols, 20, 400), clamp(rows, 5, 200));
  }

  /** Closes a session: the shell is asked to leave, and the row keeps how it ended. */
  close(id: string): TerminalSession {
    const held = this.live.get(id);
    if (held !== undefined) {
      this.live.delete(id);
      try {
        held.pty.kill();
      } catch {
        // A shell that is already gone has nothing to kill; the row still records its end.
      }
      this.db
        .prepare("UPDATE terminal_session SET state = 'exited', ended_at = ?, output = ? WHERE id = ?")
        .run(this.clock().getTime(), tailOf(held.output), id);
    }
    return this.read(id);
  }

  read(id: string): TerminalSession {
    const row = this.db.prepare('SELECT * FROM terminal_session WHERE id = ?').get(id) as Row | undefined;
    if (row === undefined) throw new Error(`${id} is not a session in this book`);
    return view(row);
  }

  list(limit = 50): TerminalSession[] {
    const rows = this.db
      .prepare('SELECT * FROM terminal_session ORDER BY started_at DESC LIMIT ?')
      .all(clamp(limit, 1, 200)) as Row[];
    return rows.map(view);
  }

  /** Every session still in memory, which is what the application closes on the way out. */
  openSessions(): string[] {
    return [...this.live.keys()];
  }

  private async folder(root: string): Promise<string> {
    if (typeof root !== 'string' || root.trim() === '') {
      throw new Error('the terminal needs a folder to open in');
    }
    const resolved = await realpath(path.resolve(root)).catch(() => null);
    if (resolved === null) throw new Error(`${root} is not a folder this machine can open`);
    const info = await stat(resolved).catch(() => null);
    if (info === null || !info.isDirectory()) throw new Error(`${root} is not a folder this machine can open`);
    return resolved;
  }
}
