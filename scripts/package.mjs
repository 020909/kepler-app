#!/usr/bin/env node
/**
 * Package an unsigned Kepler.app and an unsigned dmg, with no build service and no
 * certificate.
 *
 * macOS only, on purpose: this is the install path Aly will use, and pretending it works
 * elsewhere would be a claim nobody has tested. Nothing downloads anything, nothing signs
 * anything, and the output is `dist/Kepler.app` plus `dist/Kepler.dmg`.
 *
 * The runtime dependencies ship inside the bundle, because a lab machine has no pnpm and
 * no node_modules: the point of a dmg is that it opens on a computer that has never seen
 * this repository.
 */
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dist = path.join(root, 'dist');
const appPath = path.join(dist, 'Kepler.app');
const dmgPath = path.join(dist, 'Kepler.dmg');

/**
 * What stays out of the bundle. `.pnpm` does **not**, and that was the first thing this
 * check caught: pnpm installs into `.pnpm` and links every package name to it, so a
 * bundle without `.pnpm` ships symlinks pointing at nothing, and the application hangs on
 * its first native require with a dialog nobody watching a check can see.
 */
const SKIP = new Set(['electron', '.cache', '.vite']);

async function exists(target) {
  return stat(target).then(
    () => true,
    () => false,
  );
}

async function copyRuntimeModules(from, to) {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    await cp(path.join(from, entry.name), path.join(to, entry.name), {
      recursive: true,
      verbatimSymlinks: true,
    });
  }
}

async function main() {
  if (process.platform !== 'darwin') {
    console.error('package: the dmg is a macOS artefact and this is not macOS');
    process.exit(1);
  }

  if (!(await exists(path.join(root, 'out/main/index.js')))) {
    console.error('package: out/ is not built. Run `pnpm build` first.');
    process.exit(1);
  }

  /**
   * The Electron runtime, which a fresh checkout does not have.
   *
   * `electron` fetches its binary on the first `require`, not from a postinstall hook, so a tree
   * that has only ever been installed has no `dist/` — and packaging it refused for a reason that
   * reads like a broken repository rather than a download that has not happened. Resolving the
   * module is the download: `electron`'s own entry point calls `install.js` when `dist/` is absent.
   */
  const electronApp = path.join(root, 'node_modules/electron/dist/Electron.app');
  if (!(await exists(electronApp))) {
    console.log('package: the Electron runtime is not on disk, fetching it');
    try {
      createRequire(path.join(root, 'package.json'))('electron');
    } catch (error) {
      console.error(`package: the Electron runtime could not be fetched: ${String(error?.message ?? error)}`);
      console.error('package: run `node node_modules/electron/install.js` and package again');
      process.exit(1);
    }
  }
  if (!(await exists(electronApp))) {
    console.error('package: node_modules/electron/dist/Electron.app is still missing after the download');
    process.exit(1);
  }

  await rm(appPath, { recursive: true, force: true });
  await mkdir(dist, { recursive: true });
  await cp(electronApp, appPath, { recursive: true, verbatimSymlinks: true });

  const executable = path.join(appPath, 'Contents/MacOS/Electron');
  await cp(executable, path.join(appPath, 'Contents/MacOS/Kepler'));
  await rm(executable);
  /** The dock and the dmg carry the mark, not Electron's default icon. */
  await cp(path.join(root, 'build/icon.icns'), path.join(appPath, 'Contents/Resources/Kepler.icns'));

  /**
   * The three values a person is told when they ask what this build is: the version, the commit it
   * was made from and when it was made. They are read once, here, and written into the bundle so the
   * About panel, `--version` and the release check can only ever agree. The version comes from
   * `package.json` unless `KEPLER_VERSION` overrides it, and the commit is `unknown` rather than a
   * guess when this is not a git checkout.
   */
  const versionFile = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const version = process.env['KEPLER_VERSION'] ?? versionFile.version ?? '0.0.0';
  const commit = await run('git', ['rev-parse', '--short=9', 'HEAD'], { cwd: root })
    .then((result) => result.stdout.trim())
    .catch(() => 'unknown');
  const dirty = await run('git', ['status', '--porcelain'], { cwd: root })
    .then((result) => result.stdout.trim() !== '')
    .catch(() => false);
  const builtAt = new Date().toISOString();

  const plistPath = path.join(appPath, 'Contents/Info.plist');
  const plist = await readFile(plistPath, 'utf8');
  const patched = plist
    .replace(
      /<key>CFBundleExecutable<\/key>\s*<string>[^<]*<\/string>/,
      '<key>CFBundleExecutable</key><string>Kepler</string>',
    )
    .replace(/<key>CFBundleName<\/key>\s*<string>[^<]*<\/string>/, '<key>CFBundleName</key><string>Kepler</string>')
    .replace(
      /<key>CFBundleDisplayName<\/key>\s*<string>[^<]*<\/string>/,
      '<key>CFBundleDisplayName</key><string>Kepler</string>',
    )
    .replace(
      /<key>CFBundleIdentifier<\/key>\s*<string>[^<]*<\/string>/,
      '<key>CFBundleIdentifier</key><string>ai.kyros.kepler</string>',
    )
    .replace(/<key>CFBundleIconFile<\/key>\s*<string>[^<]*<\/string>/, '<key>CFBundleIconFile</key><string>Kepler</string>')
    /**
     * The version macOS shows in Finder and in About. The copied Electron bundle carries Electron's
     * own version in both keys, and a Finder "Get Info" that says 45.4.1 is a build whose identity is
     * somebody else's.
     */
    .replace(
      /<key>CFBundleShortVersionString<\/key>\s*<string>[^<]*<\/string>/,
      `<key>CFBundleShortVersionString</key><string>${version}</string>`,
    )
    .replace(/<key>CFBundleVersion<\/key>\s*<string>[^<]*<\/string>/, `<key>CFBundleVersion</key><string>${commit}</string>`);
  await writeFile(plistPath, patched);

  const resources = path.join(appPath, 'Contents/Resources/app');
  await rm(resources, { recursive: true, force: true });
  await mkdir(resources, { recursive: true });
  await cp(path.join(root, 'out'), path.join(resources, 'out'), { recursive: true });
  /**
   * The runner travels with the application. A dmg without `sim/` opens a window and can start
   * nothing, and the person holding it has no way to know why.
   */
  await cp(path.join(root, 'sim'), path.join(resources, 'sim'), { recursive: true });
  /** K31 (DX-D3): the real model-test results Evaluate shows before a person has run one. */
  await cp(path.join(root, 'examples'), path.join(resources, 'examples'), { recursive: true });
  /**
   * The verifier travels too, because **ask this machine to sign it** runs it: it is the program that
   * answers whether the claim a run signed is the claim the bundle carries. It sits beside `out/` and
   * `sim/` rather than under them because it imports `hash-wasm` from the runtime modules above it,
   * and a bundle without it is a bundle whose signing button opens nothing.
   */
  await cp(path.join(root, 'bin'), path.join(resources, 'bin'), { recursive: true });
  await copyRuntimeModules(path.join(root, 'node_modules'), path.join(resources, 'node_modules'));
  await writeFile(
    path.join(resources, 'package.json'),
    `${JSON.stringify({ name: 'kepler', version, main: 'out/main/index.js' }, null, 2)}\n`,
  );
  /**
   * The build's identity, beside the code that reports it. `dirty` is not decoration: a bundle made
   * from a tree with uncommitted changes cannot be reproduced from its commit, and the About panel is
   * the only place a person would ever find that out.
   */
  await writeFile(path.join(resources, 'build-info.json'), `${JSON.stringify({ version, commit, builtAt, dirty }, null, 2)}\n`);

  /**
   * A read-write image, mounted so the Applications link can be written, then converted. The link
   * is what makes the dmg an install: without it the person has to know to drag the app, and the
   * K18 audit found exactly that omission.
   */
  const rw = path.join(dist, 'Kepler-rw.dmg');
  const mount = await mkdtemp(path.join(tmpdir(), 'kepler-mnt-'));
  await rm(dmgPath, { force: true });
  await rm(rw, { force: true });
  await run('hdiutil', ['create', '-volname', 'Kepler', '-srcfolder', appPath, '-ov', '-format', 'UDRW', rw]);
  await run('hdiutil', ['attach', rw, '-mountpoint', mount, '-nobrowse', '-noautoopen', '-quiet']);
  try {
    await run('ln', ['-s', '/Applications', path.join(mount, 'Applications')]);
  } finally {
    await run('hdiutil', ['detach', mount, '-quiet']);
    await rm(mount, { recursive: true, force: true });
  }
  await run('hdiutil', ['convert', rw, '-format', 'UDZO', '-o', dmgPath]);
  await rm(rw, { force: true });

  const digest = (await run('shasum', ['-a', '256', dmgPath])).stdout.trim().split(/\s+/)[0];
  await writeFile(`${dmgPath}.sha256`, `${digest}  Kepler.dmg\n`);

  const size = (await stat(dmgPath)).size;
  console.log(`package: ${path.relative(root, appPath)}`);
  console.log(`package: ${path.relative(root, dmgPath)} (${Math.round(size / 1_000_000)} MB, unsigned)`);
  console.log(`package: sha256 ${digest}`);
  console.log(`package: version ${version} · commit ${commit}${dirty ? ' (working tree has uncommitted changes)' : ''} · built ${builtAt}`);
}

await main();