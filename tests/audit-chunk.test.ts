// @vitest-environment node
/**
 * The two chunking checks, on numbers rather than a recording.
 *
 * Each case builds the smallest stream that shows the fault and the smallest one that does not:
 * a smooth curve has to raise nothing, and only a repeated boundary is a seam. The lag case is
 * built at a frequency high enough for a two-frame shift to change the correlation, because that
 * is the only regime where calling a skew a skew is honest.
 */
import { describe, expect, it } from 'vitest';
import type { EpisodeFrames } from '../src/shared/audit.ts';
import { actionStateLag, chunkSeams } from '../src/main/audit/chunk.ts';
import { auditEpisode } from '../src/main/audit/checks.ts';

const FPS = 10;

function frames(actions: readonly (readonly number[])[], states: readonly (readonly number[])[] = actions, episode = 0): EpisodeFrames {
  return {
    episode,
    fps: FPS,
    timestamps: actions.map((_unused, index) => index / FPS),
    frameIndices: actions.map((_unused, index) => index),
    states: states.map((row) => [...row]),
    actions: actions.map((row) => [...row]),
  };
}

/** A smooth curve: no single step stands out, so nothing here is a boundary. */
const smooth = (count: number): number[][] => Array.from({ length: count }, (_unused, index) => [Math.sin(index / 6) * 0.2]);

/**
 * A curve replayed in chunks of `period` frames, each chunk offset from the last.
 *
 * This is what an open-loop policy's recording looks like at a boundary: the step between the last
 * frame of one chunk and the first of the next is far larger than any step inside a chunk.
 */
const chunked = (count: number, period: number, offset = 0.6): number[][] =>
  Array.from({ length: count }, (_unused, index) => [Math.sin(index / 6) * 0.2 + Math.floor(index / period) * offset]);

describe('action-chunk seams', () => {
  it('finds the boundaries of a 16-frame chunk and names the period', () => {
    const flags = chunkSeams(frames(chunked(64, 16)));
    expect(flags.map((flag) => flag.kind)).toEqual(['chunk-seam', 'chunk-seam', 'chunk-seam']);
    expect(flags.map((flag) => flag.frame)).toEqual([16, 32, 48]);
    expect(flags[0]?.evidence['period']).toBe(16);
    expect(flags[0]?.evidence['seams']).toBe(3);
    expect(flags[0]?.detail).toMatch(/repeat every 16 frames/);
    expect(flags[0]?.detail).toMatch(/chunk boundary/);
  });

  it('raises nothing on a smooth curve', () => {
    expect(chunkSeams(frames(smooth(96)))).toEqual([]);
  });

  it('does not call two jumps a chunk: a correction is not a boundary', () => {
    expect(chunkSeams(frames(chunked(40, 16)))).toEqual([]);
  });

  it('is composed into the episode audit', () => {
    const kinds = auditEpisode(frames(chunked(64, 16))).map((flag) => flag.kind);
    expect(kinds).toContain('chunk-seam');
  });
});

describe('action and state lag', () => {
  /** The state follows a 15-frame oscillation; the action is the same curve two frames earlier. */
  const state = (index: number): number[] => [Math.sin(index / 2.5)];
  const lead = (count: number, leadBy: number): { actions: number[][]; states: number[][] } => ({
    actions: Array.from({ length: count }, (_unused, index) => state(index + leadBy)),
    states: Array.from({ length: count }, (_unused, index) => state(index)),
  });

  it('flags an action that leads the state by two frames', () => {
    const { actions, states } = lead(96, 2);
    const flags = actionStateLag(frames(actions, states));
    expect(flags).toHaveLength(1);
    expect(flags[0]?.kind).toBe('action-lag');
    expect(flags[0]?.evidence['lag']).toBe(2);
    expect(flags[0]?.detail).toMatch(/action is ahead of the state/);
    expect(Number(flags[0]?.evidence['atLag'])).toBeGreaterThan(0.9);
  });

  it('raises nothing when the action and the state are in step', () => {
    const { actions, states } = lead(96, 0);
    expect(actionStateLag(frames(actions, states))).toEqual([]);
  });

  it('raises nothing on a constant-speed action, where there is no clock to compare', () => {
    const actions = Array.from({ length: 96 }, (_unused, index) => [index * 0.02]);
    const states = Array.from({ length: 96 }, (_unused, index) => [Math.sin(index / 2.5)]);
    expect(actionStateLag(frames(actions, states))).toEqual([]);
  });
});
