// @vitest-environment node
/**
 * The composed change, band by band.
 *
 * One test per band and one per refusal, because the four bands are the object: a suite that
 * only tested the verdict would pass while a panel showed a diff and called it a consequence.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ChangeRefusal, composeChange, textChanges } from '../src/main/config/change.ts';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

let workspace: string;
let config: string;
let dataset: string;

const BASE = `policy:
  type: diffusion
  action_dim: 6
  num_train_timesteps: 100
batch_size: 64
steps: 20000
dataset:
  repo_id: lerobot/pusht
`;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-change-'));
  config = path.join(workspace, 'train.yaml');
  await writeFile(config, BASE);
  dataset = path.join(workspace, 'dataset');
  await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', dataset], { cwd: root });
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

const human = { kind: 'human' as const };

describe('band one: the text diff', () => {
  it('names the line that moved and what it was', async () => {
    const after = BASE.replace('batch_size: 64', 'batch_size: 32');
    const change = await composeChange({ file: config, after, author: human });
    expect(change.text).toHaveLength(1);
    expect(change.text[0]).toMatchObject({ line: 5, before: 'batch_size: 64', after: 'batch_size: 32' });
  });

  it('reports every changed line in file order', () => {
    const changes = textChanges('a\nb\nc\n', 'a\nB\nc\nnew\n');
    expect(changes.map((change) => change.line)).toEqual([2, 4]);
    expect(changes[1]).toMatchObject({ before: null, after: 'new' });
  });
});

describe('band two: the composition', () => {
  it('names the flag rather than the file when a flag decided the value', async () => {
    const after = BASE.replace('batch_size: 64', 'batch_size: 128');
    const change = await composeChange({
      file: config,
      after,
      author: human,
      cli: ['--batch_size', '32'],
    });
    const moved = change.composed.find((move) => move.path === 'batch_size');
    expect(moved).toBeDefined();
    expect(moved?.sentence).toBe('batch_size: 32 → 32 (from --batch_size, not from the file)');
    expect(change.verdict.sentence).toMatch(/would run and change nothing/);
  });

  it('says a value came from the file when nothing overrode it', async () => {
    const after = BASE.replace('steps: 20000', 'steps: 40000');
    const change = await composeChange({ file: config, after, author: human });
    const moved = change.composed.find((move) => move.path === 'steps');
    expect(moved?.sentence).toBe('steps: 20000 → 40000 (from the file)');
    expect(change.verdict.kind).toBe('would-run');
  });
});

describe('band three: the vocabulary', () => {
  it('says the dimension disagrees with the dataset, in a sentence', async () => {
    const after = BASE.replace('action_dim: 6', 'action_dim: 7');
    const change = await composeChange({ file: config, after, author: human, dataset });
    expect(change.vocabulary).toContain('action_dim 6 → 7, dataset declares 6');
  });

  it('says the config declares no dimension when the dataset declares one', async () => {
    const bare = 'batch_size: 64\nsteps: 2000\n';
    const file = path.join(workspace, 'bare.yaml');
    await writeFile(file, bare);
    const change = await composeChange({ file, after: bare, author: human, dataset });
    expect(change.vocabulary.join(' ')).toMatch(/declares no action_dim, and the dataset declares 6/);
  });
});

describe('band four: the verdict', () => {
  it('fails at load on a dimension mismatch, and names the dimension', async () => {
    const after = BASE.replace('action_dim: 6', 'action_dim: 7');
    const change = await composeChange({ file: config, after, author: human, dataset });
    expect(change.verdict.kind).toBe('would-fail-at-load');
    expect(change.verdict.sentence).toBe('would fail at load: action_dim 6 → 7, dataset declares 6');
  });

  it('says a change that equals the current state changes nothing', async () => {
    const change = await composeChange({ file: config, after: BASE, author: human, dataset });
    expect(change.verdict.kind).toBe('would-run-change-nothing');
    expect(change.verdict.sentence).toMatch(/would run and change nothing/);
  });

  it('fails at load when the file no longer parses', async () => {
    const change = await composeChange({ file: config, after: 'policy: [unclosed\n', author: human });
    expect(change.verdict.kind).toBe('would-fail-at-load');
    expect(change.verdict.sentence).toMatch(/does not parse/);
  });
});

describe('the model gate', () => {
  it('refuses a model edit with no reference rather than computing a consequence for it', async () => {
    const after = BASE.replace('batch_size: 64', 'batch_size: 32');
    await expect(
      composeChange({ file: config, after, author: { kind: 'model', reference: null } }),
    ).rejects.toThrow(/no reference behind it/);
  });

  it('computes the same four bands for a referenced model edit as for a person', async () => {
    const after = BASE.replace('batch_size: 64', 'batch_size: 32');
    const byPerson = await composeChange({ file: config, after, author: human });
    const byModel = await composeChange({
      file: config,
      after,
      author: { kind: 'model', reference: 'proposal p-1, line 12' },
    });
    expect(byModel.text).toEqual(byPerson.text);
    expect(byModel.composed).toEqual(byPerson.composed);
    expect(byModel.verdict).toEqual(byPerson.verdict);
  });

  it('carries a code for the refusal, so a surface can name it', async () => {
    const failure = await composeChange({
      file: config,
      after: BASE,
      author: { kind: 'model', reference: '  ' },
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ChangeRefusal);
    expect((failure as ChangeRefusal).code).toBe('unreferenced-model-edit');
  });
});

describe('the fixture the demo uses', () => {
  it('composes the committed config, so the panel is not showing an invented tree', async () => {
    const fixture = path.join(root, 'fixtures/demo/config/train_diffusion_unet_real_image_workspace.yaml');
    const text = await readFile(fixture, 'utf8');
    const change = await composeChange({ file: fixture, after: text.replace(/batch_size:.*/, 'batch_size: 32'), author: human });
    expect(change.text.length).toBeGreaterThan(0);
    expect(change.composed.some((move) => move.path.includes('batch_size'))).toBe(true);
  });
});
