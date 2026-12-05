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
    const { mkdtempSync } = await import('node:fs');
    const { open } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { McapWriter } = await import('@mcap/core');
    const { FileHandleWritable } = await import('@mcap/nodejs');
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'kepler-no-camera-')), 'joints.mcap');
    const handle = await open(file, 'w');
    const writer = new McapWriter({ writable: new FileHandleWritable(handle) });
    await writer.start({ profile: '', library: 'test' });
    const channel = await writer.registerChannel({ topic: '/joint_states', schemaId: 0, messageEncoding: 'json', metadata: new Map() });
    for (let i = 0; i < 5; i += 1) await writer.addMessage({ channelId: channel, sequence: i, logTime: BigInt(i * 1e8), publishTime: BigInt(i * 1e8), data: new TextEncoder().encode(JSON.stringify({ position: [i] })) });
    await writer.end();
    await handle.close();
    expect(await mcapCameras(file)).toEqual([]);
    expect(await mcapFrameAt(file, 1)).toBeNull();
  });

  it('shows the example takes’ camera, drawn from their own joint angles', async () => {
    const takes = path.join(__dirname, '..', 'examples', 'datasets', 'ros2-arm-takes');
    expect(await mcapCameras(path.join(takes, 'take-06.mcap'))).toEqual(['/camera/image_raw/compressed']);
    /** take-06 sits still for its first 3.7 s, so its first frames are the same picture. */
    const a = (await mcapFrameAt(path.join(takes, 'take-06.mcap'), 0.5))!;
    const b = (await mcapFrameAt(path.join(takes, 'take-06.mcap'), 2.5))!;
    expect(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))).toBe(true);
    const moving = (await mcapFrameAt(path.join(takes, 'take-01.mcap'), 4))!;
    expect(Buffer.from(moving.bytes).equals(Buffer.from((await mcapFrameAt(path.join(takes, 'take-01.mcap'), 0))!.bytes))).toBe(false);
  });
});

describe('a bag the recorder never closed', () => {
  it('keeps its place, empty and named, and the folder still opens', async () => {
    const { copyFileSync, mkdtempSync, readFileSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { mcapQuality, mcapDatasetIndex } = await import('../src/main/data/mcap.ts');
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-mcap-broken-'));
    const takes = path.join(__dirname, '..', 'fixtures', 'mcap', 'arm-takes');
    copyFileSync(path.join(takes, 'take-01.mcap'), path.join(root, 'a-take.mcap'));
    const whole = readFileSync(path.join(takes, 'take-02.mcap'));
    /** Cut before the summary: what a crashed recorder leaves behind. */
    writeFileSync(path.join(root, 'b-crashed.mcap'), whole.subarray(0, Math.floor(whole.length * 0.6)));
    copyFileSync(path.join(takes, 'take-03.mcap'), path.join(root, 'c-take.mcap'));
    const index = await mcapDatasetIndex(root);
    expect(index.episodes.map((episode) => [episode.tasks[0], episode.length])).toEqual([['a-take', 150], ['b-crashed', 0], ['c-take', 150]]);
    const quality = await mcapQuality(root);
    expect(quality.episodes).toHaveLength(2);
    expect(quality.sentence).toMatch(/1 could not be read \(b-crashed\.mcap\).*mcap recover/);
  });
});
