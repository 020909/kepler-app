// @vitest-environment jsdom
/**
 * A keyboard path through each station: one way in, one listener, and no key that a letter needs.
 *
 * Three things can go wrong with a station's keys and only two of them are visible. The third is a
 * listener that re-attaches on every render and holds the state it was registered with — which passes
 * any test that dispatches keys one at a time, because the test runner flushes React between them. So
 * the count is the assertion here: one listener, however many renders it survives.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StationSurface } from '../src/renderer/src/components/StationSurface.tsx';
import { STATION_KEYS, stationKeyProblems } from '../src/renderer/src/components/station-keys.ts';
import { SHORTCUTS } from '../src/renderer/src/design/shortcuts.ts';
import { STATION_IDS } from '../src/renderer/src/design/shell.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function press(key: string, target: EventTarget = window): void {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
}

describe('the station keyboard map', () => {
  it('binds one letter to one thing, and never takes the shell’s key', () => {
    expect(stationKeyProblems()).toEqual([]);
    // Every station is in the map, even the ones that answer nothing: an absence stated is a fact.
    for (const station of STATION_IDS) expect(STATION_KEYS[station], station).not.toBeUndefined();
    // And no station claims a key the shell already gave a meaning to.
    const shellKeys = new Set(SHORTCUTS.map((shortcut) => shortcut.keys));
    for (const bindings of Object.values(STATION_KEYS)) {
      for (const binding of bindings) expect(shellKeys.has(binding.key)).toBe(false);
    }
  });
});

describe('a keyboard path through the stations', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useWorkbench.setState({ root: '/lab/robot' });
    useKeplerStore.setState({ fossils: { status: 'idle' }, dataset: { status: 'idle' }, selection: null } as never);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useWorkbench.setState({ root: null });
  });

  /**
   * The stations whose bodies this lane owns. `replay` is another lane's surface and shows a sentence
   * with nothing to press when no evaluations are open, so its focus order is theirs to fix; the
   * absence is recorded in `docs/states.md` rather than asserted here.
   */
  const OWNED: ReadonlySet<string> = new Set(['project', 'code', 'record', 'train', 'visualise', 'loop']);

  it('gives every station this lane owns something to Tab to, in DOM order', async () => {
    for (const station of STATION_IDS) {
      useKeplerStore.setState({ station } as never);
      await act(async () => root.render(<StationSurface />));
      await act(async () => {
        await Promise.resolve();
      });
      const focusable = [...container.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]')].filter(
        (node) => node.getAttribute('tabindex') !== '-1' && !(node as HTMLButtonElement).disabled,
      );
      if (OWNED.has(station)) expect(focusable.length, `${station} has something to Tab to`).toBeGreaterThan(0);
      // A positive tabindex would take the focus order out of the DOM's order, which is the one
      // order a person reading the page top to bottom expects.
      const stolen = focusable.filter((node) => Number(node.getAttribute('tabindex') ?? '0') > 0);
      expect(stolen, `${station} keeps the DOM's focus order`).toHaveLength(0);
    }
  });

  it('switches the code station’s panes from the keyboard, over several renders', async () => {
    useKeplerStore.setState({ station: 'code' } as never);
    const added = vi.spyOn(window, 'addEventListener');
    await act(async () => root.render(<StationSurface />));
    await act(async () => {
      await Promise.resolve();
    });
    const keydowns = added.mock.calls.filter(([type]) => type === 'keydown');
    expect(keydowns.length, 'one keydown listener, not one per render').toBe(1);

    await act(async () => press('a'));
    expect(container.querySelector('[data-code-view-body="agent"]')).not.toBeNull();
    await act(async () => press('w'));
    expect(container.querySelector('[data-code-view-body="workbench"]')).not.toBeNull();
    // Still one: the listener reads the current render, it does not re-register.
    expect(added.mock.calls.filter(([type]) => type === 'keydown').length).toBe(1);
    added.mockRestore();
  });

  it('switches the train station between the fit and the deploy from the keyboard', async () => {
    useKeplerStore.setState({ station: 'train' } as never);
    await act(async () => root.render(<StationSurface />));
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => press('d'));
    expect(container.querySelector('.deploy-station')).not.toBeNull();
    await act(async () => press('f'));
    expect(container.querySelector('[data-train-view-body="fit"]')).not.toBeNull();
  });

  it('switches the project station’s view from the keyboard', async () => {
    useKeplerStore.setState({ station: 'project' } as never);
    await act(async () => root.render(<StationSurface />));
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => press('s'));
    expect(container.querySelector('[data-project-body="scene"]')).not.toBeNull();
    await act(async () => press('r'));
    expect(container.querySelector('[data-project-body="report"]')).not.toBeNull();
  });

  it('does not take a letter somebody is typing', async () => {
    useKeplerStore.setState({ station: 'code' } as never);
    await act(async () => root.render(<StationSurface />));
    // The composer's own field is where a person types; `a` there belongs to the field.
    const field = container.querySelector('input, textarea') ?? document.createElement('input');
    if (!field.isConnected) document.body.append(field);
    await act(async () => press('a', field));
    expect(container.querySelector('[data-code-view-body="agent"]')).toBeNull();
  });
});
