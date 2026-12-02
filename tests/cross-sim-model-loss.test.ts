// @vitest-environment node
/**
 * The model-loss report: the reason a URDF and an MJCF of "the same" robot are not the same model.
 *
 * The Panda is the case, and the numbers are not close: the published URDF and the Menagerie MJCF
 * disagree on per-link mass by tens of percent and on principal inertia by more than a hundred. A
 * divergence measured across those two files is a difference between two descriptions, so this
 * report has to name the field, the link and both numbers before anybody is allowed to call it an
 * engine difference.
 *
 * The negative twin is the same file against itself: the report must then find nothing and say so,
 * because a report that always finds a difference proves nothing about the ones it finds.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { linkKey, reportModelLoss } from '../src/main/sim/model-loss.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const SCRIPT = path.join(ROOT, 'sim', 'mujoco_worker.py');
const URDF = path.join(ROOT, '.cache', 'conformance', 'urdf', 'panda', 'model.urdf');
const MJCF = path.join(ROOT, '.cache', 'conformance', 'mujoco-menagerie', 'franka_emika_panda', 'panda.xml');
const available = existsSync(PYTHON) && existsSync(URDF) && existsSync(MJCF) && spawnSync(PYTHON, ['-c', 'import mujoco'], { timeout: 10_000 }).status === 0;

describe('the link key', () => {
  it('matches the two spellings of one link and keeps the fingers apart', () => {
    expect(linkKey('panda_link1')).toBe('link1');
    expect(linkKey('link1')).toBe('link1');
    expect(linkKey('panda_leftfinger')).toBe('leftfinger');
    expect(linkKey('left_finger')).toBe('leftfinger');
    expect(linkKey('right_finger')).not.toBe(linkKey('left_finger'));
  });
});

describe.skipIf(!available)('the URDF to MJCF loss report', () => {
  it('names an inertia difference on the Panda, with both numbers', async () => {
    const report = await reportModelLoss({ python: PYTHON, script: SCRIPT, urdfPath: URDF, mjcfPath: MJCF });
    expect(report.kind).toBe('model-loss');
    expect(report.sentence).toContain('model difference, not an engine difference');
    const inertia = report.findings.filter((finding) => finding.field === 'inertia');
    expect(inertia.length).toBeGreaterThan(0);
    const named = inertia[0];
    expect(named?.deltaPct).toBeGreaterThan(5);
    expect(named?.urdf).toBeGreaterThan(0);
    expect(named?.mjcf).toBeGreaterThan(0);
    expect(named?.sentence).toMatch(/principal inertia differs by/);
    expect(report.largest).not.toBeNull();
    expect(Math.abs(report.largest?.deltaPct ?? 0)).toBeGreaterThan(5);
  }, 180_000);

  it('reports the mass difference per link, the geometry count and the links only one file has', async () => {
    const report = await reportModelLoss({ python: PYTHON, script: SCRIPT, urdfPath: URDF, mjcfPath: MJCF });
    expect(report.links.length).toBe(9);
    expect(report.joints.urdf).toBe(report.joints.mjcf);
    expect(Math.abs(report.totalMass.deltaPct)).toBeGreaterThan(1);
    const masses = report.findings.filter((finding) => finding.field === 'mass');
    expect(masses.length).toBeGreaterThan(0);
    expect(report.geoms.urdf).toBeLessThan(report.geoms.mjcf);
    expect(report.unmatched.mjcfOnly).toContain('link0');
    expect(report.unmatched.mjcfOnly).toContain('hand');
    expect(report.unmatched.urdfOnly).toHaveLength(0);
  }, 180_000);

  it('finds nothing when the two files are the same file', async () => {
    const report = await reportModelLoss({ python: PYTHON, script: SCRIPT, urdfPath: MJCF, mjcfPath: MJCF });
    expect(report.findings).toHaveLength(0);
    expect(report.largest).toBeNull();
    expect(report.totalMass.deltaPct).toBe(0);
    expect(report.sentence).toContain('agree within');
  }, 180_000);
});
