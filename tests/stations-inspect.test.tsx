// @vitest-environment jsdom
/**
 * Inspect: six tracks that toggle, one cursor every pane reads, and a dropped frame stretch drawn
 * as a gap instead of stretched across.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InspectStation } from '../src/renderer/src/stations/inspect/InspectStation.tsx';
import { clockGaps, frameAt, missingFrames, resetTime, setTime, tracksOf, TRACKS, useTime } from '../src/renderer/src/stations/inspect/timeline.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const INDICES = [0, 1, 2, 3, 8, 9, 10];

describe('the timeline arithmetic', () => {
  it('reads a four frame drop as one gap of four', () => {
    const gaps = missingFrames(INDICES);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toEqual({ from: 4, to: 7, kind: 'missing-frame', size: 4 });
    expect(missingFrames([0, 1, 2])).toEqual([]);
  });

  it('finds a clock gap from the timestamps, relative to the recording nominal step', () => {
    const arrivals = [0, 33, 66, 600, 633];
    const gaps = clockGaps(arrivals, 33);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.kind).toBe('clock-gap');
    expect(gaps[0]?.size).toBeGreaterThan(400);
    // A 10 fps recording is not five gaps per second.
    expect(clockGaps([0, 100, 200, 300], 100)).toEqual([]);
  });

  it('maps a fraction to a frame and knows six tracks', () => {
    expect(TRACKS).toHaveLength(6);
    expect(frameAt(0, 10)).toBe(0);
    expect(frameAt(1, 10)).toBe(9);
    expect(frameAt(0.5, 11)).toBe(5);
    expect(frameAt(-1, 10)).toBe(0);
    expect(tracksOf(['qpos', 'nope'])).toEqual(['qpos']);
  });
});

describe('the inspect station', () => {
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
  });

  it('says it needs an episode when there is none', async () => {
    await act(async () => root.render(<InspectStation episode={null} />));
    expect(container.querySelector('[data-empty-state]')?.textContent).toContain('No episode to inspect');
  });

  it('toggles six tracks, each with its unit', async () => {
    await act(async () => root.render(<InspectStation episode={{ id: 'ep-1', indices: INDICES }} />));
    const toggles = [...container.querySelectorAll('[data-inspect-track]')];
    expect(toggles).toHaveLength(6);
    const qpos = container.querySelector('[data-inspect-track="qpos"]') as HTMLButtonElement;
    expect(qpos.getAttribute('aria-pressed')).toBe('true');
    await act(async () => qpos.click());
    expect(qpos.getAttribute('aria-pressed')).toBe('false');
    const latency = container.querySelector('[data-inspect-track="latency"]') as HTMLButtonElement;
    expect(latency.getAttribute('aria-pressed')).toBe('false');
    await act(async () => latency.click());
    expect(latency.getAttribute('aria-pressed')).toBe('true');
  });

  it('draws the drop as a gap and says how many frames are missing', async () => {
    await act(async () => root.render(<InspectStation episode={{ id: 'ep-1', indices: INDICES }} />));
    const gaps = [...container.querySelectorAll('[data-inspect-gap]')];
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.getAttribute('data-gap-size')).toBe('4');
    expect(container.querySelector('.station-statement')?.textContent).toContain('4 frames missing');
  });

  it('moves the viewport and every camera with one cursor', async () => {
    function Probe(): JSX.Element {
      const frame = useTime();
      return <p data-probe>{frame}</p>;
    }
    await act(async () => root.render(<><InspectStation episode={{ id: 'ep-1', indices: INDICES }} /><Probe /></>));
    expect(container.querySelector('[data-inspect-viewport]')?.getAttribute('data-frame')).toBe('0');
    await act(async () => setTime(4));
    expect(container.querySelector('[data-inspect-viewport]')?.getAttribute('data-frame')).toBe('4');
    expect(container.querySelector('[data-inspect-camera-frame="wrist"]')?.textContent).toBe('frame 8');
    expect(container.querySelector('[data-inspect-camera-frame="front"]')?.textContent).toBe('frame 8');
    expect(container.querySelector('[data-probe]')?.textContent).toBe('4');
  });
});
