/**
 * The glue pane: a shell inside the document, and the record of what was typed into it.
 *
 * A terminal is the one thing every editor already does, so the pane itself is not the
 * feature. The feature is the join a terminal cannot make: a session is opened against the
 * iteration on screen, every line a person submits is kept with it, and the record keeps the
 * tail of what the shell printed and how it ended. The bar above the pane names the
 * iteration, so a line typed at the wrong one is visible before it is written rather than
 * discovered in the record a week later.
 */

/** How many lines of a shell's output the record keeps for one session. */
export const TERMINAL_TAIL_LINES = 200;

/** The last `limit` lines of `text`, so a record stays a record rather than a log file. */
export function tailOf(text: string, limit: number = TERMINAL_TAIL_LINES): string {
  const lines = text.split('\n');
  if (lines.length <= limit) return text;
  return lines.slice(-limit).join('\n');
}

/** A session being opened: the folder, the iteration it is attached to, and the pane's size. */
export interface TerminalOpenRequest {
  /** The folder the shell starts in, which is the project the window has open. */
  readonly root: string;
  /** `#412`, or null when the line would be typed with no iteration in view. */
  readonly iteration: string | null;
  readonly cols: number;
  readonly rows: number;
}

export interface TerminalSize {
  readonly cols: number;
  readonly rows: number;
}

export type TerminalState = 'running' | 'exited' | 'unknown';

/** One shell session, as the drawer and the corpus read it. */
export interface TerminalSession {
  readonly id: string;
  /** The command the pty runs; for an interactive session, the shell itself. */
  readonly argv: readonly string[];
  readonly cwd: string;
  /** The iteration the session is attached to, or null when nothing was in view. */
  readonly iteration: string | null;
  readonly state: TerminalState;
  readonly startedAt: number | null;
  readonly endedAt: number | null;
  readonly exitCode: number | null;
  /** The last lines the shell printed, capped at `TERMINAL_TAIL_LINES`. */
  readonly output: string;
  /** Every line a person submitted, in the order they typed it. */
  readonly commands: readonly string[];
  /** Why there is no session, in the sentence a person reads; null when there is one. */
  readonly note: string | null;
}
