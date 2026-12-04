// @vitest-environment node
/** K31 (M7): driving the simulated PushT rig by hand, so takes record a person's demonstration. */
import { describe, expect, it } from 'vitest';
import { Teleop, TELEOP_SPEED } from '../src/main/recorder/teleop.ts';

const at = (x: number, y: number) => ({ joints: [x, y], at: 0 }) as never;

describe('the keyboard operator', () => {
  it('starts from where the agent is and moves the held direction each frame', () => {
    const teleop = new Teleop();
    teleop.setMode(true);
    teleop.input(1, 0);
    expect(teleop.step(at(100, 200))).toEqual([100 + TELEOP_SPEED, 200]);
    expect(teleop.step(at(999, 999))).toEqual([100 + 2 * TELEOP_SPEED, 200]);
    teleop.input(0, -1);
    expect(teleop.step(at(0, 0))).toEqual([100 + 2 * TELEOP_SPEED, 200 - TELEOP_SPEED]);
  });

  it('keeps the agent inside the table', () => {
    const teleop = new Teleop();
    teleop.setMode(true);
    teleop.input(-1, -1);
    let last: readonly number[] = [];
    for (let i = 0; i < 100; i += 1) last = teleop.step(at(40, 40));
    expect(last).toEqual([16, 16]);
  });

  it('reads anything that is not -1, 0 or 1 as clamped or still, and resets when switched', () => {
    const teleop = new Teleop();
    expect(teleop.input(7, 'left')).toEqual({ dx: 1, dy: 0 });
    teleop.setMode(true);
    expect(teleop.active).toBe(true);
    expect(teleop.step(at(50, 60))).toEqual([50, 60]);
    teleop.setMode(false);
    expect(teleop.active).toBe(false);
  });
});
