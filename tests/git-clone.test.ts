// @vitest-environment node
/**
 * Cloning, held to the three things a long command owes: its phases, a way out, and a folder that is
 * either a repository or absent.
 *
 * The source is a repository built in the system temporary folder, so nothing here depends on a
 * network or on a remote that could disappear. What is proved against a local repository is the same
 * code path that reaches GitHub: `git clone` prints the same phase lines either way, and the failure
 * a person meets on a bad URL is the same sentence.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { readProgressLine, startClone, type CloneProgress } from '../src/main/git/clone.ts';
import { commitStaged, stagePaths } from '../src/main/git/index.ts';

const run = promisify(execFile);
const made: string[] = [];

async function source(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'kepler-clone-src-'));
  made.push(dir);
  await run('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  await run('git', ['config', 'user.email', 'test@kepler.invalid'], { cwd: dir });
  await run('git', ['config', 'user.name', 'Kepler test'], { cwd: dir });
  await writeFile(path.join(dir, 'readme.md'), 'hello\n', 'utf8');
  await stagePaths({ root: dir, paths: ['readme.md'] });
  await commitStaged({ root: dir, message: 'the first commit' });
  return dir;
}

async function target(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'kepler-clone-dst-'));
  made.push(dir);
  return path.join(dir, 'landing');
}

afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe('readProgressLine', () => {
  it('reads git’s own phase and percentage, and ignores lines that are not phases', () => {
    expect(readProgressLine('Receiving objects:  42% (42/100)', 'clone-1')).toMatchObject({ phase: 'receiving objects', percent: 42 });
    expect(readProgressLine('Resolving deltas: 100% (7/7), done.', 'clone-1')).toMatchObject({ phase: 'resolving deltas', percent: 100 });
    expect(readProgressLine('Cloning into \'landing\'...', 'clone-1')).toMatchObject({ phase: 'starting', percent: null });
    expect(readProgressLine('fatal: something went wrong', 'clone-1')).toBeNull();
  });
});

describe('startClone', () => {
  it('clones from a local repository, reports phases, and names the branch', async () => {
    const src = await source();
    const folder = await target();
    const phases: CloneProgress[] = [];
    const handle = startClone({ url: src, folder }, (progress) => phases.push(progress));
    const result = await handle.done;
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.folder).toBe(folder);
    expect(result.value.branch).toBe('main');
    expect(await readFile(path.join(folder, 'readme.md'), 'utf8')).toBe('hello\n');
    expect(phases[0]).toMatchObject({ phase: 'starting' });
    expect(phases.some((one) => one.phase === 'done')).toBe(true);
  });

  it('refuses a URL that does not exist, in a sentence with no stack', async () => {
    const folder = await target();
    const handle = startClone({ url: path.join(tmpdir(), 'kepler-no-such-repository'), folder }, () => undefined);
    const result = await handle.done;
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.refusal.code).toBe('command-failed');
    expect(result.refusal.sentence).toMatch(/does not exist|not found|repository/i);
    expect(result.refusal.sentence).not.toContain('at ');
  });

  it('refuses a folder that already exists, before starting anything', async () => {
    const src = await source();
    const folder = await target();
    await writeFile(folder, 'in the way\n', 'utf8');
    const handle = startClone({ url: src, folder }, () => undefined);
    const result = await handle.done;
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.refusal.sentence).toContain('already exists');
  });

  it('cancels and leaves no half-written folder behind', async () => {
    const src = await source();
    const folder = await target();
    const handle = startClone({ url: src, folder }, () => undefined);
    handle.cancel();
    const result = await handle.done;
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.refusal.sentence).toContain('cancelled');
    const exists = await stat(folder).then(() => true).catch(() => false);
    expect(exists).toBe(false);
  });
});
