// @vitest-environment node
/**
 * The diff view's data, from git's own text.
 *
 * The parser is the part with rules, so half of this file drives it with a diff written by hand —
 * a hunk header with an implicit count, an added line, a removed line, a binary file — and the other
 * half drives it with a real repository, because a fixture cannot prove that `git diff` prints what
 * the parser expects.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { diffOf } from '../src/main/git/diff.ts';
import { commitStaged, stagePaths } from '../src/main/git/index.ts';
import { diffSentence, parseDiff } from '../src/shared/git.ts';

const run = promisify(execFile);
const made: string[] = [];

async function repo(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'kepler-diff-'));
  made.push(dir);
  await run('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  await run('git', ['config', 'user.email', 'test@kepler.invalid'], { cwd: dir });
  await run('git', ['config', 'user.name', 'Kepler test'], { cwd: dir });
  await writeFile(path.join(dir, 'readme.md'), 'one\ntwo\nthree\n', 'utf8');
  await stagePaths({ root: dir, paths: ['readme.md'] });
  await commitStaged({ root: dir, message: 'the base' });
  return dir;
}

afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe('parseDiff', () => {
  it('reads files, hunks, both line numbers, and the counts', () => {
    const text = [
      'diff --git a/src/a.ts b/src/a.ts',
      'index 1111111..2222222 100644',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -3,4 +3,5 @@ export function a() {',
      ' const one = 1;',
      '-const two = 2;',
      '+const two = 22;',
      '+const three = 3;',
      ' return one;',
      '\\ No newline at end of file',
      '',
    ].join('\n');
    const diff = parseDiff(text);
    expect(diff.files).toHaveLength(1);
    const file = diff.files[0]!;
    expect(file.path).toBe('src/a.ts');
    expect(file.status).toBe('modified');
    expect(file.hunks).toHaveLength(1);
    expect(file.hunks[0]).toMatchObject({ oldStart: 3, oldLines: 4, newStart: 3, newLines: 5 });
    expect(file.additions).toBe(2);
    expect(file.deletions).toBe(1);
    const removed = file.hunks[0]!.lines.find((one) => one.kind === 'removed');
    expect(removed).toMatchObject({ text: 'const two = 2;', oldLine: 4, newLine: null });
    const added = file.hunks[0]!.lines.filter((one) => one.kind === 'added');
    expect(added.map((one) => one.newLine)).toEqual([4, 5]);
    expect(diff.sentence).toBe('1 file · +2 −1');
  });

  it('marks a binary file instead of pretending to show it', () => {
    const diff = parseDiff('diff --git a/logo.png b/logo.png\nBinary files a/logo.png and b/logo.png differ\n');
    expect(diff.files[0]).toMatchObject({ path: 'logo.png', binary: true, status: 'binary' });
    expect(diff.files[0]!.hunks).toEqual([]);
  });

  it('reads a new file and a deletion by their modes', () => {
    const added = parseDiff('diff --git a/new.ts b/new.ts\nnew file mode 100644\n--- /dev/null\n+++ b/new.ts\n@@ -0,0 +1,2 @@\n+a\n+b\n');
    expect(added.files[0]).toMatchObject({ status: 'added', additions: 2, deletions: 0 });
    const deleted = parseDiff('diff --git a/gone.ts b/gone.ts\ndeleted file mode 100644\n--- a/gone.ts\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-x\n');
    expect(deleted.files[0]).toMatchObject({ status: 'deleted', deletions: 1 });
  });

  it('describes nothing as nothing', () => {
    const diff = parseDiff('');
    expect(diff.empty).toBe(true);
    expect(diff.sentence).toBe('no changes');
    expect(diffSentence({ files: [], additions: 0, deletions: 0 })).toBe('no changes');
  });
});

describe('diffOf', () => {
  it('reads an unstaged change, then the same change staged', async () => {
    const dir = await repo();
    await writeFile(path.join(dir, 'readme.md'), 'one\ntwo\nthree\nfour\n', 'utf8');
    const working = await diffOf({ root: dir });
    expect(working.ok).toBe(true);
    if (!working.ok) return;
    expect(working.value.files).toHaveLength(1);
    expect(working.value.additions).toBe(1);
    expect(working.value.files[0]!.path).toBe('readme.md');

    await stagePaths({ root: dir, paths: ['readme.md'] });
    const staged = await diffOf({ root: dir, staged: true });
    expect(staged.ok).toBe(true);
    if (!staged.ok) return;
    expect(staged.value.additions).toBe(1);
    const unstagedAfter = await diffOf({ root: dir });
    expect(unstagedAfter.ok).toBe(true);
    if (!unstagedAfter.ok) return;
    expect(unstagedAfter.value.empty).toBe(true);
  });

  it('refuses a folder that is not a repository, with a sentence', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'kepler-diff-plain-'));
    made.push(dir);
    const diff = await diffOf({ root: dir });
    expect(diff.ok).toBe(false);
    if (diff.ok) return;
    expect(diff.refusal.code).toBe('not-a-repository');
  });
});
