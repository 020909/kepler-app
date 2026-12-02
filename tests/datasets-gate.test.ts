// @vitest-environment node
/**
 * K11.25, the gate: a dataset is audited, sliced and declared as a split, and a training run records
 * all three.
 *
 * Each of those four claims is already tested on its own. What is tested here is that they are one
 * object rather than four: the identity the audit was computed against is the identity the run
 * records, the slice the person saved is the slice the trainer read — proven by the sample count, not
 * by the argument — and the split hash in the record is the hash of the declaration that refused the
 * overlap.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  actionOutliers,
  datasetIdentity,
  deadCamera,
  declareSplit,
  featureStats,
  jointLimitViolations,
  readSlice,
  sliceDataset,
  writeSlice,
} from '../src/main/data/datasets.ts';

const ROOT = path.resolve(__dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const hasPython = existsSync(PYTHON) && (() => {
  try {
    execFileSync(PYTHON, ['-c', 'import numpy'], { timeout: 20_000, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const workspace = mkdtempSync(path.join(tmpdir(), 'kepler-dataset-gate-'));
afterAll(() => rmSync(workspace, { recursive: true, force: true }));

/** Six episodes of twelve frames, with one planted outlier in episode 3 and one dead camera track. */
function writeTakes(dir: string): { states: number[][]; actions: number[][] } {
  mkdirSync(dir, { recursive: true });
  const states: number[][] = [];
  const actions: number[][] = [];
  for (let episode = 0; episode < 6; episode += 1) {
    const episodeStates: number[][] = [];
    const episodeActions: number[][] = [];
    for (let step = 0; step < 12; step += 1) {
      const phase = (step + episode) / 6;
      const action = [Math.sin(phase) * 0.9, Math.cos(phase) * 0.9];
      if (episode === 3 && step === 7) action[0] = 40;
      episodeStates.push([Math.sin(phase) * 0.4, Math.cos(phase) * 0.2]);
      episodeActions.push(action);
    }
    states.push(...episodeStates);
    actions.push(...episodeActions);
    writeFileSync(
      path.join(dir, `episode-${String(episode).padStart(4, '0')}.json`),
      JSON.stringify({ episode, seed: 1000 + episode, env: 'gym_pusht/PushT-v0', policy: 'expert', params: {}, success: episode % 2 === 0, coverage: 0.2, bestCoverage: 0.3, steps: 12, reward: 0.2, states: episodeStates, actions: episodeActions }),
      'utf8',
    );
  }
  return { states, actions };
}

describe('K11.25 the dataset gate', () => {
  it('audits, slices and splits one dataset, and the fit records all three', () => {
    if (!hasPython) {
      console.log(`not judged: no interpreter with numpy at ${PYTHON}`);
      return;
    }
    const takes = path.join(workspace, 'takes');
    const rows = writeTakes(takes);
    const all = [0, 1, 2, 3, 4, 5];

    /** 1. The audit fires on the planted spike and the dead track, and stays quiet on the rest. */
    const outliers = actionOutliers(rows.actions.map((row) => row[0]!));
    expect(outliers.map((finding) => finding.code)).toEqual(['ACTION_OUTLIER']);
    expect(outliers[0]!.sentence).toContain('beyond 6 sigma');
    expect(actionOutliers([0.1, 0.2, 0.3, 0.4])).toEqual([]);
    expect(deadCamera(0.0001)).toHaveLength(1);
    expect(deadCamera(0.5)).toEqual([]);
    expect(jointLimitViolations({ qpos: [0.1, 0.2], lower: -1, upper: 1 })).toEqual([]);
    expect(jointLimitViolations({ qpos: [0.1, 4], lower: -1, upper: 1 })[0]!.code).toBe('JOINT_LIMIT');

    /** 2. Identity is the metadata and the index, not the path. */
    const identity = datasetIdentity({ metadata: { format: 'lerobot', episodes: 6 }, episodes: all });
    expect(identity.startsWith('ds-')).toBe(true);
    expect(datasetIdentity({ metadata: { format: 'lerobot', episodes: 6 }, episodes: [...all].reverse() })).toBe(identity);
    expect(datasetIdentity({ metadata: { format: 'lerobot', episodes: 6 }, episodes: [0, 1, 2, 3, 4] })).not.toBe(identity);

    /** 3. The slice is a list of ids, written as a record, read back the same. */
    const slice = sliceDataset({ datasetId: identity, episodes: [0, 2, 4], at: '2026-12-01T00:00:00.000Z' });
    const sliceFile = writeSlice(path.join(workspace, 'slices'), slice);
    const reread = readSlice(sliceFile);
    expect(reread?.episodes).toEqual([0, 2, 4]);
    expect(reread?.datasetId).toBe(identity);

    /** 4. A split that puts one episode in two places is refused by name; a clean one has a hash. */
    const leaked = declareSplit({ train: [0, 1], validation: [1], test: [2] });
    expect(leaked.ok).toBe(false);
    if (!leaked.ok) expect(leaked.sentence).toContain('episode 1 is in both train and validation');
    const split = declareSplit({ train: [0, 2, 4], validation: [1, 3], test: [5] });
    expect(split.ok).toBe(true);
    if (!split.ok) return;
    const same = declareSplit({ train: [4, 2, 0], validation: [3, 1], test: [5] });
    expect(same.ok && same.split.hash).toBe(split.split.hash);

    const stats = featureStats(rows.actions.map((row) => row[0]!));
    expect(stats.max).toBe(40);
    expect(stats.q99).toBeLessThan(40);

    /** 5. The fit reads the slice, and its record carries the dataset, the slice and the split. */
    const out = path.join(workspace, 'run', 'checkpoint.json');
    mkdirSync(path.dirname(out), { recursive: true });
    const record = path.join(path.dirname(out), 'run.json');
    execFileSync(
      PYTHON,
      [path.join(ROOT, 'sim', 'train.py'), '--takes', takes, '--epochs', '50', '--out', out, '--run-record', record, '--dataset-id', identity, '--slice-ids', slice.episodes.join(','), '--split-hash', split.split.hash],
      { encoding: 'utf8' },
    );
    const written = JSON.parse(readFileSync(record, 'utf8')) as {
      samples: number;
      validationSamples: number;
      source: { datasetId: string; sliceIds: number[]; splitHash: string; episodes: number };
    };
    expect(written.source.datasetId).toBe(identity);
    expect(written.source.sliceIds).toEqual([0, 2, 4]);
    expect(written.source.splitHash).toBe(split.split.hash);
    expect(written.source.episodes).toBe(3);
    /**
     * The sample count proves the slice was honoured rather than merely recorded: three episodes of
     * twelve frames, split 80/20, is 28 training rows and 8 validation rows — not the 57 and 15 a fit
     * over all six episodes would have had.
     */
    expect(written.samples).toBe(28);
    expect(written.validationSamples).toBe(8);

    /** The checkpoint carries the same provenance, so weights are never separated from their source. */
    const checkpoint = JSON.parse(readFileSync(out, 'utf8')) as { source: { datasetId: string; sliceIds: number[] } };
    expect(checkpoint.source.datasetId).toBe(identity);
    expect(checkpoint.source.sliceIds).toEqual([0, 2, 4]);
  });
});
