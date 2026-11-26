// @vitest-environment node
/**
 * A `_target_` is a symbol: its definition, every config that names it, and a rename that
 * writes all of them or refuses with a sentence.
 *
 * The walk is line based on purpose. A YAML file can name a Python symbol in exactly one
 * place — a `_target_` value — and a module-level `class` or `def` is the only place a
 * module defines one. Everything else in either file is prose, and a rename that touched
 * prose would be a find and replace wearing a symbol's clothes.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  findSymbolReferences,
  renameSymbol,
  targetsIn,
} from '../src/main/project/index.ts';
import { ProjectRefusal } from '../src/main/project/index.ts';

const TRAIN = `name: train
policy:
  _target_: pkg.policy.PushtPolicy
  lr: 0.001
`;

const EVAL = `policy:
  _target_: pkg.policy.PushtPolicy
`;

const PROSE = `note: "PushtPolicy is the class, not a target"
`;

const PYTHON = `import torch


class PushtPolicy:
    def __init__(self):
        pass
`;

let workspace: string;
let train: string;
let evaluation: string;
let policy: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-symbols-'));
  await mkdir(path.join(workspace, 'config'), { recursive: true });
  await mkdir(path.join(workspace, 'pkg'), { recursive: true });
  train = path.join(workspace, 'config/train.yaml');
  evaluation = path.join(workspace, 'config/eval.yaml');
  policy = path.join(workspace, 'pkg/policy.py');
  await writeFile(train, TRAIN);
  await writeFile(evaluation, EVAL);
  await writeFile(path.join(workspace, 'config/prose.yaml'), PROSE);
  await writeFile(policy, PYTHON);
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('the symbol a _target_ names', () => {
  it('finds the definition and every config that names it, and not the prose', async () => {
    const report = await findSymbolReferences(workspace, 'PushtPolicy', policy);
    // The resolver answers with the real path, and /var is /private/var on this machine.
    expect(report.definition?.file.endsWith('pkg/policy.py')).toBe(true);
    expect(report.definition?.line).toBe(4);
    const files = report.references.map((reference) => `${reference.kind}:${path.basename(reference.file)}:${reference.line}`);
    expect(files).toEqual(['definition:policy.py:4', 'config:eval.yaml:2', 'config:train.yaml:3']);
    expect(report.references.some((reference) => reference.file.endsWith('prose.yaml'))).toBe(false);
  });

  it('renames the definition and every _target_, and leaves the prose alone', async () => {
    const report = await renameSymbol(workspace, 'PushtPolicy', 'PushtPolicyTwo', policy);
    expect(report.files.map((entry) => path.basename(entry.file)).sort()).toEqual([
      'eval.yaml',
      'policy.py',
      'train.yaml',
    ]);
    expect(await readFile(policy, 'utf8')).toContain('class PushtPolicyTwo:');
    expect(await readFile(train, 'utf8')).toContain('_target_: pkg.policy.PushtPolicyTwo');
    expect(await readFile(evaluation, 'utf8')).toContain('_target_: pkg.policy.PushtPolicyTwo');
    expect(await readFile(path.join(workspace, 'config/prose.yaml'), 'utf8')).toContain('PushtPolicy is');

    const after = await findSymbolReferences(workspace, 'PushtPolicyTwo', policy);
    expect(after.references).toHaveLength(3);
    const gone = await findSymbolReferences(workspace, 'PushtPolicy', policy);
    expect(gone.references).toHaveLength(0);
  });

  it('renames configs even when no definition file was named', async () => {
    const report = await renameSymbol(workspace, 'PushtPolicy', 'PushtPolicyThree', null);
    expect(report.files.map((entry) => path.basename(entry.file)).sort()).toEqual(['eval.yaml', 'train.yaml']);
    expect(await readFile(policy, 'utf8')).toContain('class PushtPolicy:');
  });

  it('refuses a name that is not an identifier, a no-op, or a symbol nobody names', async () => {
    await expect(renameSymbol(workspace, 'PushtPolicy', 'Pusht Policy', policy)).rejects.toThrow(
      /not a name Python or a config can carry/,
    );
    await expect(renameSymbol(workspace, 'PushtPolicy', 'PushtPolicy', policy)).rejects.toThrow(
      /changes nothing/,
    );
    await expect(renameSymbol(workspace, 'Nobody', 'Somebody', null)).rejects.toThrow(
      /nothing in this folder names/,
    );
    await expect(findSymbolReferences(workspace, '../etc', null)).rejects.toThrow(ProjectRefusal);
    // A definition file that is not a file in the folder is not followed, and is not a crash.
    const elsewhere = await findSymbolReferences(workspace, 'PushtPolicy', '/etc/passwd');
    expect(elsewhere.definition).toBeNull();
    expect(elsewhere.references).toHaveLength(2);
  });

  it('reads a _target_ from JSON and YAML alike', () => {
    expect(targetsIn('{"_target_": "pkg.policy.PushtPolicy"}').map((entry) => entry.target)).toEqual([
      'pkg.policy.PushtPolicy',
    ]);
    expect(targetsIn('    _target_: pkg.policy.PushtPolicy  # the class').map((entry) => entry.target)).toEqual([
      'pkg.policy.PushtPolicy',
    ]);
    expect(targetsIn('prose: "a _target_ is what it is"')).toEqual([]);
  });
});
