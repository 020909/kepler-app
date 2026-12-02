// @vitest-environment jsdom
/**
 * The palette answers with six kinds of thing, and its keyboard is one listener that never goes
 * stale.
 *
 * The listener count is the assertion that matters here: a test that dispatches two keys in order
 * passes against a component that re-attaches its handler per render, because jsdom flushes React
 * between dispatches. What fails is counting the listeners.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandPalette } from '../src/renderer/src/components/CommandPalette.tsx';
import { paletteIndex, PALETTE_KINDS, searchPalette } from '../src/renderer/src/design/palette.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ITEMS = paletteIndex({
  files: ['src/policy.py', 'config/robot.yaml'],
  runs: [{ id: 'run-42', detail: 'attempts' }],
  datasets: [{ id: 'pusht', detail: '2 episodes' }],
  embodiments: [{ id: 'so101', detail: '6 joints' }],
  signals: [{ id: 'qvel', detail: 'timeline' }],
  actions: [{ id: 'rescan', label: 'Rescan the folder' }],
});

describe('the command palette', () => {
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

  it('indexes all six kinds, and a query reaches each one', () => {
    expect(PALETTE_KINDS).toHaveLength(6);
    for (const kind of PALETTE_KINDS) {
      expect(ITEMS.some((item) => item.kind === kind), kind).toBe(true);
    }
    expect(searchPalette(ITEMS, 'robot')[0]?.kind).toBe('file');
    expect(searchPalette(ITEMS, 'run-42')[0]?.kind).toBe('run');
    expect(searchPalette(ITEMS, 'pusht')[0]?.kind).toBe('dataset');
    expect(searchPalette(ITEMS, 'so101')[0]?.kind).toBe('embodiment');
    expect(searchPalette(ITEMS, 'qvel')[0]?.kind).toBe('signal');
    expect(searchPalette(ITEMS, 'rescan')[0]?.kind).toBe('action');
  });

  it('ranks a label that starts with the query above one that contains it', () => {
    const ranked = searchPalette(
      paletteIndex({ files: ['deep/qvel.npy', 'qvel.csv'], runs: [], datasets: [], embodiments: [], signals: [], actions: [] }),
      'qvel',
    );
    expect(ranked[0]?.label).toBe('qvel.csv');
  });

  it('renders a group per kind and says when nothing matches', async () => {
    const onClose = vi.fn();
    await act(async () => root.render(<CommandPalette open items={ITEMS} onChoose={() => undefined} onClose={onClose} />));
    const kinds = [...container.querySelectorAll('[data-palette-kind]')].map((row) => row.getAttribute('data-palette-kind'));
    expect(new Set(kinds).size).toBe(6);

    const field = container.querySelector('[data-palette-field]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(field, 'nothing-matches-this');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelector('[data-palette-empty]')?.textContent).toContain('Nothing in this project matches');
  });

  it('chooses with Enter, closes with Escape and installs exactly one listener', async () => {
    const onChoose = vi.fn();
    const onClose = vi.fn();
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');

    await act(async () => root.render(<CommandPalette open items={ITEMS} onChoose={onChoose} onClose={onClose} />));
    // Three renders after the listener exists: a component that re-attached per render shows up here.
    await act(async () => root.render(<CommandPalette open items={ITEMS} onChoose={onChoose} onClose={onClose} />));
    await act(async () => root.render(<CommandPalette open items={ITEMS} onChoose={onChoose} onClose={onClose} />));

    const keydownAdds = added.mock.calls.filter(([type]) => type === 'keydown');
    const keydownRemovals = removed.mock.calls.filter(([type]) => type === 'keydown');
    expect(keydownAdds.length - keydownRemovals.length).toBe(1);

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onChoose.mock.calls[0]?.[0]).toMatchObject({ kind: expect.any(String) });

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('returns focus to the surface that opened it', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const onClose = vi.fn();
    await act(async () => root.render(<CommandPalette open items={ITEMS} onChoose={() => undefined} onClose={onClose} />));
    await act(async () => root.render(<CommandPalette open={false} items={ITEMS} onChoose={() => undefined} onClose={onClose} />));
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
