#!/usr/bin/env node
/**
 * Conformance cache and licence check.
 *
 * Not part of `vitest`: it downloads pinned repositories into `.cache/conformance/`, and a test
 * suite that reaches the network is not a suite a lane can run offline. It is the B9 harness; B10
 * adds the assertions over the downloaded trees. Nothing here writes into a user project.
 *
 *   pnpm conformance
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, '.cache', 'conformance');

const MENAGERIE = {
  id: 'mujoco-menagerie',
  repo: 'https://github.com/google-deepmind/mujoco_menagerie.git',
  pin: '79a68d43c43bf2a2b281495be4c0fe7759506db2',
  paths: ['franka_emika_panda', 'unitree_g1', 'hello_robot_stretch', 'bitcraze_crazyflie_2'],
  license: 'Apache-2.0',
  licenseText: 'Apache License',
};

const UR = {
  id: 'ur-ros2-description',
  repo: 'https://github.com/UniversalRobots/Universal_Robots_ROS2_Description.git',
  pin: '0eb1a861f7772fceb38510d90fa2f98ec668070c',
  paths: ['urdf'],
  license: 'BSD-3-Clause',
  licenseText: 'Redistribution and use in source and binary forms',
};

const DATASET = {
  id: 'lerobot-pusht',
  base: 'https://huggingface.co/datasets/lerobot/pusht',
  pin: '7628202a2180972f291ba1bc6723834921e72c19',
  files: ['meta/info.json', 'meta/episodes/chunk-000/file-000.parquet', 'data/chunk-000/file-000.parquet'],
  license: 'MIT (dataset card)',
};

async function exists(target) {
  return stat(target).then(() => true, () => false);
}

async function git(args, cwd) {
  const { stdout, stderr } = await run('git', args, { cwd, maxBuffer: 16 * 1024 * 1024 });
  return `${stdout}${stderr}`.trim();
}

async function syncRepository(source) {
  const directory = path.join(CACHE, source.id);
  await mkdir(directory, { recursive: true });
  const head = await exists(path.join(directory, '.git'))
    ? await git(['rev-parse', 'HEAD'], directory).catch(() => '')
    : '';
  if (head !== source.pin) {
    if (!(await exists(path.join(directory, '.git')))) {
      await git(['init', directory]);
      await git(['remote', 'add', 'origin', source.repo], directory);
    }
    await git(['fetch', '--depth', '1', 'origin', source.pin], directory);
    await git(['sparse-checkout', 'init', '--cone'], directory);
    await git(['sparse-checkout', 'set', ...source.paths], directory);
    await git(['checkout', '--force', 'FETCH_HEAD'], directory);
    const checked = await git(['rev-parse', 'HEAD'], directory);
    if (checked !== source.pin) throw new Error(`${source.id}: expected ${source.pin}, got ${checked}`);
  } else {
    /**
     * The pin matches but the path list may not: K0.11 adds a fourth robot to a cache that was
     * fetched by an older script, and a cache that answers from the pin alone would report the new
     * path as absent while the commit it holds already contains it. Re-applying the paths is cheap,
     * touches no network, and makes the cache agree with this file.
     */
    await git(['sparse-checkout', 'set', ...source.paths], directory);
  }
  const licenseText = await readFile(path.join(directory, 'LICENSE'), 'utf8');
  if (!licenseText.includes(source.licenseText)) {
    throw new Error(`${source.id}: LICENSE does not contain ${JSON.stringify(source.licenseText)}`);
  }
  const files = [];
  for (const relative of source.paths) {
    const target = path.join(directory, relative);
    files.push({ path: relative, present: await exists(target) });
  }
  return { id: source.id, pin: source.pin, license: source.license, directory: path.relative(ROOT, directory), files };
}

async function syncDataset(source) {
  const directory = path.join(CACHE, source.id);
  await mkdir(directory, { recursive: true });
  const pinFile = path.join(directory, '.pin');
  const current = await readFile(pinFile, 'utf8').catch(() => '');
  if (current.trim() !== source.pin) {
    for (const file of source.files) {
      const target = path.join(directory, file);
      await mkdir(path.dirname(target), { recursive: true });
      const response = await fetch(`${source.base}/resolve/${source.pin}/${file}`);
      if (!response.ok) throw new Error(`${source.id}: ${file} returned ${response.status}`);
      await writeFile(target, Buffer.from(await response.arrayBuffer()));
    }
    await writeFile(pinFile, `${source.pin}\n`, 'utf8');
  }
  const card = await fetch(`${source.base}/raw/${source.pin}/README.md`);
  if (!card.ok) throw new Error(`${source.id}: dataset card returned ${card.status}`);
  const text = await card.text();
  if (!/license:\s*mit/i.test(text)) throw new Error(`${source.id}: dataset card does not declare MIT`);
  return { id: source.id, pin: source.pin, license: source.license, directory: path.relative(ROOT, directory), files: source.files.map((file) => ({ path: file, present: true })) };
}

/**
 * The four URDF descriptions K8 compares against their MJCF twins.
 *
 * They are fetched by `sim/fetch_urdf.py` rather than here, because a URDF mesh URI has to be
 * flattened beside its model for MuJoCo's importer to find it, and that is Python's job in this
 * repository. The script writes `docs/simulators-urdf.json`; this maps it into the same manifest
 * shape the other three sources use, so one run of `pnpm conformance` records every pin and digest
 * the cross-simulator comparison rests on.
 */
async function syncUrdf() {
  const python = process.env['KEPLER_PYTHON'] ?? path.join(ROOT, '.venv', 'bin', 'python');
  try {
    await promisify(execFile)(python, [path.join(ROOT, 'sim', 'fetch_urdf.py')], { cwd: ROOT });
  } catch (error) {
    // A machine with no interpreter or no network is a machine that cannot cache the URDFs; the
    // manifest records that as an absence rather than failing a conformance run that never
    // claimed those four sources were local.
    console.warn(`urdf: not cached (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`);
    return [];
  }
  const recorded = JSON.parse(await readFile(path.join(ROOT, 'docs', 'simulators-urdf.json'), 'utf8'));
  return (recorded.sources ?? []).map((source) => ({
    id: `urdf-${source.id}`,
    pin: source.pin,
    license: source.licence,
    directory: path.dirname(source.installedPath),
    files: [{ path: path.basename(source.installedPath), present: true, sha256: source.sha256, meshes: source.meshFiles }],
  }));
}

async function main() {
  await mkdir(CACHE, { recursive: true });
  const sources = [await syncRepository(MENAGERIE), await syncRepository(UR), await syncDataset(DATASET), ...(await syncUrdf())];
  const manifest = { version: 1, checkedAt: new Date().toISOString(), sources };
  await writeFile(path.join(CACHE, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  for (const source of sources) console.log(`${source.id} ${source.pin} ${source.license} ${source.directory}`);
  console.log(`conformance: ${sources.length} sources cached under ${path.relative(ROOT, CACHE)}`);
}

main().catch((error) => {
  console.error(`conformance: failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
