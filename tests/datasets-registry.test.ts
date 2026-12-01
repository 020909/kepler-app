// @vitest-environment node
/**
 * Dataset identity, slices, statistics, splits and the four quality checks.
 *
 * The two failure modes worth a test are a moved folder keeping its identity and a leaked episode
 * being refused before a fit. The statistics are checked against a hand-computed set.
 */
import { describe, expect, it } from 'vitest';
import { DatasetRegistry, actionOutliers, datasetIdentity, deadCamera, declareSplit, featureStats, jointLimitViolations, readSlice, sliceDataset, writeSlice } from '../src/main/data/datasets.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

describe('dataset identity and registry', () => {
  it('keeps its id when the folder moves and changes when an episode does', () => {
    const first = datasetIdentity({ metadata: { fps: 30 }, episodes: [3, 1, 2] });
    const moved = datasetIdentity({ metadata: { fps: 30 }, episodes: [1, 2, 3] });
    const edited = datasetIdentity({ metadata: { fps: 30 }, episodes: [1, 2, 4] });
    expect(moved).toBe(first);
    expect(edited).not.toBe(first);
  });

  it('lists and looks up records', () => {
    const registry = new DatasetRegistry();
    registry.add({ id: 'ds-1', format: 'lerobot', episodes: 20, fps: 30, robot: 'so101', licence: 'apache-2.0' });
    expect(registry.get('ds-1')?.episodes).toBe(20);
    expect(registry.get('nope')).toBeNull();
    expect(registry.list()).toHaveLength(1);
  });

  it('makes a slice of ids, deduplicated and ordered, never a copy', () => {
    const slice = sliceDataset({ datasetId: 'ds-1', episodes: [3, 1, 3, 2], at: '2026-12-01T00:00:00Z' });
    expect(slice.episodes).toEqual([1, 2, 3]);
    expect(slice.datasetId).toBe('ds-1');
    expect(slice.id).toMatch(/^slice-/);
  });
});


  it('writes a slice under a directory and reads the same record back', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'kepler-slices-'));
    const slice = sliceDataset({ datasetId: 'ds-1', episodes: [2, 1], at: '2026-12-01T00:00:00Z' });
    const file = writeSlice(dir, slice);
    expect(readSlice(file)).toEqual(slice);
    expect(readSlice(path.join(dir, 'missing.json'))).toBeNull();
  });
});

describe('statistics and splits', () => {
  it('computes mean, std and quantiles from a known set', () => {
    const stats = featureStats([1, 2, 3, 4, 5]);
    expect(stats.mean).toBe(3);
    expect(stats.std).toBeCloseTo(Math.sqrt(2), 9);
    expect(stats.min).toBe(1);
    expect(stats.max).toBe(5);
    expect(stats.q01).toBeCloseTo(1.04, 2);
  });

  it('refuses an episode in two splits and hashes a disjoint one', () => {
    const leaked = declareSplit({ train: [1, 2], validation: [2], test: [] });
    expect(leaked.ok).toBe(false);
    if (!leaked.ok) expect(leaked.sentence).toContain('both train and validation');
    const clean = declareSplit({ train: [1, 2], validation: [3], test: [4] });
    expect(clean.ok).toBe(true);
    if (clean.ok) expect(clean.split.hash).toHaveLength(16);
  });
});

describe('dataset findings', () => {
  it('reports an action outlier, a dead camera and a joint-limit violation', () => {
    const values = [...Array.from({ length: 995 }, (_, index) => Math.sin(index)), 100, 100, 100, 100, 100];
    expect(actionOutliers(values).map((finding) => finding.code)).toContain('ACTION_OUTLIER');
    expect(deadCamera(0.001).map((finding) => finding.code)).toContain('DEAD_CAMERA');
    expect(jointLimitViolations({ qpos: [0.5, 2], lower: -1, upper: 1 }).map((finding) => finding.code)).toContain('JOINT_LIMIT');
  });

  it('stays quiet on a clean series, a live camera and an in-range joint', () => {
    expect(actionOutliers([1, 2, 3, 4, 5])).toEqual([]);
    expect(deadCamera(0.5)).toEqual([]);
    expect(jointLimitViolations({ qpos: [0, 0.5, 1], lower: -1, upper: 1 })).toEqual([]);
  });
});