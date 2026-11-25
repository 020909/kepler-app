import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/renderer/src/App.tsx';
import { STATION_IDS } from '../src/renderer/src/design/shell.ts';
import { liberoIndex, LIBERO_REVISION } from '../src/renderer/src/stations/episode/fixtures/libero.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';

/**
 * A backslash u sequence in a JSX text node is not an escape: it renders as the
 * six characters `\u00b7` and reads as a defect on the screen, while looking
 * completely ordinary in a diff. It happened once, in the dataset facts line, so
 * this walks every text node the application can render today and fails on one.
 */

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ESCAPE = /\\u[0-9a-fA-F]{4}/;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  localStorage.clear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(): void {
  act(() => root.render(<App />));
}

function textNodes(): string[] {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const found: string[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    found.push(node.nodeValue ?? '');
  }
  return found;
}

function expectNoEscapes(where: string): void {
  const offenders = textNodes().filter((text) => ESCAPE.test(text));
  expect(offenders, `${where} renders an uninterpreted escape`).toEqual([]);
}

describe('what the application renders', () => {
  it('never prints a backslash u sequence as text', () => {
    render();
    expectNoEscapes('the empty shell');
  });

  it('never prints one on any of the six stations', () => {
    for (const station of STATION_IDS) {
      act(() => useKeplerStore.getState().setStation(station));
      render();
      expectNoEscapes(`station ${station}`);
    }
  });

  it('never prints one over a loaded dataset, in either order', () => {
    act(() => useKeplerStore.getState().setStation('visualise'));
    act(() => useKeplerStore.getState().loadDataset(liberoIndex(), LIBERO_REVISION));
    render();
    expectNoEscapes('a loaded dataset');
    // The separator between the dataset facts is the node that broke, so the
    // frame has to actually contain it.
    expect(textNodes().filter((text) => text.trim() === '\u00b7')).not.toHaveLength(0);

    act(() => useKeplerStore.getState().setOrder('length'));
    expectNoEscapes('a loaded dataset ordered by length');
  });

  it('never prints one while reading, or after a dataset could not be read', () => {
    act(() => useKeplerStore.getState().beginLoad('HuggingFaceVLA/libero'));
    act(() => useKeplerStore.getState().progressLoad(400, 1693));
    render();
    expectNoEscapes('a dataset being read');

    act(() => useKeplerStore.getState().failDataset('meta/info.json is missing'));
    expectNoEscapes('a dataset that could not be read');
  });

  it('never prints one with an episode selected and cleared', () => {
    act(() => useKeplerStore.getState().setStation('visualise'));
    act(() => useKeplerStore.getState().loadDataset(liberoIndex(), LIBERO_REVISION));
    render();
    expectNoEscapes('a selection');
    act(() => useKeplerStore.getState().clearSelection());
    expectNoEscapes('no selection');
  });
});
