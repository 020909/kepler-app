/**
 * K31: Zarr format 3, zarr-python 3's default, read against files the real zarr 3.1 wrote
 * (scripts/fixtures/make-zarr3-fixtures.py): zarr.json metadata, c/0/0 chunk keys, the bytes + zstd
 * default chain and a Blosc lz4 chain, joints and a camera array.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isZarrDataset, readZarrArray, readZarrDataset, zarrFrameAt } from '../src/main/data/zarr.ts';
import { recordingQuality } from '../src/main/data/recordings.ts';

const ROOT = path.join(__dirname, '..', 'fixtures', 'zarr3', 'pusht3.zarr');
const expected = JSON.parse(readFileSync(path.join(__dirname, '..', 'fixtures', 'zarr3', 'expected.json'), 'utf8')) as { state: number[][]; ends: number[] };

describe('Zarr format 3', () => {
  it('opens as a dataset: episodes from meta/episode_ends, state exact through zstd', async () => {
    expect(await isZarrDataset(ROOT)).toBe(true);
    const recording = await readZarrDataset(ROOT);
    expect(recording.episodes.map((episode) => episode.states.length)).toEqual([25, 35]);
    expect(recording.source).toBe('state data/state, action data/action');
    expect(recording.episodes.flatMap((episode) => episode.states)).toEqual(expected.state.map((row) => row.map((value) => Math.fround(value))));
  });

  it('ranks the episode that freezes', async () => {
    const quality = recordingQuality(await readZarrDataset(ROOT));
    expect(quality.episodes[0]!.episode).toBe(1);
  });

  it('reads a Blosc lz4 chain exactly', async () => {
    expect(await readZarrArray(ROOT, 'data/state_blosc')).toEqual(expected.state);
    expect((await readZarrArray(ROOT, 'meta/episode_ends')).map((row) => row[0])).toEqual(expected.ends);
  });

  it('shows a camera frame from a format 3 image array', async () => {
    const frame = (await zarrFrameAt(ROOT, 1, 0.5))!;
    expect(frame.topic).toBe('data/img');
    expect(frame.at).toBe(0.5);
  });
});
