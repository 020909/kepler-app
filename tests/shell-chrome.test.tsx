// @vitest-environment jsdom
/** The dock's tabs and empty sentences, and the status bar's safety label. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BottomDock } from '../src/renderer/src/components/BottomDock.tsx';
import { StatusBar } from '../src/renderer/src/components/StatusBar.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the shell chrome', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => { container = document.createElement('div'); document.body.append(container); root = createRoot(container); });
  afterEach(() => { act(() => root.unmount()); container.remove(); });

  it('opens the dock on a tab and shows its empty sentence', async () => {
    await act(async () => root.render(<BottomDock />));
    const button = container.querySelector('[data-dock-tab="jobs"]') as HTMLButtonElement;
    await act(async () => button.click());
    expect(container.querySelector('[data-bottom-dock]')?.getAttribute('data-bottom-dock')).toBe('open');
    expect(container.querySelector('[data-dock-body]')?.textContent).toContain('No jobs in this project');
  });

  it('always shows the simulation label in the status bar', async () => {
    await act(async () => root.render(<StatusBar />));
    expect(container.querySelector('[data-status-safety]')?.textContent).toBe('Simulation only');
    expect(container.querySelector('[data-status-worker]')?.textContent).toContain('MuJoCo 3.4.0');
  });
});
