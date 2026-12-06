/**
 * The 0–100 quality score (A1).
 *
 * A score is only useful if a person can explain it: 100 means none of the documented checks fired,
 * every fired check takes a documented number of points, the components add up, and the three worst
 * reasons are carried with the score. These tests pin those promises and the ranking direction.
 */
import { describe, expect, it } from 'vitest';
import { rankQuality, type EpisodeSignal } from '../src/main/data/quality.ts';

const FPS = 30;

/** A smooth reach: one slow sinusoid per axis, no idle, no gap, no clipping. */
function reach(frames: number, options: { noise?: number; idleHead?: number } = {}): EpisodeSignal {
  const noise = options.noise ?? 0;
  const idleHead = options.idleHead ?? 0;
  const actions: number[][] = [];
  const states: number[][] = [];
  const timestamps: number[] = [];
  for (let i = 0; i < frames; i += 1) {
    const t = i / frames;
    const still = i < idleHead;
    const wiggle = noise === 0 ? 0 : noise * Math.sin(i * 2.7);
    actions.push([still ? 0 : Math.sin((Math.PI / 2) * t) + wiggle, still ? 0 : Math.cos((Math.PI / 2) * t) - wiggle]);
    states.push([actions[i]![0]!, actions[i]![1]!]);
    timestamps.push(i / FPS);
  }
  return { episode: 0, timestamps, states, actions };
}

describe('the 0–100 quality score', () => {
  it('gives a clean episode 100 and a documented split of the points it lost', () => {
    const signals = Array.from({ length: 8 }, (_, episode) => ({ ...reach(120), episode }));
    const ranked = rankQuality(signals, FPS);
    for (const entry of ranked) {
      expect(entry.score, `episode ${entry.episode}`).toBe(100);
      expect(entry.flags).toEqual([]);
      expect(Object.values(entry.components).every((points) => points === 0)).toBe(true);
      expect(entry.reasons).toEqual([]);
    }
  });

  it('keeps every score an integer from 0 to 100 and makes the components add up', () => {
    const bad = { ...reach(120, { noise: 0.2 }), episode: 9 };
    const idle = { ...reach(120, { idleHead: 90 }), episode: 10 };
    const ranked = rankQuality([reach(120), bad, idle], FPS);
    for (const entry of ranked) {
      expect(Number.isInteger(entry.score)).toBe(true);
      expect(entry.score).toBeGreaterThanOrEqual(0);
      expect(entry.score).toBeLessThanOrEqual(100);
      const total = Object.values(entry.components).reduce((sum, points) => sum + points, 0);
      expect(Math.round(100 - total), `episode ${entry.episode}`).toBe(entry.score);
    }
  });

  it('sorts the worst score first and names at most three reasons, largest first', () => {
    const signals = [
      { ...reach(120), episode: 0 },
      { ...reach(120, { noise: 0.2 }), episode: 1 },
      { ...reach(120, { idleHead: 90 }), episode: 2 },
      { ...reach(18), episode: 3 },
    ];
    const ranked = rankQuality(signals, FPS);
    const scores = ranked.map((entry) => entry.score);
    expect([...scores].sort((a, b) => a - b)).toEqual(scores);
    expect(ranked[0]!.score).toBeLessThan(100);
    for (const entry of ranked) {
      expect(entry.reasons.length).toBeLessThanOrEqual(3);
      const points = entry.reasons.map((reason) => reason.points);
      expect([...points].sort((a, b) => b - a)).toEqual(points);
      for (const reason of entry.reasons) {
        expect(reason.sentence.length).toBeGreaterThan(20);
        expect(entry.flags.some((flag) => flag.code === reason.code)).toBe(true);
      }
    }
  });

  it('reports peak jerk and dead time as measurements, not as extra flags', () => {
    const calm = rankQuality([reach(120)], FPS)[0]!;
    const rough = rankQuality([{ ...reach(120, { noise: 0.2 }), episode: 1 }], FPS)[0]!;
    expect(rough.peakJerk).toBeGreaterThan(calm.peakJerk);
    expect(calm.deadShare).toBe(0);
    const idle = rankQuality([{ ...reach(120, { idleHead: 60 }), episode: 2 }], FPS)[0]!;
    expect(idle.deadShare).toBeGreaterThan(0.4);
    expect(idle.flags.some((flag) => flag.code === 'idle')).toBe(true);
  });

  it('is deterministic for the same signals', () => {
    const signals = [{ ...reach(120, { noise: 0.1 }), episode: 1 }];
    expect(rankQuality(signals, FPS)).toEqual(rankQuality(signals, FPS));
  });
});
