/**
 * Beta hardening: on DROID-100 every episode was flagged "at the limit" because its gripper command
 * (open or closed) sits at its own bound on most frames. That is its normal state, not clipping.
 */
import { describe, expect, it } from 'vitest';
import { rankQuality } from '../src/main/data/quality.ts';

function episode(index: number, arm: (t: number) => number, gripper: (t: number) => number) {
  const n = 120;
  const timestamps = Array.from({ length: n }, (_, t) => t / 10);
  const actions = timestamps.map((_, t) => [arm(t), gripper(t)]);
  return { episode: index, timestamps, states: actions, actions };
}

describe('clipping and a gripper (beta)', () => {
  it('does not call an open/closed gripper clipped', () => {
    const ranked = rankQuality([
      episode(0, (t) => Math.sin(t / 9), (t) => (t < 60 ? 0 : 1)),
      episode(1, (t) => Math.cos(t / 7), (t) => (t < 30 ? 0 : 1)),
    ], 10);
    expect(ranked.flatMap((one) => one.flags.map((flag) => flag.code))).not.toContain('saturated');
  });

  it('still calls a command clipped when one episode sits at a bound the rest of the dataset rarely touches', () => {
    const calm = Array.from({ length: 30 }, (_, i) => episode(i + 1, (t) => 0.3 * Math.sin((t + i) / 7), (t) => (t < 60 ? 0 : 1)));
    // Episode 0 is pinned at 0.5 on 10 of its 120 frames: about 0.3 % of the dataset, 8 % of the episode.
    const pinned = episode(0, (t) => (t >= 50 && t < 60 ? 0.5 : 0.3 * Math.sin(t / 7)), (t) => (t < 60 ? 0 : 1));
    const ranked = rankQuality([pinned, ...calm], 10);
    expect(ranked.find((one) => one.episode === 0)?.flags.map((flag) => flag.code)).toContain('saturated');
    expect(ranked.filter((one) => one.flags.some((flag) => flag.code === 'saturated')).map((one) => one.episode)).toEqual([0]);
  });

  it('does not call a bound the whole dataset works at (normalised ±1 actions) clipped', () => {
    const working = Array.from({ length: 10 }, (_, i) => episode(i, (t) => Math.max(-1, Math.min(1, 1.4 * Math.sin((t + 3 * i) / 6))), (t) => (t < 60 ? 0 : 1)));
    expect(rankQuality(working, 10).flatMap((one) => one.flags.map((flag) => flag.code))).not.toContain('saturated');
  });
});

describe('dropped frames at a high rate (beta)', () => {
  it('ignores millisecond jitter on a 500 Hz stream and still sees a 200 ms stall', () => {
    const at = (stall: boolean) => {
      const timestamps: number[] = [];
      let t = 0;
      for (let i = 0; i < 1000; i += 1) {
        t += i % 3 === 0 ? 0.005 : 0.001;
        if (stall && i === 500) t += 0.2;
        timestamps.push(t);
      }
      const actions = timestamps.map((x) => [Math.sin(x * 3), Math.cos(x * 2)]);
      return { episode: stall ? 1 : 0, timestamps, states: actions, actions };
    };
    const ranked = rankQuality([at(false), at(true)], 400);
    expect(ranked.find((one) => one.episode === 0)?.flags.map((flag) => flag.code)).not.toContain('gaps');
    expect(ranked.find((one) => one.episode === 1)?.flags.map((flag) => flag.code)).toContain('gaps');
  });
});
