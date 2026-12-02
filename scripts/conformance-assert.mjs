#!/usr/bin/env node
/**
 * B10 conformance assertions over the B9 cache.
 *
 * Run after `pnpm conformance`; not part of vitest because it reads downloaded repositories. The
 * expected body/joint counts and names below were read by hand from the pinned sources on 1 December
 * 2026 with `grep -o '<body name="[^"]*"'` and `grep -o '<joint name="[^"]*"'`.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { scanWorkspace } from '../src/main/discovery/scan.ts';
import { parseMjcf } from '../src/shared/embodiment/from-mjcf.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, '.cache', 'conformance');

const assertFields = (report) => {
  for (const group of [report.robots, report.sensors, report.datasets, report.worlds, report.simulators, report.policies, report.commands, report.compute, report.unknowns, report.diagnostics]) {
    for (const entity of group) {
      assert.ok(['found', 'inferred', 'unknown', 'error'].includes(entity.status), `${entity.id} has status ${entity.status}`);
      assert.ok(Array.isArray(entity.evidence), `${entity.id} has no evidence array`);
      assert.equal(typeof entity.reason, 'string', `${entity.id} has no reason`);
      if (entity.status === 'unknown' || entity.status === 'error') assert.ok(entity.reason.length > 0, `${entity.id} is ${entity.status} without a reason`);
    }
  }
  for (const world of report.worlds) {
    assert.ok(world.format.status === 'found' || world.format.status === 'inferred', `${world.id} format is ${world.format.status}`);
    assert.ok(world.path.status === 'found', `${world.id} path is ${world.path.status}`);
  }
  for (const dataset of report.datasets) {
    assert.ok(dataset.format.status === 'found', `${dataset.id} format is ${dataset.format.status}`);
    assert.equal(typeof dataset.episodes.value, 'number', `${dataset.id} has no episode count`);
  }
};

async function treeDigest(directory) {
  const hash = createHash('sha256');
  const walk = async (current, relative) => {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (entry.name === '.git') continue;
      const absolute = path.join(current, entry.name);
      const where = relative === '' ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) await walk(absolute, where);
      else if (entry.isFile()) {
        hash.update(where);
        hash.update(await readFile(absolute));
      }
    }
  };
  await walk(directory, '');
  return hash.digest('hex');
}

function mjcfCounts(file) {
  return readFile(file, 'utf8').then((text) => ({
    bodies: (text.match(/<body\b/g) ?? []).length,
    joints: (text.match(/<joint\b/g) ?? []).length,
    bodyNames: [...text.matchAll(/<body name="([^"]+)"/g)].map((match) => match[1]),
    jointNames: [...text.matchAll(/<joint name="([^"]+)"/g)].map((match) => match[1]),
  }));
}

async function assertMjcfCase(input) {
  const before = await treeDigest(input.directory);
  const view = await scanWorkspace(input.directory);
  const report = view.report;
  assert.equal(report.bounds.cancelled, false, `${input.name}: scan was cancelled`);
  assert.ok(report.bounds.filesScanned > 0, `${input.name}: no files scanned`);
  assert.deepEqual(report.worlds.map((world) => world.path.value).sort(), input.worlds, `${input.name}: world paths`);
  assertFields(report);

  const source = await mjcfCounts(path.join(input.directory, input.file));
  assert.equal(source.bodies, input.bodies, `${input.name}: body count`);
  assert.equal(source.joints, input.joints, `${input.name}: joint count`);
  assert.deepEqual(source.bodyNames.slice(0, input.firstBodies.length), input.firstBodies, `${input.name}: body names`);
  assert.deepEqual(source.jointNames.slice(0, input.firstJoints.length), input.firstJoints, `${input.name}: joint names`);
  assert.equal(await treeDigest(input.directory), before, `${input.name}: scan changed the source tree`);
  console.log(
    `conformance: ${input.name} ${report.worlds.length} worlds, ${source.bodies} bodies, ${source.joints} joints, ${report.bounds.filesScanned} files, digest ${before.slice(0, 16)}`,
  );
  return view;
}

async function main() {
  const manifest = JSON.parse(await readFile(path.join(CACHE, 'manifest.json'), 'utf8'));
  /**
   * Three pinned sources and the four URDF descriptions K8 compares against them, when the
   * interpreter that fetches those is present. A machine without it records the absence, and this
   * assertion says which manifest it is looking at rather than quietly accepting either count.
   */
  const urdf = manifest.sources.filter((source) => String(source.id).startsWith('urdf-'));
  assert.ok([3, 7].includes(manifest.sources.length), `manifest has ${manifest.sources.length} sources, not three or seven`);
  if (manifest.sources.length === 7) assert.equal(urdf.length, 4, 'the four URDF descriptions are pinned beside the three sources');
  for (const source of manifest.sources) {
    assert.ok(typeof source.pin === 'string' && source.pin.length >= 7, `${source.id} carries no pin`);
    assert.ok(typeof source.license === 'string' && source.license !== '', `${source.id} carries no licence`);
  }
  const menagerie = path.join(CACHE, 'mujoco-menagerie');
  const arm = await assertMjcfCase({
    name: 'franka_emika_panda',
    directory: path.join(menagerie, 'franka_emika_panda'),
    file: 'panda.xml',
    worlds: ['hand.xml', 'mjx_hand.xml', 'mjx_panda.xml', 'mjx_panda_nohand.xml', 'mjx_scene.xml', 'mjx_single_cube.xml', 'panda.xml', 'panda_nohand.xml', 'scene.xml'],
    bodies: 11,
    joints: 14,
    firstBodies: ['link0', 'link1', 'link2'],
    firstJoints: ['joint1', 'joint2', 'joint3'],
  });
  await assertMjcfCase({
    name: 'unitree_g1',
    directory: path.join(menagerie, 'unitree_g1'),
    file: 'g1.xml',
    worlds: ['g1.xml', 'g1_mjlab.xml', 'g1_mjx.xml', 'g1_with_hands.xml', 'scene.xml', 'scene_mjx.xml', 'scene_with_hands.xml'],
    bodies: 30,
    joints: 30,
    firstBodies: ['pelvis', 'left_hip_pitch_link', 'left_hip_roll_link'],
    firstJoints: ['left_hip_pitch_joint', 'left_hip_roll_joint', 'left_hip_yaw_joint'],
  });
  await assertMjcfCase({
    name: 'hello_robot_stretch',
    directory: path.join(menagerie, 'hello_robot_stretch'),
    file: 'stretch.xml',
    worlds: ['scene.xml', 'stretch.xml'],
    bodies: 26,
    joints: 39,
    firstBodies: ['base_link', 'link_mast', 'link_head'],
    firstJoints: ['joint_right_wheel', 'joint_left_wheel', 'joint_lift'],
  });

  /**
   * The drone is the fourth domain and the smallest model: one body, no hinge or slide joint, one
   * `<freejoint/>` and four `<motor>` actuators on two sites. The zero is asserted rather than
   * skipped, because a parser that invents a joint on a floating base would still pass every arm
   * case. Counts read from `cf2.xml` at the pin on 1 December 2026.
   */
  await assertMjcfCase({
    name: 'bitcraze_crazyflie_2',
    directory: path.join(menagerie, 'bitcraze_crazyflie_2'),
    file: 'cf2.xml',
    worlds: ['cf2.xml', 'scene.xml'],
    bodies: 1,
    joints: 0,
    firstBodies: ['cf2'],
    firstJoints: [],
  });


  /**
   * The same four models through the embodiment parser, not the workspace scan. This is the lane
   * that proves K1's reader on the real files: the counts were read by hand from the pinned XML
   * (bodies from `<body name=`, declared joints from `<joint name=` after subtracting the class
   * defaults, and the action channels from `<actuator>`).
   */
  const embodimentCases = [
    ['franka_emika_panda', 'panda.xml', 12, 11, 8],
    ['unitree_g1', 'g1.xml', 31, 30, 29],
    ['hello_robot_stretch', 'stretch.xml', 27, 28, 8],
    ['bitcraze_crazyflie_2', 'cf2.xml', 2, 1, 4],
  ];
  for (const [directory, file, links, joints, channels] of embodimentCases) {
    const base = path.join(menagerie, directory);
    const target = path.join(base, file);
    const parsed = parseMjcf({
      file: target,
      text: await readFile(target, 'utf8'),
      readInclude: (name) => {
        try {
          return readFileSync(path.join(base, name), 'utf8');
        } catch {
          return null;
        }
      },
    });
    assert.equal(parsed.embodiment.links.length, links, `${directory}: embodiment links`);
    assert.equal(parsed.embodiment.joints.length, joints, `${directory}: embodiment joints`);
    assert.equal(parsed.embodiment.actionSpace.channels.length, channels, `${directory}: action channels`);
    console.log(`conformance: ${directory} embodiment ${links} links, ${joints} joints, ${channels} channels`);
  }

  const urRoot = path.join(CACHE, 'ur-ros2-description');
  const urBefore = await treeDigest(urRoot);
  const ur = await scanWorkspace(urRoot);
  assert.ok(ur.report.unknowns.some((unknown) => unknown.path === 'urdf/ur.urdf.xacro' && unknown.needed === 'executable-load'), 'UR xacro is an executable-load unknown');
  assert.equal(ur.report.robots.length, 0, 'static UR scan does not pretend to expand Xacro');
  assert.equal(await treeDigest(urRoot), urBefore, 'UR scan changed the source tree');
  assertFields(ur.report);
  console.log(`conformance: ur-ros2-description ${ur.report.unknowns.length} xacro unknowns, ${ur.report.bounds.filesScanned} files`);

  const datasetRoot = path.join(CACHE, 'lerobot-pusht');
  const datasetBefore = await treeDigest(datasetRoot);
  const dataset = await scanWorkspace(datasetRoot);
  assert.equal(dataset.report.datasets.length, 1, 'one dataset');
  assert.equal(dataset.report.datasets[0].format.value, 'lerobot', 'dataset format');
  assert.equal(dataset.report.datasets[0].episodes.value, 206, 'pusht has 206 episodes');
  assert.equal(dataset.report.datasets[0].fps.value, 10, 'pusht is 10 fps');
  assert.equal(await treeDigest(datasetRoot), datasetBefore, 'dataset scan changed the source tree');
  assertFields(dataset.report);
  console.log(`conformance: lerobot-pusht ${dataset.report.datasets[0].episodes.value} episodes at ${dataset.report.datasets[0].fps.value} fps`);

  const controller = new AbortController();
  controller.abort();
  const cancelled = await scanWorkspace(path.join(menagerie, 'franka_emika_panda'), { signal: controller.signal });
  assert.equal(cancelled.report.bounds.cancelled, true, 'an aborted signal is reported as cancelled');
  console.log('conformance: cancellation reported');

  const partial = await scanWorkspace(path.join(menagerie, 'franka_emika_panda'), { assets: { maxFiles: 1 }, manifests: { maxFiles: 1 } });
  assert.equal(partial.report.bounds.cancelled, true, 'a file bound is reported as cancelled');
  const recovered = await scanWorkspace(path.join(menagerie, 'franka_emika_panda'));
  assert.equal(recovered.report.worlds.length, 9, 'a full scan recovers after a bound');
  console.log('conformance: file-bound cancellation and recovery');

  const empty = await mkdtemp(path.join(tmpdir(), 'kepler-conformance-empty-'));
  const negative = await scanWorkspace(empty);
  assert.equal(negative.report.worlds.length, 0, 'empty folder has no worlds');
  assert.equal(negative.report.robots.length, 0, 'empty folder has no robots');
  assert.equal(negative.report.datasets.length, 0, 'empty folder has no datasets');
  assert.equal(negative.report.bounds.cancelled, false, 'empty folder is not a cancellation');
  await rm(empty, { recursive: true, force: true });
  console.log('conformance: empty-folder negative case');

  assert.equal(arm.report.bounds.cancelled, false, 'the positive arm scan is complete');
  console.log('conformance: all B10 assertions passed');
}

main().catch((error) => {
  console.error(`conformance: assertion failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});