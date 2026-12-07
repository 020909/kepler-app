// @vitest-environment jsdom
/**
 * The Inspect door and the nearest-demonstration panel (B5, A3).
 *
 * The door exists because Inspect was a station with no way in. This test drives the way in the way
 * a person does: click Inspect on an episode, the dialog asks the main process for that episode, and
 * the real station draws inside it. The nearest panel is exercised with a fake answer, including the
 * out-of-distribution sentence, because that sentence is the whole point of the feature.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DataStation, type DataAction } from '../src/renderer/src/stations/data/DataStation.tsx';
import type { DataReady } from '../src/renderer/src/stations/data/data.ts';
import type { DatasetRecord } from '../src/main/data/datasets.ts';
import type { DatasetQuality, EpisodeQuality } from '../src/main/data/quality.ts';
import { InspectDoor } from '../src/renderer/src/components/InspectDoor.tsx';
import type { InspectEpisode } from '../src/main/inspect/episode.ts';
import type { AttributeAnswer } from '../src/main/attribution/nearest.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DATASET: DatasetRecord = { id: 'ds-cafebabe', format: 'lerobot', episodes: 4, fps: 30, robot: 'so-101', licence: 'Apache-2.0' };

const SOURCE: DataReady = {
  status: 'ready',
  dataset: DATASET,
  root: '/lab/datasets/pick-cup',
  episodes: [0, 1, 2, 3].map((index) => ({ index, length: 100, success: null, skewMs: 3, tags: [] })),
  findings: [],
};

const measured = (episode: number): EpisodeQuality => ({
  episode,
  frames: 100,
  seconds: 100 / 30,
  idleHeadSeconds: 0,
  idleTailSeconds: 0,
  frozenJoints: [],
  sparc: null,
  highFreqShare: null,
  gaps: 0,
  saturatedShare: 0,
  peakJerk: 1,
  deadShare: 0,
  score: 100,
  components: { idle: 0, motion: 0, frozen: 0, gaps: 0, saturated: 0, short: 0, camera: 0 },
  reasons: [],
  flags: [],
});

const QUALITY: DatasetQuality = { root: SOURCE.root, fps: 30, unread: 0, line: 'No quality flags in 4 episodes', sentence: 'four clean episodes', episodes: [0, 1, 2, 3].map(measured) };

const INSPECTED: InspectEpisode = {
  root: SOURCE.root,
  episode: 2,
  frames: 100,
  seconds: 100 / 30,
  nominalFps: 30,
  index: { from: 200, to: 299 },
  frameIndex: { from: 0, to: 4 },
  indices: [0, 1, 4],
  arrivalsMs: [0, 33.3, 120],
  arrivals: { medianMs: 33.3, p95Ms: 86.7, late: 1 },
  cameras: [{ key: 'wrist', file: '/lab/datasets/pick-cup/videos/wrist.mp4', fromSeconds: 0, toSeconds: 3.33 }],
  sentence: 'Episode 2: 100 frames over 3.3 s at 30 fps; every frame arrived on time, and 1 camera is declared.',
};

const NEAREST: AttributeAnswer = {
  root: SOURCE.root,
  compared: 3,
  query: 2,
  candidates: [
    { episode: 1, distance: 0.42, deltas: [0.1, -0.2], points: 64, sameLength: true, queryPath: [[0, 0], [1, -1]], demoPath: [[0, 0], [0.8, -0.8]], queryFrames: 2, demoFrames: 2, querySeconds: 1, demoSeconds: 1 },
    { episode: 3, distance: 0.71, deltas: [0.3, 0.4], points: 64, sameLength: false, queryPath: [[0, 0], [1, -1]], demoPath: [[0, 0], [0.5, -0.5]], queryFrames: 2, demoFrames: 3, querySeconds: 1, demoSeconds: 1.5 },
  ],
  ood: true,
  closest: 1,
  sentence: 'Closest is episode 1 at 0.42 rmse; episode 2 is further from every demonstration than the demonstrations are from each other, so it looks out of distribution.',
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (window as unknown as { kepler?: unknown }).kepler;
});

describe('the Inspect door', () => {
  it('opens from an episode row with that episode number', () => {
    const opened: number[] = [];
    act(() => root.render(<DataStation source={SOURCE} quality={QUALITY} onInspect={(episode) => opened.push(episode)} />));
    const button = container.querySelector('[data-inspect-open-episode="2"]') as HTMLButtonElement;
    expect(button).not.toBeNull();
    act(() => button.click());
    expect(opened).toEqual([2]);
  });

  it('asks the main process for the episode and draws the real station inside the dialog', async () => {
    const calls: number[] = [];
    (window as unknown as { kepler: unknown }).kepler = {
      inspectEpisode: (request: { episode: number }) => {
        calls.push(request.episode);
        return Promise.resolve(INSPECTED);
      },
      attributeNearest: () => Promise.resolve(NEAREST),
    };
    act(() => root.render(<InspectDoor root={SOURCE.root} episode={2} onClose={() => undefined} />));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(calls).toEqual([2]);
    expect(container.querySelector('[data-inspect-episode="2"]')).not.toBeNull();
    expect(container.querySelector('[data-inspect-sentence]')!.textContent).toContain('Episode 2: 100 frames');
    expect(container.textContent).toContain('Inspect');
    // The file's own hole and its late arrival are drawn: the door does not smooth them into a line.
    expect(container.querySelector('[data-inspect-gap="missing-frame"]')).not.toBeNull();
    expect(container.querySelector('[data-inspect-gap="clock-gap"]')).not.toBeNull();
    // The door opens the episode's own media; it never tells a person to go somewhere else.
    expect(container.textContent).not.toContain('picture is in Visualise');
    expect(container.textContent).not.toContain('no 3D viewport');
    expect(container.querySelector('[data-inspect-camera="wrist"]')?.textContent).toBe('wrist');
  });

  it('falls back to the format-neutral signals for a ROS 2 recording instead of refusing it', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      inspectEpisode: () => Promise.reject(new Error('not a LeRobot index')),
      dataEpisode: () =>
        Promise.resolve({ episode: 2, timestamps: [0, 0.1, 0.2, 0.3], states: [[0, 1], [1, 2], [2, 3], [3, 4]], actions: [[0, 1], [0.5, 1.5], [1, 2], [1.5, 2.5]] }),
    };
    act(() => root.render(<InspectDoor root="/lab/ros2-takes" episode={2} onClose={() => undefined} />));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.querySelector('[data-inspect-error]')).toBeNull();
    expect(container.querySelector('[data-station="inspect"]')).not.toBeNull();
    expect(container.querySelector('[data-inspect-sentence]')?.textContent).toContain('sampled rows');
    expect(container.querySelector('[data-inspect-scrub]')).not.toBeNull();
  });

  it('shows the nearest demonstrations with their distance and the out-of-distribution sentence', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      inspectEpisode: () => Promise.resolve(INSPECTED),
      attributeNearest: () => Promise.resolve(NEAREST),
    };
    act(() => root.render(<InspectDoor root={SOURCE.root} episode={2} onClose={() => undefined} />));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const run = container.querySelector('[data-nearest-run]') as HTMLButtonElement;
    await act(async () => {
      run.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.querySelector('[data-nearest-ood]')!.getAttribute('data-nearest-ood')).toBe('yes');
    expect(container.textContent).toContain('looks out of distribution');
    const candidates = [...container.querySelectorAll('[data-nearest-candidate]')].map((row) => row.getAttribute('data-nearest-candidate'));
    expect(candidates).toEqual(['1', '3']);
    expect(container.textContent).toContain('0.420 rmse');
  });
});
