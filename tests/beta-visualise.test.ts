import { describe, expect, it } from 'vitest';
import { visibleColumns } from '../src/renderer/src/stations/episode/EpisodeTable';
import { v3VideoSegments } from '../src/main/data/lerobot-v3-videos';
import type { DatasetIndex } from '../src/shared/lerobot';

const row = (over: Partial<Record<string, unknown>> = {}) => ({ index: 0, task: 't', length: 10, success: null, cameras: null, initialState: null, revision: null, judgement: null, ...over }) as never;

describe('Visualise table columns (beta)', () => {
  it('drops a column no row has a value for', () => {
    expect([...visibleColumns([row(), row({ index: 1 })])]).toEqual([]);
  });
  it('keeps a column when one row has a value', () => {
    const columns = visibleColumns([row(), row({ index: 1, cameras: 2, success: false })]);
    expect(columns.has('cameras')).toBe(true);
    expect(columns.has('success')).toBe(true);
    expect(columns.has('judgement')).toBe(false);
  });
});

describe('LeRobot v3 video segments (beta)', () => {
  const index = {
    root: '/data/set',
    info: { videoPath: 'videos/{video_key}/chunk-{chunk_index:03d}/file-{file_index:03d}.mp4', videoKeys: ['observation.images.top'] },
    episodes: [
      { index: 0, videos: { 'observation.images.top': { chunkIndex: 0, fileIndex: 0, fromTimestamp: 0, toTimestamp: 16.1 } } },
      { index: 1, videos: { 'observation.images.top': { chunkIndex: 0, fileIndex: 1, fromTimestamp: 16.1, toTimestamp: 27.9 } } },
    ],
  } as unknown as DatasetIndex;
  it("names the shared mp4 and this episode's span", () => {
    expect(v3VideoSegments(index, 1)).toEqual([
      { key: 'observation.images.top', file: '/data/set/videos/observation.images.top/chunk-000/file-001.mp4', from: 16.1, to: 27.9 },
    ]);
  });
  it('returns nothing for an episode the index does not hold', () => {
    expect(v3VideoSegments(index, 7)).toEqual([]);
  });
});
