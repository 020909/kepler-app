/**
 * The runtime half of packaging, shared by the macOS dmg (`package.mjs`) and the Linux AppImage and
 * deb (`package-linux.mjs`): which node_modules the built app loads, and copying exactly those.
 */
import { cp, mkdir, readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

/**
 * What stays out of the bundle. `.pnpm` does **not**, and that was the first thing this
 * check caught: pnpm installs into `.pnpm` and links every package name to it, so a
 * bundle without `.pnpm` ships symlinks pointing at nothing, and the application hangs on
 * its first native require with a dialog nobody watching a check can see.
 */
export const SKIP = new Set(['electron', '.cache', '.vite']);

export async function exists(target) {
  return stat(target).then(
    () => true,
    () => false,
  );
}

/**
 * Launch: the packages the built main process loads at runtime (everything else is bundled into
 * out/ by electron-vite). The dmg carries these and their dependencies, not the 900 MB of dev tools.
 * Found by reading out/main's bare imports; `--full-modules` ships everything as before.
 */
export const RUNTIME = ['better-sqlite3', 'node-pty', 'h5wasm', 'hyparquet', 'hash-wasm', 'yaml', '@modelcontextprotocol/sdk', '@mcap/core', '@mcap/nodejs', '@mcap/support', '@foxglove/rosmsg', '@foxglove/rosmsg2-serialization'];

/** Every package directory the runtime set needs, through pnpm's links, resolved like Node would. */
export async function runtimeClosure(modules) {
  const { realpath } = await import('node:fs/promises');
  const seen = new Set();
  const queue = [];
  for (const name of RUNTIME) queue.push(await realpath(path.join(modules, name)));
  while (queue.length > 0) {
    const dir = queue.pop();
    if (seen.has(dir)) continue;
    seen.add(dir);
    const manifest = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
    const deps = { ...(manifest.dependencies ?? {}), ...(manifest.optionalDependencies ?? {}) };
    for (const dep of Object.keys(deps)) {
      // pnpm links a package's dependencies beside it: <store>/node_modules/<dep>.
      // The node_modules folder this package sits in: two levels up for a scoped name.
      const at = String(manifest.name ?? '').includes('/') ? path.dirname(path.dirname(dir)) : path.dirname(dir);
      const candidates = [path.join(at, dep), path.join(modules, dep)];
      for (const candidate of candidates) {
        if (await exists(path.join(candidate, 'package.json'))) {
          queue.push(await realpath(candidate));
          break;
        }
      }
    }
  }
  return seen;
}

export async function copyRuntimeClosure(from, to) {
  const closure = await runtimeClosure(from);
  const store = path.join(from, '.pnpm');
  const entries = new Set();
  for (const dir of closure) {
    const relative = path.relative(store, dir);
    if (!relative.startsWith('..')) entries.add(relative.split(path.sep)[0]);
  }
  await mkdir(path.join(to, '.pnpm'), { recursive: true });
  for (const entry of entries) {
    // `.bin` holds pnpm's command shims, which the app never runs and which record the absolute
    // path of whatever machine ran `pnpm install`, home folder included. They stay out of the bundle.
    await cp(path.join(store, entry), path.join(to, '.pnpm', entry), {
      recursive: true,
      verbatimSymlinks: true,
      filter: (source) => path.basename(source) !== '.bin',
    });
  }
  for (const name of RUNTIME) {
    const link = path.join(from, name);
    await mkdir(path.dirname(path.join(to, name)), { recursive: true });
    await cp(link, path.join(to, name), { verbatimSymlinks: true });
  }
  return entries.size;
}

export async function copyRuntimeModules(from, to) {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    await cp(path.join(from, entry.name), path.join(to, entry.name), {
      recursive: true,
      verbatimSymlinks: true,
    });
  }
}

