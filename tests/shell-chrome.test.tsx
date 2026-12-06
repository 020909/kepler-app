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
  afterEach(() => { act(() => root.unmount()); container.remove(); delete (window as unknown as { kepler?: unknown }).kepler; });

  it('opens the dock on a tab and shows its empty sentence', async () => {
    await act(async () => root.render(<BottomDock />));
    const button = container.querySelector('[data-dock-tab="jobs"]') as HTMLButtonElement;
    await act(async () => button.click());
    expect(container.querySelector('[data-bottom-dock]')?.getAttribute('data-bottom-dock')).toBe('open');
    /** The dock reads the attempt book now, so its empty sentence names attempts rather than jobs. */
    expect(container.querySelector('[data-dock-body]')?.textContent).toContain('No finished attempts in this project');
  });

  it('reads the attempt count and always shows the simulation label', async () => {
    (window as unknown as { kepler: unknown }).kepler = { attempts: async () => [{}, {}, {}] };
    await act(async () => root.render(<StatusBar />));
    await act(async () => { await Promise.resolve(); });
    expect(container.querySelector('[data-status-jobs]')?.textContent).toBe('3 jobs');
    expect(container.querySelector('[data-status-safety]')?.getAttribute('title')).toContain('no command reaches hardware');
  });

  it('says unavailable when the bridge has no attempt book', async () => {
    (window as unknown as { kepler: unknown }).kepler = {};
    await act(async () => root.render(<StatusBar />));
    await act(async () => { await Promise.resolve(); });
    expect(container.querySelector('[data-status-jobs]')?.textContent).toBe('Job count unavailable');
    expect(container.querySelector('[data-status-safety]')?.textContent).toBe('Simulation only');
    expect(container.querySelector('[data-status-worker]')?.textContent).toContain('MuJoCo 3.4.0');
  });
});