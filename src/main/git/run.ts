/**
 * One way to run git, and one way for it to fail.
 *
 * Every call here is argument-based, never a shell string: a path with a space or a message with a
 * quote is passed as an argument and cannot become a second command. The environment is pinned so a
 * command can never wait for a password nobody is there to type (`GIT_TERMINAL_PROMPT=0`), never
 * open a pager (`GIT_PAGER=cat`), and never answer in a locale whose errors the sentences were not
 * written against (`LC_ALL=C`). A call that passes its deadline is killed rather than left to hold a
 * repository lock while the bar says nothing.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export interface GitRun {
  readonly stdout: string;
  readonly stderr: string;
}

export interface GitRunFailure {
  /** The process's exit code, or null when it never started. */
  readonly code: number | null;
  /** git's own stderr, trimmed, for the sentence the caller builds. */
  readonly stderr: string;
  /** True when the binary was not found at all. */
  readonly missing: boolean;
  /** True when the deadline passed and the process was killed. */
  readonly timedOut: boolean;
}

export type GitRunResult = { readonly ok: true; readonly value: GitRun } | { readonly ok: false; readonly failure: GitRunFailure };

const DEFAULT_TIMEOUT_MS = 20_000;

/** The environment every git call here runs with. Exported so a test can prove the pinning. */
export const GIT_ENV: Readonly<Record<string, string>> = {
  GIT_TERMINAL_PROMPT: '0',
  GIT_PAGER: 'cat',
  GIT_OPTIONAL_LOCKS: '1',
  LC_ALL: 'C',
};

/**
 * Run git in a folder and never throw.
 *
 * `execFile` rejects on a non-zero exit and on a timeout, and both are ordinary outcomes here: a
 * branch that does not exist and a repository that is not there are facts the caller turns into a
 * sentence. So this function catches both and reports them in the same shape, with the flags a
 * caller needs to choose the sentence.
 */
export async function git(cwd: string, args: readonly string[], timeoutMs: number = DEFAULT_TIMEOUT_MS): Promise<GitRunResult> {
  try {
    const { stdout, stderr } = await run('git', [...args], {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, ...GIT_ENV },
    });
    return { ok: true, value: { stdout, stderr } };
  } catch (error) {
    const failure = error as { code?: number | string; stderr?: string; killed?: boolean; signal?: string; message?: string };
    const missing = failure.code === 'ENOENT';
    const timedOut = failure.killed === true || failure.signal === 'SIGTERM' || /ETIMEDOUT/.test(failure.message ?? '');
    const stderr = (failure.stderr ?? '').toString().trim();
    return {
      ok: false,
      failure: {
        code: typeof failure.code === 'number' ? failure.code : null,
        stderr: stderr === '' && missing ? 'git is not installed or not on this machine’s PATH' : stderr,
        missing,
        timedOut,
      },
    };
  }
}

/** The first line of git's own message, for a sentence that quotes it rather than a stack. */
export function firstLine(text: string): string {
  const line = text.split('\n').map((one) => one.trim()).find((one) => one !== '');
  return line ?? '';
}

/** Whether a folder is inside a git work tree, and where that tree's top is. */
export async function topLevelOf(folder: string): Promise<string | null> {
  const result = await git(folder, ['rev-parse', '--show-toplevel']);
  if (!result.ok) return null;
  const top = result.value.stdout.trim();
  return top === '' ? null : top;
}
