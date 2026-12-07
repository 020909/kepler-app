// @vitest-environment jsdom
/**
 * Inspect: one cursor every pane reads, and a dropped frame stretch drawn as a gap instead of
 * stretched across.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InspectStation } from '../src/renderer/src/stations/inspect/InspectStation.tsx';
import { clockGaps, frameAt, missingFrames, resetTime, setTime, useTime } from '../src/renderer/src/stations/inspect/timeline.ts';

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

  it('maps a fraction to a frame', () => {
    expect(frameAt(0, 10)).toBe(0);
    expect(frameAt(1, 10)).toBe(9);
    expect(frameAt(0.5, 11)).toBe(5);
    expect(frameAt(-1, 10)).toBe(0);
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

  it('draws no dead track toggles; the plot and the gap legend are the record', async () => {
    await act(async () => root.render(<InspectStation episode={{ id: 'ep-1', indices: INDICES }} />));
    expect(container.querySelector('[data-inspect-track]')).toBeNull();
    expect(container.querySelector('[data-inspect-gap-legend]')).not.toBeNull();
  });

  it('draws the drop as a gap, inside the bar, and says how many frames are missing', async () => {
    await act(async () => root.render(<InspectStation episode={{ id: 'ep-1', indices: INDICES }} />));
    const gaps = [...container.querySelectorAll('[data-inspect-gap]')];
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.getAttribute('data-gap-size')).toBe('4');
    expect(gaps[0]?.getAttribute('data-gap-left')).toBe('40.0');
    expect(gaps[0]?.getAttribute('data-gap-width')).toBe('40.0');
    expect(container.querySelector('.station-statement')?.textContent).toContain('4 frames missing');
  });

  it('keeps a huge dropped stretch inside the bar', async () => {
    await act(async () => root.render(<InspectStation episode={{ id: 'ep-1', indices: [0, 1, 2, 100, 101] }} />));
    const gap = container.querySelector('[data-inspect-gap]');
    const left = Number(gap?.getAttribute('data-gap-left'));
    const width = Number(gap?.getAttribute('data-gap-width'));
    expect(left + width).toBeLessThanOrEqual(100);
    expect(left).toBeCloseTo(3, 0);
    expect(width).toBeGreaterThan(90);
  });

  it('reads tick seconds from the same arrivals as the cursor on a damaged episode', async () => {
    await act(async () =>
      root.render(
        <InspectStation
          episode={{ id: 'ep-gap', indices: [0, 1, 2, 100, 101], arrivalsMs: [0, 100, 200, 10_000, 10_100], nominalMs: 100 }}
          fps={10}
          frames={102}
        />,
      ),
    );
    const ticks = [...container.querySelectorAll('[data-inspect-tick-second]')];
    expect(ticks).toHaveLength(5);
    // The middle of the frame axis is delivered frame 2 at 0.2 s, not half of ten seconds.
    expect(ticks[2]?.getAttribute('data-inspect-tick-second')).toBe('0.20');
    expect(ticks[2]?.textContent).toContain('2f · 0.2s');
    expect(ticks[4]?.getAttribute('data-inspect-tick-second')).toBe('10.10');
  });

  it('moves the media and the cursor line with one cursor', async () => {
    function Probe(): JSX.Element {
      const frame = useTime();
      return <p data-probe>{frame}</p>;
    }
    await act(async () => root.render(<><InspectStation episode={{ id: 'ep-1', indices: INDICES }} fps={10} frames={11} /><Probe /></>));
    expect(container.querySelector('[data-inspect-media]')?.getAttribute('data-frame')).toBe('0');
    expect(container.querySelector('[data-inspect-cursor-line]')?.textContent).toContain('frame 0 of 10');
    await act(async () => setTime(4));
    expect(container.querySelector('[data-inspect-media]')?.getAttribute('data-frame')).toBe('4');
    expect(container.querySelector('[data-inspect-cursor-line]')?.textContent).toContain('frame 8 of 10');
    expect(container.querySelector('[data-inspect-cursor-line]')?.textContent).toContain('0.40 s of 1.10 s');
    expect(container.querySelector('[data-probe]')?.textContent).toBe('4');
  });

  it('has no dead viewport pane: the media is the episode, and a folder without one says so once', async () => {
    await act(async () => root.render(<InspectStation episode={{ id: 'ep-1', indices: INDICES, cameras: ['observation.image'] }} />));
    expect(container.querySelector('[data-inspect-no-viewport]')).toBeNull();
    expect(container.textContent).not.toContain('picture is in Visualise');
    expect(container.querySelector('[data-inspect-camera="observation.image"]')?.textContent).toBe('observation.image');
  });
});
