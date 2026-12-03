// @vitest-environment node
/**
 * The git engine, held to the four promises its module makes.
 *
 * Every test here builds a throwaway repository under the system's temporary folder and removes it
 * again: nothing touches the project this suite runs in, and no test depends on a network or on a
 * branch somebody else might have renamed. What the engine does to a real repository is exactly what
 * these tests do to a real one — there is no mock of git in this file, because the thing being
 * proved is git's own answers.
 *
 * The claims: a folder that is not a repository is reported rather than thrown; staging, committing
 * and unstaging are reversible; a refusal names the paths it is about; and no verb here can rewrite
 * history.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { branchesOf, checkoutBranch, commitStaged, stagePaths, statusOf, unstagePaths } from '../src/main/git/index.ts';
import { NOT_A_REPOSITORY, parseStatus, statusSentence } from '../src/shared/git.ts';

const run = promisify(execFile);
const made: string[] = [];

async function folder(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'kepler-git-'));
  made.push(dir);
  return dir;
}

async function repo(): Promise<string> {
  const dir = await folder();
  await run('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  await run('git', ['config', 'user.email', 'test@kepler.invalid'], { cwd: dir });
  await run('git', ['config', 'user.name', 'Kepler test'], { cwd: dir });
  return dir;
}

afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe('status', () => {
  it('reports a folder that is not a repository instead of throwing', async () => {
    const dir = await folder();
    const status = await statusOf(dir);
    expect(status.inRepo).toBe(false);
    expect(status.sentence).toBe(NOT_A_REPOSITORY);
    expect(status.changes).toEqual([]);
  });

  it('counts an untracked file, then a staged one, and says so in one line', async () => {
    const dir = await repo();
    await writeFile(path.join(dir, 'notes.txt'), 'one\n', 'utf8');
    const before = await statusOf(dir);
    expect(before.inRepo).toBe(true);
    expect(before.branch).toBe('main');
    expect(before.changes).toHaveLength(1);
    expect(before.changes[0]).toMatchObject({ path: 'notes.txt', kind: 'untracked', staged: false });
    expect(before.clean).toBe(false);
    expect(before.sentence).toContain('1 path changed');

    const staged = await stagePaths({ root: dir, paths: ['notes.txt'] });
    expect(staged.ok).toBe(true);
    if (!staged.ok) return;
    expect(staged.value.changes[0]).toMatchObject({ path: 'notes.txt', staged: true, unstaged: false });
  });
});

describe('commit and undo', () => {
  it('refuses an empty message and an empty index by name', async () => {
    const dir = await repo();
    const noMessage = await commitStaged({ root: dir, message: '   ' });
    expect(noMessage.ok).toBe(false);
    if (noMessage.ok) return;
    expect(noMessage.refusal.code).toBe('empty-message');

    await writeFile(path.join(dir, 'a.txt'), 'a\n', 'utf8');
    const nothingStaged = await commitStaged({ root: dir, message: 'a commit' });
    expect(nothingStaged.ok).toBe(false);
    if (nothingStaged.ok) return;
    expect(nothingStaged.refusal.code).toBe('nothing-staged');
    expect(nothingStaged.refusal.sentence).toContain('stage a path first');
  });

  it('commits what is staged and leaves a clean tree behind', async () => {
    const dir = await repo();
    await writeFile(path.join(dir, 'a.txt'), 'a\n', 'utf8');
    await stagePaths({ root: dir, paths: ['a.txt'] });
    const committed = await commitStaged({ root: dir, message: 'the first commit' });
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    expect(committed.value.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(committed.value.status.clean).toBe(true);
    expect(committed.value.status.sentence).toContain('clean');
  });

  it('unstages without touching the file', async () => {
    const dir = await repo();
    await writeFile(path.join(dir, 'b.txt'), 'keep me\n', 'utf8');
    await stagePaths({ root: dir, paths: ['b.txt'] });
    const unstaged = await unstagePaths({ root: dir, paths: ['b.txt'] });
    expect(unstaged.ok).toBe(true);
    if (!unstaged.ok) return;
    expect(unstaged.value.changes[0]).toMatchObject({ path: 'b.txt', staged: false, kind: 'untracked' });
    const { stdout } = await run('git', ['status', '--porcelain'], { cwd: dir });
    expect(stdout.trim()).toBe('?? b.txt');
  });
});

describe('refusals', () => {
  it('refuses a path outside the repository', async () => {
    const dir = await repo();
    const outside = await stagePaths({ root: dir, paths: ['../elsewhere.txt'] });
    expect(outside.ok).toBe(false);
    if (outside.ok) return;
    expect(outside.refusal.code).toBe('path-outside');
    expect(outside.refusal.sentence).toContain('not a path inside');
  });

  it('names every dirty file when a checkout would carry them across', async () => {
    const dir = await repo();
    await writeFile(path.join(dir, 'c.txt'), 'c\n', 'utf8');
    await stagePaths({ root: dir, paths: ['c.txt'] });
    await commitStaged({ root: dir, message: 'c' });
    await run('git', ['branch', 'other'], { cwd: dir });
    await writeFile(path.join(dir, 'dirty.txt'), 'uncommitted\n', 'utf8');
    const switched = await checkoutBranch({ root: dir, branch: 'other' });
    expect(switched.ok).toBe(false);
    if (switched.ok) return;
    expect(switched.refusal.code).toBe('dirty-tree');
    expect(switched.refusal.sentence).toContain('dirty.txt');
    const { stdout } = await run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: dir });
    expect(stdout.trim()).toBe('main');
  });

  it('refuses an unknown branch and lists the ones that exist', async () => {
    const dir = await repo();
    await writeFile(path.join(dir, 'first.txt'), 'first\n', 'utf8');
    await stagePaths({ root: dir, paths: ['first.txt'] });
    await commitStaged({ root: dir, message: 'the first commit' });
    const missing = await checkoutBranch({ root: dir, branch: 'nope' });
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(missing.refusal.code).toBe('unknown-branch');
    expect(missing.refusal.sentence).toContain('main');
  });
});

describe('branches', () => {
  it('lists local branches and switches to one on a clean tree', async () => {
    const dir = await repo();
    await writeFile(path.join(dir, 'e.txt'), 'e\n', 'utf8');
    await stagePaths({ root: dir, paths: ['e.txt'] });
    await commitStaged({ root: dir, message: 'e' });
    await run('git', ['branch', 'feature'], { cwd: dir });
    const listed = await branchesOf(dir);
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.value.current).toBe('main');
    expect(listed.value.local).toEqual(['feature', 'main']);

    const switched = await checkoutBranch({ root: dir, branch: 'feature' });
    expect(switched.ok).toBe(true);
    if (!switched.ok) return;
    expect(switched.value.branch).toBe('feature');
  });
});

describe('the parser', () => {
  it('reads a status git printed, including a rename and a conflict-free pair', () => {
    const text = [
      '# branch.oid 0123456789012345678901234567890123456789',
      '# branch.head main',
      '# branch.upstream origin/main',
      '# branch.ab +2 -1',
      '1 .M N... 100644 100644 100644 aaaa bbbb src/main/index.ts',
      '2 R. N... 100644 100644 100644 aaaa bbbb R100 src/new.ts\tsrc/old.ts',
      '? fixtures/notes.txt',
      '',
    ].join('\n');
    const status = parseStatus(text, '/tmp/repo');
    expect(status.branch).toBe('main');
    expect(status.upstream).toBe('origin/main');
    expect(status.ahead).toBe(2);
    expect(status.behind).toBe(1);
    expect(status.changes).toHaveLength(3);
    expect(status.changes[1]).toMatchObject({ path: 'src/new.ts', from: 'src/old.ts', kind: 'renamed', staged: true });
    expect(status.changes[2]).toMatchObject({ path: 'fixtures/notes.txt', kind: 'untracked' });
    expect(statusSentence({ ...status, sentence: '' })).toContain('ahead 2');
  });
});
