// @vitest-environment node
import { access } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { dataFilePath, parseInfo, verifyDataset, videoFilePath } from '../src/main/lerobot/index.ts';
import { expandTemplate } from '../src/main/lerobot/paths.ts';

const ROOT = path.join(process.env['HOME'] ?? '', '.capy/work/kepler-datasets');
const DATASETS = {
  pusht: { episodes: 206, frames: 25650, tasks: 1, fps: 10 },
  aloha_sim_insertion_human: { episodes: 50, frames: 25000, tasks: 1, fps: 50 },
  libero: { episodes: 1693, frames: 273465, tasks: 40, fps: 10 },
};

const info = {
  codebase_version: 'v3.0',
  robot_type: 'panda',
  total_episodes: 1693,
  total_frames: 273465,
  total_tasks: 40,
  chunks_size: 1000,
  fps: 10.0,
  splits: { train: '0:1693' },
  data_path: 'data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet',
  video_path: 'videos/{video_key}/chunk-{chunk_index:03d}/file-{file_index:03d}.mp4',
  features: {
    'observation.images.image': { dtype: 'video', shape: [3, 128, 128] },
    'observation.state': { dtype: 'float32', shape: [8] },
    'action': { dtype: 'float32', shape: [7] },
  },
};

describe('path templates', () => {
  it('expands the v3 chunk template with three digit groups', () => {
    expect(
      expandTemplate('data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet', {
        chunk_index: 0,
        file_index: 3,
      }),
    ).toBe('data/chunk-000/file-003.parquet');
  });

  it('pads past three digits rather than truncating', () => {
    expect(expandTemplate('f-{file_index:03d}.parquet', { file_index: 1234 })).toBe('f-1234.parquet');
  });

  it('refuses a template whose value was not supplied', () => {
    expect(() => expandTemplate('chunk-{chunk_index:03d}', {})).toThrow(/chunk_index/);
  });

  it('builds the data path from the info template rather than a hard coded layout', () => {
    const parsed = parseInfo(info, '/dataset');
    expect(dataFilePath(parsed, 1, 12)).toBe('data/chunk-001/file-012.parquet');
  });

  it('builds a video path per camera key', () => {
    const parsed = parseInfo(info, '/dataset');
    const episode = {
      index: 4,
      length: 100,
      tasks: [],
      datasetFrom: 0,
      datasetTo: 100,
      dataChunk: 0,
      dataFile: 0,
      videos: {
        'observation.images.image': {
          chunkIndex: 0,
          fileIndex: 2,
          fromTimestamp: 0,
          toTimestamp: 10,
        },
      },
    };
    expect(videoFilePath(parsed, 'observation.images.image', episode)).toBe(
      'videos/observation.images.image/chunk-000/file-002.mp4',
    );
  });
});

describe('info.json', () => {
  it('reads the totals, the rate and the camera keys', () => {
    const parsed = parseInfo(info, '/dataset');
    expect(parsed.totalEpisodes).toBe(1693);
    expect(parsed.totalFrames).toBe(273465);
    expect(parsed.fps).toBe(10);
    expect(parsed.videoKeys).toEqual(['observation.images.image']);
    expect(parsed.features['observation.state']?.isVideo).toBe(false);
  });

  it('refuses a version it cannot read, by name', () => {
    expect(() => parseInfo({ ...info, codebase_version: 'v2.1' }, '/dataset')).toThrow(/v2\.1/);
  });

  it('refuses a file with no features rather than reading it as empty', () => {
    const withoutFeatures = Object.fromEntries(
      Object.entries(info).filter(([key]) => key !== 'features'),
    );
    expect(() => parseInfo(withoutFeatures, '/dataset')).toThrow(/features/);
  });

  it('refuses something that is not an object', () => {
    expect(() => parseInfo([], '/dataset')).toThrow(/not an object/);
  });
});

const hasLocalDatasets = await access(ROOT).then(
  () => true,
  () => false,
);

describe.skipIf(!hasLocalDatasets)('the three pinned datasets', () => {
  for (const [name, expected] of Object.entries(DATASETS)) {
    it(`${name} reproduces its own info.json, frame by frame`, async () => {
      const result = await verifyDataset(path.join(ROOT, name));
      expect(result.ok, result.checks.filter((c) => c.checked && !c.ok).map((c) => c.name).join(', ')).toBe(true);
      expect(result.computed.totalEpisodes).toBe(expected.episodes);
      expect(result.computed.totalFrames).toBe(expected.frames);
      expect(result.computed.totalTasks).toBe(expected.tasks);
      expect(result.computed.fps).toBe(expected.fps);
      expect(result.computed.rowsInChunks).toBe(expected.frames);
      const tasks = result.checks.find((entry) => entry.name === 'every episode names a task');
      expect(tasks?.ok, 'every episode names a task').toBe(true);
      expect(tasks?.checked).toBe(true);
    }, 120_000);
  }
});
