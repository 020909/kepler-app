// @vitest-environment node
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readDatasetSample, sampleRefusalSentence } from '../src/main/sample/index.ts';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

let workspace = '';

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-sample-'));
  await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', workspace], { cwd: root });
}, 60_000);

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('the sample a dataset actually holds', () => {
  it('reads one initial state per episode, each keyed by its own digest', async () => {
    const read = await readDatasetSample({ root: workspace });
    expect(read.refusal).toBeNull();
    expect(read.sample).not.toBeNull();
    const sample = read.sample!;
    // The demo's dataset is 24 episodes, and every one of them writes a first state.
    expect(sample.validity.count).toBe(24);
    expect(sample.states).toHaveLength(24);
    expect(new Set(sample.states.map((one) => one.id)).size).toBeGreaterThan(1);
    expect(sample.states.every((one) => one.id.startsWith('blake3-'))).toBe(true);
  });

  it('says the two facts a dataset alone cannot know, rather than defaulting them', async () => {
    const sample = (await readDatasetSample({ root: workspace })).sample!;
    // Held out and the candidate revision are claims about training, and nothing in a dataset
    // makes them. `null` is printed as "unknown" by the panel; `false` would be a lie with a face.
    expect(sample.validity.heldOut).toBeNull();
    expect(sample.validity.fromCandidateRevision).toBeNull();
    expect(sample.states[0]!.frame).toBeNull();
    expect(sample.excluded).toEqual([]);
  });

  it('carries the instructions from the episodes rather than a label invented here', async () => {
    const sample = (await readDatasetSample({ root: workspace })).sample!;
    expect(sample.instructions).toContain('push the T block onto the target');
  });

  it('orders the states by an evaluation’s own failures when the folder holds one', async () => {
    const evaluation = path.join(workspace, 'outputs/eval/2025-11-25/14-02-11_pusht_1/eval_info.json');
    const read = await readDatasetSample({ root: workspace, evaluation });
    expect(read.evaluation).toBe(evaluation);
    const sample = read.sample!;
    // The demo's pattern fails the first seeds, so the first episodes come back first and carry a
    // failure each while the rest carry none.
    expect(sample.states.some((one) => one.failures === 1)).toBe(true);
    expect(sample.states.some((one) => one.failures === 0)).toBe(true);
    expect(sample.states.filter((one) => one.failures === 1).length).toBe(
      sample.states.filter((one) => one.trials === 1 && one.failures === 1).length,
    );
  });

  it('still reads a sample when the named evaluation is not there, and says it is unordered', async () => {
    const read = await readDatasetSample({ root: workspace, evaluation: 'missing/eval_info.json' });
    expect(read.sample).not.toBeNull();
    // No evaluation means no ordering and no outcome: the states are the corpus's own, unsorted.
    expect(read.sample!.states.every((one) => one.failures === 0)).toBe(true);
    expect(read.sample!.states.every((one) => one.trials === 0)).toBe(true);
  });

  it('refuses in words when the folder is not a dataset, rather than answering an empty sample', async () => {
    const empty = await mkdtemp(path.join(tmpdir(), 'kepler-sample-empty-'));
    try {
      const read = await readDatasetSample({ root: empty });
      expect(read.sample).toBeNull();
      expect(read.refusal).toContain('no dataset this build can read');
      expect(sampleRefusalSentence(read)).toBe(read.refusal);
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });
});
