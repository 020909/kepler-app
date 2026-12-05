/**
 * Beta hardening (5 Dec 2026): NVIDIA's r2b_robotarm bag (Isaac ROS, 1.5 GB) records its cameras as
 * raw sensor_msgs/Image, and Data showed no camera for it. These are the encodings drivers publish.
 */
import { describe, expect, it } from 'vitest';
import { rawImagePixels, rawImagePng } from '../src/main/data/mcap.ts';

const two = { width: 2, height: 1 };

describe('raw ROS 2 images (beta)', () => {
  it('reads rgb8 and bgr8 into RGB, honouring the row step', () => {
    const rgb = rawImagePixels({ ...two, encoding: 'rgb8', step: 8, data: new Uint8Array([10, 20, 30, 40, 50, 60, 0, 0]) });
    expect([...rgb!.pixels]).toEqual([10, 20, 30, 40, 50, 60]);
    const bgr = rawImagePixels({ ...two, encoding: 'bgr8', step: 6, data: new Uint8Array([30, 20, 10, 60, 50, 40]) });
    expect([...bgr!.pixels]).toEqual([10, 20, 30, 40, 50, 60]);
  });

  it('drops alpha from rgba8 / bgra8 and keeps mono8 grey', () => {
    expect([...rawImagePixels({ ...two, encoding: 'bgra8', data: new Uint8Array([3, 2, 1, 255, 6, 5, 4, 255]) })!.pixels]).toEqual([1, 2, 3, 4, 5, 6]);
    const mono = rawImagePixels({ ...two, encoding: 'mono8', data: new Uint8Array([7, 9]) })!;
    expect(mono.channels).toBe(1);
    expect([...mono.pixels]).toEqual([7, 9]);
  });

  it('scales 16-bit depth to its own range, zero staying black', () => {
    const depth = rawImagePixels({ width: 3, height: 1, encoding: '16UC1', data: new Uint8Array([0, 0, 0xe8, 0x03, 0xd0, 0x07]) })!;
    expect([...depth.pixels]).toEqual([0, 0, 255]);
  });

  it('samples a wide frame down and refuses what it cannot read', () => {
    const wide = rawImagePixels({ width: 1920, height: 2, encoding: 'mono8', data: new Uint8Array(1920 * 2) })!;
    expect(wide.width).toBe(960);
    expect(rawImagePixels({ ...two, encoding: 'bayer_rggb8', data: new Uint8Array(2) })).toBeNull();
    expect(rawImagePixels({ ...two, encoding: 'rgb8', data: new Uint8Array(3) })).toBeNull();
    expect([...rawImagePng({ ...two, encoding: 'rgb8', data: new Uint8Array(6) })!.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  });
});
