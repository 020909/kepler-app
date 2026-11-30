// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { solverEjections, EJECTION_DEPTH_M, EJECTION_MOVE_M } from '../src/main/audit/physics.ts';
import type { PhysicsLogRow } from '../src/main/generate/physics.ts';

function row(overrides: Partial<PhysicsLogRow> = {}): PhysicsLogRow {
  return {
    phase: 'evaluation',
    episode: 0,
    frame: 0,
    time: 0,
    cup: [0.2, -0.1, 0.8],
    drawer: 0.04,
    state: [0, 0, 0, 0, 0, 1.7],
    action: [0, 0, 0, 0, 0, 1.7],
    contacts: [],
    solver: { iterations: 1, nefc: 0, ncon: 0, warnings: [], warningsDelta: [] },
    events: [],
    maxSubstepMoveM: 0,
    maxContactDepthM: 0,
    ...overrides,
  };
}

describe('the solver-ejection check', () => {
  it('says nothing about a clean episode', () => {
    expect(solverEjections([row({ frame: -1 }), row({ frame: 0 }), row({ frame: 1 })])).toEqual([]);
  });

  it('flags a large substep move out of a deep contact, and names the frame', () => {
    const rows = [
      row({ frame: -1 }),
      row({ frame: 7, maxSubstepMoveM: EJECTION_MOVE_M + 0.002, maxContactDepthM: -EJECTION_DEPTH_M - 0.001, contacts: [{ geomA: 'cup_wall_00', geomB: 'table_box', bodyA: 'cup', bodyB: 'table', dist: -0.003, pos: [0, 0, 0], normal: [0, 0, 1], force: [8, 0, 0, 0, 0, 0] }] }),
    ];
    const flags = solverEjections(rows);
    expect(flags).toHaveLength(1);
    expect(flags[0]?.frame).toBe(7);
    expect(flags[0]?.detail).toContain('in one substep');
    expect(flags[0]?.detail).toContain('table');
  });

  it('does not call a release a fault: a frame-level fall is not a substep ejection', () => {
    const rows = [row({ frame: -1 }), row({ frame: 96, cup: [0.2, -0.1, 0.79], maxSubstepMoveM: 0.0005, maxContactDepthM: -0.0025 })];
    expect(solverEjections(rows)).toEqual([]);
  });

  it('takes the backend event when the simulator saw it first', () => {
    const rows = [row({ frame: -1 }), row({ frame: 3, events: [{ kind: 'ejection', body: 'cup', at: 0.1, distanceM: 0.006, penetrationM: -0.003, withBody: 'drawer' }] })];
    const flags = solverEjections(rows);
    expect(flags).toHaveLength(1);
    expect(flags[0]?.evidence['source']).toBe('backend-event');
  });

  it('flags a solver warning that exhausted a constraint buffer', () => {
    const rows = [row({ frame: -1 }), row({ frame: 2, solver: { iterations: 1, nefc: 0, ncon: 4, warnings: [0, 1, 0, 0], warningsDelta: [0, 1, 0, 0] } })];
    const flags = solverEjections(rows);
    expect(flags).toHaveLength(1);
    expect(flags[0]?.detail).toContain('contact-full');
  });

  it('reports one flag per episode even when several frames qualify', () => {
    const rows = [
      row({ frame: -1 }),
      row({ frame: 1, maxSubstepMoveM: 0.006, maxContactDepthM: -0.004 }),
      row({ frame: 2, maxSubstepMoveM: 0.007, maxContactDepthM: -0.005 }),
    ];
    expect(solverEjections(rows)).toHaveLength(1);
  });
});
