/**
 * Datasets as objects: identity, slices, statistics, splits and the checks that stop a leak.
 *
 * A dataset is not a folder a table happens to read. Its identity is a hash of its metadata and
 * episode list, so a moved folder keeps its id and an edited episode changes it. A slice is an
 * ordered list of episode ids, never a copy. The statistics are computed once and travel with the
 * checkpoint. The split check refuses an episode in two places, because a leaked test episode is the
 * most expensive mistake in the pipeline and the cheapest to catch.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export interface DatasetRecord {
  readonly id: string;
  readonly format: 'lerobot' | 'rlds' | 'rosbag2' | 'mcap' | 'hdf5' | 'zarr' | 'unknown';
  readonly episodes: number;
  readonly fps: number | null;
  readonly robot: string | null;
  readonly licence: string | null;
}

export function datasetIdentity(input: { readonly metadata: unknown; readonly episodes: readonly number[] }): string {
  const canonical = JSON.stringify({ metadata: input.metadata, episodes: [...input.episodes].sort((a, b) => a - b) });
  return `ds-${createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 16)}`;
}

export class DatasetRegistry {
  private readonly records = new Map<string, DatasetRecord>();

  add(record: DatasetRecord): DatasetRecord {
    this.records.set(record.id, record);
    return record;
  }

  get(id: string): DatasetRecord | null {
    return this.records.get(id) ?? null;
  }

  list(): readonly DatasetRecord[] {
    return [...this.records.values()];
  }
}

export interface DatasetSlice {
  readonly id: string;
  readonly datasetId: string;
  readonly episodes: readonly number[];
  readonly createdAt: string;
}

export function sliceDataset(input: { readonly datasetId: string; readonly episodes: readonly number[]; readonly at: string }): DatasetSlice {
  const episodes = [...new Set(input.episodes)].sort((a, b) => a - b);
  const hash = createHash('sha256').update(`${input.datasetId}:${episodes.join(',')}`, 'utf8').digest('hex').slice(0, 12);
  return { id: `slice-${hash}`, datasetId: input.datasetId, episodes, createdAt: input.at };
}

export function writeSlice(dir: string, slice: DatasetSlice): string {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${slice.id}.json`);
  writeFileSync(file, `${JSON.stringify(slice, null, 2)}\n`);
  return file;
}

export function readSlice(file: string): DatasetSlice | null {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as DatasetSlice;
    return Array.isArray(parsed.episodes) && typeof parsed.datasetId === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

export interface FeatureStats {
  readonly mean: number;
  readonly std: number;
  readonly min: number;
  readonly max: number;
  readonly q01: number;
  readonly q99: number;
}

function quantile(sorted: readonly number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  const at = (sorted.length - 1) * fraction;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  if (low === high) return sorted[low] ?? 0;
  const weight = at - low;
  return (sorted[low] ?? 0) * (1 - weight) + (sorted[high] ?? 0) * weight;
}

export function featureStats(values: readonly number[]): FeatureStats {
  if (values.length === 0) return { mean: 0, std: 0, min: 0, max: 0, q01: 0, q99: 0 };
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  const sorted = [...values].sort((a, b) => a - b);
  return { mean, std: Math.sqrt(variance), min: sorted[0] ?? 0, max: sorted[sorted.length - 1] ?? 0, q01: quantile(sorted, 0.01), q99: quantile(sorted, 0.99) };
}

export interface SplitDeclaration {
  readonly train: readonly number[];
  readonly validation: readonly number[];
  readonly test: readonly number[];
  readonly hash: string;
}

export function declareSplit(input: { readonly train: readonly number[]; readonly validation: readonly number[]; readonly test: readonly number[] }): { readonly ok: true; readonly split: SplitDeclaration } | { readonly ok: false; readonly sentence: string } {
  const seen = new Map<number, string>();
  for (const [name, episodes] of [['train', input.train], ['validation', input.validation], ['test', input.test]] as const) {
    for (const episode of episodes) {
      const previous = seen.get(episode);
      if (previous !== undefined) return { ok: false, sentence: `episode ${episode} is in both ${previous} and ${name}` };
      seen.set(episode, name);
    }
  }
  const hash = createHash('sha256').update(JSON.stringify({ train: [...input.train].sort((a, b) => a - b), validation: [...input.validation].sort((a, b) => a - b), test: [...input.test].sort((a, b) => a - b) }), 'utf8').digest('hex').slice(0, 16);
  return { ok: true, split: { train: input.train, validation: input.validation, test: input.test, hash } };
}

export interface DataFinding {
  readonly code: 'EPISODE_LEAK' | 'ACTION_OUTLIER' | 'DEAD_CAMERA' | 'JOINT_LIMIT' | 'SPLIT_OVERLAP';
  readonly severity: 'error' | 'warning';
  readonly subject: string;
  readonly sentence: string;
}

export function actionOutliers(values: readonly number[], sigma = 6): DataFinding[] {
  const stats = featureStats(values);
  if (stats.std === 0) return [];
  const outliers = values.filter((value) => Math.abs(value - stats.mean) > sigma * stats.std).length;
  const rate = outliers / Math.max(1, values.length);
  if (rate <= 0.001) return [];
  return [{ code: 'ACTION_OUTLIER', severity: 'warning', subject: 'actions', sentence: `${outliers} of ${values.length} action values are beyond ${sigma} sigma (${(rate * 100).toFixed(2)}%)` }];
}

export function deadCamera(variance: number, threshold = 0.01): DataFinding[] {
  if (variance >= threshold) return [];
  return [{ code: 'DEAD_CAMERA', severity: 'warning', subject: 'camera', sentence: `the video track variance is ${variance}, below ${threshold}` }];
}

export function jointLimitViolations(input: { readonly qpos: readonly number[]; readonly lower: number; readonly upper: number; readonly tolerance?: number }): DataFinding[] {
  const tolerance = input.tolerance ?? 1e-3;
  const outside = input.qpos.filter((value) => value < input.lower - tolerance || value > input.upper + tolerance);
  if (outside.length === 0) return [];
  return [{ code: 'JOINT_LIMIT', severity: 'error', subject: 'joint', sentence: `${outside.length} of ${input.qpos.length} positions are outside ${input.lower}..${input.upper}` }];
}