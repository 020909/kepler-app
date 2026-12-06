// @vitest-environment node
/**
 * Failure archetypes: evidence in, cards out.
 *
 * Every test supplies the evidence a real audit or measurement would have written. Nothing here
 * classifies a flag on its own: an episode must also have a failed outcome, and a rule with no
 * evidence must produce no card.
 */
import { describe, expect, it } from 'vitest';
import type { AuditFlag } from '../src/shared/audit.ts';
import type { FailureOutcome, MotionFlag } from '../src/shared/archetypes.ts';
import { ARCHETYPE_ORDER, PRE_GRASP_FRAMES, classifyFailures } from '../src/shared/archetypes.ts';
import type { PhysicsFlag } from '../src/shared/physics-audit.ts';

const failed = (episode: number, extra: Partial<FailureOutcome> = {}): FailureOutcome => ({ episode, success: false, ...extra });
const passed = (episode: number): FailureOutcome => ({ episode, success: true });

const stall = (episode: number, frame: number | null): AuditFlag => ({
  kind: 'stall',
  episode,
  frame,
  detail: `nothing moves from frame ${String(frame)} for 8 frames`,
  evidence: { frames: 8 },
});

const ejection = (episode: number, frame: number): PhysicsFlag => ({
  check: 'solver-ejection',
  phase: 'evaluation-trained',
  episode,
  frame,
  detail: `the cup moved 12 mm in one substep at frame ${String(frame)}`,
  evidence: { substepMoveM: 0.012 },
});

const stuck = (episode: number, frame: number): PhysicsFlag => ({
  check: 'stuck-to-gripper',
  phase: 'evaluation-trained',
  episode,
  frame,
  detail: `the cup followed the open jaw for 6 frames at frame ${String(frame)}`,
  evidence: { followFrames: 6 },
});

const wrist = (episode: number, frame: number, reversals: number): MotionFlag => ({
  kind: 'wrist-oscillation',
  episode,
  frame,
  reversals,
});

const saturation = (episode: number, frame: number, joint = 'wrist_roll'): MotionFlag => ({
  kind: 'joint-saturation',
  episode,
  frame,
  joint,
  value: 1.745,
  limit: 1.745,
});

describe('classifyFailures', () => {
  it('classifies a pre-grasp stall from a stall flag before the grasp', () => {
    const cards = classifyFailures({
      audit: [stall(0, 4)],
      physics: [],
      outcomes: [failed(0)],
    });
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: 'pre-grasp-stall', count: 1, severity: 'warn' });
    expect(cards[0]?.evidence).toEqual([
      expect.objectContaining({ episode: 0, frame: 4, source: 'audit' }),
    ]);
    expect(cards[0]?.sentence).toContain('episode 0, frame 4');
    expect(cards[0]?.frameHref(0, 4)).toBe('#episode-0-frame-4');
  });

  it('classifies a mid-trajectory drop from an ejection or a stuck jaw after the grasp', () => {
    const cards = classifyFailures({
      audit: [],
      physics: [ejection(2, PRE_GRASP_FRAMES + 1), stuck(2, 70)],
      outcomes: [failed(2)],
    });
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: 'mid-trajectory-drop', count: 1, severity: 'critical' });
    // Two flags in one episode are two pieces of evidence but one failed episode.
    expect(cards[0]?.evidence).toHaveLength(2);
    expect(cards[0]?.evidence.map((one) => one.source)).toEqual(['physics', 'physics']);
  });

  it('classifies wrist oscillation only at three or more measured reversals', () => {
    const cards = classifyFailures({
      audit: [],
      physics: [],
      outcomes: [failed(4)],
      motion: [wrist(4, 30, 2), wrist(4, 31, 5)],
    });
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: 'wrist-oscillation', count: 1 });
    expect(cards[0]?.evidence).toHaveLength(1);
    expect(cards[0]?.evidence[0]?.frame).toBe(31);
    expect(cards[0]?.sentence).toContain('reversed direction 5 times');
  });

  it('classifies joint saturation only when the measured value reaches the limit', () => {
    const cards = classifyFailures({
      audit: [],
      physics: [],
      outcomes: [failed(5)],
      motion: [saturation(5, 42)],
    });
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: 'joint-saturation', count: 1, severity: 'critical' });
    expect(cards[0]?.evidence[0]?.detail).toContain('wrist_roll');
  });

  it('classifies an early timeout from an explicit timeout or a short episode', () => {
    const cards = classifyFailures({
      audit: [],
      physics: [],
      outcomes: [failed(6, { timedOut: true }), failed(7, { frames: 10, expectedFrames: 100 })],
    });
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: 'early-timeout', count: 2, severity: 'info' });
    expect(cards[0]?.evidence.map((one) => one.episode)).toEqual([6, 7]);
  });

  it('orders every archetype in the fixed order, whatever order the inputs arrive in', () => {
    const cards = classifyFailures({
      audit: [stall(0, 2)],
      physics: [ejection(0, 80)],
      outcomes: [failed(0, { timedOut: true })],
      motion: [wrist(0, 40, 4), saturation(0, 50)],
    });
    expect(cards.map((one) => one.id)).toEqual(ARCHETYPE_ORDER);
  });

  it('never counts a successful episode, a later stall, a missing outcome, or weak evidence', () => {
    const cards = classifyFailures({
      audit: [stall(0, 2), stall(1, PRE_GRASP_FRAMES + 40)],
      physics: [ejection(1, 90)],
      outcomes: [passed(0), failed(1)],
      motion: [wrist(1, 30, 1)],
    });
    // Episode 1's stall is after the grasp and its wrist evidence is below the threshold; the
    // ejection is after the grasp, so mid-trajectory-drop is the only shape.
    expect(cards.map((one) => one.id)).toEqual(['mid-trajectory-drop']);
    expect(cards[0]?.count).toBe(1);

    const noOutcome = classifyFailures({ audit: [stall(2, 3)], physics: [ejection(2, 80)], outcomes: [] });
    expect(noOutcome).toEqual([]);
  });

  it('counts distinct episodes, not flags, and keeps deterministic evidence order', () => {
    const cards = classifyFailures({
      audit: [stall(3, 7), stall(1, 4), stall(3, 8)],
      physics: [],
      outcomes: [failed(3), failed(1)],
    });
    expect(cards).toHaveLength(1);
    expect(cards[0]?.count).toBe(2);
    expect(cards[0]?.evidence.map((one) => [one.episode, one.frame])).toEqual([
      [1, 4],
      [3, 7],
      [3, 8],
    ]);
    expect(cards[0]?.frameHref(3, null)).toBe('#episode-3');
  });
});
