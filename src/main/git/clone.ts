/**
 * Cloning a repository, with the one thing a long network command owes: progress and a way out.
 *
 * `git clone` prints its phases to stderr as percentages, so this reads them rather than inventing
 * a progress model: the phase is git's own (`receiving objects`, `resolving deltas`, `checking out`),
 * and the number beside it is the percentage git printed. A clone that is cancelled kills the child
 * and removes the half-written folder — a directory that looks like a repository and is not one is
 * worse than an empty folder, because the next attempt fails against it.
 *
 * The command is argument-based and the URL and folder are passed after `--`, so a URL that begins
 * with a dash is a URL and not a flag.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { accepted, refused, type GitResult } from '../../shared/git.ts';
import { GIT_ENV, git } from './run.ts';

/** The branch a finished clone has checked out, read from the clone itself. */
async function headOf(folder: string): Promise<string | null> {
  const result = await git(folder, ['symbolic-ref', '--short', '-q', 'HEAD']);
  const name = result.ok ? result.value.stdout.trim() : '';
  return name === '' ? null : name;
}

export interface CloneRequest {
  /** https://, ssh://, git@host:path, or a path to a local repository. */
  readonly url: string;
  /** The folder the repository lands in. Its parent must exist; the folder itself must be empty or absent. */
  readonly folder: string;
}

export interface CloneProgress {
  readonly id: string;
  /** git's own phase name, lowercased, or `starting` before the first one. */
  readonly phase: string;
  /** 0 to 100 when git printed a number, and null when it did not. */
  readonly percent: number | null;
  /** One line for the surface. Placeholder copy; `CAPY-UI-REQUESTS.md` asks for the final wording. */
  readonly sentence: string;
}

export interface CloneView {
  readonly folder: string;
  readonly url: string;
  /** The branch that was checked out, read from the clone's own output when git named one. */
  readonly branch: string | null;
}

export interface CloneHandle {
  readonly id: string;
  readonly done: Promise<GitResult<CloneView>>;
  /** Kill the clone and remove what it wrote. Safe to call after it finished. */
  cancel(): void;
}

const PHASE = /^([A-Za-z][A-Za-z _]*?):\s+(\d{1,3})%/;

/** What a clone prints, one line at a time, as a progress value. */
export function readProgressLine(line: string, id: string): CloneProgress | null {
  const match = PHASE.exec(line.trim());
  if (match !== null) {
    const percent = Number(match[2]);
    if (!Number.isFinite(percent)) return null;
    const phase = match[1]!.toLowerCase();
    return { id, phase, percent, sentence: `${phase}: ${percent}%` };
  }
  if (line.startsWith('Cloning into')) return { id, phase: 'starting', percent: null, sentence: 'starting the clone' };
  return null;
}

let counter = 0;

/**
 * Start a clone and hand back its handle at once.
 *
 * `onProgress` is called for every phase line and is never awaited: a surface that blocks on its own
 * progress paints nothing. The promise settles once, with the folder's branch or the sentence that
 * says why the clone did not happen.
 */
export function startClone(request: CloneRequest, onProgress: (progress: CloneProgress) => void): CloneHandle {
  counter += 1;
  const id = `clone-${counter}`;
  const url = request.url.trim();
  const folder = path.resolve(request.folder);
  let child: ReturnType<typeof spawn> | null = null;
  let cancelled = false;

  const done = new Promise<GitResult<CloneView>>((resolve) => {
    if (url === '') {
      resolve(refused('command-failed', 'a clone needs a repository URL; nothing was cloned.'));
      return;
    }
    if (existsSync(folder)) {
      resolve(refused('command-failed', `\`${folder}\` already exists, so the clone was not started; pick a folder that does not exist yet or remove it first.`));
      return;
    }
    onProgress({ id, phase: 'starting', percent: null, sentence: 'starting the clone' });
    child = spawn('git', ['clone', '--progress', '--', url, folder], {
      env: { ...process.env, ...GIT_ENV },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      stderr += text;
      for (const line of text.split(/\r?\n|\r/)) {
        const progress = readProgressLine(line, id);
        if (progress !== null) onProgress(progress);
      }
    });
    child.on('error', (error: NodeJS.ErrnoException) => {
      const said = error.code === 'ENOENT' ? 'git is not installed or not on this machine’s PATH' : error.message;
      resolve(refused('git-missing', `the clone did not start: ${said}.`));
    });
    child.on('close', (code: number | null) => {
      if (cancelled) {
        resolve(refused('command-failed', `the clone of \`${url}\` was cancelled, and the folder it had started was removed.`));
        return;
      }
      if (code === 0) {
        void headOf(folder).then((branch) => {
          onProgress({ id, phase: 'done', percent: 100, sentence: 'clone finished' });
          resolve(accepted({ folder, url, branch }));
        });
        return;
      }
      const said = stderr
        .split('\n')
        .map((one) => one.trim())
        .filter((one) => one.startsWith('fatal:') || one.startsWith('error:'))[0];
      resolve(refused('command-failed', said === undefined ? `the clone of \`${url}\` failed and git printed nothing about why.` : `the clone did not finish: ${said.replace(/^fatal: /, '').replace(/^error: /, '')}`));
    });
  });

  return {
    id,
    done,
    cancel: (): void => {
      cancelled = true;
      child?.kill('SIGTERM');
      // The child may still be writing; the removal waits for its close, and an absent folder is fine.
      void rm(folder, { recursive: true, force: true }).catch(() => undefined);
    },
  };
}
