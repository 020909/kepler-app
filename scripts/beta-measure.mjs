#!/usr/bin/env node
/**
 * Beta hardening: open one dataset folder the way Data does and say how long each step took and how
 * much memory the process peaked at. One folder per process, so one dataset's memory never hides in
 * another's.
 *
 *   node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
 *     --disable-warning=ExperimentalWarning scripts/beta-measure.mjs <folder>
 *
 * Prints one JSON line: format, episodes, and per step { ms, ok, note }, plus peakRssMb.
 */
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? '');
let peak = process.memoryUsage().rss;
const sampler = setInterval(() => {
  peak = Math.max(peak, process.memoryUsage().rss);
}, 10);

const { openDataset } = await import('../src/main/ipc/helpers.ts');
const { anyDatasetQuality, anyEpisodeSignals } = await import('../src/main/data/any.ts');
const { isZarrDataset, zarrFrameAt } = await import('../src/main/data/zarr.ts');
const { isHdf5Dataset, hdf5FrameAt } = await import('../src/main/data/hdf5.ts');
const { isRldsDataset, rldsFrameAt } = await import('../src/main/data/rlds.ts');
const { isMcapRecording, mcapFiles, mcapFrameAt } = await import('../src/main/data/mcap.ts');
const { lerobotV3Videos } = await import('../src/main/data/lerobot-v3-videos.ts');
const { isLerobotV2, lerobotV2Videos } = await import('../src/main/data/lerobot-v2.ts');

const steps = {};
async function step(name, run) {
  const started = performance.now();
  try {
    const note = await run();
    steps[name] = { ms: Math.round(performance.now() - started), ok: true, note };
  } catch (error) {
    steps[name] = { ms: Math.round(performance.now() - started), ok: false, note: String(error?.message ?? error).slice(0, 300) };
  }
}

let format = 'unknown';
let episodes = null;
await step('open', async () => {
  const index = await openDataset(root);
  format = index.info.codebaseVersion;
  episodes = index.episodes.length;
  return `${episodes} episodes, ${index.info.fps} fps`;
});
await step('quality', async () => {
  const quality = await anyDatasetQuality(root);
  return `${quality.episodes.length} ranked`;
});
await step('plot', async () => {
  const read = await anyEpisodeSignals(root);
  const first = read.signals[0];
  return first === undefined ? 'no signals' : `${read.signals.length} episodes; ep0 ${first.timestamps.length} frames`;
});
await step('camera', async () => {
  if (await isLerobotV2(root)) return `${(await lerobotV2Videos(root, 0)).length} videos`;
  const v3 = await lerobotV3Videos(root, 0);
  if (v3.length > 0) return `${v3.length} video spans`;
  if ((await isZarrDataset(root)) || (await isHdf5Dataset(root))) {
    const read = (await isZarrDataset(root)) ? zarrFrameAt : hdf5FrameAt;
    const frame = await read(root, 0, 1);
    return frame === null ? 'no camera' : `${frame.topic} ${frame.png.length} B png`;
  }
  if (await isRldsDataset(root)) {
    const frame = await rldsFrameAt(root, 0, 1);
    return frame === null ? 'no camera' : `${frame.topic} ${frame.bytes.length} B ${frame.mime}`;
  }
  if (await isMcapRecording(root)) {
    const files = await mcapFiles(root);
    const frame = files[0] === undefined ? null : await mcapFrameAt(files[0], 1);
    return frame === null ? 'no camera' : `${frame.topic} ${frame.bytes.length} B ${frame.mime}`;
  }
  return 'no camera reader';
});

clearInterval(sampler);
peak = Math.max(peak, process.memoryUsage().rss);
console.log(JSON.stringify({ root: path.basename(root), format, episodes, steps, peakRssMb: Math.round(peak / 1e6) }));
