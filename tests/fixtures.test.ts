// @vitest-environment node
/**
 * A fixture that exists only on its author's disk is the most expensive mistake in a
 * repository like this one: every test passes locally and the first clone fails. So the
 * demo fixture is checked twice — that git tracks every file the demo opens, and that
 * `.gitignore` does not swallow the tree it sits in.
 */
import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const run = promisify(execFile);
const FIXTURE = 'fixtures/demo';

/** Every file the demo pass opens, by path relative to the repository root. */
const READ = [
  'config/train_diffusion_unet_real_image_workspace.yaml',
  'source/train_diffusion_unet_image_workspace.py',
  'log/2025-11-25/14-02-11_pusht_image.log',
  'proposals/wrong-key.json',
  'proposals/retargeted.json',
];

async function tracked(directory: string): Promise<Set<string>> {
  const { stdout } = await run('git', ['ls-files', directory], { cwd: path.resolve('.') });
  return new Set(stdout.split('\n').filter((line) => line.trim() !== ''));
}

async function walk(directory: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await walk(full)));
    else found.push(full);
  }
  return found;
}

describe('the demo fixture is in the repository, not on a disk', () => {
  it('tracks every file the demo reads', async () => {
    const files = await tracked(FIXTURE);
    for (const file of READ) {
      expect(files.has(`${FIXTURE}/${file}`), `${file} is not tracked by git`).toBe(true);
    }
  });

  it('tracks every file it ships, so nothing is half committed', async () => {
    const files = await tracked(FIXTURE);
    const onDisk = (await walk(FIXTURE)).map((file) => file.split(path.sep).join('/')).sort();
    const untracked = onDisk.filter((file) => !files.has(file));
    expect(untracked, `untracked files in ${FIXTURE}: ${untracked.join(', ')}`).toEqual([]);
  });

  it('is not swallowed by an ignore rule', async () => {
    const { stdout } = await run('git', ['check-ignore', '-v', `${FIXTURE}/log/2025-11-25/14-02-11_pusht_image.log`]).catch(
      (error: { code: number; stdout: string }) => ({ stdout: error.code === 1 ? '' : error.stdout }),
    );
    expect(stdout.trim()).toBe('');
  });

  it('reads the files it claims to read', async () => {
    for (const file of READ) {
      const text = await readFile(path.join(FIXTURE, file), 'utf8');
      expect(text.length).toBeGreaterThan(20);
    }
  });
});
