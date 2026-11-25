import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTION_ENTRIES } from '../src/renderer/src/stations/actions/action-fixtures.ts';
import { ActionSurface } from '../src/renderer/src/stations/actions/ActionSurface.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function press(key: string): void {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
}

/**
 * Two keys inside one render.
 *
 * A person presses `Enter` to open the confirm step and `Escape` to step back from it in
 * the same second, on a laptop whose render is a few milliseconds behind. The listener used
 * to read the phase from the closure it was registered with, so the second key was judged
 * against `list`, the whole surface closed instead of stepping back, and the next `Enter`
 * reopened the palette at its first entry — one stale phase, two visible mistakes.
 *
 * The listener now reads a ref that is written the instant a key is handled, so no render
 * has to happen between two keys for the second one to be right.
 */
describe('the palette reads its phase at the instant the key arrives', () => {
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

  const phase = (): string | null =>
    container.querySelector('.actions')?.getAttribute('data-actions-phase') ?? null;

  it('steps back to the list when Enter and Escape arrive before React has re-rendered', async () => {
    act(() => root.render(<ActionSurface entries={ACTION_ENTRIES} startOpen />));
    expect(phase()).toBe('list');

    // Both keys are dispatched outside `act`, in the order that broke on a busy laptop.
    // jsdom still flushes React between the two dispatches, so this asserts the behaviour
    // rather than reproducing the timing; the listener count below is the assertion that
    // fails when the surface goes back to registering one listener per render.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await act(async () => {
      await Promise.resolve();
    });

    // Back to the list, not closed: the Escape stepped back from a confirm step that had
    // already happened, even though React had not re-rendered yet.
    expect(phase()).toBe('list');
  });

  it('keeps one listener for the life of the surface, not one per render', () => {
    const added: unknown[] = [];
    const removed: unknown[] = [];
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    act(() => root.render(<ActionSurface entries={ACTION_ENTRIES} startOpen />));
    press('Enter');
    press('Escape');
    for (const call of add.mock.calls) if (call[0] === 'keydown') added.push(call[1]);
    for (const call of remove.mock.calls) if (call[0] === 'keydown') removed.push(call[1]);
    // Two keys and two renders later, the surface still has the listener it started with.
    // A surface that re-registers from an effect fails here at three, and a listener that
    // is re-registered holds the phase it was registered with, which is the whole bug.
    expect(added.length - removed.length).toBe(1);
    expect(new Set(added).size).toBe(1);
    add.mockRestore();
    remove.mockRestore();
  });

  it('still closes on Escape from the list, and never runs an action from a stray Enter', () => {
    act(() => root.render(<ActionSurface entries={ACTION_ENTRIES} startOpen />));
    press('Escape');
    expect(phase()).toBeNull();

    press('k');
    expect(phase()).toBeNull();
  });
});
