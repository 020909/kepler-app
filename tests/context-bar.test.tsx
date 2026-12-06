// @vitest-environment jsdom
/** The context bar names the five facts and never hides the simulation label. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ContextBar } from '../src/renderer/src/components/ContextBar.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the context bar', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useWorkbench.setState({ root: '/lab/kepler-arm' });
    useKeplerStore.setState({ station: 'code' });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useWorkbench.setState({ root: null });
    window.localStorage.removeItem('kepler:recent-projects');
  });

  it('renders a breadcrumb of the facts that are set, and none of the debug chips (K21.24)', async () => {
    await act(async () => root.render(<ContextBar />));
    expect(container.querySelector('[data-context-project]')?.textContent).toBe('kepler-arm');
    expect(container.querySelector('[data-context-target]')?.textContent).toContain('MuJoCo 3.4.0');
    // The chip row is gone: no station, iteration or dataset chip, and no placeholder for an
    // unset world or run pair that has nothing to choose from.
    for (const selector of ['[data-context-station]', '[data-context-iteration]', '[data-context-dataset]', '[data-context-world]', '[data-context-run-pair]']) {
      expect(container.querySelector(selector), selector).toBeNull();
    }
    expect(container.textContent).not.toMatch(/no world|no run pair|no iteration|no dataset/);
    // "Simulation only" is said once, by the status bar, not twice.
    expect(container.querySelector('[data-context-safety]')).toBeNull();
  });

  it('opens a recent project from the picker instead of dispatching into nothing', async () => {
    window.localStorage.setItem('kepler:recent-projects', JSON.stringify(['/lab/other']));
    await act(async () => root.render(<ContextBar />));

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-context-picker="project"]')?.click();
    });
    const option = container.querySelector<HTMLButtonElement>('[data-context-option="/lab/other"]');
    expect(option).not.toBeNull();

    await act(async () => {
      option?.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(useWorkbench.getState().root).toBe('/lab/other');
  });
});