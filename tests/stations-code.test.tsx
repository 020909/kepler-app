// @vitest-environment jsdom
/**
 * The Code station's three panes, and the one switch between them.
 *
 * The station holds three things a person needs while editing: the project's files, the change a
 * diagnostic asks for, and the agent's own record. They share one plane rather than three columns,
 * so the question this test answers is whether exactly one of them is on screen at a time and
 * whether the switch names all three — a fourth pane nothing can reach, or two panes drawn at once,
 * is how a station stops being legible.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CodeStation } from '../src/renderer/src/stations/code/CodeStation.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PANES = ['workbench', 'change', 'agent'] as const;

describe('the code station', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useWorkbench.setState({ root: null });
    useKeplerStore.setState({ proposal: null, proposalDisposition: null, dataset: { status: 'idle' }, fossils: { status: 'idle' }, selection: null } as never);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  it('draws one of three panes at a time, and the switch names all three', async () => {
    await act(async () => root.render(<CodeStation />));

    const tabs = [...container.querySelectorAll('[data-code-view]')];
    expect(tabs.map((tab) => tab.getAttribute('data-code-view'))).toEqual([...PANES]);

    const drawn = (): string[] =>
      [...container.querySelectorAll('[data-code-view-body]')].map((pane) => pane.getAttribute('data-code-view-body') ?? '');

    // The workbench is the default: a person who opened a project came here to look at it.
    expect(drawn()).toEqual(['workbench']);

    for (const pane of PANES) {
      await act(async () => (container.querySelector(`[data-code-view="${pane}"]`) as HTMLButtonElement).click());
      // One pane, never two: the switch replaces the plane rather than stacking on it.
      expect(drawn(), pane).toEqual([pane]);
      const selected = [...container.querySelectorAll('[data-code-view][aria-selected="true"]')];
      expect(selected, pane).toHaveLength(1);
      expect(selected[0]?.getAttribute('data-code-view'), pane).toBe(pane);
    }
  });

  it('keeps the agent one switch away rather than a mode of its own', async () => {
    await act(async () => root.render(<CodeStation />));
    const agentTab = container.querySelector('[data-code-view="agent"]');
    expect(agentTab, 'the agent view is reachable without a keystroke').not.toBeNull();
    await act(async () => (agentTab as HTMLButtonElement).click());
    expect(container.querySelector('[data-code-view-body="agent"]')).not.toBeNull();
    // And back: the switch is not a one-way trip into the agent's pane.
    await act(async () => (container.querySelector('[data-code-view="workbench"]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-code-view-body="workbench"]')).not.toBeNull();
  });
});
