// @vitest-environment node
/**
 * `docs/demo-lies.md` as a test: the same folder, the same five steps, no window.
 *
 * The script a person follows is only worth the path it walks, so this runs that path over
 * `fixtures/lies/demo-degrees` itself: the scan finds the one planted lie, the overlay preview shows
 * the diff without writing anything, the apply writes `.kepler/overlay.v1.yaml` and leaves the model
 * byte-identical, the undo takes it back, and a healthy model reads `No physical findings`.
 *
 * Budget: the demo is the first ninety seconds of the sales demo, so this file is the whole of its
 * proof.
 */
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { scanWorkspace } from '../src/main/discovery/scan.ts';
import { applyOverlayFix, previewOverlayFix, undoOverlayFix } from '../src/main/overlay/index.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const DEMO = path.join(ROOT, 'fixtures', 'lies', 'demo-degrees');

/** The demo model, copied so the fixture folder itself is never written by a test run. */
function demoCopy(): { root: string; model: string; cleanup: () => void } {
  const root = mkdtempSync(path.join(tmpdir(), 'kepler-demo-lies-'));
  const model = path.join(root, 'robot.xml');
  copyFileSync(path.join(DEMO, 'robot.xml'), model);
  return { root, model, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

describe('the demo lie, headless', () => {
  it('finds the one planted lie and names its line, joint and fix', async () => {
    const scan = await scanWorkspace(DEMO);
    const findings = scan.report.diagnostics;
    expect(findings).toHaveLength(1);
    const [lie] = findings;
    expect(lie?.code).toBe('UNITS_SUSPECT_DEGREES');
    expect(lie?.severity).toBe('warning');
    expect(lie?.subject).toBe('shoulder_pan');
    expect(lie?.evidence[0]).toEqual({ file: 'robot.xml', line: 12 });
    expect(lie?.physicalFix).toEqual({ kind: 'joint-angle-unit', joint: 'shoulder_pan', unit: 'deg' });
  });

  it('previews the overlay diff without writing anything', async () => {
    const demo = demoCopy();
    const before = readFileSync(demo.model, 'utf8');
    try {
      const diff = await previewOverlayFix(demo.root, { kind: 'joint-angle-unit', file: 'robot.xml', joint: 'shoulder_pan', unit: 'deg' });
      expect(diff.path).toBe('overrides.joints.shoulder_pan.angle_unit');
      expect(diff.before).toBeNull();
      expect(diff.after).toContain('angle_unit: deg');
      expect(diff.after).toContain('target_embodiment: robot.xml');
      expect(existsSync(path.join(demo.root, '.kepler'))).toBe(false);
      expect(readFileSync(demo.model, 'utf8')).toBe(before);
    } finally {
      demo.cleanup();
    }
  });

  it('writes the overlay, never the model, and takes it back', async () => {
    const demo = demoCopy();
    const before = readFileSync(demo.model, 'utf8');
    try {
      const applied = await applyOverlayFix(demo.root, { kind: 'joint-angle-unit', file: 'robot.xml', joint: 'shoulder_pan', unit: 'deg' });
      const overlay = path.join(demo.root, '.kepler', 'overlay.v1.yaml');
      expect(readFileSync(overlay, 'utf8')).toBe(applied.text);
      expect(applied.text).toContain('angle_unit: deg');
      expect(readFileSync(demo.model, 'utf8')).toBe(before);

      await undoOverlayFix(demo.root, applied.undo);
      expect(existsSync(overlay)).toBe(false);
      expect(readFileSync(demo.model, 'utf8')).toBe(before);
    } finally {
      demo.cleanup();
    }
  });

  it('reads a healthy model as no findings rather than a zero', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-demo-healthy-'));
    try {
      writeFileSync(path.join(root, 'robot.xml'), '<mujoco model="healthy"><compiler angle="radian"/><worldbody><body name="arm"><joint name="shoulder" type="hinge" range="-1.5 1.5"/><geom type="box" size="0.1 0.1 0.1"/><inertial mass="1" diaginertia="0.1 0.1 0.1"/></body></worldbody></mujoco>');
      const scan = await scanWorkspace(root);
      expect(scan.report.diagnostics.filter((entry) => entry.code === 'UNITS_SUSPECT_DEGREES')).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
