// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditPhysics, solverEjections, spawnedInsideSupport, stuckToGripper, EJECTION_DEPTH_M, EJECTION_MOVE_M, JAW_OPEN_COMMAND, STUCK_FRAMES } from '../src/main/audit/physics.ts';
import { StepLog } from '../src/main/audit/step-log.ts';
import type { PhysicsLogRow } from '../src/main/generate/physics.ts';

function row(overrides: Partial<PhysicsLogRow> = {}): PhysicsLogRow {
  return {
    phase: 'evaluation-trained',
    episode: 0,
    frame: 0,
    time: 0,
    cup: [0.2, -0.1, 0.8],
    tool: [0.2, -0.1, 0.83],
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


describe('objects spawned inside a support', () => {
  it('flags a reset whose cup already overlaps the table', () => {
    const rows = [
      row({ frame: -1, contacts: [{ geomA: 'cup_base', geomB: 'table_box', bodyA: 'cup', bodyB: 'table', dist: -0.003, pos: [0, 0, 0], normal: [0, 0, 1], force: [5, 0, 0, 0, 0, 0] }] }),
      row({ frame: 0 }),
    ];
    const flags = spawnedInsideSupport(rows);
    expect(flags).toHaveLength(1);
    expect(flags[0]?.check).toBe('spawned-inside-support');
    expect(flags[0]?.detail).toContain('table');
  });

  it('says nothing when the cup starts on the support', () => {
    const rows = [
      row({ frame: -1, contacts: [{ geomA: 'cup_base', geomB: 'table_box', bodyA: 'cup', bodyB: 'table', dist: -0.0002, pos: [0, 0, 0], normal: [0, 0, 1], force: [1, 0, 0, 0, 0, 0] }] }),
      row({ frame: 0 }),
    ];
    expect(spawnedInsideSupport(rows)).toEqual([]);
  });
});

describe('objects stuck to the gripper', () => {
  it('flags a cup that follows the retreating tool after the jaws were commanded open', () => {
    const rows = [row({ frame: -1, action: [0, 0, 0, 0, 0, 1.7] }), row({ frame: 30, action: [0, 0, 0, 0, 0, 0.0] })];
    for (let frame = 40; frame < 40 + STUCK_FRAMES + 1; frame += 1) {
      const x = 0.2 + 0.01 * (frame - 39);
      rows.push(row({ frame, action: [0, 0, 0, 0, 0, JAW_OPEN_COMMAND + 0.2], tool: [x, -0.1, 0.83], cup: [x, -0.1, 0.8] }));
    }
    const flags = stuckToGripper(rows);
    expect(flags).toHaveLength(1);
    expect(flags[0]?.check).toBe('stuck-to-gripper');
    expect(flags[0]?.detail).toContain('did not let go');
  });

  it('does not flag a normal release: the tool retreats and the cup stays', () => {
    const rows = [row({ frame: -1, action: [0, 0, 0, 0, 0, 1.7] }), row({ frame: 30, action: [0, 0, 0, 0, 0, 0.0] })];
    for (let frame = 40; frame < 40 + STUCK_FRAMES + 2; frame += 1) {
      const x = 0.2 + 0.01 * (frame - 39);
      rows.push(row({ frame, action: [0, 0, 0, 0, 0, JAW_OPEN_COMMAND + 0.2], tool: [x, -0.1, 0.83], cup: [0.2, -0.1, 0.8] }));
    }
    expect(stuckToGripper(rows)).toEqual([]);
  });
});

describe('a step log that cannot be written', () => {
  it('is reported rather than silently dropped', async () => {
    const parent = await mkdtemp(path.join(tmpdir(), 'kepler-log-'));
    const file = path.join(parent, 'not-a-directory');
    await writeFile(file, 'x');
    try {
      const log = new StepLog(path.join(file, 'physics'));
      log.add(row({ frame: 0 }));
      log.endEpisode('evaluation-trained', 0, true);
      const failures = await log.flush();
      expect(failures).toHaveLength(1);
      expect(failures[0]).toContain('evaluation-trained-0000');
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  });
});

describe('the audit over a folder', () => {
  it('blames only an episode that failed, not a successful one with the same motion', async () => {
    const folder = await mkdtemp(path.join(tmpdir(), 'kepler-audit-'));
    const episode = (succeeded: boolean, episode: number): string => {
      const lines = [
        JSON.stringify({ kind: 'episode', phase: 'evaluation-trained', episode, succeeded }),
        JSON.stringify(row({ frame: -1, episode, action: [0, 0, 0, 0, 0, 1.7] })),
        JSON.stringify(row({ frame: 30, episode, action: [0, 0, 0, 0, 0, 0] })),
      ];
      for (let frame = 40; frame < 40 + STUCK_FRAMES + 1; frame += 1) {
        const x = 0.2 + 0.01 * (frame - 39);
        lines.push(JSON.stringify(row({ frame, episode, action: [0, 0, 0, 0, 0, JAW_OPEN_COMMAND + 0.2], tool: [x, -0.1, 0.83], cup: [x, -0.1, 0.8] })));
      }
      return lines.join('\n');
    };
    try {
      await writeFile(path.join(folder, 'evaluation-0000.jsonl'), episode(false, 0) + '\n');
      await writeFile(path.join(folder, 'evaluation-0001.jsonl'), episode(true, 1) + '\n');
      const audit = await auditPhysics(folder);
      expect(audit.flags).toHaveLength(1);
      expect(audit.flags[0]?.episode).toBe(0);
      expect(audit.sentence).toContain('1 failed episode of 2');
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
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
