/**
 * K31: Zarr datasets, read against files the real zarr 2.18 and numcodecs 0.15 wrote
 * (scripts/fixtures/make-zarr-fixtures.py): Diffusion Policy's ReplayBuffer in a folder with zarr's
 * default Blosc-lz4 and byte shuffle, UMI's layout in a ZipStore, the codecs Kepler reads, and the
 * ones it refuses by name. Every number is compared with what numpy wrote.
 */
import { mkdtempSync, copyFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { recordingIndex, recordingQuality } from '../src/main/data/recordings.ts';
import { isZarrDataset, lz4Block, readZarrDataset } from '../src/main/data/zarr.ts';
import { openDataset } from '../src/main/ipc/helpers.ts';

const FIX = path.join(__dirname, '..', 'fixtures', 'zarr');
const expected = JSON.parse(readFileSync(path.join(FIX, 'expected.json'), 'utf8')) as { episode_ends: number[]; state: number[][]; int16: number[][] };

describe('Zarr datasets', () => {
  it("reads Diffusion Policy's replay buffer: episodes from meta/episode_ends, state and action exact", async () => {
    const root = path.join(FIX, 'pusht.zarr');
    expect(await isZarrDataset(root)).toBe(true);
    const recording = await readZarrDataset(root);
    expect(recording.kind).toBe('zarr');
    expect(recording.episodes.map((episode) => episode.states.length)).toEqual([40, 50, 40]);
    expect(recording.source).toBe('state data/state, action data/action');
    expect(recording.episodes.flatMap((episode) => episode.states)).toEqual(expected.state.map((row) => row.map((value) => Math.fround(value))));
    expect(recording.fps).toBe(10);
    expect(recording.assumedFps).toMatch(/Diffusion Policy's usual 10 Hz/);
    expect(recording.episodes.every((episode) => !episode.motionOnly)).toBe(true);
  });

  it('ranks the episode that freezes halfway as the worst', async () => {
    const quality = recordingQuality(await readZarrDataset(path.join(FIX, 'pusht.zarr')));
    expect(quality.episodes[0]!.episode).toBe(1);
    expect(quality.episodes[0]!.flags.length).toBeGreaterThan(0);
    expect(quality.sentence).toMatch(/Zarr episodes/);
  });

  it("reads UMI's ZipStore, given the zip or the folder holding it, with no action array", async () => {
    for (const root of [path.join(FIX, 'umi.zarr.zip'), (() => {
      const folder = mkdtempSync(path.join(tmpdir(), 'kepler-umi-'));
      copyFileSync(path.join(FIX, 'umi.zarr.zip'), path.join(folder, 'dataset.zarr.zip'));
      return folder;
    })()]) {
      expect(await isZarrDataset(root)).toBe(true);
      const recording = await readZarrDataset(root);
      expect(recording.episodes).toHaveLength(3);
      expect(recording.episodes[0]!.states[0]).toHaveLength(7);
      expect(recording.episodes[0]!.motionOnly).toBe(true);
      expect(recording.source).toBe('state data/robot0_eef_pos + data/robot0_eef_rot_axis_angle + data/robot0_gripper_width');
      expect(recording.fps).toBe(60);
    }
  });

  it('opens in Data like any other dataset', async () => {
    const index = await openDataset(path.join(FIX, 'pusht.zarr'));
    expect(index.info.codebaseVersion).toBe('zarr');
    expect(index.episodes.map((episode) => episode.length)).toEqual([40, 50, 40]);
    expect(recordingIndex(await readZarrDataset(path.join(FIX, 'umi.zarr.zip'))).info.totalFrames).toBe(130);
  });

  it('reads blosc zstd, blosc zlib, blosc lz4 without shuffle, zlib, uncompressed and int16 exactly', async () => {
    const { readArray } = await import('../src/main/data/zarr.ts');
    const store = {
      keys: async () => [],
      get: async (key: string) => {
        try {
          return new Uint8Array(readFileSync(path.join(FIX, 'codecs.zarr', ...key.split('/'))));
        } catch {
          return null;
        }
      },
      close: async () => undefined,
    };
    for (const name of ['blosc_zstd', 'blosc_zlib', 'blosc_lz4_noshuffle', 'zlib', 'none']) {
      const meta = JSON.parse(readFileSync(path.join(FIX, 'codecs.zarr', name, '.zarray'), 'utf8'));
      expect(await readArray(store, name, meta), name).toEqual(expected.state);
    }
    const meta = JSON.parse(readFileSync(path.join(FIX, 'codecs.zarr', 'int16', '.zarray'), 'utf8'));
    expect(await readArray(store, 'int16', meta)).toEqual(expected.int16);
  });

  it('refuses blosclz with bit shuffle by name, and a folder that is not Zarr', async () => {
    await expect(readZarrDataset(path.join(FIX, 'blosclz.zarr'))).rejects.toThrow(/bit shuffle|blosclz/);
    expect(await isZarrDataset(mkdtempSync(path.join(tmpdir(), 'kepler-not-zarr-')))).toBe(false);
  });

  it('decodes an LZ4 block with an overlapping match', () => {
    /** "ab" then a match of 6 at offset 2: abababab. */
    expect(Buffer.from(lz4Block(new Uint8Array([0x22, 0x61, 0x62, 0x02, 0x00]), 8)).toString()).toBe('abababab');
  });
});
