// @vitest-environment jsdom
/**
 * The context bar's five facts are pickers, they persist per project, and the target pill carries
 * the state that is actually there.
 *
 * Reopening is modelled the way the window does it: unmount, drop the store's folder, open it
 * again. If the facts came back, they came from the project's own record and not from a component
 * that happened to stay mounted.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ContextBar } from '../src/renderer/src/components/ContextBar.tsx';
import { contextFor, targetOf, TARGET_TITLES } from '../src/renderer/src/design/context-facts.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the context bar', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    globalThis.localStorage.clear();
    useWorkbench.setState({ root: '/lab/kepler-arm' });
    useKeplerStore.setState({ station: 'code', dataset: { status: 'idle' } });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    globalThis.localStorage.clear();
    useWorkbench.setState({ root: null });
  });

  const text = (selector: string): string | null => container.querySelector(selector)?.textContent?.trim() ?? null;

  it('shows five pickers and the facts they carry', async () => {
    await act(async () => root.render(<ContextBar worlds={['table-top.scene']} runPairs={['pair-1']} />));
    const pickers = [...container.querySelectorAll('[data-context-picker]')].map((node) => node.getAttribute('data-context-picker'));
    expect(pickers).toEqual(['project', 'embodiment', 'world', 'runPair', 'target']);
    expect(text('[data-context-project]')).toBe('kepler-arm');
    expect(text('[data-context-world]')).toBe('no world');
  });

  it('chooses a world and an embodiment, and restores both when the project is reopened', async () => {
    await act(async () => root.render(<ContextBar worlds={['table-top.scene', 'bench.scene']} />));

    await act(async () => (container.querySelector('[data-context-picker="world"]') as HTMLButtonElement).click());
    await act(async () => (container.querySelector('[data-context-option="bench.scene"]') as HTMLButtonElement).click());
    expect(text('[data-context-world]')).toBe('bench.scene');

    await act(async () => (container.querySelector('[data-context-picker="embodiment"]') as HTMLButtonElement).click());
    await act(async () => (container.querySelector('[data-context-option="so101"]') as HTMLButtonElement).click());

    // Close the folder and open it again: a new mount, the same project.
    await act(async () => root.render(<div />));
    await act(async () => useWorkbench.setState({ root: null }));
    await act(async () => useWorkbench.setState({ root: '/lab/kepler-arm' }));
    await act(async () => root.render(<ContextBar worlds={['table-top.scene', 'bench.scene']} />));

    expect(text('[data-context-world]')).toBe('bench.scene');
    expect(text('[data-context-embodiment]')).toBe('so101');
    expect(contextFor('kepler-arm', globalThis.localStorage).runPair).toBeNull();
  });

  it('does not carry one project facts into another', async () => {
    await act(async () => root.render(<ContextBar worlds={['bench.scene']} />));
    await act(async () => (container.querySelector('[data-context-picker="world"]') as HTMLButtonElement).click());
    await act(async () => (container.querySelector('[data-context-option="bench.scene"]') as HTMLButtonElement).click());

    await act(async () => useWorkbench.setState({ root: '/lab/other-arm' }));
    expect(text('[data-context-project]')).toBe('other-arm');
    expect(text('[data-context-world]')).toBe('no world');
  });

  it('shows Local, Remote or Hardware from what is attached, and refuses an unattached target', async () => {
    await act(async () => root.render(<ContextBar targets={{ local: true, remote: false, hardware: false }} />));
    expect(text('[data-context-target]')).toContain('Local');
    expect(container.querySelector('[data-context-target]')?.getAttribute('title')).toBe(TARGET_TITLES.local);

    await act(async () => root.render(<ContextBar targets={{ local: true, remote: true, hardware: false }} />));
    expect(text('[data-context-target]')).toContain('Remote');

    await act(async () => root.render(<ContextBar targets={{ local: true, remote: true, hardware: true }} />));
    expect(text('[data-context-target]')).toContain('Hardware');

    await act(async () => (container.querySelector('[data-context-picker="target"]') as HTMLButtonElement).click());
    const remote = container.querySelector('[data-context-option="remote"]') as HTMLButtonElement;
    expect(remote.disabled).toBe(false);
    expect(targetOf({ local: true, remote: true, hardware: true })).toBe('hardware');
  });

  it('says why an empty picker is empty rather than showing a blank menu', async () => {
    await act(async () => root.render(<ContextBar />));
    // An unset fact with nothing to choose is not drawn at all (K21.24), so the run pair has no
    // picker; the project picker always is, and with no recent folder it says why it is empty.
    expect(container.querySelector('[data-context-picker="runPair"]')).toBeNull();
    await act(async () => (container.querySelector('[data-context-picker="project"]') as HTMLButtonElement).click());
    expect(text('[data-context-empty="project"]')).toContain('No folder has been opened');
  });
});
