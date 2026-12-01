// @vitest-environment node
/**
 * The four built-ins, read from the pinned cache.
 *
 * A checkout without the conformance cache skips these rather than inventing a smaller model;
 * `pnpm conformance` is the lane that ensures the cache exists, and it asserts the same counts.
 * The path-escape cases run with or without the cache because they are about the confinement,
 * not about Menagerie.
 */
import { existsSync, mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadMjcfBuiltin, loadMjcfFile, listMjcfBuiltins } from '../src/main/embodiment/mjcf-builtins.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, '.cache', 'conformance', 'mujoco-menagerie');
const available = existsSync(CACHE);

describe('the four built-in models', () => {
  it('names the four domains the plan promises', () => {
    expect(listMjcfBuiltins().map((entry) => [entry.id, entry.kind])).toEqual([
      ['panda', 'arm'],
      ['g1', 'humanoid'],
      ['stretch', 'mobile-base'],
      ['crazyflie', 'drone'],
    ]);
  });

  it.skipIf(!available)('reads each one and matches the hand counts', () => {
    const expected = [
      ['panda', 12, 11, 8],
      ['g1', 31, 30, 29],
      ['stretch', 27, 28, 8],
      ['crazyflie', 2, 1, 4],
    ] as const;
    for (const [id, links, joints, channels] of expected) {
      const embodiment = loadMjcfBuiltin(id, CACHE);
      expect(embodiment, id).not.toBeNull();
      expect(embodiment?.links.length, `${id} links`).toBe(links);
      expect(embodiment?.joints.length, `${id} joints`).toBe(joints);
      expect(embodiment?.actionSpace.channels.length, `${id} channels`).toBe(channels);
      expect(embodiment?.rootFrame).toBe('world');
    }
  });


  it('reports a mesh the model names but the folder does not have', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-mesh-'));
    const directory = path.join(root, 'model');
    mkdirSync(directory, { recursive: true });
    writeFileSync(path.join(directory, 'robot.xml'), '<mujoco model="m"><worldbody><body name="b"><joint name="j" type="hinge"/><geom type="mesh" file="missing.stl"/></body></worldbody></mujoco>');
    const embodiment = loadMjcfFile(root, 'model/robot.xml');
    expect(embodiment?.unsupported.some((entry) => entry.feature.includes('missing.stl'))).toBe(true);
  });
  it('refuses an unknown id and a path that leaves the root', () => {
    expect(loadMjcfBuiltin('not-a-robot', CACHE)).toBeNull();
    expect(loadMjcfFile(CACHE, '../manifest.json')).toBeNull();
  });

  it('reports an include that leaves the model directory instead of following it', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-mjcf-'));
    const inside = path.join(root, 'model');
    mkdirSync(inside, { recursive: true });
    writeFileSync(path.join(inside, 'main.xml'), '<mujoco model="x"><worldbody><include file="../outside.xml"/></worldbody></mujoco>');
    writeFileSync(path.join(root, 'outside.xml'), '<mujoco><worldbody><body name="secret"/></worldbody></mujoco>');
    const embodiment = loadMjcfFile(root, 'model/main.xml');
    expect(embodiment?.links.map((link) => link.name)).toEqual(['world']);
    expect(embodiment?.unsupported.some((entry) => entry.feature === 'include')).toBe(true);
  });
});