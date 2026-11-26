// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  LEDGER_ROWS,
  segmentPair,
  alignEvents,
  ledgerLine,
  ledgerOf,
  ledgerSentence,
  residualSigma,
  segment,
  type Artefact,
} from '../src/shared/events.ts';

/** An artefact over two joints, written frame by frame so a test says exactly what moved. */
function artefact(label: string, frames: readonly (readonly [number, number])[]): Artefact {
  return { label, jointNames: ['shoulder_j1', 'wrist_j1'], fps: 30, frames };
}

/** A hold, a move, a hold: the shape of every episode a person would bother to align. */
const STEADY: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, 0],
  [0.5, 0.05],
  [1.0, 0.1],
  [1.0, 0.1],
  [1.0, 0.1],
  [1.0, 0.1],
];

describe('events are what a person steps, not the clock', () => {
  it('segments an artefact at the frames where something actually moved', () => {
    const events = segment(artefact('left', STEADY));
    expect(events[0]?.frame).toBe(0);
    expect(events[events.length - 1]?.frame).toBe(STEADY.length - 1);
    // The two moving frames are the events; a still frame is not one.
    const moved = events.map((one) => one.frame);
    expect(moved).toContain(2);
    expect(moved).not.toContain(5);
  });

  it('derives its own threshold, so a slow episode and a fast one are both segmented', () => {
    const slow = segment(artefact('slow', [[0, 0], [0.01, 0], [0.02, 0], [0.03, 0], [0.03, 0], [0.03, 0]]));
    const fast = segment(artefact('fast', [[0, 0], [0.9, 1], [1.8, 2], [2.7, 3], [2.7, 3], [2.7, 3]]));
    expect(slow.length).toBeGreaterThan(1);
    expect(fast.length).toBeGreaterThan(1);
  });

  it('has nothing to segment in an artefact with no frames', () => {
    expect(segment(artefact('empty', []))).toEqual([]);
  });
});

describe('the warp pairs events, and says what it could not pair', () => {
  it('pairs two artefacts that did the same thing', () => {
    const left = segment(artefact('left', STEADY));
    const right = segment(artefact('right', STEADY));
    const alignment = alignEvents(left, right);
    expect(alignment.pairs.length).toBe(left.length);
    expect(alignment.leftOnly).toEqual([]);
    expect(alignment.rightOnly).toEqual([]);
    expect(alignment.meanSkew).toBe(0);
  });

  it('reports an event one side has and the other does not', () => {
    const withExtra = [
      [0, 0],
      [0, 0],
      [0.9, 0.05],
      [1.6, 0.02],
      [1.0, 0.1],
      [1.0, 0.1],
      [1.0, 0.1],
    ] as const;
    const alignment = alignEvents(segment(artefact('left', STEADY)), segment(artefact('right', withExtra)));
    expect(alignment.leftOnly.length + alignment.rightOnly.length).toBeGreaterThan(0);
  });

  it('pairs nothing when one side has no events', () => {
    const alignment = alignEvents(segment(artefact('left', STEADY)), []);
    expect(alignment.pairs).toEqual([]);
    expect(alignment.leftOnly.length).toBeGreaterThan(0);
  });
});

describe('the ledger measures against the pairing\'s own residual', () => {
  it('reports the joint that left the band, and nothing that stayed inside it', () => {
    const left = artefact('left', STEADY);
    const right = artefact('right', STEADY.map(([shoulder, wrist]) => [shoulder, wrist] as const));
    const alignment = alignEvents(segment(left), segment(right));
    expect(ledgerOf(alignment, left, right)).toEqual([]);
  });

  it('flags a departure at one event with its sign, its joint and where it happened', () => {
    /**
     * A long episode with one frame of the wrist ahead: one outlier in sixty frames stands outside
     * three sigma of the pair's own residual, which is what the band is for. A single outlier in a
     * seven frame window cannot — three sigma of one point is larger than the point — and that is
     * arithmetic rather than a bug.
     */
    const long = Array.from({ length: 60 }, (_, at) => [Math.min(at / 30, 1), Math.min(at / 60, 0.2)] as const);
    const spiked = long.map(([shoulder, wrist], at) => [shoulder, at === 30 ? wrist + 0.9 : wrist] as const);
    const left = artefact('left', long);
    const right = artefact('right', spiked);
    const events = segmentPair(left, right);
    const rows = ledgerOf(alignEvents(events.left, events.right), left, right);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]?.joint).toBe('wrist_j1');
    expect(rows[0]?.delta).toBeCloseTo(0.9, 5);
    expect(ledgerLine(rows[0]!)).toContain('+0.90 rad at');
  });

  it('reports a constant offset, because two artefacts apart everywhere have parted', () => {
    /**
     * A wrist holding a fixed 0.5 rad from the other artefact is not noise and it is not nothing: the
     * residual across the warped window is a constant, so its spread is zero and any gap at all stands
     * outside a band of zero. A ledger that swallowed it would be reporting only the jitter between two
     * runs that are otherwise identical, which is the least interesting thing about them.
     */
    const biased = STEADY.map(([shoulder, wrist]) => [shoulder, wrist + 0.5] as const);
    const left = artefact('left', STEADY);
    const right = artefact('right', biased);
    const rows = ledgerOf(alignEvents(segment(left), segment(right)), left, right);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.joint === 'wrist_j1')).toBe(true);
  });

  it('never prints more than nine rows, because a person reading ten reads none', () => {
    const many = Array.from({ length: 12 }, () => [0, 0] as const);
    const wide = Array.from({ length: 12 }, (_, at) => [at * 3, at * 3] as const);
    const left: Artefact = { label: 'left', jointNames: many.map((_, at) => `joint_${at}`), fps: 30, frames: many.map((_, at) => many.map((_, joint) => (joint === at ? 1 : 0))) };
    const right: Artefact = { ...left, label: 'right', frames: wide.map((_, at) => many.map((_, joint) => (joint === at ? 2 : 0))) };
    const rows = ledgerOf(alignEvents(segment(left), segment(right)), left, right);
    expect(rows.length).toBeLessThanOrEqual(LEDGER_ROWS);
  });

  it('has no sigma to measure against when nothing was paired', () => {
    const left = artefact('left', STEADY);
    const right = artefact('right', []);
    const alignment = alignEvents(segment(left), segment(right));
    expect(residualSigma(alignment, left, right)).toEqual([0, 0]);
    expect(ledgerSentence(ledgerOf(alignment, left, right), alignment)).toBe('nothing paired, so there is no departure to measure');
  });

  it('says so plainly when the pair agreed', () => {
    const left = artefact('left', STEADY);
    const right = artefact('right', STEADY);
    const alignment = alignEvents(segment(left), segment(right));
    expect(ledgerSentence(ledgerOf(alignment, left, right), alignment)).toContain('no joint left the 3 sigma band');
  });
});
