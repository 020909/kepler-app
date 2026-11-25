#!/usr/bin/env node
/**
 * Regenerates the fixture video the frame measurement decodes.
 *
 * The file is committed, because every acceptance in this build runs on a fresh clone. This
 * script exists so it can be rebuilt rather than being an artefact nobody can reproduce, and
 * it needs `ffmpeg` on PATH — a machine tool for making the fixture, never a dependency of the
 * application, which decodes through Chromium and nothing else.
 *
 * The pattern changes every frame, so a thumbnail taken at 0.9 s and one taken at 1.4 s are
 * visibly different pictures rather than the same black square twice.
 */
import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const out = path.resolve(import.meta.dirname, '../fixtures/video/frame-lab.mp4');
await mkdir(path.dirname(out), { recursive: true });

const args = [
  '-y',
  '-f', 'lavfi',
  '-i', 'testsrc2=size=320x240:rate=10',
  '-t', '2',
  '-pix_fmt', 'yuv420p',
  '-c:v', 'libx264',
  '-profile:v', 'baseline',
  '-g', '10',
  '-movflags', '+faststart',
  out,
];

try {
  await run('ffmpeg', args);
  console.log(`make-fixture-video: wrote ${out}`);
} catch (error) {
  console.error(`make-fixture-video: ffmpeg is not available (${String(error)}). Install it, or use the committed file.`);
  process.exitCode = 1;
}
