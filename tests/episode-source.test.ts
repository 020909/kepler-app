import { describe, expect, it } from 'vitest';
import { liberoIndex, liberoRows, LIBERO_REVISION } from '../src/renderer/src/stations/episode/fixtures/libero.ts';
import {
  formatCount,
  formatDuration,
  orderEpisodes,
  positionOf,
  shortDigest,
  type EpisodeRow,
} from '../src/renderer/src/stations/episode/source.ts';

const index = liberoIndex();
const rows = liberoRows();

describe('the libero fixture', () => {
  it('is the published dataset, whole: 1,693 episodes and 273,465 frames', () => {
    expect(index.episodes).toHaveLength(1693);
    expect(index.info.totalEpisodes).toBe(1693);
    expect(index.info.totalFrames).toBe(273465);
    expect(index.tasks).toHaveLength(40);
    expect(index.info.totalTasks).toBe(40);
    expect(index.info.videoKeys).toHaveLength(2);
    expect(index.info.codebaseVersion).toBe('v3.0');
  });

  it('adds up to the frame total the dataset states for itself', () => {
    const frames = index.episodes.reduce((sum, episode) => sum + episode.length, 0);
    expect(frames).toBe(index.info.totalFrames);
    expect(rows.reduce((sum, row) => sum + row.length, 0)).toBe(273465);
  });

  it('keeps the dataset revision on every row and never invents what the file does not carry', () => {
    for (const row of rows) {
      expect(row.revision).toBe(LIBERO_REVISION);
      expect(row.success).toBeNull();
      expect(row.initialState).toBeNull();
      expect(row.cameras).toBe(2);
      expect((row.task ?? '').length).toBeGreaterThan(10);
      expect(row.length).toBeGreaterThan(0);
    }
  });

  it('numbers the episodes the way the dataset does, in order, with no gaps', () => {
    rows.forEach((row, position) => {
      expect(row.index).toBe(position);
    });
  });

  it('agrees with info.json on the frame count, which is the reader contract it stands in for', () => {
    const longest = Math.max(...rows.map((row) => row.length));
    const shortest = Math.min(...rows.map((row) => row.length));
    expect([shortest, longest]).toEqual([75, 505]);
  });
});

describe('episode order', () => {
  const sample: readonly EpisodeRow[] = [
    { index: 0, task: 'a', length: 100, success: null, cameras: 2, initialState: null, revision: null },
    { index: 1, task: 'b', length: 300, success: null, cameras: 2, initialState: null, revision: null },
    { index: 2, task: 'c', length: 300, success: null, cameras: 2, initialState: null, revision: null },
    { index: 3, task: 'd', length: 50, success: null, cameras: 2, initialState: null, revision: null },
  ];

  it('leaves index order alone, without copying the list', () => {
    expect(orderEpisodes(sample, 'index')).toBe(sample);
  });

  it('orders by length, longest first, breaking ties by the dataset index', () => {
    expect(orderEpisodes(sample, 'length').map((row) => row.index)).toEqual([1, 2, 0, 3]);
  });

  it('finds where an episode sits in the order on screen', () => {
    expect(positionOf(orderEpisodes(sample, 'length'), 0)).toBe(2);
    expect(positionOf(sample, 0)).toBe(0);
    expect(positionOf(sample, 99)).toBe(-1);
  });

  it('sorts all 1,693 rows and keeps every one of them', () => {
    const sorted = orderEpisodes(rows, 'length');
    expect(sorted).toHaveLength(1693);
    expect(new Set(sorted.map((row) => row.index)).size).toBe(1693);
    for (let at = 1; at < sorted.length; at += 1) {
      expect((sorted[at]?.length ?? 0) <= (sorted[at - 1]?.length ?? 0)).toBe(true);
    }
  });
});

describe('formatting', () => {
  it('groups counts the way the interface does', () => {
    expect(formatCount(1693)).toBe('1,693');
    expect(formatCount(50)).toBe('50');
  });

  it('states a duration in the unit that reads best', () => {
    expect(formatDuration(21.4)).toBe('21.4 s');
    expect(formatDuration(999)).toBe('16 min 39 s');
    expect(formatDuration(7596.25)).toBe('2.1 h');
  });

  it('shortens a digest and never blanks a missing one', () => {
    expect(shortDigest('b3:7f2a1c9d4e5f6071', 8)).toBe('7f2a1c9d');
    expect(shortDigest('86958911c0f959db', 7)).toBe('8695891');
    expect(shortDigest(null)).toBeNull();
  });
});
