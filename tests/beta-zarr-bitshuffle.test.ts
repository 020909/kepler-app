/**
 * Beta hardening (5 Dec 2026): Diffusion Policy's own pusht_cchi_v7_replay.zarr would not open:
 * its arrays are Blosc lz4 with BITSHUFFLE. The fixture is written by real numcodecs
 * (scripts/fixtures/make-zarr-bitshuffle-fixture.py) with chunk lengths that are and are not whole
 * groups of eight elements, float32, float64 and uint8.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readArray, readZarrDataset } from '../src/main/data/zarr.ts';

const FIX = path.resolve('fixtures/zarr-bitshuffle');
const expected = JSON.parse(readFileSync(path.join(FIX, 'expected.json'), 'utf8')) as {
  episode_ends: number[];
  action: number[][];
  state: number[][];
  img_first: number[];
  img_last: number[];
};
const store = {
  keys: async () => [],
  get: async (key: string) => {
    try {
      return new Uint8Array(readFileSync(path.join(FIX, 'pusht.zarr', ...key.split('/'))));
    } catch {
      return null;
    }
  },
  close: async () => undefined,
};
const meta = (name: string) => JSON.parse(readFileSync(path.join(FIX, 'pusht.zarr', 'data', name, '.zarray'), 'utf8'));
const f32 = (rows: number[][]) => rows.map((row) => row.map((value) => Math.fround(value)));

describe('Blosc bit shuffle (beta)', () => {
  it('reads float32 in whole groups of eight and with a leftover, exactly', async () => {
    expect(await readArray(store, 'data/action', meta('action'))).toEqual(f32(expected.action));
    expect(await readArray(store, 'data/state', meta('state'))).toEqual(f32(expected.state));
  });

  it('reads float64 (eight-byte elements) exactly', async () => {
    expect(await readArray(store, 'data/wide', meta('wide'))).toEqual(f32(expected.state));
  });

  it('reads uint8 camera frames exactly', async () => {
    const { blosc } = await import('../src/main/data/zarr.ts');
    const chunk = (index: number) => blosc(new Uint8Array(readFileSync(path.join(FIX, 'pusht.zarr', 'data', 'img', `${index}.0.0.0`))));
    const frame = 8 * 8 * 3;
    expect([...chunk(0).subarray(0, frame)]).toEqual(expected.img_first);
    // 77 frames in chunks of five: frame 76 is the second of the last chunk.
    expect([...chunk(15).subarray(frame, 2 * frame)]).toEqual(expected.img_last);
  });

  it("opens the replay buffer as Diffusion Policy writes it", async () => {
    const recording = await readZarrDataset(path.join(FIX, 'pusht.zarr'));
    expect(recording.episodes.map((episode) => episode.states.length)).toEqual([30, 47]);
  });

  it('turns float32 frames (0..255 or 0..1) into pixels', async () => {
    const { toPixels } = await import('../src/main/data/zarr.ts');
    const floats = (values: number[]) => new Uint8Array(new Float32Array(values).buffer);
    expect([...toPixels(floats([0, 127.6, 255, 300]), '<f4')]).toEqual([0, 128, 255, 255]);
    expect([...toPixels(floats([0, 0.5, 1]), '<f4')]).toEqual([0, 128, 255]);
    expect(toPixels(new Uint8Array([1, 2, 3]), '|u1')).toEqual(new Uint8Array([1, 2, 3]));
  });
});

describe('a folder no reader takes (beta)', () => {
  it('names every format, and the dataset one level down', async () => {
    const { notADatasetSentence } = await import('../src/main/data/not-a-dataset.ts');
    const { mkdtempSync, mkdirSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const empty = mkdtempSync(path.join(tmpdir(), 'kepler-none-'));
    expect(await notADatasetSentence(empty)).toMatch(/LeRobot, ROS 2 bags \(MCAP\), HDF5, RLDS or Zarr/);
    expect(await notADatasetSentence(empty)).not.toContain('meta/info.json');
    const parent = mkdtempSync(path.join(tmpdir(), 'kepler-parent-'));
    mkdirSync(path.join(parent, 'notes'));
    const { cpSync } = await import('node:fs');
    cpSync(path.join(FIX, 'pusht.zarr'), path.join(parent, 'pusht.zarr'), { recursive: true });
    expect(await notADatasetSentence(parent)).toContain('pusht.zarr inside it does');
  });
});
