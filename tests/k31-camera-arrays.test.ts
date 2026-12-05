/**
 * K31: camera frames stored as arrays, shown in Data: robomimic and ALOHA HDF5 (written by real
 * h5py, one gzip-compressed and one chunked per frame) and a Diffusion Policy Zarr (real zarr),
 * each frame encoded to PNG on request. Frame f has its first f pixels of row 0 white.
 */
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { hdf5FrameAt } from '../src/main/data/hdf5.ts';
import { encodePng } from '../src/main/data/png.ts';
import { zarrFrameAt } from '../src/main/data/zarr.ts';

const FIX = path.join(__dirname, '..', 'fixtures', 'camera-arrays');

/** The PNG's pixels back, and how many leading pixels of row 0 are white. */
function decode(png: Uint8Array): { width: number; height: number; channels: number; white: number } {
  const buffer = Buffer.from(png);
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const channels = buffer[25] === 2 ? 3 : buffer[25] === 6 ? 4 : 1;
  const idat: Buffer[] = [];
  let at = 8;
  while (at < buffer.length) {
    const length = buffer.readUInt32BE(at);
    if (buffer.toString('ascii', at + 4, at + 8) === 'IDAT') idat.push(buffer.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  let white = 0;
  while (white < width && raw[1 + white * channels] === 255) white += 1;
  return { width, height, channels, white };
}

describe('camera frames from arrays', () => {
  it('encodes a PNG that decodes to the same pixels', () => {
    const pixels = new Uint8Array(4 * 3 * 3).map((_, i) => (i * 7) % 256);
    const png = encodePng(4, 3, 3, pixels);
    expect(decode(png)).toEqual({ width: 4, height: 3, channels: 3, white: 0 });
  });

  it('reads robomimic demos: the frame at a time, both cameras listed, the second demo found', async () => {
    const frame = (await hdf5FrameAt(path.join(FIX, 'robomimic.hdf5'), 1, 0.5))!;
    expect(frame.cameras).toEqual(['obs/agentview_image', 'obs/robot0_eye_in_hand_image']);
    expect(frame.topic).toBe('obs/agentview_image');
    expect(frame.at).toBe(0.5);
    expect(decode(frame.png)).toEqual({ width: 32, height: 32, channels: 3, white: 10 });
    const last = (await hdf5FrameAt(path.join(FIX, 'robomimic.hdf5'), 0, 99))!;
    expect(decode(last.png).white).toBe(19);
    const wrist = (await hdf5FrameAt(path.join(FIX, 'robomimic.hdf5'), 0, 0.25, 'obs/robot0_eye_in_hand_image'))!;
    expect(wrist.topic).toBe('obs/robot0_eye_in_hand_image');
  });

  it('reads an ALOHA episode folder at its usual 50 Hz', async () => {
    const frame = (await hdf5FrameAt(path.join(FIX, 'aloha'), 0, 0.5))!;
    expect(frame.topic).toBe('observations/images/cam_high');
    expect(decode(frame.png)).toEqual({ width: 32, height: 24, channels: 3, white: 25 });
  });

  it("reads a Zarr image array within the episode's own frames", async () => {
    const first = (await zarrFrameAt(path.join(FIX, 'pusht.zarr'), 0, 0.3))!;
    expect(first.topic).toBe('data/img');
    expect(decode(first.png).white).toBe(3);
    /** Episode 1 starts at frame 10; 0.5 s at 10 Hz is its fifth frame, frame 15 overall. */
    const second = (await zarrFrameAt(path.join(FIX, 'pusht.zarr'), 1, 0.5))!;
    expect(decode(second.png).white).toBe(15);
    expect((await zarrFrameAt(path.join(FIX, 'pusht.zarr'), 1, 99))!.at).toBe(1.9);
  });

  it('answers nothing for a dataset without cameras', async () => {
    expect(await zarrFrameAt(path.join(__dirname, '..', 'fixtures', 'zarr', 'umi.zarr.zip'), 0, 0)).toBeNull();
  });
});

describe('an HDF5 folder with a file that will not open', () => {
  it('reads the rest, names the broken one, and finds frames by the same episode numbers', async () => {
    const { copyFileSync, mkdtempSync, readFileSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { readHdf5Dataset } = await import('../src/main/data/hdf5.ts');
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-h5-broken-'));
    const whole = readFileSync(path.join(FIX, 'aloha', 'episode_0.hdf5'));
    writeFileSync(path.join(root, 'episode_0.hdf5'), whole.subarray(0, 2048));
    copyFileSync(path.join(FIX, 'aloha', 'episode_0.hdf5'), path.join(root, 'episode_1.hdf5'));
    const recording = await readHdf5Dataset(root);
    expect(recording.episodes).toHaveLength(1);
    expect(recording.source).toMatch(/1 file could not be opened \(episode_0\.hdf5\)/);
    expect((await hdf5FrameAt(root, 0, 0.5))!.topic).toBe('observations/images/cam_high');
    expect(await hdf5FrameAt(root, 1, 0)).toBeNull();
  });
});
