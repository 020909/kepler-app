// @vitest-environment node
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { composeConfig, parseCli } from '../src/main/config/index.ts';
import { definitionIn, splitTarget } from '../src/main/config/python.ts';
import { changeBands, renderChange } from '../src/shared/config.ts';

const REAL = path.join(
  process.env['HOME'] ?? '',
  '.capy/work/kepl65/dp/diffusion_policy/config/train_diffusion_unet_real_image_workspace.yaml',
);
const REAL_ROOT = path.join(process.env['HOME'] ?? '', '.capy/work/kepl65/dp');
const hasReal = await access(REAL).then(
  () => true,
  () => false,
);

const CONFIG = `name: train_diffusion_unet_image
_target_: diffusion_policy.workspace.train_diffusion_unet_image_workspace.TrainDiffusionUnetImageWorkspace

batch_size: 64
n_obs_steps: 2

policy:
  _target_: diffusion_policy.policy.diffusion_unet_image_policy.DiffusionUnetImagePolicy
  down_dims: [128, 256]
  noise_scheduler:
    num_train_timesteps: 100
`;

const PYTHON = `import torch


class TrainDiffusionUnetImageWorkspace(BaseWorkspace):
    def __init__(self):
        self.batch_size = 64


def make_policy():
    return None
`;

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-config-'));
  await mkdir(path.join(workspace, 'pkg/workspace'), { recursive: true });
  await mkdir(path.join(workspace, 'pkg/policy'), { recursive: true });
  await writeFile(path.join(workspace, 'config.yaml'), CONFIG);
  await writeFile(
    path.join(workspace, 'pkg/workspace/train_diffusion_unet_image_workspace.py'),
    PYTHON,
  );
  await writeFile(
    path.join(workspace, 'pkg/policy/diffusion_unet_image_policy.py'),
    'class DiffusionUnetImagePolicy:\n    pass\n',
  );
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('reading a config the way the launcher would', () => {
  it('reads every leaf with the file as its source', async () => {
    const composed = await composeConfig({ file: path.join(workspace, 'config.yaml'), roots: [workspace] });
    const batch = composed.entries.find((entry) => entry.path === 'batch_size');
    expect(batch).toMatchObject({ fileValue: '64', resolvedValue: '64', source: 'file', origin: null });
    expect(composed.entries.map((entry) => entry.path)).toContain('policy.noise_scheduler.num_train_timesteps');
    expect(composed.entries.map((entry) => entry.path)).not.toContain('defaults');
  });

  it('prints the line the change panel exists for', async () => {
    const composed = await composeConfig({
      file: path.join(workspace, 'config.yaml'),
      cli: ['--batch_size', '32'],
      roots: [workspace],
    });
    const batch = composed.entries.find((entry) => entry.path === 'batch_size')!;
    expect(batch.source).toBe('cli');
    expect(renderChange(batch)).toBe('batch_size: 64 → 32 (from --batch_size, not from the file)');
    const bands = changeBands(composed);
    expect(bands[0]).toMatchObject({ source: 'cli', label: 'from the command line' });
    expect(bands.at(-1)).toMatchObject({ source: 'file' });
  });

  it('reads hydra style overrides and dashed flags alike', () => {
    expect([...parseCli(['batch_size=32', '--horizon', '16', '--seed=7'])]).toEqual([
      ['batch_size', '32'],
      ['horizon', '16'],
      ['seed', '7'],
    ]);
  });

  it('names the environment variable that moved a value', async () => {
    const composed = await composeConfig({
      file: path.join(workspace, 'config.yaml'),
      env: { KEPLER_BATCH_SIZE: '16' },
      roots: [workspace],
    });
    const batch = composed.entries.find((entry) => entry.path === 'batch_size')!;
    expect(batch).toMatchObject({ source: 'env', resolvedValue: '16', origin: 'KEPLER_BATCH_SIZE' });
    expect(renderChange(batch)).toBe('batch_size: 64 → 16 (from KEPLER_BATCH_SIZE, not from the file)');
  });

  it('resolves every _target_ to a file and a line', async () => {
    const composed = await composeConfig({ file: path.join(workspace, 'config.yaml'), roots: [workspace] });
    expect(composed.targets).toHaveLength(2);
    expect(composed.targets[0]).toMatchObject({
      symbol: 'TrainDiffusionUnetImageWorkspace',
      line: 4,
      reason: null,
    });
    expect(composed.targets[0]?.file).toMatch(/pkg\/workspace\/train_diffusion_unet_image_workspace\.py$/);
    expect(composed.targets[1]).toMatchObject({ symbol: 'DiffusionUnetImagePolicy', line: 1 });
  });
});

describe('a target with no code behind it', () => {
  it('says so, in a sentence, rather than inventing a line', async () => {
    await writeFile(path.join(workspace, 'gone.yaml'), 'policy:\n  _target_: pkg.policy.missing.Missing\n');
    const composed = await composeConfig({ file: path.join(workspace, 'gone.yaml'), roots: [workspace] });
    expect(composed.targets[0]).toMatchObject({ file: null, line: null });
    expect(composed.targets[0]?.reason).toMatch(/could not find Missing/);
  });
});

describe('python definitions', () => {
  it('finds a module level class and a module level function, and not a method', () => {
    expect(definitionIn(PYTHON, 'TrainDiffusionUnetImageWorkspace')).toEqual({ line: 4, kind: 'class' });
    expect(definitionIn(PYTHON, 'make_policy')).toEqual({ line: 9, kind: 'def' });
    expect(definitionIn(PYTHON, 'batch_size')).toBeNull();
  });

  it('splits a target into the module and the symbol it names', () => {
    expect(splitTarget('a.b.c.Class')).toEqual({ module: 'a.b.c', symbol: 'Class' });
    expect(splitTarget('Class')).toEqual({ module: '', symbol: 'Class' });
  });
});

describe.skipIf(!hasReal)('the real diffusion_policy workspace config', () => {
  it('resolves a real _target_ to the real file and line', async () => {
    const composed = await composeConfig({ file: REAL, roots: [REAL_ROOT] });
    const workspaceTarget = composed.targets.find((target) => target.symbol === 'TrainDiffusionUnetImageWorkspace');
    expect(workspaceTarget?.file).toBe(
      path.join(REAL_ROOT, 'diffusion_policy/workspace/train_diffusion_unet_image_workspace.py'),
    );
    expect(workspaceTarget?.line).toBe(34);
    const policyTarget = composed.targets.find((target) => target.symbol === 'DiffusionUnetImagePolicy');
    expect(policyTarget?.line).toBe(15);
  }, 30_000);
});

describe('the channel the Code station reads', () => {
  it('refuses a request with no file rather than composing nothing', async () => {
    const { composeRequest } = await import('../src/main/ipc.ts');
    await expect(composeRequest({ file: '  ' })).rejects.toThrow(/needs a config file/);
  });
});
