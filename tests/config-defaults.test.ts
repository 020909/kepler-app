// @vitest-environment node
/**
 * The composition a workbench shows: a Hydra defaults chain, interpolations that cross files,
 * and the line each value was written on.
 *
 * The fixture is a real Hydra layout, not a pair of strings: a `defaults` list with a plain
 * file, a group with a name, and `_self_` implied last. The assertions name the line by
 * searching the text they came from, so the test does not carry a second copy of the file.
 */
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { composeConfig, parseDefaults } from '../src/main/config/index.ts';
import { bindingGroups, bindingValue } from '../src/renderer/src/stations/code/BindingsPanel.tsx';
import { fileNameOf, provenanceOf } from '../src/shared/config.ts';

const TRAIN = `defaults:
  - base
  - task: pusht

name: train
horizon: 16
n_obs_steps: 2
dataset_obs_steps: \${n_obs_steps}
task_name: \${task.name}
dataset:
  horizon: \${horizon}
missing: \${nope.value}
evaluated: "\${eval:'1+1'}"
policy:
  _target_: pkg.policy.PushtPolicy
bad:
  _target_: pkg.policy.NothingHere
`;

const BASE = `defaults:
  - _self_

reference: base
n_latency_steps: 0
`;

const TASK = `name: pusht_task
action: [1, 2]
`;

const PYTHON = `class PushtPolicy:
    pass
`;

/** The one-based line a fragment sits on, so the test does not retype a number. */
function lineOf(text: string, fragment: string): number {
  const index = text.split('\n').findIndex((line) => line.includes(fragment));
  expect(index).toBeGreaterThanOrEqual(0);
  return index + 1;
}

let workspace: string;
let train: string;
let base: string;
let task: string;
let python: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-workbench-'));
  await mkdir(path.join(workspace, 'config/task'), { recursive: true });
  await mkdir(path.join(workspace, 'pkg'), { recursive: true });
  train = path.join(workspace, 'config/train.yaml');
  base = path.join(workspace, 'config/base.yaml');
  task = path.join(workspace, 'config/task/pusht.yaml');
  python = path.join(workspace, 'pkg/policy.py');
  await writeFile(train, TRAIN);
  await writeFile(base, BASE);
  await writeFile(task, TASK);
  await writeFile(python, PYTHON);
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('a config composed through its defaults', () => {
  it('follows the chain and names every file it read, in order', async () => {
    const composed = await composeConfig({ file: train, roots: [workspace] });
    expect(composed.files).toEqual([base, task, train]);
    expect(composed.defaults?.map((entry) => entry.key)).toEqual(['base', 'task: pusht', '_self_']);
    expect(composed.defaults?.find((entry) => entry.key === 'base')?.file).toBe(base);
    expect(composed.defaults?.find((entry) => entry.key === '_self_')?.file).toBe(train);
  });

  it('keeps the line a value was written on, in the file that wrote it', async () => {
    const composed = await composeConfig({ file: train, roots: [workspace] });
    const horizon = composed.entries.find((entry) => entry.path === 'horizon');
    expect(horizon?.resolvedValue).toBe('16');
    expect(horizon?.sourceFile).toBe(train);
    expect(horizon?.sourceLine).toBe(lineOf(TRAIN, 'horizon: 16'));

    const reference = composed.entries.find((entry) => entry.path === 'reference');
    expect(reference?.resolvedValue).toBe('base');
    expect(reference?.sourceFile).toBe(base);
    expect(reference?.sourceLine).toBe(lineOf(BASE, 'reference: base'));
    const provenance = provenanceOf(reference!, train);
    expect(provenance.kind).toBe('defaults');
    expect(provenance.label).toBe(`base.yaml:${lineOf(BASE, 'reference: base')}`);
    expect(provenance.line).toBe(lineOf(BASE, 'reference: base'));

    const name = composed.entries.find((entry) => entry.path === 'task.name');
    expect(name?.resolvedValue).toBe('pusht_task');
    expect(name?.sourceFile).toBe(task);
    expect(provenanceOf(name!, train).kind).toBe('defaults');
    expect(fileNameOf(task)).toBe('pusht.yaml');
  });

  it('resolves an interpolation across the defaults boundary', async () => {
    const composed = await composeConfig({ file: train, roots: [workspace] });
    const horizon = composed.entries.find((entry) => entry.path === 'dataset.horizon');
    expect(horizon?.fileValue).toBe('${horizon}');
    expect(horizon?.resolvedValue).toBe('16');
    expect(horizon?.source).toBe('interpolation');
    expect(horizon?.origin).toBe('${horizon}');
    expect(horizon?.unresolvedReason ?? null).toBeNull();
    expect(bindingValue(horizon!)).toBe('${horizon} → 16');

    const nested = composed.entries.find((entry) => entry.path === 'task_name');
    expect(nested?.resolvedValue).toBe('pusht_task');
    const steps = composed.entries.find((entry) => entry.path === 'dataset_obs_steps');
    expect(steps?.resolvedValue).toBe('2');
  });

  it('refuses to call a run-time resolver unresolved, and says which key is really missing', async () => {
    const composed = await composeConfig({ file: train, roots: [workspace] });
    const evaluated = composed.entries.find((entry) => entry.path === 'evaluated');
    expect(evaluated?.deferred).toBe(true);
    expect(evaluated?.resolvedValue).toBeNull();
    expect(evaluated?.unresolvedReason).toContain('Hydra resolver');
    expect(composed.deferred).toEqual(['evaluated']);
    expect(composed.unresolved).toEqual(['missing']);
    const missing = composed.entries.find((entry) => entry.path === 'missing');
    expect(missing?.unresolvedReason).toContain('no key `nope.value`');
    expect(bindingValue(missing!)).toBe('not resolved');
  });

  it('moves a value to the flag that overrode it, and keeps the file value', async () => {
    const composed = await composeConfig({
      file: train,
      roots: [workspace],
      cli: ['--horizon', '32', 'n_obs_steps=4'],
      env: { KEPLER_NAME: 'from-env' },
    });
    const horizon = composed.entries.find((entry) => entry.path === 'horizon');
    expect(horizon).toMatchObject({
      fileValue: '16',
      resolvedValue: '32',
      source: 'cli',
      origin: '--horizon',
    });
    const provenance = provenanceOf(horizon!, train);
    expect(provenance.kind).toBe('cli');
    expect(provenance.label).toBe('--horizon');

    const steps = composed.entries.find((entry) => entry.path === 'n_obs_steps');
    expect(steps?.source).toBe('cli');
    expect(steps?.resolvedValue).toBe('4');

    const name = composed.entries.find((entry) => entry.path === 'name');
    expect(name?.source).toBe('env');
    expect(name?.resolvedValue).toBe('from-env');
    expect(provenanceOf(name!, train).kind).toBe('env');
  });

  it('composes text that is not on disk, so an unsaved tab is what the panel reads', async () => {
    const composed = await composeConfig({
      file: train,
      roots: [workspace],
      text: TRAIN.replace('horizon: 16', 'horizon: 17'),
    });
    const horizon = composed.entries.find((entry) => entry.path === 'horizon');
    expect(horizon?.resolvedValue).toBe('17');
    const original = await composeConfig({ file: train, roots: [workspace] });
    expect(original.entries.find((entry) => entry.path === 'horizon')?.resolvedValue).toBe('16');
  });

  it('resolves a target to its module file and line, and refuses one with no code', async () => {
    const composed = await composeConfig({ file: train, roots: [workspace] });
    const policy = composed.targets.find((target) => target.symbol === 'PushtPolicy');
    expect(policy).toMatchObject({ path: 'policy._target_', file: python, line: 1, reason: null });
    const missing = composed.targets.find((target) => target.symbol === 'NothingHere');
    expect(missing?.file).toBeNull();
    expect(missing?.reason).toContain('NothingHere');
  });

  it('groups the panel by the band that decided each value', async () => {
    const composed = await composeConfig({ file: train, roots: [workspace] });
    const groups = bindingGroups(composed);
    expect(groups.map((group) => group.key)).toEqual(['defaults', 'interpolated', 'file']);
    const defaults = groups.find((group) => group.key === 'defaults');
    expect(defaults?.entries.map((entry) => entry.path)).toContain('reference');
    expect(defaults?.entries.map((entry) => entry.path)).toContain('task.name');
    const interpolated = groups.find((group) => group.key === 'interpolated');
    expect(interpolated?.entries.map((entry) => entry.path)).toContain('dataset.horizon');
  });
});

describe('Hydra defaults entries', () => {
  it('reads a plain file, a group with a name, and _self_', () => {
    const plans = parseDefaults(['_self_', 'base', { task: 'pusht' }, { optional: true, base: 'other' }]);
    expect(plans.map((plan) => ({ key: plan.key, group: plan.group, name: plan.name, self: plan.self }))).toEqual([
      { key: '_self_', group: null, name: null, self: true },
      { key: 'base', group: null, name: 'base', self: false },
      { key: 'task: pusht', group: 'task', name: 'pusht', self: false },
      { key: 'base: other', group: 'base', name: 'other', self: false },
    ]);
    expect(plans[3]?.optional).toBe(true);
  });
});

const REAL = path.join(
  process.env['HOME'] ?? '',
  '.capy/work/kepl65/dp/diffusion_policy/config/train_diffusion_unet_real_image_workspace.yaml',
);
const REAL_ROOT = path.join(process.env['HOME'] ?? '', '.capy/work/kepl65/dp');
const hasReal = await access(REAL).then(
  () => true,
  () => false,
);

describe.skipIf(!hasReal)('the real diffusion_policy config', () => {
  it('shows a value arriving through the task defaults entry, with the line that wrote it', async () => {
    const composed = await composeConfig({ file: REAL, roots: [REAL_ROOT] });
    const horizon = composed.entries.find((entry) => entry.path === 'task.dataset.horizon');
    expect(horizon?.resolvedValue).toBe('16');
    expect(horizon?.source).toBe('interpolation');
    expect(horizon?.sourceFile?.endsWith('task/real_pusht_image.yaml')).toBe(true);
    expect(horizon?.sourceLine).toBeGreaterThan(0);
    // The value is an interpolation written in the defaults file: the panel names the
    // expression and the file the defaults entry brought in, which is the whole claim.
    const provenance = provenanceOf(horizon!, REAL);
    expect(provenance.kind).toBe('interpolation');
    expect(provenance.file?.endsWith('task/real_pusht_image.yaml')).toBe(true);
    expect(provenance.label).toBe('${horizon}');
    // And a leaf written in that file outright is a defaults row, named by its file and line.
    const name = composed.entries.find((entry) => entry.path === 'task.name');
    expect(name?.source).toBe('file');
    const named = provenanceOf(name!, REAL);
    expect(named.kind).toBe('defaults');
    expect(named.label.startsWith('real_pusht_image.yaml:')).toBe(true);

    const workspaceTarget = composed.targets.find((target) =>
      target.symbol === 'TrainDiffusionUnetImageWorkspace',
    );
    expect(workspaceTarget?.file?.endsWith('workspace/train_diffusion_unet_image_workspace.py')).toBe(true);
    expect(workspaceTarget?.line).toBeGreaterThan(0);
  });
});
