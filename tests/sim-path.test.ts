// @vitest-environment node
/**
 * Where a packaged application finds its python runner.
 *
 * The defect this covers is the one that made the dmg useless: the bundle shipped `out/` and no
 * `sim/`, so a stranger's Kepler opened a window and could start nothing. The resolution and the
 * refusal are tested here; the packaging and the release check are what stop it recurring.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SIM_SCRIPTS, simRoots, simScript, simScripts } from '../src/main/sim/index.ts';

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-sim-path-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

const place = async (root: string, names: readonly string[]): Promise<void> => {
  await mkdir(path.join(root, 'sim'), { recursive: true });
  for (const name of names) await writeFile(path.join(root, 'sim', name), '# runner\n', 'utf8');
};

describe('from a checkout', () => {
  it('looks beside the repository root', async () => {
    await place(workspace, SIM_SCRIPTS);
    const roots = simRoots({ packaged: false, resourcesPath: '/nowhere', cwd: workspace });
    expect(roots).toEqual({ packaged: false, root: workspace });
    expect(simScripts(roots).rollout).toBe(path.join(workspace, 'sim', 'rollout.py'));
  });
});

describe('from a bundle', () => {
  it('looks inside the packaged resources, not at the folder it was launched from', async () => {
    const resources = path.join(workspace, 'Kepler.app', 'Contents', 'Resources');
    await place(path.join(resources, 'app'), SIM_SCRIPTS);
    const roots = simRoots({ packaged: true, resourcesPath: resources, cwd: '/somewhere/else' });
    expect(simScript('train.py', roots)).toBe(path.join(resources, 'app', 'sim', 'train.py'));
  });

  it('refuses by path when the bundle shipped without its runner', async () => {
    const resources = path.join(workspace, 'Empty.app', 'Contents', 'Resources');
    await mkdir(path.join(resources, 'app'), { recursive: true });
    const roots = simRoots({ packaged: true, resourcesPath: resources, cwd: '/somewhere/else' });
    expect(() => simScript('rollout.py', roots)).toThrow('the python runner is not in this bundle');
    expect(() => simScript('rollout.py', roots)).toThrow(path.join(resources, 'app', 'sim', 'rollout.py'));
  });
});

describe('the two scripts a launch needs', () => {
  it('names the first one missing rather than answering with a partial set', async () => {
    await place(workspace, ['rollout.py']);
    const roots = simRoots({ packaged: false, resourcesPath: '', cwd: workspace });
    expect(() => simScripts(roots)).toThrow('train.py');
  });
});
