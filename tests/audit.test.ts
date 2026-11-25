// @vitest-environment node
import os from 'node:os';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditDataset } from '../src/main/audit/index.ts';
import { auditEpisode, checkDuplicateInitialStates, checkStall } from '../src/main/audit/checks.ts';
import type { EpisodeFrames } from '../src/shared/audit.ts';

const PUSHT = path.join(process.env['HOME'] ?? '', '.capy/work/kepler-datasets/pusht');
const hasPusht = await access(path.join(PUSHT, 'meta/info.json')).then(
  () => true,
  () => false,
);

const FPS = 10;
const FRAMES = 40;

/** A recording with nothing wrong with it: steady clock, moving joints, distinct starts. */
function clean(episode: number, start: number): EpisodeFrames {
  return {
    episode,
    fps: FPS,
    timestamps: Array.from({ length: FRAMES }, (_, index) => index / FPS),
    frameIndices: Array.from({ length: FRAMES }, (_, index) => index),
    states: Array.from({ length: FRAMES }, (_, index) => [start + index * 0.01, 0.5 + Math.sin(index / 5) * 0.1]),
    actions: Array.from({ length: FRAMES }, (_, index) => [index * 0.02, 0.4]),
    jointNames: ['x', 'y'],
    imageSizes: Array.from({ length: FRAMES }, () => ({ width: 96, height: 96 })),
    declaredImageSize: { width: 96, height: 96 },
  };
}

const clone = (frames: EpisodeFrames): EpisodeFrames => structuredClone(frames) as EpisodeFrames;

describe('a clean recording', () => {
  it('raises nothing at all', () => {
    const episodes = [clean(0, 0), clean(1, 1)];
    expect(episodes.flatMap((frames) => auditEpisode(frames))).toEqual([]);
    expect(checkDuplicateInitialStates(episodes)).toEqual([]);
  });
});

describe('five planted defects', () => {
  it('finds a frame that arrives late, and names the frame', () => {
    const frames = clone(clean(0, 0));
    const timestamps = [...frames.timestamps];
    timestamps[17] = (17 + 0.9) / FPS;
    const flags = auditEpisode({ ...frames, timestamps });
    expect(flags.map((flag) => flag.kind)).toEqual(['cadence']);
    expect(flags[0]?.frame).toBe(17);
    expect(flags[0]?.detail).toMatch(/0\.1900 s after/);
  });

  it('finds a column that is one frame off the others', () => {
    const frames = clone(clean(0, 0));
    const frameIndices = [...frames.frameIndices];
    frameIndices[25] = 26;
    const flags = auditEpisode({ ...frames, frameIndices });
    expect(flags.map((flag) => flag.kind)).toEqual(['skew']);
    expect(flags[0]?.frame).toBe(25);
  });

  it('finds a joint that is not wired', () => {
    const frames = clone(clean(0, 0));
    const states = frames.states.map((state) => [state[0]!, 0.5]);
    const flags = auditEpisode({ ...frames, states });
    expect(flags.map((flag) => flag.kind)).toEqual(['joint-range']);
    expect(flags[0]?.detail).toMatch(/y holds 0\.5/);
  });

  it('finds two episodes that start from the same observation', () => {
    const flags = checkDuplicateInitialStates([clean(0, 0), clean(1, 0)]);
    expect(flags.map((flag) => flag.kind)).toEqual(['duplicate-initial-state']);
    expect(flags[0]?.episode).toBe(1);
    expect(flags[0]?.evidence['duplicateOf']).toBe(0);
  });

  it('finds a frame whose resolution is not the declared one', () => {
    const frames = clone(clean(0, 0));
    const imageSizes = [...frames.imageSizes!];
    imageSizes[9] = { width: 96, height: 128 };
    const flags = auditEpisode({ ...frames, imageSizes });
    expect(flags.map((flag) => flag.kind)).toEqual(['resolution']);
    expect(flags[0]?.frame).toBe(9);
  });
});

describe('a stall', () => {
  it('finds an eleven frame stall at the exact frame, inside 50 ms', () => {
    const frames = clone(clean(0, 0));
    const frozenState = frames.states[20]!;
    const frozenAction = frames.actions[20]!;
    const states = frames.states.map((state, index) => (index >= 20 && index < 31 ? frozenState : state));
    const actions = frames.actions.map((action, index) => (index >= 20 && index < 31 ? frozenAction : action));

    const load = os.loadavg()[0];
    const cores = os.cpus().length;
    const started = performance.now();
    const flags = checkStall({ ...frames, states, actions });
    const elapsed = performance.now() - started;

    const stall = flags.find((flag) => flag.kind === 'stall');
    expect(stall?.frame).toBe(20);
    expect(stall?.evidence['frames']).toBe(11);
    // A wall clock reading, so it is judged only on a machine that was not already busier
    // than its cores, and the load is printed beside the verdict either way. The ceiling
    // does not move: a quiet machine still has to find the stall inside 50 ms.
    if (load <= cores) {
      expect(elapsed).toBeLessThan(50);
    } else {
      console.info(`stall scan: machine busy, load ${load.toFixed(2)} on ${cores} cores; ${elapsed.toFixed(1)} ms not judged`);
    }
  });

  it('does not call two identical frames a stall', () => {
    const frames = clone(clean(0, 0));
    const states = frames.states.map((state, index) => (index === 5 ? frames.states[4]! : state));
    const actions = frames.actions.map((action, index) => (index === 5 ? frames.actions[4]! : action));
    expect(checkStall({ ...frames, states, actions })).toEqual([]);
  });
});

describe.skipIf(!hasPusht)('the published pusht dataset', () => {
  it('reads real episodes and comes back with evidence, not opinions', async () => {
    const report = await auditDataset({ root: PUSHT, episodes: 3 });
    expect(report.episodes).toBe(3);
    expect(report.frames).toBeGreaterThan(300);
    for (const flag of report.flags) {
      expect(flag.detail.length).toBeGreaterThan(20);
      expect(Object.keys(flag.evidence).length).toBeGreaterThan(0);
    }
    expect(Object.values(report.byKind).reduce((a, b) => a + b, 0)).toBe(report.flags.length);
  });
});
