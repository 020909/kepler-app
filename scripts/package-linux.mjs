#!/usr/bin/env node
/**
 * Package Kepler for Linux (x64): an unpacked app in `dist/linux-unpacked`, which electron-builder
 * then turns into an AppImage and a .deb with `--prepackaged` (see `.github/workflows/linux.yml`).
 *
 * Linux only, and built on Linux: the native modules (node-pty has no Linux prebuild) and the Rust
 * sidecar are compiled on the machine that runs this, so the bundle carries Linux binaries. Nothing is
 * signed. Run after `pnpm build` and `pnpm stats:build`.
 */
import { execFile } from 'node:child_process';
import { chmod, cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { copyRuntimeClosure, exists } from './package-runtime.mjs';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'dist', 'linux-unpacked');

if (process.platform !== 'linux') {
  console.error('package-linux: this builds Linux binaries and has to run on Linux');
  process.exit(1);
}
if (!(await exists(path.join(root, 'out/main/index.js')))) {
  console.error('package-linux: out/ is not built. Run `pnpm build` first.');
  process.exit(1);
}
const sidecar = path.join(root, 'sidecar/target/release/kepler-stats');
if (!(await exists(sidecar))) {
  console.error('package-linux: the stats sidecar is not built. Run `pnpm stats:build` first.');
  process.exit(1);
}
const electronDist = path.join(root, 'node_modules/electron/dist');
if (!(await exists(path.join(electronDist, 'electron')))) {
  console.error('package-linux: node_modules/electron/dist/electron is missing; run `node node_modules/electron/install.js`.');
  process.exit(1);
}

await rm(out, { recursive: true, force: true });
await cp(electronDist, out, { recursive: true, verbatimSymlinks: true });
// electron-builder's --prepackaged takes the folder as it is, so the binary already has its name.
await rename(path.join(out, 'electron'), path.join(out, 'kepler'));
await rm(path.join(out, 'resources', 'default_app.asar'), { force: true });

const resources = path.join(out, 'resources', 'app');
await mkdir(resources, { recursive: true });
await cp(path.join(root, 'out'), path.join(resources, 'out'), { recursive: true });
await mkdir(path.join(resources, 'out/sidecar'), { recursive: true });
await cp(sidecar, path.join(resources, 'out/sidecar/kepler-stats'));
await chmod(path.join(resources, 'out/sidecar/kepler-stats'), 0o755);
// Compiled bytecode records the path of the machine that compiled it, so it stays behind.
await cp(path.join(root, 'sim'), path.join(resources, 'sim'), { recursive: true, filter: (source) => path.basename(source) !== '__pycache__' });
await cp(path.join(root, 'examples'), path.join(resources, 'examples'), { recursive: true });
await cp(path.join(root, 'bin'), path.join(resources, 'bin'), { recursive: true });
const count = await copyRuntimeClosure(path.join(root, 'node_modules'), path.join(resources, 'node_modules'));
console.log(`package-linux: ${count} runtime packages`);

const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const version = process.env['KEPLER_VERSION'] ?? manifest.version ?? '0.0.0';
const commit = await run('git', ['rev-parse', '--short=9', 'HEAD'], { cwd: root }).then((r) => r.stdout.trim()).catch(() => 'unknown');
const dirty = await run('git', ['status', '--porcelain'], { cwd: root }).then((r) => r.stdout.trim() !== '').catch(() => false);
const builtAt = new Date().toISOString();
await writeFile(path.join(resources, 'package.json'), `${JSON.stringify({ name: 'kepler', productName: 'Kepler', version, main: 'out/main/index.js' }, null, 2)}\n`);
await writeFile(path.join(resources, 'build-info.json'), `${JSON.stringify({ version, commit, builtAt, dirty }, null, 2)}\n`);

console.log(`package-linux: ${path.relative(root, out)} · version ${version} · commit ${commit}${dirty ? ' (uncommitted changes)' : ''} · built ${builtAt}`);
