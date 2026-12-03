/**
 * The working tree's diff, read from git rather than computed here.
 *
 * A proposal's diff is computed in `code/diff.ts` because there are two buffers and nothing on disk;
 * this one is different: the tree is the authority, so `git diff` prints it and the parser in
 * `shared/git.ts` turns it into hunks. Asking git rather than diffing files here also means renames,
 * modes and binary files are described the way the repository describes them.
 *
 * Two questions a person asks of this view, and one function answers both: what is not staged
 * (`staged: false`, the default) and what is staged (`staged: true`). A path filter narrows either.
 */
import { accepted, parseDiff, refused, type GitDiff, type GitResult } from '../../shared/git.ts';
import { firstLine, git, topLevelOf } from './run.ts';

export interface DiffRequest {
  readonly root: string;
  /** Read the index instead of the working tree; this is what a commit would contain. */
  readonly staged?: boolean;
  readonly paths?: readonly string[];
}

const EMPTY: GitDiff = { files: [], additions: 0, deletions: 0, empty: true, sentence: 'no changes' };

/** The diff a person asked for, or the sentence that says why there is none. */
export async function diffOf(request: DiffRequest): Promise<GitResult<GitDiff>> {
  const top = await topLevelOf(request.root);
  if (top === null) return refused('not-a-repository', 'this folder is not a git repository, so there is no diff to read; open a folder that git already knows.');
  const args = ['-c', 'core.quotepath=false', 'diff', '--no-color', '--no-ext-diff', '--unified=3'];
  if (request.staged === true) args.push('--cached');
  const paths = (request.paths ?? []).filter((one) => one.trim() !== '');
  if (paths.length > 0) args.push('--', ...paths);
  const result = await git(top, args);
  if (!result.ok) {
    const said = firstLine(result.failure.stderr);
    return refused('command-failed', said === '' ? 'the diff did not finish and git printed nothing about why.' : `the diff did not finish: ${said}`);
  }
  if (result.value.stdout.trim() === '') return accepted(EMPTY);
  return accepted(parseDiff(result.value.stdout));
}
