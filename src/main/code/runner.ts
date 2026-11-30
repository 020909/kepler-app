/**
 * The command runner: one child, one process group, one deadline.
 *
 * A command is spawned detached so it leads its own process group, because `kill(pid)` is a
 * promise about one process and a shell command is usually a tree: a `sleep` inside a `sh -c`
 * survives its parent on macOS, and a cancel that leaves it running has not cancelled anything.
 * The group is signalled as a whole — TERM, then KILL after a grace period — and the record says
 * which one ended it.
 *
 * Output is kept as a tail rather than a log. A record that stores megabytes nobody reads is a
 * record nobody queries, and the tail is what a person needs when a command fails.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { SANDBOX_EXEC } from './sandbox.ts';

/** How much output the record keeps per command, in bytes. */
export const OUTPUT_TAIL = 8 * 1024;

/** How long the group has to exit on TERM before it is killed. */
const GRACE_MS = 1_500;

export interface RunStart {
  readonly id: string;
  readonly command: string;
  readonly cwd: string;
  readonly timeoutMs: number;
  /** The profile to run the shell under, or null for the machine's own permissions. */
  readonly sandbox: string | null;
  readonly onOutput: (chunk: string) => void;
  readonly onDone: (outcome: RunOutcome) => void;
}

export interface RunOutcome {
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly output: string;
  readonly timedOut: boolean;
  readonly cancelled: boolean;
  /** Pids the runner signalled, so a test can check the group rather than trust the call. */
  readonly signalled: readonly number[];
}

interface Live {
  readonly child: ChildProcess;
  readonly start: RunStart;
  output: string;
  timer: NodeJS.Timeout | null;
  killer: NodeJS.Timeout | null;
  cancelled: boolean;
  timedOut: boolean;
  settled: boolean;
}

export class CommandRunner {
  readonly #live = new Map<string, Live>();

  /** Whether anything is running, so a caller can refuse to start a second one by accident. */
  get running(): number {
    return this.#live.size;
  }

  start(start: RunStart): void {
    const file = start.sandbox === null ? '/bin/sh' : SANDBOX_EXEC;
    const args = start.sandbox === null ? ['-lc', start.command] : ['-f', start.sandbox, '/bin/sh', '-lc', start.command];
    const child = spawn(file, args, {
      cwd: start.cwd,
      // A group of its own: the only handle that reaches the children a shell leaves behind.
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    const live: Live = {
      child,
      start,
      output: '',
      timer: null,
      killer: null,
      cancelled: false,
      timedOut: false,
      settled: false,
    };
    this.#live.set(start.id, live);

    const take = (chunk: Buffer): void => {
      const text = chunk.toString('utf8');
      live.output += text;
      if (live.output.length > OUTPUT_TAIL * 4) live.output = live.output.slice(-OUTPUT_TAIL);
      start.onOutput(text);
    };
    child.stdout?.on('data', take);
    child.stderr?.on('data', take);

    live.timer = setTimeout(() => {
      live.timedOut = true;
      this.#signal(live, 'SIGTERM');
    }, start.timeoutMs);

    /**
     * A child that never emits `close` — a grandchild holding the pipe open — would keep the
     * record in `running` for ever. `exit` settles the row; `close` is only preferred for its
     * flush.
     */
    const settle = (): void => {
      if (live.settled) return;
      live.settled = true;
      if (live.timer !== null) clearTimeout(live.timer);
      if (live.killer !== null) clearTimeout(live.killer);
      this.#live.delete(start.id);
      start.onDone({
        exitCode: live.cancelled || live.timedOut ? null : (child.exitCode ?? null),
        signal: child.signalCode ?? null,
        output: live.output.length > OUTPUT_TAIL ? live.output.slice(-OUTPUT_TAIL) : live.output,
        timedOut: live.timedOut,
        cancelled: live.cancelled,
        signalled: child.pid === undefined ? [] : [child.pid],
      });
    };
    child.on('close', settle);
    child.on('error', () => settle());
    /**
     * `close` is the one that flushes the pipes, but a grandchild that inherited stdout keeps it
     * from arriving at all. So a settled process gets a short grace for its last chunk and is
     * recorded either way; a command whose exit is a fact must not stay `running` for ever.
     */
    child.on('exit', () => {
      setTimeout(settle, 400);
    });
  }

  /** Kill the group. Returns false when the command had already settled. */
  cancel(id: string): boolean {
    const live = this.#live.get(id);
    if (live === undefined) return false;
    live.cancelled = true;
    this.#signal(live, 'SIGTERM');
    return true;
  }

  #signal(live: Live, signal: NodeJS.Signals): void {
    const pid = live.child.pid;
    if (pid === undefined) return;
    /**
     * The group, not the child: `-pid` is the pgid `detached` gave this spawn. ESRCH means the
     * group is already gone, which is the outcome the caller asked for; anything else is
     * rethrown so a failure to kill is not reported as a success.
     */
    try {
      process.kill(-pid, signal);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
    if (live.killer !== null) return;
    live.killer = setTimeout(() => {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
      }
    }, GRACE_MS);
  }

  /** Kill everything this runner holds. The application calls it on quit. */
  cancelAll(): void {
    for (const id of [...this.#live.keys()]) this.cancel(id);
  }
}
