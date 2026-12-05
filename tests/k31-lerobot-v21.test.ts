/**
 * K31: a LeRobot v2.1 dataset, the format most of the Hub still holds, opens in Data through the
 * recording path (episodes, ranking, joint plot) instead of being refused as "not v3". The fixture
 * is written by pyarrow in the v2.1 layout (scripts/fixtures/make-lerobot-v21-fixture.py).
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { anyDatasetQuality } from '../src/main/data/any.ts';
import { isLerobotV2, readLerobotV2 } from '../src/main/data/lerobot-v2.ts';
import { openDataset } from '../src/main/ipc/helpers.ts';

const ROOT = path.join(__dirname, '..', 'fixtures', 'lerobot-v21');

describe('LeRobot v2.1', () => {
  it('reads every episode parquet from the data_path template', async () => {
    expect(await isLerobotV2(ROOT)).toBe(true);
    const recording = await readLerobotV2(ROOT);
    expect(recording.episodes.map((episode) => episode.states.length)).toEqual([40, 50, 60]);
    expect(recording.episodes[0]!.states[0]).toHaveLength(6);
    expect(recording.episodes[0]!.name).toBe('0 · Pick the cube and place it in the bin.');
    expect(recording.source).toBe('LeRobot v2.1: state observation.state, action action; 1 camera, one video per episode');
    expect(recording.fps).toBe(30);
  });

  it('opens in Data and ranks the episode that freezes first', async () => {
    const index = await openDataset(ROOT);
    expect(index.info.codebaseVersion).toBe('lerobot-v2');
    expect(index.episodes).toHaveLength(3);
    const quality = await anyDatasetQuality(ROOT);
    expect(quality.episodes[0]!.episode).toBe(2);
    expect(quality.sentence).toMatch(/LeRobot v2 episodes/);
  });
});

describe('LeRobot v2.1 videos', () => {
  it('finds each camera’s mp4 for an episode at the video_path template', async () => {
    const { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { lerobotV2Videos } = await import('../src/main/data/lerobot-v2.ts');
    const root = path.join(mkdtempSync(path.join(tmpdir(), 'kepler-v21-videos-')), 'ds');
    cpSync(ROOT, root, { recursive: true });
    const info = JSON.parse(readFileSync(path.join(root, 'meta', 'info.json'), 'utf8')) as { features: Record<string, unknown> };
    info.features['observation.images.wrist'] = { dtype: 'video', shape: [480, 640, 3] };
    info.features['observation.images.top'] = { dtype: 'video', shape: [480, 640, 3] };
    writeFileSync(path.join(root, 'meta', 'info.json'), JSON.stringify(info));
    for (const key of ['observation.images.top', 'observation.images.wrist']) {
      mkdirSync(path.join(root, 'videos', 'chunk-000', key), { recursive: true });
      writeFileSync(path.join(root, 'videos', 'chunk-000', key, 'episode_000001.mp4'), 'x');
    }
    const videos = await lerobotV2Videos(root, 1);
    expect(videos.map((video) => video.key)).toEqual(['observation.images.front', 'observation.images.top', 'observation.images.wrist']);
    expect((await lerobotV2Videos(ROOT, 2)).map((video) => video.key)).toEqual(['observation.images.front']);
    expect(videos[1]!.file).toBe(path.join(root, 'videos', 'chunk-000', 'observation.images.top', 'episode_000001.mp4'));
    expect((await lerobotV2Videos(root, 0)).map((video) => video.key)).toEqual(['observation.images.front']);
    expect((await readLerobotV2(root)).source).toMatch(/3 cameras, one video per episode/);
  });
});
