// @vitest-environment jsdom
/**
 * Inspect's player (M1).
 *
 * Clicking Inspect must open the episode, not a signpost: a LeRobot camera span and the joint plot
 * are drawn in the station, and the one station cursor seeks the video and moves the plot playhead.
 * A format with no camera says so in one sentence. The bridge is faked; no dataset is read.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InspectStation } from '../src/renderer/src/stations/inspect/InspectStation.tsx';
import { resetTime, setTime } from '../src/renderer/src/stations/inspect/timeline.ts';
import type { EpisodeSignal } from '../src/main/data/quality.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function signal(): EpisodeSignal {
  return {
    episode: 0,
    timestamps: [0, 0.1, 0.2, 0.3, 0.4],
    states: [0, 0.1, 0.2, 0.3, 0.4].map((value) => [value, -value]),
    actions: [0, 0.1, 0.2, 0.3, 0.4].map((value) => [value, -value]),
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  resetTime();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  resetTime();
  delete (window as unknown as { kepler?: unknown }).kepler;
});

async function settle(): Promise<void> {
  await act(async () => {
    /* JointPlot waits 250 ms and RecordingFrame 60 ms before they ask; let those timers run. */
    await new Promise((resolve) => setTimeout(resolve, 320));
  });
}

describe('the Inspect player', () => {
  it('draws the episode camera and the joint plot, and one cursor seeks the video', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      dataVideos: () => Promise.resolve([{ key: 'observation.image', file: '/lab/pusht/videos/chunk-000/observation.image/episode_000000.mp4', from: 0, to: 1.1 }]),
      dataEpisode: () => Promise.resolve(signal()),
      dataFrame: () => Promise.resolve(null),
    };
    await act(async () =>
      root.render(
        <InspectStation
          episode={{ id: 'episode-0', indices: [0, 1, 2, 3, 4], cameras: ['observation.image'], nominalMs: 100 }}
          root="/lab/pusht"
          episodeNumber={0}
          fps={10}
          frames={11}
          codebaseVersion="lerobot-v3"
        />,
      ),
    );
    await settle();
    const video = container.querySelector('video') as HTMLVideoElement | null;
    expect(video).not.toBeNull();
    expect(container.querySelector('[data-joint-plot]')).not.toBeNull();
    expect(container.querySelector('[data-inspect-no-viewport]')).toBeNull();
    await act(async () => setTime(4));
    await settle();
    expect(container.querySelector('[data-inspect-media]')?.getAttribute('data-frame')).toBe('4');
    expect(video!.currentTime).toBeCloseTo(0.4, 1);
  });

  it('says once that a recording holds no camera frame, rather than drawing empty boxes', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      dataVideos: () => Promise.resolve([]),
      dataEpisode: () => Promise.resolve(signal()),
      dataFrame: () => Promise.resolve(null),
    };
    await act(async () =>
      root.render(
        <InspectStation
          episode={{ id: 'take-01', indices: [0, 1, 2] }}
          root="/lab/ros2-takes"
          episodeNumber={0}
          fps={10}
          frames={3}
          codebaseVersion="ros2"
        />,
      ),
    );
    await settle();
    expect(container.querySelector('[data-inspect-no-media]')?.textContent).toContain('no compressed camera frame');
    expect(container.querySelectorAll('.inspect-camera').length).toBe(0);
  });
});
