/**
 * Reading the physical overlay back (B6).
 *
 * `docs/limitations.md` used to say a fixed lie does not clear: the fix wrote the overlay, the scan
 * ignored it, and the finding stayed on screen. These tests pin the reverse. The overlay is written
 * by the same writer the button uses, read back by `readPhysicalOverlay`, and the finding it settles
 * must be absent from the next scan — and present again after an undo. A malformed overlay must be
 * refused by name rather than silently ignored.
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyOverlayFix, overlaySettles, readPhysicalOverlay, settledByOverlay, undoOverlayFix, type PhysicalOverlayRead } from '../src/main/overlay/index.ts';
import { scanWorkspace } from '../src/main/discovery/scan.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const DEMO = path.join(ROOT, 'fixtures', 'lies', 'demo-degrees');

/** The demo model in a fresh folder, so the committed fixture is never written. */
function demoCopy(): { root: string; cleanup: () => void } {
  const root = mkdtempSync(path.join(tmpdir(), 'kepler-overlay-read-'));
  copyFileSync(path.join(DEMO, 'robot.xml'), path.join(root, 'robot.xml'));
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

const UNITS_FINDING = {
  code: 'UNITS_SUSPECT_DEGREES',
  evidence: [{ file: 'robot.xml', line: 12 }],
  physicalFix: { kind: 'joint-angle-unit' as const, joint: 'shoulder_pan', unit: 'deg' as const },
  subject: 'shoulder_pan',
};

describe('reading the physical overlay', () => {
  it('reports an absent overlay without creating one', async () => {
    const demo = demoCopy();
    try {
      const overlay = await readPhysicalOverlay(demo.root);
      expect(overlay.state).toBe('absent');
      expect(overlay.degreesJoints).toEqual([]);
      expect(existsSync(path.join(demo.root, '.kepler'))).toBe(false);
    } finally {
      demo.cleanup();
    }
  });

  it('reads back exactly what the writer declared', async () => {
    const demo = demoCopy();
    try {
      const applied = await applyOverlayFix(demo.root, { kind: 'joint-angle-unit', file: 'robot.xml', joint: 'shoulder_pan', unit: 'deg' });
      const overlay = await readPhysicalOverlay(demo.root);
      expect(overlay.state).toBe('present');
      expect(overlay.file).toBe('.kepler/overlay.v1.yaml');
      expect(overlay.target).toBe('robot.xml');
      expect(overlay.degreesJoints).toEqual(['shoulder_pan']);
      expect(overlay.sentence).toContain('1 joint unit');
      expect(applied.text).toContain('angle_unit: deg');
    } finally {
      demo.cleanup();
    }
  });

  it('clears the finding it fixed on the next scan, and the undo brings it back', async () => {
    const demo = demoCopy();
    try {
      const before = await scanWorkspace(demo.root);
      expect(before.report.diagnostics.map((entry) => entry.code)).toEqual(['UNITS_SUSPECT_DEGREES']);

      const applied = await applyOverlayFix(demo.root, { kind: 'joint-angle-unit', file: 'robot.xml', joint: 'shoulder_pan', unit: 'deg' });
      const after = await scanWorkspace(demo.root);
      expect(after.report.diagnostics.filter((entry) => entry.code === 'UNITS_SUSPECT_DEGREES')).toEqual([]);
      expect(after.report.diagnostics.filter((entry) => entry.code === 'OVERLAY_UNREADABLE')).toEqual([]);

      await undoOverlayFix(demo.root, applied.undo);
      const undone = await scanWorkspace(demo.root);
      expect(undone.report.diagnostics.map((entry) => entry.code)).toEqual(['UNITS_SUSPECT_DEGREES']);
    } finally {
      demo.cleanup();
    }
  });

  it('leaves a different file or a different joint alone', async () => {
    const demo = demoCopy();
    try {
      await applyOverlayFix(demo.root, { kind: 'joint-angle-unit', file: 'robot.xml', joint: 'elbow_flex', unit: 'deg' });
      const overlay = await readPhysicalOverlay(demo.root);
      expect(overlaySettles(UNITS_FINDING, overlay)).toBe(false);
      expect(settledByOverlay([UNITS_FINDING], overlay)).toHaveLength(1);

      copyFileSync(path.join(demo.root, 'robot.xml'), path.join(demo.root, 'other.xml'));
      await expect(applyOverlayFix(demo.root, { kind: 'joint-angle-unit', file: 'other.xml', joint: 'shoulder_pan', unit: 'deg' })).rejects.toThrow(/targets robot\.xml/);
      const other = await readPhysicalOverlay(demo.root);
      /** The writer refuses a second target, so the first file and joint are still the only ones declared. */
      expect(other.target).toBe('robot.xml');
      expect(other.degreesJoints).toEqual(['elbow_flex']);
      expect(overlaySettles(UNITS_FINDING, other)).toBe(false);
    } finally {
      demo.cleanup();
    }
  });

  it('refuses a malformed overlay by name and keeps the finding', async () => {
    const demo = demoCopy();
    try {
      mkdirSync(path.join(demo.root, '.kepler'));
      writeFileSync(path.join(demo.root, '.kepler', 'overlay.v1.yaml'), 'schema_version: 2.0.0\ntarget_embodiment: robot.xml\noverrides: {}\n');
      const overlay = await readPhysicalOverlay(demo.root);
      expect(overlay.state).toBe('unreadable');
      expect(overlay.sentence).toContain('overlay.v1.yaml');

      const scan = await scanWorkspace(demo.root);
      expect(scan.report.diagnostics.some((entry) => entry.code === 'UNITS_SUSPECT_DEGREES')).toBe(true);
      const refused = scan.report.diagnostics.find((entry) => entry.code === 'OVERLAY_UNREADABLE');
      expect(refused?.message).toContain('overlay.v1.yaml');
      expect(refused?.severity).toBe('warning');
    } finally {
      demo.cleanup();
    }
  });

  it('refuses YAML that is not a document at all, naming the file', async () => {
    const demo = demoCopy();
    try {
      mkdirSync(path.join(demo.root, '.kepler'));
      writeFileSync(path.join(demo.root, '.kepler', 'overlay.v1.yaml'), '- just\n- a list\n');
      const overlay = await readPhysicalOverlay(demo.root);
      expect(overlay.state).toBe('unreadable');
      expect(overlay.sentence).toContain('.kepler/overlay.v1.yaml');
    } finally {
      demo.cleanup();
    }
  });

  it('settles a mesh-scale finding only for the declared link and mesh', () => {
    const overlay: PhysicalOverlayRead = {
      state: 'present',
      file: '.kepler/overlay.v1.yaml',
      target: 'robot.urdf',
      degreesJoints: [],
      meshScales: [{ link: 'base', mesh: 'meshes/base.stl', scale: [0.001, 0.001, 0.001] }],
      sentence: '',
    };
    const finding = {
      code: 'MESH_SCALE_OFF_BY_1000',
      evidence: [{ file: 'robot.urdf', line: 7 }],
      physicalFix: { kind: 'mesh-scale' as const, link: 'base', mesh: 'meshes/base.stl', scale: [0.001, 0.001, 0.001] as const },
    };
    expect(overlaySettles(finding, overlay)).toBe(true);
    expect(overlaySettles({ ...finding, physicalFix: { ...finding.physicalFix, mesh: 'meshes/other.stl' } }, overlay)).toBe(false);
    expect(overlaySettles({ ...finding, evidence: [{ file: 'other.urdf', line: 7 }] }, overlay)).toBe(false);
  });
});
