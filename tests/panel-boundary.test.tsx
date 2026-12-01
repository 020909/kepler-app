// @vitest-environment jsdom
/** A thrown panel renders its named fallback and leaves the rest of the tree alone. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelBoundary } from '../src/renderer/src/components/PanelBoundary.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Broken(): never {
  throw new Error('render exploded');
}

describe('the panel boundary', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => { container = document.createElement('div'); document.body.append(container); root = createRoot(container); vi.spyOn(console, 'error').mockImplementation(() => undefined); });
  afterEach(() => { act(() => root.unmount()); container.remove(); vi.restoreAllMocks(); });

  it('names the panel and keeps the shell alive', async () => {
    await act(async () => root.render(<PanelBoundary name="Station"><Broken /></PanelBoundary>));
    expect(container.querySelector('[data-panel-error="Station"]')?.textContent).toContain('Station could not render');
    expect(container.querySelector('[data-panel-error="Station"]')?.textContent).toContain('The rest of the window is still here');
  });

  it('renders its children when nothing throws', async () => {
    await act(async () => root.render(<PanelBoundary name="Station"><p>fine</p></PanelBoundary>));
    expect(container.textContent).toBe('fine');
  });
});
