// @vitest-environment node
/** The discovery diagnostics become markers on the file and line their evidence names. */
import { describe, expect, it } from 'vitest';
import { workspaceMarkers } from '../src/renderer/src/stations/code/workspace-markers.ts';
import type { WorkspaceDiagnostic } from '../src/shared/workspace.ts';

const base: WorkspaceDiagnostic = {
  id: 'diagnostic:mass',
  status: 'found',
  evidence: [{ file: 'project/robot.urdf', line: 44 }],
  reason: 'a free body has no mass',
  code: 'MASS_MISSING_DYNAMIC',
  severity: 'error',
  message: 'link wrist is dynamic and has no mass',
};

describe('workspace markers', () => {
  it('maps error, warning and info to the editor severities for the matching file only', () => {
    const markers = workspaceMarkers(
      [
        base,
        { ...base, id: 'diagnostic:warn', severity: 'warning', code: 'FRAME_GAP' },
        { ...base, id: 'diagnostic:info', severity: 'info', code: 'UNITS_SUSPECT_DEGREES' },
        { ...base, id: 'diagnostic:other', evidence: [{ file: 'project/other.urdf', line: 3 }] },
      ],
      'project/robot.urdf',
      { Error: 8, Warning: 4, Info: 2 },
    );
    expect(markers.map((marker) => marker.severity)).toEqual([8, 4, 2]);
    expect(markers.map((marker) => marker.startLineNumber)).toEqual([44, 44, 44]);
    expect(markers[0]?.message).toContain('MASS_MISSING_DYNAMIC');
    expect(markers).toHaveLength(3);
  });

  it('returns no markers for a file with no diagnostics', () => {
    expect(workspaceMarkers([base], 'project/other.urdf', { Error: 8, Warning: 4, Info: 2 })).toEqual([]);
  });
});
