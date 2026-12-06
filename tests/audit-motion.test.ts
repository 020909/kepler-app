// @vitest-environment node
/**
 * The audit's new motion checks, on numbers rather than a simulator.
 *
 * A joint limit is a declared range and a state outside it; a teleport, a velocity spike and a jerk
 * spike are discontinuities in the logged cup path. Each test builds the smallest log that shows the
 * fault and the smallest log that does not, so a check that fires on everything fails as loudly as
 * one that never fires.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { EpisodeFrames } from '../src/shared/audit.ts';
import type { PhysicsLogRow } from '../src/main/generate/physics.ts';
import { auditEpisode, checkJointLimits } from '../src/main/audit/checks.ts';
import { auditPhysics, jerkSpikes, teleportEvents, velocitySpikes } from '../src/main/audit/physics.ts';

const made: string[] = [];

afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

function row(frame: number, cup: readonly [number, number, number], contacts = 0): PhysicsLogRow {
  return {
    phase: 'demonstration',
    episode: 0,
    frame,
    time: 1 + frame * 0.01,
    cup,
    tool: [0, 0, 0],
    drawer: 0,
    state: [0, 0, 0, 0, 0, 0],
    action: [0, 0, 0, 0, 0, 0],
    contacts: Array.from({ length: contacts }, (_unused, index) => ({
      geomA: `a${String(index)}`,
      geomB: 'cup',
      bodyA: 'table',
      bodyB: 'cup',
      dist: -0.001,
      pos: [0, 0, 0],
      normal: [0, 0, 1],
      force: [1, 0, 0, 0, 0, 0],
    })),
    solver: { iterations: 0, nefc: 0, ncon: contacts, warnings: [], warningsDelta: [] },
    events: [],
    maxSubstepMoveM: 0,
    maxContactDepthM: 0,
  };
}

async function logFile(rows: readonly PhysicsLogRow[], succeeded: boolean): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'kepler-motion-'));
  made.push(dir);
  const lines = [
    JSON.stringify({ kind: 'episode', phase: 'demonstration', episode: 0, succeeded }),
    ...rows.map((one) => JSON.stringify(one)),
  ];
  await writeFile(path.join(dir, 'step-log.jsonl'), `${lines.join('\n')}\n`);
  return dir;
}

describe('joint limits', () => {
  const frames = (states: readonly (readonly number[])[]): EpisodeFrames => ({
    episode: 4,
    fps: 30,
    timestamps: states.map((_unused, index) => index / 30),
    frameIndices: states.map((_unused, index) => index),
    states,
    actions: states,
  });

  it('flags one joint outside its declared travel, with the value and both bounds', () => {
    const flagged = checkJointLimits({ ...frames([[0, 1], [3, 1]]), jointLimits: [{ lower: -1, upper: 2 }, null], jointNames: ['shoulder', 'wrist'] });
    expect(flagged).toHaveLength(1);
    expect(flagged[0]).toMatchObject({
      kind: 'joint-limit',
      episode: 4,
      frame: 1,
      evidence: { joint: 0, value: 3, lower: -1, upper: 2 },
    });
    expect(flagged[0]?.detail).toContain('shoulder');
  });

  it('stays quiet inside the limit and when a joint declares none', () => {
    expect(checkJointLimits({ ...frames([[0, 9]]), jointLimits: [{ lower: -1, upper: 2 }, null] })).toEqual([]);
    expect(checkJointLimits(frames([[99, 99]]))).toEqual([]);
  });

  it('runs as part of auditEpisode, beside the existing range check', () => {
    const flags = auditEpisode({ ...frames([[0], [3]]), jointLimits: [{ lower: -1, upper: 2 }] });
    expect(flags.map((one) => one.kind)).toContain('joint-limit');
  });
});

describe('the cup path', () => {
  it('flags a frame-to-frame move too large for contact, once', () => {
    const flags = teleportEvents([row(-1, [0, 0, 0]), row(0, [0, 0, 0]), row(1, [0.5, 0, 0]), row(2, [1, 0, 0])]);
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({ check: 'teleport', episode: 0, frame: 1, evidence: { distanceM: 0.5 } });
  });

  it('does not call a move in contact a teleport', () => {
    expect(teleportEvents([row(-1, [0, 0, 0]), row(0, [0, 0, 0], 1), row(1, [0.5, 0, 0], 1)])).toEqual([]);
    // A normal grasp-size move is not a teleport either.
    expect(teleportEvents([row(0, [0, 0, 0]), row(1, [0.1, 0, 0])])).toEqual([]);
  });

  it('flags a speed no arm in the scene can drive, and stays quiet below it', () => {
    const fast = velocitySpikes([row(0, [0, 0, 0]), row(1, [0.1, 0, 0])]);
    expect(fast).toHaveLength(1);
    expect(fast[0]).toMatchObject({ check: 'velocity-spike', frame: 1 });
    expect(Number(fast[0]?.evidence['speedMps'])).toBeCloseTo(10, 6);
    expect(velocitySpikes([row(0, [0, 0, 0]), row(1, [0.01, 0, 0])])).toEqual([]);
  });

  it('flags a sharp acceleration change over four frames, once', () => {
    const flags = jerkSpikes([row(-1, [0, 0, 0]), row(0, [0, 0, 0]), row(1, [0, 0, 0]), row(2, [0, 0, 0]), row(3, [0.01, 0, 0])]);
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({ check: 'jerk-spike', episode: 0, frame: 3 });
    expect(Number(flags[0]?.evidence['jerkMps3'])).toBeGreaterThan(500);
    expect(jerkSpikes([row(0, [0, 0, 0]), row(1, [0.001, 0, 0]), row(2, [0.002, 0, 0]), row(3, [0.003, 0, 0])])).toEqual([]);
  });

  it('counts a teleport only when the episode failed', async () => {
    const rows = [row(-1, [0, 0, 0]), row(0, [0, 0, 0]), row(1, [0.5, 0, 0])];
    const failed = await auditPhysics(await logFile(rows, false));
    expect(failed.flags.some((one) => one.check === 'teleport')).toBe(true);
    expect(failed.sentence).toContain('1 teleport');
    const succeeded = await auditPhysics(await logFile(rows, true));
    expect(succeeded.flags).toEqual([]);
    expect(succeeded.sentence).toContain('no failures to audit');
  });
});
