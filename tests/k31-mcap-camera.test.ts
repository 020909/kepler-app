/**
 * K31: a ROS 2 recording's camera, read from the MCAP as recorded: the frame in force at a time,
 * its topic, and its bytes untouched. The fixture (scripts/make-mcap-camera-fixture.mts) draws a
 * bar as many pixels wide as the frame's number, at 10 frames a second.
 */
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { mcapCameras, mcapFrameAt, readMcapEpisode } from '../src/main/data/mcap.ts';

const FILE = path.join(__dirname, '..', 'fixtures', 'mcap', 'camera', 'take-cam.mcap');

/** Which frame a PNG is: the width of its white bar on the first row. */
function barWidth(png: Uint8Array): number {
  const buffer = Buffer.from(png);
  let at = 8;
  const idat: Buffer[] = [];
  while (at < buffer.length) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString('ascii', at + 4, at + 8);
    if (type === 'IDAT') idat.push(buffer.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  let width = 0;
  while (raw[1 + width] === 255) width += 1;
  return width;
}

describe('a ROS 2 recording’s camera', () => {
  it('lists the compressed camera topic', async () => {
    expect(await mcapCameras(FILE)).toEqual(['/camera/color/image_raw/compressed']);
  });

  it('returns the frame in force at a time, as recorded', async () => {
    const start = (await mcapFrameAt(FILE, 0))!;
    expect(start.mime).toBe('image/png');
    expect(barWidth(start.bytes)).toBe(0);
    const middle = (await mcapFrameAt(FILE, 1.25))!;
    expect(barWidth(middle.bytes)).toBe(12);
    expect(middle.at).toBeCloseTo(1.2, 5);
    const late = (await mcapFrameAt(FILE, 99))!;
    expect(barWidth(late.bytes)).toBe(39);
  });

  it('keeps reading the joints beside it', async () => {
    const episode = await readMcapEpisode(FILE);
    expect(episode.stateTopic).toBe('/joint_states');
    expect(episode.states).toHaveLength(120);
  });

  it('answers nothing for a recording without a camera', async () => {
    expect(await mcapFrameAt(path.join(__dirname, '..', 'fixtures', 'mcap', 'arm-takes', 'take-01.mcap'), 1)).toBeNull();
  });
});
