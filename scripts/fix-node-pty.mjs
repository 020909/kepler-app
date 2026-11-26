#!/usr/bin/env node
/**
 * node-pty's macOS prebuild contains a `spawn-helper` binary that must be executable.
 * pnpm extracts the package without that mode bit, and `posix_spawnp` then fails with
 * `Error: posix_spawnp failed` the first time a terminal starts — a failure that only
 * appears when somebody presses Enter in the glue pane, never at install time.
 *
 * The permissions are restored here rather than by hand in `node_modules`, because a
 * fresh clone and CI both run `pnpm install` and neither inherits a manual chmod. A
 * missing prebuild is not an error: a build-from-source install has `build/Release`
 * instead, and node-pty loads whichever exists.
 */
import { chmod, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const packageRoot = path.resolve('node_modules/node-pty');

async function executable(file) {
  try {
    const info = await stat(file);
    if (!info.isFile()) return;
    await chmod(file, 0o755);
  } catch {
    // A platform whose prebuild has no helper, or an install that built from source.
  }
}

async function prebuilds() {
  let entries;
  try {
    entries = await readdir(path.join(packageRoot, 'prebuilds'), { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) await executable(path.join(packageRoot, 'prebuilds', entry.name, 'spawn-helper'));
  }
}

await executable(path.join(packageRoot, 'build/Release/spawn-helper'));
await prebuilds();
