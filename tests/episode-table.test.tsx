import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EpisodeTable } from '../src/renderer/src/stations/episode/EpisodeTable.tsx';
import { EpisodeStation } from '../src/renderer/src/stations/episode/EpisodeStation.tsx';
import { liberoIndex, liberoRows, LIBERO_REVISION } from '../src/renderer/src/stations/episode/fixtures/libero.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { EpisodeRow } from '../src/renderer/src/stations/episode/source.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const index = liberoIndex();
const rows: readonly EpisodeRow[] = liberoRows();
const source = { index: LIBERO_REVISION };
const VIEWPORT = { height: 400, rowHeight: 24 };

let container: HTMLDivElement;
let root: Root;

/**
 * jsdom has no layout box, so its own `scrollTop` is inert and a scroll position
 * assigned by the component is dropped. The shim gives the element the storage a
 * browser gives it, so what the component decides is what the test can read.
 */
const scrollTops = new WeakMap<Element, number>();

beforeEach(() => {
  Object.defineProperty(Element.prototype, 'scrollTop', {
    configurable: true,
    get(this: Element) {
      return scrollTops.get(this) ?? 0;
    },
    set(this: Element, value: number) {
      scrollTops.set(this, value);
    },
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  useKeplerStore.setState({ dataset: { status: 'idle' }, order: 'index', selection: null });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(element: ReactElement): void {
  act(() => root.render(element));
}

function scroller(): HTMLDivElement {
  const element = container.querySelector<HTMLDivElement>('.episode-scroll');
  if (!element) {
    throw new Error('no scroll window');
  }
  return element;
}

function renderedIndices(): number[] {
  return [...container.querySelectorAll<HTMLElement>('.episode-row')].map((row) =>
    Number(row.dataset.episode),
  );
}

function scrollTo(scrollTop: number): void {
  const element = scroller();
  act(() => {
    element.scrollTop = scrollTop;
    element.dispatchEvent(new Event('scroll'));
  });
}

const table = (props: Partial<Parameters<typeof EpisodeTable>[0]> = {}): ReactElement => (
  <EpisodeTable
    rows={rows}
    fps={index.info.fps}
    order="index"
    selection={{ kind: 'episode', episodeIndex: 0, position: 0 }}
    onSelect={() => {}}
    onOrder={() => {}}
    viewport={VIEWPORT}
    {...props}
  />
);

describe('the episode table', () => {
  it('counts 1,693 rendered rows across a scroll of the whole list', () => {
    render(table());
    const seen = new Set<number>();
    const extent = rows.length * VIEWPORT.rowHeight;
    for (let scrollTop = 0; scrollTop <= extent - VIEWPORT.height; scrollTop += 137) {
      scrollTo(scrollTop);
      for (const index of renderedIndices()) {
        seen.add(index);
      }
    }
    scrollTo(extent - VIEWPORT.height);
    for (const index of renderedIndices()) {
      seen.add(index);
    }
    expect(seen.size).toBe(1693);
    expect([...seen].sort((a, b) => a - b)).toEqual(rows.map((row) => row.index));
  }, 60_000);

  it('never holds more than the window and its overscan in the DOM', () => {
    render(table());
    const ceiling = Math.ceil(VIEWPORT.height / VIEWPORT.rowHeight) + 1 + 12;
    for (const scrollTop of [0, 400, 1600, 9000, 20000, 40000]) {
      scrollTo(scrollTop);
      expect(renderedIndices().length).toBeGreaterThan(0);
      expect(renderedIndices().length).toBeLessThanOrEqual(ceiling);
    }
  });

  it('reserves the whole list height, so the last row is reachable', () => {
    render(table());
    const canvas = container.querySelector<HTMLElement>('.episode-canvas');
    expect(canvas?.style.height).toBe(`${1693 * 24}px`);
    scrollTo(1693 * 24 - VIEWPORT.height);
    expect(renderedIndices()).toContain(1692);
  });

  it('carries the eight columns the station reads when each has a value somewhere', () => {
    const scored = rows.map((entry, at) => (at === 5 ? { ...entry, success: true, initialState: 'a'.repeat(64), revision: 'b'.repeat(40), judgement: 'kept' } : entry));
    render(table({ rows: scored }));
    const headers = [...container.querySelectorAll('.episode-th')].map((cell) =>
      (cell.textContent ?? '').replace(/\s*▾$/, ''),
    );
    expect(headers).toEqual([
      '#',
      'Task',
      'Length',
      'Success',
      'Cameras',
      'Initial state',
      'Revision',
      'Ledger',
    ]);
  });

  it('draws no column that every row leaves empty (beta)', () => {
    const empty = rows.map((entry) => ({ ...entry, success: null, initialState: null, revision: null, judgement: null }));
    render(table({ rows: empty }));
    const headers = [...container.querySelectorAll('.episode-th')].map((cell) => (cell.textContent ?? '').replace(/\s*▾$/, ''));
    expect(headers).not.toContain('Ledger');
    expect(headers).not.toContain('Revision');
    expect(headers).not.toContain('Success');
    expect(container.querySelector('.episode-row')?.textContent).not.toContain('unjudged');
  });

  it('renders an absence as unknown rather than as a zero or a blank', () => {
    const scored = rows.map((entry, at) => (at === 5 ? { ...entry, success: true, initialState: 'a'.repeat(64), revision: 'b'.repeat(40), judgement: 'kept' } : entry));
    render(table({ rows: scored }));
    const first = container.querySelector('.episode-row');
    expect(first?.textContent).toContain('unknown');
    expect(first?.textContent).toContain('2');
    expect(first?.querySelectorAll('.unmeasured')).toHaveLength(2);
    expect(first?.querySelector('.flag-pass, .flag-fail')).toBeNull();
  });

  it('marks the selected row and nothing else', () => {
    render(table({ selection: { kind: 'episode', episodeIndex: 3, position: 3 } }));
    const selected = container.querySelectorAll('.episode-row[data-selected="true"]');
    expect(selected).toHaveLength(1);
    expect(selected[0]?.getAttribute('data-episode')).toBe('3');
  });

  it('reports the window it is showing, which is how a virtual list proves it is one', () => {
    render(table());
    expect(container.querySelector('.episode-count')?.textContent).toBe(
      'rows 1 to 24 of 1,693 in the window',
    );
  });

  it('hands back the position a row click landed on', () => {
    const landed: number[] = [];
    render(table({ onSelect: (position) => landed.push(position) }));
    scrollTo(2400);
    const row = container.querySelector<HTMLElement>('.episode-row');
    act(() => row?.click());
    expect(landed).toHaveLength(1);
    expect(landed[0]).toBe(Number(row?.dataset.episode));
  });

  it('asks for an order change from the two sortable headers', () => {
    const orders: string[] = [];
    render(table({ onOrder: (order) => orders.push(order) }));
    act(() => container.querySelector<HTMLElement>('[data-order="length"]')?.click());
    act(() => container.querySelector<HTMLElement>('[data-order="index"]')?.click());
    expect(orders).toEqual(['length', 'index']);
  });
});

describe('the station body', () => {
  const press = (key: string): void => {
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    });
  };

  it('says why an empty station is empty and what would fill it', () => {
    render(<EpisodeStation viewport={VIEWPORT} />);
    const text = container.textContent ?? '';
    expect(text).toContain('No dataset open');
    expect(text).toContain('Open a folder');
    expect(container.querySelector('.episode-row')).toBeNull();
  });

  it('names what it is reading while it reads', () => {
    act(() => useKeplerStore.getState().beginLoad('HuggingFaceVLA/libero'));
    act(() => useKeplerStore.getState().progressLoad(400, 1693));
    render(<EpisodeStation viewport={VIEWPORT} />);
    const text = container.textContent ?? '';
    expect(text).toContain('reading HuggingFaceVLA/libero');
    expect(text).toContain('400 of 1,693');
  });

  it('states the reason when a dataset cannot be read, and blames nothing it does not know', () => {
    act(() => useKeplerStore.getState().beginLoad('~/outputs/train/act'));
    act(() => useKeplerStore.getState().failDataset('meta/info.json is missing'));
    render(<EpisodeStation viewport={VIEWPORT} />);
    const text = container.textContent ?? '';
    expect(text).toContain('Could not read');
    expect(text).toContain('~/outputs/train/act');
    expect(text).toContain('meta/info.json is missing');
    expect(text).toContain('Nothing was changed on disk');
  });

  it('says so when a dataset read cleanly and holds no episodes', () => {
    act(() =>
      useKeplerStore.getState().loadDataset({ ...index, episodes: [] }),
    );
    render(<EpisodeStation viewport={VIEWPORT} />);
    expect(container.textContent ?? '').toContain('This dataset read cleanly and holds no episodes');
    expect(container.querySelector('.episode-row')).toBeNull();
  });

  it('states the dataset before any click, and says there is no evaluation rather than inventing one', () => {
    act(() => useKeplerStore.getState().loadDataset(index, LIBERO_REVISION));
    render(<EpisodeStation viewport={VIEWPORT} />);
    const line = container.querySelector('.episode-facts');
    const facts = line?.textContent ?? '';
    // K29: the line shows what is known; the whole record is its hover label.
    const full = line?.getAttribute('title') ?? '';
    expect(facts).toContain('HuggingFaceVLA/libero');
    expect(facts).toContain('rev 8695891');
    expect(facts).toContain('1,693 episodes');
    expect(full).toContain('v3.0');
    expect(full).toContain('273,465 frames');
    expect(full).toContain('no evaluation on this dataset yet');
    expect(facts).not.toContain('evaluation');
  });

  it('moves the selection with J and K and stops at the ends', () => {
    act(() => useKeplerStore.getState().loadDataset(index, LIBERO_REVISION));
    render(<EpisodeStation viewport={VIEWPORT} />);
    press('j');
    expect(useKeplerStore.getState().selection?.position).toBe(1);
    press('K');
    press('k');
    expect(useKeplerStore.getState().selection?.position).toBe(0);
    press('k');
    expect(useKeplerStore.getState().selection?.position).toBe(0);
    const selected = container.querySelector('.episode-row[data-selected="true"]');
    expect(selected?.getAttribute('data-episode')).toBe('0');
  });

  it('steps in viewport order once the list is ordered by length', () => {
    act(() => useKeplerStore.getState().loadDataset(index, LIBERO_REVISION));
    act(() => useKeplerStore.getState().setOrder('length'));
    render(<EpisodeStation viewport={VIEWPORT} />);
    // Re ordering keeps the selected episode and moves its position, so the
    // selection is the same episode in a new place rather than a new episode.
    const afterSort = useKeplerStore.getState().selection;
    expect(afterSort?.episodeIndex).toBe(0);
    expect(afterSort?.position).not.toBe(0);

    act(() => useKeplerStore.getState().select(0));
    expect(useKeplerStore.getState().selection?.episodeIndex).not.toBe(0);
    press('j');
    const second = useKeplerStore.getState().selection;
    expect(second?.position).toBe(1);
    expect(second?.episodeIndex).not.toBe(1);
    const dataset = useKeplerStore.getState().dataset;
    expect(dataset.status === 'ready' ? dataset.rows[1]?.index : -1).toBe(second?.episodeIndex);
  });

  it('follows the selection down the list without the list being re-scrolled by hand', () => {
    act(() => useKeplerStore.getState().loadDataset(index, LIBERO_REVISION));
    act(() => useKeplerStore.getState().select(60));
    render(<EpisodeStation viewport={VIEWPORT} />);
    const element = container.querySelector<HTMLDivElement>('.episode-scroll');
    expect(element?.scrollTop).toBe(60 * 24 - VIEWPORT.height + 24);
    expect(renderedIndices()).toContain(60);
  });

  it('clears the selection with Escape and leaves the dataset alone', () => {
    act(() => useKeplerStore.getState().loadDataset(index, LIBERO_REVISION));
    render(<EpisodeStation viewport={VIEWPORT} />);
    press('Escape');
    expect(useKeplerStore.getState().selection).toBeNull();
    expect(container.querySelectorAll('.episode-row').length).toBeGreaterThan(0);
    expect(container.textContent ?? '').toContain('nothing selected');
  });

  it('ignores the list keys while a text field has focus', () => {
    act(() => useKeplerStore.getState().loadDataset(index, LIBERO_REVISION));
    render(<EpisodeStation viewport={VIEWPORT} />);
    const input = document.createElement('input');
    document.body.append(input);
    const before = useKeplerStore.getState().selection?.position;
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
    });
    expect(useKeplerStore.getState().selection?.position).toBe(before);
    input.remove();
  });
});
