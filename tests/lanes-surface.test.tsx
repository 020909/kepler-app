import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LanesPanel } from '../src/renderer/src/stations/train/LanesPanel.tsx';
import { laneVerdict, windowOf, type Lane, type LaneReport } from '../src/shared/lanes.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A run whose step time climbs while the accelerator idles: the row the panel exists to explain. */
function hostBoundReport(): LaneReport {
  const lanes: Lane[] = [
    {
      id: 'loss',
      label: 'loss',
      row: 'above',
      unit: '',
      samples: Array.from({ length: 6 }, (_, at) => ({ t: at * 1000, value: 2 - at * 0.1 })),
    },
    {
      id: 'step_s',
      label: 'step',
      row: 'below',
      unit: 's',
      samples: Array.from({ length: 6 }, (_, at) => ({ t: at * 1000, value: 0.3 + at * 0.1 })),
    },
    {
      id: 'gpu_util',
      label: 'gpu',
      row: 'below',
      unit: '%',
      samples: Array.from({ length: 6 }, (_, at) => ({ t: at * 1000, value: 90 - at * 10 })),
    },
  ];
  return {
    attemptRoot: '/tmp/run',
    lanes,
    verdict: laneVerdict(lanes),
    window: windowOf(lanes),
    absence: null,
    elapsedMs: 2,
  };
}

let host: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
  delete (window as unknown as { kepler?: unknown }).kepler;
});

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

async function mount(report: LaneReport | null, at?: number): Promise<void> {
  if (report !== null) (window as unknown as { kepler: unknown }).kepler = { lanes: async () => report };
  root = createRoot(host);
  act(() => root?.render(<LanesPanel attemptRoot="/tmp/run" at={at ?? null} />));
  await settle();
}

describe('the lanes surface', () => {
  it('draws the loss above and the machine below, from one window', async () => {
    await mount(hostBoundReport());

    expect(host.querySelector('[data-lanes]')?.getAttribute('data-lanes')).toBe('drawn');
    const machine = host.querySelector('[data-lanes-machine]');
    expect(machine?.getAttribute('data-lanes-machine')).toBe('2');
    expect(host.querySelector('[data-lane="loss"]')).not.toBeNull();
    expect(host.querySelector('[data-lane="step_s"]')).not.toBeNull();
    expect(host.querySelectorAll('[data-lane="loss"] [data-sample]')).toHaveLength(6);
  });

  it('turns the row amber and prints the sentence when the box is starving the run', async () => {
    await mount(hostBoundReport());

    expect(host.querySelector('[data-lanes]')?.getAttribute('data-verdict')).toBe('host-bound');
    expect(host.querySelector('[data-lane="step_s"]')?.getAttribute('data-state')).toBe('amber');
    expect(host.querySelector('[data-lanes-line]')?.textContent).toBe('host bound, kernel launch');
  });

  it('reads the nearest sample at the playhead and an em dash when nothing is near it', async () => {
    await mount(hostBoundReport(), 2000);
    expect(host.querySelector('[data-lane-value="step_s"]')?.textContent?.trim()).toBe('0.50 s');
    expect(host.querySelector('[data-lane="step_s"] [data-hollow="false"]')).not.toBeNull();

    act(() => root?.unmount());
    root = null;
    delete (window as unknown as { kepler?: unknown }).kepler;
    await mount(hostBoundReport(), 60_000);
    // The unit stays beside the dash, because a lane with units shows what it has no reading of.
    expect(host.querySelector('[data-lane-value="step_s"]')?.textContent?.trim()).toBe('\u2014 s');
    expect(host.querySelector('[data-lane="step_s"] [data-hollow="true"]')).not.toBeNull();
  });

  it('prints the reader\'s own absence rather than an empty axis', async () => {
    await mount({
      attemptRoot: '/tmp/run',
      lanes: [],
      verdict: { state: 'unclear', sentence: '/tmp/run/metrics.jsonl is not there' },
      window: { from: 0, to: 0 },
      absence: '/tmp/run/metrics.jsonl is not there, so this run recorded no per-step numbers to draw',
      elapsedMs: 1,
    });

    expect(host.querySelector('[data-lanes]')?.getAttribute('data-lanes')).toBe('empty');
    // K31 (M6): one line on screen, the full sentence on hover.
    expect(host.querySelector('[data-lanes-line]')?.textContent).toBe('No per-step numbers for this run');
    expect(host.querySelector('[data-lanes-line]')?.getAttribute('title')).toContain('recorded no per-step numbers');
    expect(host.querySelectorAll('[data-lane]')).toHaveLength(0);
  });

  it('says so when this build cannot read lanes at all', async () => {
    (window as unknown as { kepler: unknown }).kepler = {};
    root = createRoot(host);
    act(() => root?.render(<LanesPanel attemptRoot="/tmp/run" />));
    await settle();

    expect(host.querySelector('[data-lanes-line]')?.textContent).toBe('this build cannot read lanes');
  });
});
