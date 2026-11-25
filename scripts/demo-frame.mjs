#!/usr/bin/env node
/**
 * Measures the frame decode in a hidden window: how long one state's picture takes, and what
 * the machine was doing when it was taken.
 *
 * The video is a two second fixture in the repository, so the number is comparable between
 * runs and between machines. Nothing here touches the network and no window is shown.
 */
import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

const at = process.argv.indexOf('--video');
const video = path.resolve(at === -1 ? path.join(root, 'fixtures/video/frame-lab.mp4') : process.argv[at + 1] ?? '');
await access(video).catch(() => {
  console.error(`demo-frame: ${video} does not exist. Run node scripts/make-fixture-video.mjs to make the fixture.`);
  process.exit(1);
});

const clean = await mkdtemp(path.join(tmpdir(), 'kepler-frame-'));
const report = path.join(clean, 'frame.json');

try {
  const launched = await run(
    process.execPath,
    [path.join(root, 'node_modules/electron/cli.js'), path.join(root, 'out/main/index.js')],
    {
      cwd: root,
      env: {
        ...process.env,
        KEPLER_FRAME: '1',
        KEPLER_FRAME_VIDEO: video,
        KEPLER_FRAME_OUT: report,
        KEPLER_PROFILE: path.join(clean, 'profile'),
        KEPLER_HIDDEN: '1',
        ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
      },
      timeout: 180_000,
    },
  );
  for (const line of String(launched.stdout ?? '').split('\n')) {
    if (line.startsWith('kepler-')) console.log(line);
  }

  const result = JSON.parse(await readFile(report, 'utf8'));
  const decoded = result.frames.filter((mark) => mark.ms !== null);
  const slowest = decoded.reduce((worst, mark) => (mark.ms > (worst?.ms ?? 0) ? mark : worst), null);
  const ok = decoded.length === result.frames.length && result.repeatMs !== null;
  console.log(`demo-frame: ${decoded.length} of ${result.frames.length} frames decoded`);
  console.log(`demo-frame: slowest ${slowest === null ? 'GAP' : `${slowest.ms} ms at ${slowest.at}s, ${slowest.bytes} bytes`}`);
  console.log(`demo-frame: verdict  ${ok ? 'ok' : 'not ok'}`);
  process.exitCode = ok ? 0 : 1;
} finally {
  await rm(clean, { recursive: true, force: true }).catch(() => undefined);
}
