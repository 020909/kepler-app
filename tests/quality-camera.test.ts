/**
 * Camera span drift (A1).
 *
 * LeRobot v3 records, per episode and camera, the exact from/to timestamp of the footage that belongs
 * to it. A span that disagrees with frames / fps means the footage and the joints do not line up; a
 * span reused by two episodes means one of them shows the wrong take. Both are silent in the state and
 * action columns, which is why they are checked here rather than left to the eye.
 */
import { describe, expect, it } from 'vitest';
import { cameraSpanDrift, rankQuality, type EpisodeSignal } from '../src/main/data/quality.ts';

const FPS = 10;
const span = (fromTimestamp: number, toTimestamp: number, fileIndex = 0) => ({
  fromTimestamp,
  toTimestamp,
  fileIndex,
  chunkIndex: 0,
});

function row(index: number, videos: Record<string, ReturnType<typeof span>>): { index: number; videos: Record<string, ReturnType<typeof span>> } {
  return { index, videos };
}

describe('camera span drift', () => {
  const framesOf = new Map([
    [0, 100],
    [1, 100],
    [2, 100],
    [3, 100],
  ]);

  it('leaves a span that matches frames / fps alone', () => {
    const drift = cameraSpanDrift(['wrist'], [row(0, { wrist: span(0, 10) })], framesOf, FPS);
    expect(drift.size).toBe(0);
  });

  it('reports a span that is longer or shorter than the frames it holds', () => {
    const drift = cameraSpanDrift(['wrist'], [row(1, { wrist: span(0, 2) })], framesOf, FPS);
    expect(drift.get(1)?.key).toBe('wrist');
    expect(drift.get(1)?.actualSeconds).toBe(2);
    expect(drift.get(1)?.expectedSeconds).toBe(10);
    expect(drift.get(1)?.driftSeconds).toBe(8);
    expect(drift.get(1)?.missing).toBe(false);
  });

  it('reports a missing span and a span two episodes share', () => {
    const drift = cameraSpanDrift(
      ['wrist'],
      [row(2, { wrist: span(0, 0) }), row(3, { wrist: span(20, 30) }), row(0, { wrist: span(20, 30) })],
      framesOf,
      FPS,
    );
    expect(drift.get(2)?.missing).toBe(true);
    expect(drift.get(3)?.reused).toBe(true);
    expect(drift.get(0)?.reused).toBe(true);
  });

  it('ignores a span within half a second of the frame count', () => {
    const drift = cameraSpanDrift(['wrist'], [row(0, { wrist: span(0, 10.3) })], framesOf, FPS);
    expect(drift.size).toBe(0);
  });

  it('adds a camera flag and its penalty to the ranked episode, keeping the other flags', () => {
    const signals: EpisodeSignal[] = Array.from({ length: 5 }, (_, episode) => ({
      episode,
      timestamps: Array.from({ length: 100 }, (_, i) => i / FPS),
      states: Array.from({ length: 100 }, (_, i) => [Math.sin(i / 20), Math.cos(i / 20)]),
      actions: Array.from({ length: 100 }, (_, i) => [Math.sin(i / 20), Math.cos(i / 20)]),
    }));
    const drift = cameraSpanDrift(['wrist'], [row(2, { wrist: span(0, 1) })], framesOf, FPS);
    const ranked = rankQuality(signals, FPS, drift);
    const flagged = ranked.find((entry) => entry.episode === 2)!;
    expect(flagged.flags.map((flag) => flag.code)).toContain('camera');
    expect(flagged.components.camera).toBeGreaterThan(0);
    expect(flagged.score).toBeLessThan(100);
    expect(flagged.reasons.some((reason) => reason.code === 'camera')).toBe(true);
    expect(flagged.flags.find((flag) => flag.code === 'camera')!.sentence).toContain('wrist');
    expect(ranked[0]!.episode).toBe(2);
  });
});
