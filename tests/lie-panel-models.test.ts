// @vitest-environment node
/**
 * The Check column, over the four published models.
 *
 * The capability matrix may only say Check is demonstrated for a robot when a test checks *that*
 * robot. This one runs K4's static invariants over each pinned Menagerie model, asserts the model
 * produces no error — a false positive on a published robot would be worse than a missed lie — and
 * then plants a degree lie in one of them to prove the check is not vacuous.
 *
 * A checkout without the conformance cache skips the four, exactly as
 * `tests/embodiment-mjcf-builtins.test.ts` does: the counts come from `pnpm conformance`, and a
 * smaller invented model would demonstrate nothing.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadMjcfBuiltin } from '../src/main/embodiment/mjcf-builtins.ts';
import { checkInvariants } from '../src/shared/invariants/index.ts';
import { workspaceMarkers } from '../src/renderer/src/stations/code/workspace-markers.ts';
import type { WorkspaceDiagnostic } from '../src/shared/workspace.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = process.env['KEPLER_MENAGERIE'] ?? path.join(ROOT, '.cache', 'conformance', 'mujoco-menagerie');
const available = existsSync(CACHE);

const MODELS = ['panda', 'g1', 'stretch', 'crazyflie'] as const;

/** The published models whose source leaves a link without collision geometry, with the count. */
const WARNINGS: Record<string, number> = { panda: 0, g1: 2, stretch: 1, crazyflie: 0 };

describe('the physical check over the four published models', () => {
  it.skipIf(!available)('finds no error in any of the four, and names the collision gaps it does find', () => {
    for (const id of MODELS) {
      const embodiment = loadMjcfBuiltin(id, CACHE);
      expect(embodiment, `${id} is in the pinned cache`).not.toBeNull();
      if (embodiment === null) continue;
      const report = checkInvariants({ embodiment });
      expect(report.findings.filter((finding) => finding.severity === 'error'), `${id} has no physical contradiction`).toEqual([]);
      expect(report.findings.map((finding) => finding.code), `${id} warnings`).toEqual(
        Array.from({ length: WARNINGS[id] ?? 0 }, () => 'COLLISION_GEOMETRY_MISSING'),
      );
    }
  });

  it.skipIf(!available)('catches a planted degree lie in a published model and marks the line', () => {
    const embodiment = loadMjcfBuiltin('panda', CACHE);
    expect(embodiment).not.toBeNull();
    if (embodiment === null) return;
    const revolute = embodiment.joints.find((joint) => joint.kind === 'revolute' && joint.limits !== null);
    expect(revolute).toBeDefined();
    if (revolute?.limits === null || revolute?.limits === undefined) return;
    const lying = {
      ...embodiment,
      joints: embodiment.joints.map((joint) =>
        joint.name === revolute.name ? { ...joint, limits: { ...revolute.limits!, upper: 170, lower: -170 } } : joint,
      ),
    };
    const report = checkInvariants({ embodiment: lying });
    const lie = report.findings.find((finding) => finding.code === 'UNITS_SUSPECT_DEGREES');
    expect(lie?.subject).toBe(revolute.name);
    expect(report.findings.filter((finding) => finding.severity === 'error')).toEqual([]);

    const line = lie?.evidence?.line ?? 1;
    const diagnostic: WorkspaceDiagnostic = {
      id: 'diagnostic:planted',
      status: 'found',
      evidence: [{ file: lie?.evidence?.file ?? 'panda.xml', line }],
      reason: lie?.sentence ?? '',
      code: 'UNITS_SUSPECT_DEGREES',
      severity: 'warning',
      message: lie?.sentence ?? '',
      subject: revolute.name,
      physicalFix: { kind: 'joint-angle-unit', joint: revolute.name, unit: 'deg' },
    };
    const markers = workspaceMarkers([diagnostic], diagnostic.evidence[0]!.file, { Error: 8, Warning: 4, Info: 2 });
    expect(markers).toHaveLength(1);
    expect(markers[0]?.startLineNumber).toBe(line);
  });
});
