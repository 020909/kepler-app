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
  });

  it('renders the project, station, iteration, dataset, target and the simulation label', async () => {
    await act(async () => root.render(<ContextBar />));
    expect(container.querySelector('[data-context-project]')?.textContent).toBe('kepler-arm');
    expect(container.querySelector('[data-context-station]')?.textContent).toBe('code');
    expect(container.querySelector('[data-context-iteration]')?.textContent).toBe('no iteration');
    expect(container.querySelector('[data-context-dataset]')?.textContent).toBe('no dataset');
    expect(container.querySelector('[data-context-target]')?.textContent).toContain('MuJoCo 3.4.0');
    expect(container.querySelector('[data-context-safety]')?.textContent).toBe('Simulation only');
  });
});