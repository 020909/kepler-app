import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SpatialViewport, capturedChunk } from '../src/renderer/src/stations/spatial/SpatialViewport.tsx';
import { POINT_CAP, SENSOR, budgetReadout } from '../src/renderer/src/stations/spatial/lidar.ts';
import { useWorkspaceDiagnostics } from '../src/renderer/src/state/workspace-diagnostics.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Eight channels and sixty four azimuth steps: the surface's arithmetic, not its cost. */
const SMALL = { ...SENSOR, beams: 8, azimuth: 64 };

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function settle(container: HTMLElement, until: string): Promise<void> {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const section = container.querySelector('[data-spatial]');
    if (section?.getAttribute('data-spatial-phase') === until) {
      return;
    }
    await act(async () => {
      await sleep(10);
    });
  }
  throw new Error(`the viewport never reached ${until}`);
}

describe('the spatial viewport', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    useWorkspaceDiagnostics.setState({ diagnostics: [], embodiments: [] });
    act(() => root.unmount());
    container.remove();
  });

  const text = (selector: string): string =>
    container.querySelector(selector)?.textContent ?? '';

  it('prints the count and its denominator, and the number it is capped at', async () => {
    act(() =>
      root.render(<SpatialViewport sensor={SMALL} raysPerFrame={512} frames={90} fps={30} />),
    );
    await settle(container, 'ready');
    const section = container.querySelector('[data-spatial]')!;
    const kept = Number(section.getAttribute('data-spatial-kept'));
    const raw = Number(section.getAttribute('data-spatial-raw'));
    expect(kept).toBeGreaterThan(0);
    expect(raw).toBeGreaterThanOrEqual(kept);
    expect(kept).toBeLessThanOrEqual(POINT_CAP);
    expect(text('.spatial-count')).toBe(budgetReadout(kept, raw));
    expect(section.getAttribute('data-spatial-cap')).toBe(String(POINT_CAP));
    expect(text('.spatial-budget')).toContain('cap 900k');
  });

  it('says in words that the cloud is synthetic, in the frame and not behind a click', async () => {
    act(() =>
      root.render(<SpatialViewport sensor={SMALL} raysPerFrame={512} frames={90} fps={30} />),
    );
    await settle(container, 'ready');
    const words = text('.spatial-synthetic');
    expect(words).toContain('synthetic');
    expect(words).toContain('not a measurement');
    expect(words).toContain('scripted pose');
    expect(words).toContain('No lidar, no rig');
    expect(container.querySelector('.spatial-synthetic')).not.toBeNull();
  });

  it('still counts when there is no picture, because the sweep is arithmetic', async () => {
    // jsdom has no WebGL, which is the same state a machine without a driver is in.
    act(() =>
      root.render(<SpatialViewport sensor={SMALL} raysPerFrame={512} frames={90} fps={30} />),
    );
    await settle(container, 'ready');
    expect(text('.spatial-nodraw')).toContain('no WebGL');
    expect(
      Number(container.querySelector('[data-spatial]')!.getAttribute('data-spatial-raw')),
    ).toBeGreaterThan(0);
  });

  it('names the playhead and moves it, and the sweep follows it', async () => {
    act(() =>
      root.render(<SpatialViewport sensor={SMALL} raysPerFrame={512} frames={90} fps={30} />),
    );
    await settle(container, 'ready');
    const scrub = container.querySelector('.spatial-scrub') as HTMLInputElement;
    expect(scrub.max).toBe('89');
    expect(scrub.value).toBe('0');
    expect(text('.spatial-time')).toContain('frame 1 of 90');
    const before = container.querySelector('[data-spatial]')!.getAttribute('data-spatial-tool');

    // A range input driven from a test has to go through the prototype's own
    // setter, or React's value tracker sees the old value and drops the change.
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      setValue.call(scrub, '45');
      scrub.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(text('.spatial-time')).toContain('t 1.50 s');
    await settle(container, 'ready');
    const after = container.querySelector('[data-spatial]')!.getAttribute('data-spatial-tool');
    expect(after).not.toBe(before);
  });

  it('opens where the playhead was put, which is how an arrival survives the wall', async () => {
    act(() =>
      root.render(
        <SpatialViewport sensor={SMALL} raysPerFrame={512} frames={90} fps={30} startSeconds={1.5} />,
      ),
    );
    await settle(container, 'ready');
    expect(text('.spatial-time')).toContain('t 1.50 s');
    expect(text('.spatial-time')).toContain('frame 46 of 90');
  });
});

describe('the capture harness knob', () => {
  it('reads a fill rate from the hash only when the hash names one', () => {
    expect(capturedChunk('')).toBeUndefined();
    expect(capturedChunk('#dataset=/lab/lerobot/pusht&adopt=none')).toBeUndefined();
    expect(capturedChunk('#sweep=slow')).toBe(4096);
    expect(capturedChunk('#sweep=1000&dataset=/x')).toBe(1000);
    expect(capturedChunk('#sweep=notanumber')).toBeUndefined();
    expect(capturedChunk('#sweep=0')).toBeUndefined();
  });
});
