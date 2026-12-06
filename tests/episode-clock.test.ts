/**
 * The episode-local clock (B7).
 *
 * A v3 camera file is hours long and an episode inside it is seconds; the player must say the
 * episode's length, clamp to its span and name a frame inside it, never the file's own duration.
 */
import { describe, expect, it } from 'vitest';
import { episodeClock, episodeFrame, formatClock } from '../src/renderer/src/stations/cameras/episode-clock.ts';

describe('the episode clock', () => {
  it('reads a span inside a much longer file as the episode, not the file', () => {
    const clock = episodeClock(1200, 1218, 1209);
    expect(clock.duration).toBe(18);
    expect(clock.start).toBe(1200);
    expect(clock.end).toBe(1218);
    expect(clock.at).toBe(1209);
    expect(clock.fraction).toBeCloseTo(0.5, 9);
    expect(clock.label).toBe('00:18');
    expect(clock.clamped).toBe(false);
  });

  it('clamps a position before the span and after it, and says it clamped', () => {
    const early = episodeClock(1200, 1218, 1190);
    expect(early.at).toBe(1200);
    expect(early.fraction).toBe(0);
    expect(early.clamped).toBe(true);
    const late = episodeClock(1200, 1218, 1300);
    expect(late.at).toBe(1218);
    expect(late.fraction).toBe(1);
    expect(late.clamped).toBe(true);
  });

  it('has no duration for a zero, reversed, missing or non-finite span', () => {
    for (const clock of [
      episodeClock(10, 10, 5),
      episodeClock(20, 10, 15),
      episodeClock(null, null, 0),
      episodeClock(Number.NaN, 10, 5),
      episodeClock(0, Number.POSITIVE_INFINITY, 5),
    ]) {
      expect(clock.duration).toBe(0);
      expect(clock.label).toBe('00:00');
      expect(clock.fraction).toBe(0);
      expect(clock.at).toBe(0);
      expect(clock.clamped).toBe(true);
    }
  });

  it('formats an hour or more as h:mm:ss', () => {
    expect(episodeClock(0, 3725, 0).label).toBe('1:02:05');
    expect(formatClock(3600)).toBe('1:00:00');
    expect(formatClock(59.6)).toBe('01:00');
    expect(formatClock(18)).toBe('00:18');
    expect(formatClock(-1)).toBe('00:00');
  });

  it('keeps whole-file behaviour possible: no span means no episode length', () => {
    const whole = episodeClock(null, null, 2565);
    expect(whole.label).toBe('00:00');
    expect(whole.duration).toBe(0);
    expect(whole.at).toBe(0);
  });

  it('clamps the frame index to the episode’s own frames', () => {
    expect(episodeFrame(0, 30, 100)).toBe(0);
    expect(episodeFrame(1, 30, 100)).toBe(30);
    expect(episodeFrame(-2, 30, 100)).toBe(0);
    expect(episodeFrame(9.99, 30, 100)).toBe(99);
    expect(episodeFrame(1, 0, 100)).toBeNull();
    expect(episodeFrame(1, 30, 0)).toBeNull();
  });
});
