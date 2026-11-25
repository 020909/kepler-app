/**
 * The launcher: a job in, a record out, and no assumption that the job is a live process.
 *
 * `submit` writes the row, starts the child, and returns what is known. Nothing waits for the
 * exit, because the caller that submits may be a surface that has already repainted, and
 * because the same interface has to serve a remote job that answers tomorrow. Callers learn
 * more by reading the attempt, not by holding a promise open.
 *
 * A child's stdout is read as JSON lines: one line is one thing that happened — a step, a
 * take, a refusal — and the record keeps the last take rather than the whole log. That keeps
 * a rollout's output identical in shape to a fit's, and keeps the log out of the database.
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { stat } from 'node:fs/promises';
import { commandLine } from '../../shared/attempt.ts';
import { readTakes, type Take } from '../rollout/index.ts';
import type { AttemptRecord, LaunchPlan, TakeOutcome } from '../../shared/attempt.ts';
import type { AttemptBook } from '../attempts/index.ts';

/** One line of a child's output, when it is a JSON object. Anything else is still counted. */
export interface AttemptEvent {
  readonly kind: string;
  readonly take?: TakeOutcome;
  readonly raw: unknown;
}

function takeFrom(event: unknown): TakeOutcome | null {
  if (event === null || typeof event !== 'object') return null;
  const record = event as Record<string, unknown>;
  const take = record['take'] ?? (record['kind'] === 'take' ? record : null);
  if (take === null || typeof take !== 'object') return null;
  const fields = take as Record<string, unknown>;
  const episode = fields['episode'];
  if (typeof episode !== 'number') return null;
  return {
    episode,
    success: fields['success'] === true,
    reward: typeof fields['reward'] === 'number' ? fields['reward'] : null,
    ms: typeof fields['ms'] === 'number' ? fields['ms'] : null,
  };
}

/** The folder a run was told to write its takes into, read from the command it actually ran. */
function outFolder(argv: readonly string[]): string | null {
  const at = argv.indexOf('--out');
  const value = at === -1 ? undefined : argv[at + 1];
  return value === undefined ? null : value;
}

export interface LauncherOptions {
  readonly book: AttemptBook;
  /** Called for every JSON line, so a surface can stream without polling the book. */
  readonly onEvent?: (id: string, event: AttemptEvent) => void;
}

export class Launcher {
  private readonly book: AttemptBook;
  private readonly onEvent: (id: string, event: AttemptEvent) => void;

  constructor(options: LauncherOptions) {
    this.book = options.book;
    this.onEvent = options.onEvent ?? (() => undefined);
  }

  /**
   * Record, start, return. The returned view is `running` with a pid, or `failed` with the
   * reason the executable could not be started — in which case the row still exists, because
   * a launch that never happened is something the record has to be able to say.
   */
  submit(plan: LaunchPlan): AttemptRecord {
    if (plan.argv.length === 0) {
      throw new Error(`${plan.attemptId} has no command to run: a plan is an argv, not a word`);
    }
    const recorded = this.book.plan(plan);
    const [command, ...args] = plan.argv;
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command!, args, {
        cwd: plan.cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      return this.book.refused(recorded.id, `could not start ${commandLine(plan)}: ${String(error)}`);
    }

    let failedToStart = false;
    child.on('error', (error) => {
      failedToStart = true;
      this.book.refused(recorded.id, `could not start ${commandLine(plan)}: ${error.message}`);
    });

    const running = child.pid === undefined ? recorded : this.book.started(recorded.id, child.pid);

    let lastTake: TakeOutcome | null = null;
    const read = createInterface({ input: child.stdout! });
    read.on('line', (line) => {
      const current = this.book.counted(recorded.id);
      if (line.trim() === '') return;
      let parsed: unknown = line;
      try {
        parsed = JSON.parse(line);
      } catch {
        parsed = line;
      }
      const take = takeFrom(parsed);
      if (take !== null) lastTake = take;
      const kind =
        parsed !== null && typeof parsed === 'object' && typeof (parsed as Record<string, unknown>)['kind'] === 'string'
          ? String((parsed as Record<string, unknown>)['kind'])
          : 'line';
      this.onEvent(current.id, { kind, ...(take === null ? {} : { take }), raw: parsed });
    });

    child.on('close', (code) => {
      if (failedToStart) return;
      this.book.exited(recorded.id, code, lastTake);
    });

    return running;
  }

  /**
   * The takes an attempt wrote, in episode order.
   *
   * The record keeps only the last one, so a panel opened mid run would otherwise have to say it
   * knows less than it does. A folder that is gone is a refusal rather than an empty list: an
   * empty list is the claim that the run produced nothing, and a missing folder is a fact about
   * the disk. Those two sentences are not the same sentence and a reader must not have to guess
   * which one they are reading.
   */
  async takes(id: string): Promise<Take[]> {
    const record = this.book.read(id);
    const out = outFolder(record.plan.argv);
    if (out === null) {
      throw new Error(`${id} names no take folder: its command carries no --out`);
    }
    const folder = await stat(out).catch(() => null);
    if (folder === null || !folder.isDirectory()) {
      throw new Error(`the takes folder for ${id} is gone: ${out}`);
    }
    return readTakes(out);
  }

  /** Everything the book knows about one attempt. */
  read(id: string): AttemptRecord {
    return this.book.read(id);
  }

  list(limit = 50): AttemptRecord[] {
    return this.book.list(limit);
  }
}
