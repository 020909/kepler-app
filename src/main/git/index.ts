/**
 * The git engine: status, stage, unstage, commit, branches and checkout, each a value.
 *
 * This module is the bar's whole vocabulary and the limit of it. It has no push, no merge, no
 * rebase and no reset, because a bar that can rewrite history is a bar that can lose a person's
 * afternoon with one click, and the product's position is that the four verbs a person needs on a
 * dirty tree are these. The refusals are sentences rather than exceptions all the way down:
 * `GitResult<T>` is the same shape at the engine, over IPC and in the pane.
 *
 * The engine never trusts a path from the caller: every path is resolved against the repository's
 * top level and refused when it lands outside it, so a `stage` request cannot reach a file the
 * repository does not contain, and a `..` in a path is not a way around that.
 */
import path from 'node:path';
import {
  accepted,
  notARepository,
  parseBranches,
  parseStatus,
  refused,
  type GitBranches,
  type GitResult,
  type GitStatus,
} from '../../shared/git.ts';
import { firstLine, git, topLevelOf } from './run.ts';

/** A commit that landed, and the sentence git printed about it. */
export interface GitCommitView {
  readonly commit: string;
  readonly summary: string;
  readonly status: GitStatus;
}

/** The sentence for a git failure the engine could not classify further. */
function failureSentence(verb: string, stderr: string): string {
  const said = firstLine(stderr);
  return said === '' ? `${verb} did not finish and git printed nothing about why; the repository may be locked by another process.` : `${verb} did not finish: ${said}`;
}

/** Where a path resolves to, or null when it leaves the repository. */
function insideOf(root: string, target: string): string | null {
  const resolved = path.resolve(root, target);
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  return resolved === root ? null : resolved.startsWith(prefix) ? resolved : null;
}

/** The status of a folder, whether or not it is a repository. */
export async function statusOf(folder: string): Promise<GitStatus> {
  const root = await topLevelOf(folder);
  if (root === null) return notARepository();
  const result = await git(root, ['-c', 'core.quotepath=false', 'status', '--porcelain=v2', '--branch', '--untracked-files=all']);
  if (!result.ok) return notARepository();
  return parseStatus(result.value.stdout, root);
}

export interface StageRequest {
  readonly root: string;
  readonly paths: readonly string[];
}

/**
 * Stage paths.
 *
 * A path outside the repository is refused as a whole request rather than skipped: a stage that
 * quietly dropped half its list would leave a commit that is not the one the person asked for.
 */
export async function stagePaths(request: StageRequest): Promise<GitResult<GitStatus>> {
  const top = await topLevelOf(request.root);
  if (top === null) return refused('not-a-repository', 'this folder is not a git repository, so there is nothing to stage; open a folder that git already knows.');
  const paths = request.paths.filter((one) => one.trim() !== '');
  if (paths.length === 0) return refused('path-outside', 'nothing was named to stage; a path is needed, for example src/main/index.ts.');
  for (const one of paths) {
    if (insideOf(top, one) === null) {
      return refused('path-outside', `\`${one}\` is not a path inside ${top}, so it was not staged; the bar stages files this repository contains.`);
    }
  }
  const result = await git(top, ['add', '--', ...paths]);
  if (!result.ok) return refused('command-failed', failureSentence('staging', result.failure.stderr));
  return accepted(await statusOf(top));
}

/** Unstage paths, leaving the working tree exactly as it was. */
export async function unstagePaths(request: StageRequest): Promise<GitResult<GitStatus>> {
  const top = await topLevelOf(request.root);
  if (top === null) return refused('not-a-repository', 'this folder is not a git repository, so there is nothing to unstage; open a folder that git already knows.');
  const paths = request.paths.filter((one) => one.trim() !== '');
  if (paths.length === 0) return refused('path-outside', 'nothing was named to unstage; a path is needed, for example src/main/index.ts.');
  for (const one of paths) {
    if (insideOf(top, one) === null) {
      return refused('path-outside', `\`${one}\` is not a path inside ${top}, so it was left alone; the bar unstages files this repository contains.`);
    }
  }
  /**
   * A repository with no commit yet has no HEAD for `restore --staged` to restore from, and that is
   * the state every first commit starts in: before anything is committed, unstaging a path means
   * taking it back out of the index, which is `rm --cached` and leaves the file exactly where it is.
   */
  const head = await git(top, ['rev-parse', '--verify', 'HEAD']);
  const result = head.ok
    ? await git(top, ['restore', '--staged', '--', ...paths])
    : await git(top, ['rm', '--cached', '--quiet', '--', ...paths]);
  if (!result.ok) return refused('command-failed', failureSentence('unstaging', result.failure.stderr));
  return accepted(await statusOf(top));
}

export interface CommitRequest {
  readonly root: string;
  readonly message: string;
}

/**
 * Commit what is staged.
 *
 * The two refusals a person meets most are checked here rather than left to git: an empty message
 * and an empty index. Both are sentences that say what to do, because git's own "nothing added to
 * commit" names neither the stage nor the message box.
 */
export async function commitStaged(request: CommitRequest): Promise<GitResult<GitCommitView>> {
  const top = await topLevelOf(request.root);
  if (top === null) return refused('not-a-repository', 'this folder is not a git repository, so there is nothing to commit to; open a folder that git already knows.');
  const message = request.message.trim();
  if (message === '') {
    return refused('empty-message', 'a commit needs a message, and the message box is empty; nothing was committed.');
  }
  const staged = await git(top, ['diff', '--cached', '--name-only']);
  if (!staged.ok) return refused('command-failed', failureSentence('reading the staged list', staged.failure.stderr));
  if (staged.value.stdout.trim() === '') {
    return refused('nothing-staged', 'nothing is staged, so there is no commit to make; stage a path first, and the bar will count it.');
  }
  const result = await git(top, ['commit', '-m', message]);
  if (!result.ok) return refused('command-failed', failureSentence('the commit', result.failure.stderr));
  const head = await git(top, ['rev-parse', 'HEAD']);
  const commit = head.ok ? head.value.stdout.trim() : '';
  const summary = result.value.stdout
    .split('\n')
    .map((one) => one.trim())
    .find((one) => /files? changed|insertion|deletion|nothing to commit/.test(one));
  return accepted({ commit, summary: summary ?? 'committed', status: await statusOf(top) });
}

/** Every branch the repository knows, local and remote, with the current one named. */
export async function branchesOf(folder: string): Promise<GitResult<GitBranches>> {
  const top = await topLevelOf(folder);
  if (top === null) return refused('not-a-repository', 'this folder is not a git repository, so it has no branches; open a folder that git already knows.');
  const head = await git(top, ['symbolic-ref', '--short', '-q', 'HEAD']);
  const current = head.ok && head.value.stdout.trim() !== '' ? head.value.stdout.trim() : null;
  const refs = await git(top, ['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes']);
  if (!refs.ok) return refused('command-failed', failureSentence('listing branches', refs.failure.stderr));
  return accepted(parseBranches(refs.value.stdout, current));
}

export interface CheckoutRequest {
  readonly root: string;
  readonly branch: string;
}

/**
 * Switch branches, and refuse to lose anything on the way.
 *
 * Git itself refuses a checkout that would overwrite a change, but its refusal names one file and
 * leaves a person to discover the rest. This checks first and names every path, which is what the
 * plan's "the refusal names the files" step asks for.
 */
export async function checkoutBranch(request: CheckoutRequest): Promise<GitResult<GitStatus>> {
  const top = await topLevelOf(request.root);
  if (top === null) return refused('not-a-repository', 'this folder is not a git repository, so there is no branch to switch to; open a folder that git already knows.');
  const branch = request.branch.trim();
  if (branch === '') return refused('unknown-branch', 'no branch was named, so nothing was switched.');
  const branches = await branchesOf(top);
  if (!branches.ok) return branches;
  if (!branches.value.local.includes(branch)) {
    const known = branches.value.local.slice(0, 8).join(', ');
    return refused('unknown-branch', `there is no local branch called \`${branch}\`; the local branches are: ${known === '' ? 'none' : known}.`);
  }
  const status = await statusOf(top);
  if (status.inRepo && !status.clean) {
    const paths = status.changes.slice(0, 6).map((one) => one.path);
    const more = status.changes.length > paths.length ? ` and ${status.changes.length - paths.length} more` : '';
    return refused(
      'dirty-tree',
      `\`${branch}\` was not switched to: ${status.changes.length} ${status.changes.length === 1 ? 'path has' : 'paths have'} changes that are not committed (${paths.join(', ')}${more}). Commit or discard them first; switching now would carry them across or fail halfway.`,
    );
  }
  const result = await git(top, ['switch', branch]);
  if (!result.ok) return refused('command-failed', failureSentence(`switching to \`${branch}\``, result.failure.stderr));
  return accepted(await statusOf(top));
}
