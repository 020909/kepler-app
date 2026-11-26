// @vitest-environment node
/**
 * The folder a workbench is open on: the tree it walks, the text it reads, and the writes it
 * accepts. The refusals are the test: a path outside the folder, a binary, and a file larger
 * than the editor's ceiling are each a sentence rather than a guess.
 */
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readProjectFile, readProjectTree, writeProjectFile } from '../src/main/project/index.ts';

let workspace: string;
let outside: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-project-'));
  outside = await mkdtemp(path.join(tmpdir(), 'kepler-outside-'));
  await mkdir(path.join(workspace, 'config/task'), { recursive: true });
  await mkdir(path.join(workspace, 'src'), { recursive: true });
  await mkdir(path.join(workspace, 'node_modules/pkg'), { recursive: true });
  await mkdir(path.join(workspace, '.git'), { recursive: true });
  await writeFile(path.join(workspace, 'config/train.yaml'), 'horizon: 16\n');
  await writeFile(path.join(workspace, 'config/task/pusht.yaml'), 'name: pusht\n');
  await writeFile(path.join(workspace, 'src/mod.py'), 'class PushtPolicy:\n    pass\n');
  await writeFile(path.join(workspace, 'node_modules/pkg/index.js'), 'module.exports = 1\n');
  await writeFile(path.join(workspace, '.git/HEAD'), 'ref: refs/heads/main\n');
  await writeFile(path.join(workspace, 'binary.dat'), Buffer.from([1, 0, 2, 0, 3]));
  await writeFile(path.join(workspace, 'big.txt'), 'x'.repeat(2 * 1024 * 1024 + 1));
  await writeFile(path.join(outside, 'secret.txt'), 'not yours\n');
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

describe('reading a project', () => {
  it('walks the folder in a stable order and leaves the heavy folders alone', async () => {
    const tree = await readProjectTree(workspace);
    const names = tree.files.map((file) => `${' '.repeat(file.depth)}${file.name}`);
    expect(names.slice(0, 4)).toEqual(['config', ' task', '  pusht.yaml', ' train.yaml']);
    expect(names).toContain('src');
    expect(names).not.toContain('node_modules');
    expect(names).not.toContain('.git');
    expect(tree.truncated).toBe(false);
    const train = tree.files.find((file) => file.name === 'train.yaml');
    expect(train?.kind).toBe('file');
    // The root is resolved, because a symlinked /var on macOS is the same folder by another name.
    expect(train?.path).toBe(path.join(await realpath(workspace), 'config/train.yaml'));
  });

  it('reads a file and refuses the ones an editor cannot hold', async () => {
    const train = await readProjectFile(workspace, path.join(workspace, 'config/train.yaml'));
    expect(train.text).toBe('horizon: 16\n');
    expect(train.bytes).toBe(12);

    await expect(readProjectFile(workspace, path.join(workspace, 'binary.dat'))).rejects.toThrow(/binary/);
    await expect(readProjectFile(workspace, path.join(workspace, 'big.txt'))).rejects.toThrow(/2 MB/);
    await expect(readProjectFile(workspace, path.join(outside, 'secret.txt'))).rejects.toThrow(
      /outside the folder/,
    );
    await expect(readProjectFile(workspace, path.join(workspace, '../etc/passwd'))).rejects.toThrow(
      /outside the folder/,
    );
  });

  it('writes inside the folder and refuses a symlink that leaves it', async () => {
    const written = await writeProjectFile(workspace, path.join(workspace, 'config/train.yaml'), 'horizon: 32\n');
    expect(written.text).toBe('horizon: 32\n');
    const read = await readProjectFile(workspace, path.join(workspace, 'config/train.yaml'));
    expect(read.text).toBe('horizon: 32\n');

    const link = path.join(workspace, 'escape');
    await symlink(outside, link);
    await expect(writeProjectFile(workspace, path.join(link, 'secret.txt'), 'changed\n')).rejects.toThrow(
      /outside the folder/,
    );
  });
});
