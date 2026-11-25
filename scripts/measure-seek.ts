#!/usr/bin/env node
/**
 * The step's acceptance, measured: seek anywhere in a recording and land on the
 * exact frame, without reading the file from the front.
 *
 * Run it against a real capture:
 *   ~/.capy/work/kepler-mutex.sh seek node scripts/measure-seek.ts ~/.capy/work/kepler-datasets/pusht-file-000.mp4
 *
 * It reports what the open cost, what one seek costs at the median and the tail,
 * and how much of the file was read to do it. It exits non zero when the tail of
 * the seek distribution passes the budget.
 */
import { readFileSync } from 'node:fs';
import { openMp4, seek, videoTrack } from '../src/main/mp4/index.ts';

const BUDGET_MS = 60;
const SEEKS = 1000;
const WINDOW_S = 50;

const path = process.argv[2] ?? `${process.env.HOME}/.capy/work/kepler-datasets/pusht-file-000.mp4`;

function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * q))] ?? 0;
}

async function main(): Promise<void> {
  const fileSize = readFileSync(path).length;
  const mp4 = await openMp4(path);
  const track = videoTrack(mp4.movie);
  if (track === null) {
    throw new Error(`${path}: no track`);
  }

  const facts = {
    file: path,
    fileBytes: fileSize,
    headerBytes: mp4.headerBytes,
    headerShare: +(mp4.headerBytes / fileSize).toFixed(4),
    moovAt: mp4.moov.start,
    moovBytes: mp4.moov.size,
    moovAfterMedia: mp4.moov.start > 0 && mp4.reader.size === fileSize,
    openMs: +mp4.openMs.toFixed(2),
    trackId: track.trackId,
    frames: track.count,
    keyframes: track.keyframes,
    seconds: +track.duration.toFixed(3),
    size: `${track.width}x${track.height}`,
  };

  // Frame exactness: every frame's own timestamp must resolve back to that frame,
  // and a time inside a frame's interval must resolve to the same one.
  let exact = 0;
  const mismatches: string[] = [];
  for (let index = 0; index < track.count; index += 1) {
    const sample = track.sample(index);
    const at = track.frameAt(sample.pts);
    const inside = track.frameAt(sample.pts + sample.duration / 2);
    if (at === index && inside === index) {
      exact += 1;
    } else if (mismatches.length < 5) {
      mismatches.push(`frame ${index} pts ${sample.pts.toFixed(4)} -> ${at} / ${inside}`);
    }
  }

  // The seeks, inside a fifty second window and across the whole recording, each
  // with a real read at the address the table produced.
  const windowStart = Math.max(0, (track.duration - WINDOW_S) / 2);
  const durations: number[] = [];
  const whole: number[] = [];
  for (let n = 0; n < SEEKS; n += 1) {
    const withinWindow = windowStart + Math.random() * WINDOW_S;
    const anywhere = Math.random() * track.duration;
    const short = await seek(mp4, withinWindow, { read: true });
    if (short === null) throw new Error('a seek inside the recording found nothing');
    durations.push(short.lookupMs);
    if (n % 2 === 0) {
      const long = await seek(mp4, anywhere, { read: true });
      if (long === null) throw new Error('a seek anywhere in the recording found nothing');
      whole.push(long.lookupMs);
    }
  }

  const sorted = [...durations].sort((a, b) => a - b);
  const sortedWhole = [...whole].sort((a, b) => a - b);

  // The keyframe rule, on one concrete frame: the frame on screen at a time and
  // the sync sample a decoder must start from are both named, and the keyframe is
  // never after the frame.
  const probeTime = windowStart + WINDOW_S / 2;
  const probe = await seek(mp4, probeTime, { read: true });
  const afterFrame = probe === null ? null : track.frameAt(probeTime + 1);
  const rule = probe === null
    ? null
    : {
        time: +probeTime.toFixed(3),
        frame: probe.frame.index,
        framePts: +probe.frame.pts.toFixed(4),
        keyframe: probe.keyframe.index,
        keyframePts: +probe.keyframe.pts.toFixed(4),
        keyframeIsSync: probe.keyframe.keyframe,
        readBytes: probe.keyframe.size,
        frameAfterOneSecond: afterFrame,
      };

  const result = {
    facts,
    exactness: { frames: track.count, exact, mismatches },
    seek: {
      budgetMs: BUDGET_MS,
      windowSeconds: WINDOW_S,
      count: sorted.length,
      p50: +quantile(sorted, 0.5).toFixed(3),
      p95: +quantile(sorted, 0.95).toFixed(3),
      p99: +quantile(sorted, 0.99).toFixed(3),
      max: +(sorted[sorted.length - 1] ?? 0).toFixed(3),
      wholeFile: {
        count: sortedWhole.length,
        p50: +quantile(sortedWhole, 0.5).toFixed(3),
        p95: +quantile(sortedWhole, 0.95).toFixed(3),
        max: +(sortedWhole[sortedWhole.length - 1] ?? 0).toFixed(3),
      },
    },
    bytesRead: { open: mp4.headerBytes, seeks: mp4.reader.bytesRead - mp4.headerBytes, file: fileSize },
    rule,
  };

  await mp4.close();
  console.log(`KEPLER_SEEK=${JSON.stringify(result)}`);

  const failed =
    quantile(sorted, 0.95) > BUDGET_MS ||
    exact !== track.count ||
    probe === null ||
    probe.keyframe.keyframe !== true;
  if (failed) {
    console.error('measure-seek: outside the acceptance');
    process.exitCode = 1;
  }
}

await main();
