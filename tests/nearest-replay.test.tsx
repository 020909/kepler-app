// @vitest-environment jsdom
/**
 * Synced nearest-demo replay (A3).
 *
 * Ranking an episode is only half the answer; a person still has to see where the paths diverge.
 * One shared scrubber must move both panes, the frame counters are each episode's own, and choosing
 * another candidate swaps the right-hand episode without disturbing the left. The bridge is faked.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NearestDemos } from '../src/renderer/src/stations/inspect/NearestDemos.tsx';
import type { AttributeAnswer, NearestCandidate } from '../src/main/attribution/nearest.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function candidate(episode: number, distance: number): NearestCandidate {
  return {
    episode,
    distance,
    deltas: [0.3, -0.1],
    points: 64,
    sameLength: false,
    queryPath: Array.from({ length: 64 }, (_unused, index) => [index / 64, -index / 64]),
    demoPath: Array.from({ length: 64 }, (_unused, index) => [index / 80, -(index / 80)]),
    queryFrames: 41,
    demoFrames: 21,
    querySeconds: 4,
    demoSeconds: 2,
  };
}

const ANSWER: AttributeAnswer = {
  root: '/lab/pusht',
  query: 7,
  compared: 2,
  candidates: [candidate(2, 0.12), candidate(5, 0.4)],
  closest: candidate(2, 0.12),
  ood: false,
  sentence: 'Episode 7 is closest to training demo 2.',
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  (window as unknown as { kepler: unknown }).kepler = {
    attributeNearest: () => Promise.resolve(ANSWER),
    dataVideos: ({ episode }: { episode: number }) =>
      Promise.resolve([{ key: 'observation.image', file: `/lab/pusht/videos/episode_${String(episode)}.mp4`, from: 0, to: 4 }]),
    dataEpisode: () => Promise.resolve(null),
    dataFrame: () => Promise.resolve(null),
  };
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (window as unknown as { kepler?: unknown }).kepler;
});

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

describe('the synced nearest replay', () => {
  it('runs one scrubber across both panes and both frame counters', async () => {
    await act(async () => root.render(<NearestDemos root="/lab/pusht" episode={7} codebaseVersion="lerobot-v3" />));
    await act(async () => (container.querySelector('[data-nearest-run]') as HTMLButtonElement).click());
    await settle();
    expect(container.querySelector('[data-synced-replay]')?.getAttribute('data-synced-replay')).toBe('2');
    const query = container.querySelector('[data-synced-pane="query"] .synced-frame');
    const demo = container.querySelector('[data-synced-pane="demo"] .synced-frame');
    expect(query?.textContent).toBe('frame 0 of 40');
    expect(demo?.textContent).toBe('frame 0 of 20');
    const scrub = container.querySelector('[data-synced-scrub]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(scrub, '0.5');
      scrub.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle();
    expect(container.querySelector('[data-synced-pane="query"] .synced-frame')?.textContent).toBe('frame 20 of 40');
    expect(container.querySelector('[data-synced-pane="demo"] .synced-frame')?.textContent).toBe('frame 10 of 20');
    expect(container.querySelector('[data-synced-time]')?.textContent).toBe('2.00 s · 1.00 s');
    const head = container.querySelector('.synced-scrub-head');
    expect(Number(head?.getAttribute('x1'))).toBeCloseTo(320, 0);
  });

  it('puts another candidate on the right when its row is chosen, at the shared cursor', async () => {
    await act(async () => root.render(<NearestDemos root="/lab/pusht" episode={7} codebaseVersion="lerobot-v3" />));
    await act(async () => (container.querySelector('[data-nearest-run]') as HTMLButtonElement).click());
    await settle();
    const scrub = container.querySelector('[data-synced-scrub]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(scrub, '0.5');
      scrub.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => (container.querySelector('[data-nearest-open="5"]') as HTMLButtonElement).click());
    await settle();
    expect(container.querySelector('[data-synced-replay]')?.getAttribute('data-synced-replay')).toBe('5');
    expect(container.querySelector('[data-synced-pane="demo"] .synced-label')?.textContent).toContain('Episode 5');
    expect(container.querySelector('[data-nearest-candidate="5"]')?.getAttribute('data-nearest-selected')).toBe('yes');
    // The replacement video starts where the shared clock is, not at its own first frame.
    expect(container.querySelector('[data-synced-pane="demo"] video')?.getAttribute('data-episode-start-at')).toBe('1.00');
    // One shared transport: the panes carry no Play button of their own.
    expect(container.querySelector('[data-synced-pane="query"] [aria-label="Play"]')).toBeNull();
    expect(container.querySelector('[data-synced-pane="demo"] [aria-label="Play"]')).toBeNull();
  });

  it('says each pane has no camera rather than drawing an empty frame', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      attributeNearest: () => Promise.resolve(ANSWER),
      dataVideos: () => Promise.resolve([]),
      dataEpisode: () => Promise.resolve(null),
      dataFrame: () => Promise.resolve(null),
    };
    await act(async () => root.render(<NearestDemos root="/lab/pusht" episode={7} codebaseVersion="lerobot-v3" />));
    await act(async () => (container.querySelector('[data-nearest-run]') as HTMLButtonElement).click());
    await settle(60);
    expect(container.querySelectorAll('.synced-none')).toHaveLength(2);
    expect(container.querySelector('[data-synced-plot]')).not.toBeNull();
  });
});
