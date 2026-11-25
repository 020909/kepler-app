import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STATION_IDS } from '../src/renderer/src/design/shell.ts';
import { useKeymap } from '../src/renderer/src/state/keys.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Keyed(): null {
  useKeymap();
  return null;
}

/** A keystroke as the window receives it, with the target the browser would report. */
function press(key: string, options: { meta?: boolean; target?: EventTarget } = {}): void {
  const event = new KeyboardEvent('keydown', {
    key,
    metaKey: options.meta === true,
    bubbles: true,
    cancelable: true,
  });
  act(() => {
    (options.target ?? window).dispatchEvent(event);
  });
}

describe('the keymap, wired into a running shell', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useKeplerStore.setState({ station: 'code' });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<Keyed />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('moves between stations on the digits', () => {
    press('3', { meta: true });
    expect(useKeplerStore.getState().station).toBe(STATION_IDS[2]);
    press('1', { meta: true });
    expect(useKeplerStore.getState().station).toBe(STATION_IDS[0]);
  });

  it('opens the folder a person chose through both doors', async () => {
    const openDataset = vi.fn(async () => ({ episodes: [] }));
    const fossilIndex = vi.fn(async () => ({ root: '/tmp/lab', evaluations: [], log: [] }));
    const opened = vi.fn(async () => '/tmp/lab');
    (window as unknown as { kepler: unknown }).kepler = { openFolder: opened, openDataset, fossilIndex };

    press('o', { meta: true });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(opened).toHaveBeenCalledTimes(1);
    expect(openDataset).toHaveBeenCalledWith('/tmp/lab');
    expect(fossilIndex).toHaveBeenCalledWith('/tmp/lab');
  });

  it('cancelling the folder dialog leaves what is open alone', async () => {
    const openDataset = vi.fn(async () => ({ episodes: [] }));
    const fossilIndex = vi.fn(async () => ({ root: '/tmp/lab', evaluations: [], log: [] }));
    (window as unknown as { kepler: unknown }).kepler = {
      openFolder: vi.fn(async () => null),
      openDataset,
      fossilIndex,
    };

    press('o', { meta: true });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(openDataset).not.toHaveBeenCalled();
    expect(fossilIndex).not.toHaveBeenCalled();
  });

  it('takes Enter from the brief to the comparison, and P reaches the same station', () => {
    useKeplerStore.setState({ station: 'evaluate' });
    press('Enter');
    expect(useKeplerStore.getState().station).toBe('replay');

    useKeplerStore.setState({ station: 'code' });
    press('p');
    expect(useKeplerStore.getState().station).toBe('replay');
  });

  it('presses A and puts the recorded proposal on screen', async () => {
    press('a');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const { useBeatStore } = await import('../src/renderer/src/state/beats.ts');
    expect(useBeatStore.getState().beat).toBe('code-proposal');
    expect(useKeplerStore.getState().station).toBe('code');
    expect(useKeplerStore.getState().proposal).not.toBeNull();
  });

  it('types into a field instead of firing a command from it', () => {
    const field = document.createElement('textarea');
    document.body.append(field);
    field.focus();
    press('c', { meta: true, target: field });
    field.remove();
    // Nothing was copied and nothing moved: the silent proof is the station.
    expect(useKeplerStore.getState().station).toBe('code');
  });
});
