import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CameraWall, type WallStream } from '../src/renderer/src/stations/cameras/CameraWall.tsx';
import {
  classifyOffset,
  columnsFor,
  framesBehind,
  demotionSentence,
  formatOffset,
  framePeriodMs,
  rowsFor,
  summariseOffsets,
} from '../src/renderer/src/stations/cameras/wall.ts';
import { capturedStreams, videoFileFor } from '../src/renderer/src/stations/cameras/streams.ts';
import type { BudgetReport } from '../src/shared/governor.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const streams: readonly WallStream[] = [
  { id: 'a', name: 'image', src: 'file:///a.mp4', fromSeconds: 0, fps: 10, width: 256, height: 256 },
  { id: 'b', name: 'image2', src: 'file:///b.mp4', fromSeconds: 12.5, fps: 10, width: 256, height: 256 },
];

/** What the governor answers for two 256x256 cameras at 10 fps. */
const budget: BudgetReport = {
  budgetMpPerSecond: 600,
  usedMpPerSecond: 1.31,
  headroomMpPerSecond: 598.69,
  tiles: [
    { id: 'a', name: 'image', rung: 'full', width: 256, height: 256, fps: 10, mpPerSecond: 0.66, requested: 'full' },
    { id: 'b', name: 'image2', rung: 'proxy', width: 256, height: 256, fps: 10, mpPerSecond: 0.66, requested: 'full' },
  ],
  demoted: [
    {
      id: 'b',
      name: 'image2',
      from: 'full',
      to: 'proxy',
      reason: 'image2 at a 640x360 proxy: three tiles already hold full resolution',
    },
  ],
  refused: [],
};

describe('the wall grid', () => {
  it('gives a wall of one to nine a shape, and never more than three columns', () => {
    expect([1, 2, 3, 4].map(columnsFor)).toEqual([1, 2, 2, 2]);
    expect([5, 6, 7, 8, 9].map(columnsFor)).toEqual([3, 3, 3, 3, 3]);
    expect([1, 2, 3, 4, 5, 9].map(rowsFor)).toEqual([1, 1, 2, 2, 2, 3]);
  });
});

describe('the offset a tile shows', () => {
  it('counts whole frames behind, so a ten frame camera is not called late for being slow', () => {
    // The most recent frame of a 10 fps stream is up to 100 ms old at any moment.
    // The frame presented at 1.0 is still the newest one at 1.09, so a tile
    // showing it is not behind at all: it is inside the interval one frame wide.
    expect(framesBehind(1.0, 1.0, 10)).toBe(0);
    expect(framesBehind(1.05, 1.0, 10)).toBe(0);
    expect(framesBehind(1.09, 1.0, 10)).toBe(0);
    // One whole period late is the previous frame, and that is a real one.
    expect(framesBehind(1.1, 1.0, 10)).toBe(1);
    expect(framesBehind(1.25, 1.0, 10)).toBe(2);
    // The same 20 ms is a whole frame at 50 fps and nothing at all at 10.
    expect(framesBehind(1.02, 1.0, 50)).toBe(1);
    expect(framesBehind(1.02, 1.0, 10)).toBe(0);
  });

  it('is judged against the stream\u2019s own frame period', () => {
    expect(framePeriodMs(10)).toBeCloseTo(100, 6);
    expect(framePeriodMs(30)).toBeCloseTo(33.333, 3);
    expect(classifyOffset(20, 10).late).toBe(false);
    expect(classifyOffset(120, 10).late).toBe(true);
    expect(classifyOffset(-120, 10).late).toBe(true);
  });

  it('reads in milliseconds at a glance', () => {
    expect(formatOffset(3.14)).toBe('3.1 ms');
    expect(formatOffset(-124.2)).toBe('-124 ms');
    expect(formatOffset(0)).toBe('0.0 ms');
  });

  it('summarises a tile without an average hiding its tail', () => {
    const summary = summariseOffsets([1, 2, 3, 4, 100]);
    expect(summary?.p50).toBe(3);
    expect(summary?.p95).toBe(100);
    expect(summary?.max).toBe(100);
    expect(summariseOffsets([])).toBeNull();
  });
});

describe('what the wall says about the budget', () => {
  it('prints the governor\u2019s own sentence for a demoted tile', () => {
    expect(demotionSentence(budget.demoted)).toBe(
      'image2 at a 640x360 proxy: three tiles already hold full resolution',
    );
  });

  it('says nothing when nothing was demoted', () => {
    expect(demotionSentence([])).toBeNull();
  });

  it('counts the rest rather than repeating the sentence', () => {
    const two = demotionSentence([
      { name: 'a', reason: 'a at a proxy: the budget was full' },
      { name: 'b', reason: 'b at a proxy' },
    ]);
    expect(two).toBe('a at a proxy: the budget was full and 1 more tile at a proxy');
  });
});

describe('where the pixels come from', () => {
  it('fills a video template the way LeRobot writes it', () => {
    expect(
      videoFileFor('videos/{video_key}/chunk-{chunk_index:03d}/file-{file_index:03d}.mp4', 'observation.images.top', 0, 7),
    ).toBe('videos/observation.images.top/chunk-000/file-007.mp4');
  });

  it('reads the harness\u2019s streams out of the hash, and nothing out of an empty one', () => {
    expect(capturedStreams('#wall=image:/a.mp4:10,top:/b.mp4:50')).toEqual([
      { id: 'capture-0', name: 'image', src: 'file:///a.mp4', fromSeconds: 0, fps: 10, width: 0, height: 0 },
      { id: 'capture-1', name: 'top', src: 'file:///b.mp4', fromSeconds: 0, fps: 50, width: 0, height: 0 },
    ]);
    expect(capturedStreams('')).toBeNull();
  });
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('the wall on screen', () => {
  it('draws one tile per camera, each carrying its own name and offset', () => {
    act(() => root.render(<CameraWall streams={streams} budget={budget} />));
    const tiles = [...container.querySelectorAll<HTMLElement>('[data-tile]')];
    expect(tiles).toHaveLength(2);
    expect(tiles.map((tile) => tile.dataset.name)).toEqual(['image', 'image2']);
    // jsdom has no video frame callbacks, so an offset is honestly unknown
    // rather than a zero that would read as perfectly in sync.
    expect(container.textContent).toContain('sync unknown');
  });

  it('renders the number the governor computed and no arithmetic of its own', () => {
    act(() => root.render(<CameraWall streams={streams} budget={budget} />));
    expect(container.textContent).toContain('1 / 600 MP/s');
  });

  it('names the demoted tile on screen rather than dropping it quietly', () => {
    act(() => root.render(<CameraWall streams={streams} budget={budget} />));
    const sentence = container.querySelector('[data-demoted]');
    expect(sentence?.textContent).toContain('image2 at a 640x360 proxy');
    expect(container.querySelector('[data-rung="proxy"], .wall-rung')?.textContent).toBe('proxy');
  });

  it('opens a camera at full size and prints what the governor demoted for it', () => {
    const opened: string[] = [];
    act(() =>
      root.render(
        <CameraWall
          streams={streams}
          budget={budget}
          opened="b"
          onOpen={(id) => opened.push(id)}
        />,
      ),
    );
    const tile = container.querySelector<HTMLElement>('[data-tile="b"]');
    expect(tile?.dataset.opened).toBe('true');
    expect(container.querySelector('[data-tile="a"]')?.getAttribute('data-opened')).toBe('false');
    const control = tile?.querySelector<HTMLButtonElement>('.wall-open');
    expect(control?.getAttribute('aria-pressed')).toBe('true');
    act(() => control?.click());
    expect(opened).toEqual(['b']);
    // The opened tile says so in words, not only in a border.
    expect(tile?.textContent).toContain('full size');
    // And the reason the displaced tile fell to a proxy is still the governor's.
    expect(container.querySelector('[data-demoted]')?.textContent).toContain(
      'three tiles already hold full resolution',
    );
  });

  it('is a wall of labels, not buttons, when there is nothing to open', () => {
    act(() => root.render(<CameraWall streams={streams} budget={budget} />));
    expect(container.querySelector('.wall-open')).toBeNull();
  });

  it('says the budget is not measured when the governor has not answered', () => {
    act(() => root.render(<CameraWall streams={streams} budget={null} />));
    expect(container.textContent).toContain('budget not measured');
    expect(container.querySelector('[data-demoted]')).toBeNull();
  });
});
