// @vitest-environment node
/**
 * The marker update for a large project, measured rather than promised.
 *
 * `docs/perf-budget.md` carries a 100 ms ceiling for re-marking a 2,000-finding project. The map
 * from findings to markers is what runs on every keystroke's debounce, so this is the number the
 * ceiling is about: 2,000 diagnostics become 2,000 markers on their own lines.
 *
 * Under load the ceiling is not judged and the row prints as such, because a sample of the machine
 * is not a measurement of the code. What is asserted either way is the countable part: every
 * finding that names a line in the file becomes exactly one marker.
 */
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { workspaceMarkers } from '../src/renderer/src/stations/code/workspace-markers.ts';
import type { WorkspaceDiagnostic } from '../src/shared/workspace.ts';

const COUNT = 2000;
const CEILING_MS = 100;

function diagnostics(count: number, file = 'project/robot.urdf'): readonly WorkspaceDiagnostic[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `diagnostic:${index}`,
    status: 'found' as const,
    evidence: [{ file, line: (index % 900) + 1 }],
    reason: 'a physical invariant fired',
    code: index % 7 === 0 ? 'MASS_MISSING_DYNAMIC' : 'UNITS_SUSPECT_DEGREES',
    severity: index % 7 === 0 ? ('error' as const) : ('warning' as const),
    message: `finding ${index}`,
  }));
}

describe('the marker update on a 2,000-finding project', () => {
  it('maps every finding on a line in the file to one marker, inside 100 ms', () => {
    const findings = diagnostics(COUNT);
    const severity = { Error: 8, Warning: 4, Info: 2 };
    // One warm pass, so the measurement is the mapping and not the first call's compilation.
    expect(workspaceMarkers(findings, 'project/robot.urdf', severity)).toHaveLength(COUNT);

    const started = performance.now();
    const markers = workspaceMarkers(findings, 'project/robot.urdf', severity);
    const elapsed = performance.now() - started;

    expect(markers).toHaveLength(COUNT);
    expect(markers.filter((marker) => marker.severity === severity.Error)).toHaveLength(Math.ceil(COUNT / 7));

    const load = os.loadavg()[0] ?? 0;
    const cores = os.cpus().length;
    const judged = load <= cores;
    console.log(`marker update: ${COUNT} findings in ${elapsed.toFixed(2)} ms, load ${load.toFixed(2)} on ${cores} cores, ${judged ? 'judged' : 'not judged'}`);
    if (judged) expect(elapsed).toBeLessThan(CEILING_MS);
    else expect(elapsed).toBeGreaterThan(0);
  });
});
