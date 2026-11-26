import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DivergencePanel } from '../src/renderer/src/stations/compare/DivergencePanel.tsx';
import { DIVERGENCE_EVENT } from '../src/renderer/src/state/keys.ts';
import type { DivergenceReport } from '../src/shared/events.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A report where the pair parted at one event, which is the shape the column exists for. */
function parted(): DivergenceReport {
  const events = [0, 11, 24, 39];
  return {
    left: 'episode 12',
    right: 'episode 34',
    leftEvents: events.map((frame, at) => ({ frame, energy: at === 0 ? 0 : 1, joint: at === 0 ? null : 'shoulder_j1' })),
    rightEvents: events.map((frame) => ({ frame, energy: 1, joint: 'shoulder_j1' })),
    pairs: events.slice(0, 3).map((frame) => ({
      left: { frame, energy: 1, joint: 'shoulder_j1' },
      right: { frame, energy: 1, joint: 'shoulder_j1' },
      skew: 0,
    })),
    leftOnly: 1,
    rightOnly: 0,
    meanSkew: 0,
    rows: [{ joint: 'wrist_j1', delta: 0.34, at: 'the shoulder_j1 move at frame 24', frame: 24 }],
    sentence: '1 joint left the 3 sigma band over 3 paired events',
    refusal: null,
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

const REQUEST = { root: '/tmp/dataset', episodes: [12, 34] };

async function openWith(report: DivergenceReport | null, request: { root: string | null; episodes: readonly number[] } = REQUEST): Promise<void> {
  if (report !== null) (window as unknown as { kepler: unknown }).kepler = { events: async () => report };
  root = createRoot(host);
  act(() => root?.render(<DivergencePanel request={request} />));
  await settle();
  expect(host.querySelector('[data-divergence]')).toBeNull();
  act(() => {
    window.dispatchEvent(new CustomEvent(DIVERGENCE_EVENT));
  });
  await settle();
}

function press(key: string): void {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

describe('the divergence column', () => {
  it('stays closed until `V` opens it, and draws the two columns under one index', async () => {
    await openWith(parted());

    expect(host.querySelector('[data-divergence]')?.getAttribute('data-divergence')).toBe('parted');
    expect(host.querySelectorAll('[data-divergence-side="left"] [data-event]')).toHaveLength(4);
    expect(host.querySelectorAll('[data-divergence-side="right"] [data-event]')).toHaveLength(4);
    expect(host.querySelector('[data-divergence-side="left"] [data-current="true"]')?.getAttribute('data-event')).toBe('0');
  });

  it('steps one event at a time with `[` and `]`, and refuses to step past either end', async () => {
    await openWith(parted());

    press(']');
    expect(host.querySelector('[data-current="true"]')?.getAttribute('data-event')).toBe('11');
    press(']');
    press(']');
    press(']');
    expect(host.querySelector('[data-current="true"]')?.getAttribute('data-event')).toBe('39');
    press('[');
    expect(host.querySelector('[data-current="true"]')?.getAttribute('data-event')).toBe('24');
  });

  it('puts the index on the ledger\'s own row with `N`, which is where they parted', async () => {
    await openWith(parted());
    press('n');
    expect(host.querySelector('[data-current="true"]')?.getAttribute('data-event')).toBe('24');
  });

  it('prints the ledger in the shape the spec names, and its sentence', async () => {
    await openWith(parted());
    expect(host.querySelector('[data-ledger-row="wrist_j1"]')?.textContent).toBe('wrist_j1 +0.34 rad at the shoulder_j1 move at frame 24');
    expect(host.querySelector('[data-divergence-line]')?.textContent).toContain('1 joint left the 3 sigma band');
  });

  it('says so when the folder holds fewer than two episodes, rather than drawing an empty pair', async () => {
    await openWith(null, { root: '/tmp/dataset', episodes: [12] });
    expect(host.querySelector('[data-divergence-line]')?.textContent).toContain('two episodes of the open folder are needed');
  });

  it('says so when nothing is open at all', async () => {
    await openWith(null, { root: null, episodes: [] });
    expect(host.querySelector('[data-divergence-line]')?.textContent).toBe('no dataset is open, so there are no two artefacts to hold as one');
  });

  it('reports the mean skew as a measurement and says it is not judging it', async () => {
    await openWith(parted());

    const note = host.querySelector('[data-divergence-note]');
    expect(note?.getAttribute('data-divergence-note')).toBe('narrow');
    expect(note?.textContent).toBe('skew 0 frames is the mean distance the warp moved an event to pair it');
  });

  it('names the risk a wide skew carries rather than calling the pairing good or bad', async () => {
    const wide = parted();
    wide.meanSkew = 61;
    await openWith(wide);

    const note = host.querySelector('[data-divergence-note]');
    expect(note?.getAttribute('data-divergence-note')).toBe('wide');
    expect(note?.textContent).toContain('skew 61 frames is wide');
    expect(note?.textContent).toContain('may be pairing two artefacts that are not a pair');
    expect(note?.textContent).toContain('reports the skew rather than deciding that for you');
  });

  it('says the skew is reported rather than judged when there is no pair to report one for', async () => {
    await openWith(null, { root: null, episodes: [] });
    expect(host.querySelector('[data-divergence-note]')?.getAttribute('data-divergence-note')).toBe('none');
    expect(host.querySelector('[data-divergence-note]')?.textContent).toBe('the skew is reported, not judged');
  });

  it('installs one keydown listener for the life of the surface, not one per render', async () => {
    const added: string[] = [];
    const original = window.addEventListener.bind(window);
    window.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: AddEventListenerOptions) => {
      if (type === 'keydown') added.push(type);
      return original(type, listener, options);
    }) as typeof window.addEventListener;

    await openWith(parted());
    press(']');
    press(']');
    await settle();

    window.addEventListener = original;
    expect(added.filter((one) => one === 'keydown')).toHaveLength(1);
  });
});
