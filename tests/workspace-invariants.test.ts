// @vitest-environment node
/**
 * Physical findings reach the workspace panel and Monaco.
 *
 * The scan is the product's front door, so a discovered embodiment is checked there: a degree lie
 * in a URDF and a negative mass in an MJCF must appear as diagnostics with their file and line, and
 * a healthy model must not invent one. This is the path the panel and the editor markers read.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { scanWorkspace } from '../src/main/discovery/scan.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

describe('the physical findings in a workspace scan', () => {
  it('reports a degree lie in a URDF with its evidence', async () => {
    const scan = await scanWorkspace(path.join(ROOT, 'fixtures', 'lies', 'degree-lie'));
    const finding = scan.report.diagnostics.find((entry) => entry.code === 'UNITS_SUSPECT_DEGREES');
    expect(finding).toBeDefined();
    expect(finding?.severity).toBe('warning');
    expect(finding?.evidence[0]?.file).toContain('robot.urdf');
    expect(finding?.subject).toBe('shoulder');
    expect(finding?.physicalFix).toEqual({ kind: 'joint-angle-unit', joint: 'shoulder', unit: 'deg' });
  });

  it('offers a scale overlay only when a mesh finding has an exact mesh reference', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-mesh-finding-'));
    writeFileSync(path.join(root, 'robot.xml'), '<mujoco model="mesh"><asset><mesh name="arm-mesh" file="arm.stl"/></asset><worldbody><body name="arm"><joint name="j" type="hinge" range="-1 1"/><geom name="arm-shape" type="mesh" mesh="arm-mesh" scale="1000 1000 1000"/><inertial mass="1" diaginertia="0.1 0.1 0.1"/></body></worldbody></mujoco>');
    const scan = await scanWorkspace(root);
    const finding = scan.report.diagnostics.find((entry) => entry.code === 'MESH_SCALE_OFF_BY_1000');
    expect(finding?.physicalFix).toMatchObject({ kind: 'mesh-scale', link: 'arm', mesh: 'arm-mesh', scale: [0.001, 0.001, 0.001] });
  });

  it('reports a negative mass in an MJCF as an error', async () => {
    const scan = await scanWorkspace(path.join(ROOT, 'fixtures', 'lies', 'mass-lie'));
    const finding = scan.report.diagnostics.find((entry) => entry.code === 'MASS_MISSING_DYNAMIC');
    expect(finding).toBeDefined();
    expect(finding?.severity).toBe('error');
    expect(finding?.physicalFix).toBeUndefined();
  });

  it('leaves a healthy model with no invariant finding', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-healthy-'));
    writeFileSync(path.join(root, 'robot.xml'), '<mujoco model="healthy"><worldbody><body name="arm"><joint name="j" type="hinge" range="-1 1"/><geom type="box" size="0.1 0.1 0.1"/><inertial mass="1" diaginertia="0.1 0.1 0.1"/></body></worldbody></mujoco>');
    const scan = await scanWorkspace(root);
    expect(scan.report.diagnostics.filter((entry) => entry.id.startsWith('invariant:'))).toEqual([]);
  });
});
