/** Launch, moment 1: every flag says when in the episode it happens, so a click opens it there. */
import { describe, expect, it } from 'vitest';
import { rankQuality } from '../src/main/data/quality.ts';

function episode(index: number, options: { stallAt?: number; idleTailFrom?: number } = {}) {
  const fps = 10;
  const timestamps: number[] = [];
  const actions: number[][] = [];
  let t = 0;
  for (let i = 0; i < 120; i += 1) {
    if (options.stallAt !== undefined && i === options.stallAt * fps) t += 0.4;
    timestamps.push(t);
    const moving = options.idleTailFrom === undefined || i < options.idleTailFrom * fps;
    actions.push(moving ? [Math.sin((i + index) / 6), Math.cos((i + 2 * index) / 8)] : actions[actions.length - 1]!.slice());
    t += 1 / fps;
  }
  return { episode: index, timestamps, states: actions, actions };
}

describe('when a problem happens (launch)', () => {
  it('puts a dropped-frame flag at the stall and an idle tail where the arm stops', () => {
    const calm = Array.from({ length: 8 }, (_, i) => episode(i + 2));
    const ranked = rankQuality([episode(0, { stallAt: 7 }), episode(1, { idleTailFrom: 8 }), ...calm], 10);
    const gaps = ranked.find((one) => one.episode === 0)?.flags.find((flag) => flag.code === 'gaps');
    expect(gaps?.at).toBeCloseTo(6.9, 1);
    const idle = ranked.find((one) => one.episode === 1)?.flags.find((flag) => flag.code === 'idle');
    expect(idle?.at).toBeGreaterThan(7.5);
    expect(idle?.at).toBeLessThan(8.5);
  });
});
